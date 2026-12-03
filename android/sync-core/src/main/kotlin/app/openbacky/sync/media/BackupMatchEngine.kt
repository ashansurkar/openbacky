package app.openbacky.sync.media

import app.openbacky.sync.database.*
import app.openbacky.sync.state.*
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import java.io.InputStream
import org.json.JSONArray
import org.json.JSONObject

/** IDs and opaque revisions only; no names, keys or credentials. */
data class BackupCopy(val id:String,val size:Long,val destination:SyncDestination,val revision:String)
data class BackupCopyPage(val accountId:String,val entries:List<BackupCopy>,val nextCursor:String?,val revision:String?=null,val unchanged:Boolean=false,val bulk:Boolean=false)
data class BackupCopyFingerprint(val entry:BackupCopy,val digests:List<String>)
data class BackupMatchCheck(val id:String,val size:Long,val copy:BackupCopy?=null,val fingerprint:DeviceLibrary.Fingerprint?=null,val firstDigest:String?=null)
interface BackupMatchApi {
    suspend fun catalog(cursor:String?,knownRevision:String?=null):BackupCopyPage
    suspend fun available(entry:BackupCopy):BackupCopy?
    suspend fun fingerprint(entry:BackupCopy):BackupCopyFingerprint?
    suspend fun check(items:List<BackupMatchCheck>):Map<String,BackupCopy?>?=null
    /** True once the catalog advertises first-chunk probes. */
    val prefixChecks:Boolean get()=false
    /** IDs whose first chunk no same-size copy shares. A probe can rule a copy out, never confirm one. */
    suspend fun ruledOut(items:List<BackupMatchCheck>):Set<String> = emptySet()
}
data class BackupMatchProgress(val total:Int,val checked:Int,val matched:Int,val reused:Int,val metrics:Map<String,Long> = emptyMap())
class MatchingCatalogChanged:Exception("Matching catalog changed.")
fun fingerprintKey(size:Long,digests:List<String>)=DocumentMediaCatalog.digest("sha256-8m-v1\n$size\n"+digests.joinToString("\n"))

internal object BackupCopyJson {
    fun encode(copy:BackupCopy)=JSONObject().put("id",copy.id).put("size",copy.size).put("revision",copy.revision).put("connectorId",copy.destination.connectorId?:JSONObject.NULL).put("parentId",copy.destination.parentId?:JSONObject.NULL)
    fun decode(value:JSONObject):BackupCopy {
        val id=value.getString("id");val revision=value.getString("revision");val size=value.getLong("size")
        require(id.matches(Regex("[a-f0-9-]{36}"))&&revision.matches(Regex("[a-f0-9]{64}"))&&size>=0)
        fun nullable(name:String)=value.optString(name).takeIf { it.isNotBlank()&&it!="null" }?.also { require(it.matches(Regex("[a-f0-9-]{36}"))) }
        return BackupCopy(id,size,SyncDestination(nullable("connectorId"),nullable("parentId")),revision)
    }
}

/** Revision-bound local results, metadata snapshots and content identities survive interruption. No upload/delete path. */
class BackupMatchEngine(
    private val repository:SyncRepository,private val library:DeviceLibrary,private val clock:SyncClock,
    private val accountId:String,private val origin:String,private val sessionId:String,private val api:BackupMatchApi,private val open:(String)->InputStream,
    private val hashLanes:Int=HASH_LANES,private val hashDispatcher:CoroutineDispatcher=Dispatchers.IO,
) {
    companion object {
        /** Matches are re-proven daily; a miss also expires early whenever same-size remote candidates change. */
        const val MAX_AGE_MS=86_400_000L;const val MISSING_MAX_AGE_MS=7*MAX_AGE_MS
        fun maxAge(entryId:String?)=if(entryId==null)MISSING_MAX_AGE_MS else MAX_AGE_MS
        const val REMOTE_CHECKS_IN_FLIGHT=3;const val HASH_LANES=3;const val CHUNK=8L*1024*1024 }
    /** Reads up to [hashLanes] files at once. Lanes only read and hash; metrics and guards stay on the calling coroutine. */
    private suspend fun <T,R> lanes(items:List<T>,block:suspend(T)->R):List<R> = if(items.isEmpty())emptyList() else coroutineScope {
        val gate=Semaphore(hashLanes)
        items.map { item -> async(hashDispatcher){gate.withPermit { currentCoroutineContext().ensureActive();session.check();block(item) }} }.awaitAll()
    }
    private lateinit var session:SyncRepository.MatchingSession
    private val metrics=mutableMapOf<String,Long>();private var fastChecks=0L
    private suspend fun guard(){currentCoroutineContext().ensureActive();session.check();fastChecks++}
    private suspend fun <T> timed(stage:String,block:suspend()->T):T {val start=System.nanoTime();try{return block()}finally{metrics[stage]=(metrics[stage]?:0)+(System.nanoTime()-start)/1_000_000}}
    /** Server calls keep the remoteCheckMs total and add a per-call-type breakdown (time and call count) to show where a cold scan waits. */
    private suspend fun <T> remote(kind:String,block:suspend()->T):T {val calls=kind.removeSuffix("Ms")+"Calls";metrics[calls]=(metrics[calls]?:0)+1;return timed("remoteCheckMs"){timed(kind,block)}}
    private fun stamp(copies:List<BackupCopy>)=DocumentMediaCatalog.digest(copies.sortedBy { it.id }.joinToString("\n"){"${it.id}:${it.revision}"})
    private suspend fun catalog():List<BackupCopy> = timed("catalogMs") {
        val cached=repository.matchingCatalog(accountId)?.takeIf { it.revision.matches(Regex("[a-f0-9]{64}")) }
        val cachedCopies=runCatching { cached?.entries?.let { raw -> val array=JSONArray(raw);(0 until array.length()).map { BackupCopyJson.decode(array.getJSONObject(it)) } } }.getOrNull()
        val result=linkedMapOf<String,BackupCopy>();val cursors=mutableSetOf<String>();var cursor:String?=null;var revision:String?=null
        do {
            guard();session.verify();val page=api.catalog(cursor,if(cursor==null&&cachedCopies!=null)cached?.revision else null);guard()
            require(page.accountId==accountId){"Device connection changed during matching."}
            if(page.unchanged){require(cursor==null&&cachedCopies!=null&&page.revision==cached?.revision&&page.entries.isEmpty()&&page.nextCursor==null);return@timed cachedCopies}
            if(cursor==null)revision=page.revision else if(revision!=page.revision)throw MatchingCatalogChanged()
            for(entry in page.entries){require(entry.id !in result&&entry.size>=0&&entry.revision.matches(Regex("[a-f0-9]{64}")));result[entry.id]=entry}
            cursor=page.nextCursor;require(cursor==null||cursors.add(cursor)){"Matching catalog changed."}
        }while(cursor!=null)
        if(revision!=null){require(revision!!.matches(Regex("[a-f0-9]{64}")));guard();val encoded=JSONArray(result.values.map(BackupCopyJson::encode)).toString();if(encoded.length<=500_000)repository.saveMatchingCatalog(MatchingCatalogEntity(accountId,origin,sessionId,revision!!,encoded))}
        result.values.toList()
    }

    suspend fun run(force:Boolean=false,progress:suspend(BackupMatchProgress)->Unit={}):BackupMatchProgress {
        val started=System.nanoTime();session=timed("sessionMs"){repository.matchingSession(sessionId,origin)};guard()
        val items=timed("localMetadataMs"){library.items()};val copies=catalog();val byId=copies.associateBy { it.id };val bySize=copies.groupBy { it.size }
        val candidatesStamp=bySize.mapValues { stamp(it.value) };val emptyStamp=stamp(emptyList())
        val cached=timed("cacheReadMs"){repository.backupMatchResults(accountId).associateBy { it.mediaKey }}
        val localHashes=timed("cacheReadMs"){repository.matchingFingerprints(accountId).associateBy { it.mediaKey }.toMutableMap()}
        val remoteHashes=mutableMapOf<String,BackupCopyFingerprint?>();var checked=0;var matched=0;var reused=0
        val history=timed("cacheReadMs"){library.uploadHistory()}.toMutableMap()
        fun current()=BackupMatchProgress(items.size,checked,matched,reused,metrics.toMap()+mapOf("elapsedMs" to (System.nanoTime()-started)/1_000_000,"sessionChecks" to fastChecks))
        data class Pending(val item:DeviceMediaItem,val candidates:List<BackupCopy>,val previous:BackupMatchResultEntity?,val candidateRevision:String)
        val pending=mutableListOf<Pending>()
        class Prepared(val batch:List<Pending>,val found:MutableMap<String,BackupCopy>,val hashRequests:List<BackupMatchCheck>)
        class Flight(val prepared:Prepared,val check:Deferred<Pair<Map<String,BackupCopy?>?,Long>>?)
        val flights=ArrayDeque<Flight>()
        /** Local work for a batch: receipt checks, then hashing files whose size already exists remotely. The slow server hash check is started by dispatch. */
        suspend fun prepare():Prepared?{
            if(pending.isEmpty())return null
            val batch=pending.toList();pending.clear()
            guard();val found=mutableMapOf<String,BackupCopy>();val requests=mutableListOf<BackupMatchCheck>();val hashed=mutableListOf<DeviceFingerprintEntity>()
            for(p in batch){
                val item=p.item;val key=item.media.mediaKey();val receipt=item.backups.asSequence().filter { it.state==UploadJobState.COMPLETE&&it.entryId!=null }.mapNotNull { byId[it.entryId] }.firstOrNull { it.size==item.media.size&&(p.previous==null||p.previous.entryId==it.id&&p.previous.entryRevision==it.revision) }
                if(receipt!=null)requests+=BackupMatchCheck(key,item.media.size,copy=receipt)
            }
            val receiptBulk=if(requests.isEmpty())emptyMap()else remote("receiptCheckMs"){session.verify();api.check(requests)}
            receiptBulk?.let { result -> for((key,copy) in result)if(copy!=null){require(byId[copy.id]==copy);found[key]=copy} }
            // Legacy servers keep their existing availability path.
            if(requests.isNotEmpty()&&receiptBulk==null)for(request in requests){guard();val available=remote("availableMs"){session.verify();api.available(request.copy!!)};guard();if(available!=null&&available!=request.copy)throw MatchingCatalogChanged();if(available!=null)found[request.id]=available}
            fun selection(p:Pending)=DeviceMediaSelection(p.item.media.mediaKey(),p.item.revision)
            val needed=batch.filter { it.item.media.mediaKey() !in found&&it.candidates.isNotEmpty() };guard()
            val known=needed.mapNotNull { p -> localHashes[p.item.media.mediaKey()]?.takeIf { it.revision==p.item.revision }?.let { p.item.media.mediaKey() to DeviceLibrary.Fingerprint(it.fingerprint,it.firstDigest) } }.toMap()
            val unknown=needed.filter { it.item.media.mediaKey() !in known }
            // Multi-chunk files read their first chunk first; a server-proven miss skips the rest. Matches still need every byte.
            val probes=if(api.prefixChecks)unknown.filter { it.item.media.size>CHUNK } else emptyList()
            val ruledOut=if(probes.isEmpty())emptySet() else {
                val digests=timed("prefixHashMs"){lanes(probes){ p -> library.firstDigest(selection(p),open) }};guard()
                remote("prefixCheckMs"){session.verify();api.ruledOut(probes.zip(digests).map { (p,digest) -> BackupMatchCheck(p.item.media.mediaKey(),p.item.media.size,firstDigest=digest) })}.also { metrics["prefixRuledOut"]=(metrics["prefixRuledOut"]?:0)+it.size }
            }
            val reads=unknown.filter { it.item.media.mediaKey() !in ruledOut }
            // Wall time across lanes, so hashMs stays comparable with the other phase timings.
            val read=timed("hashMs"){lanes(reads){ p -> library.fingerprint(selection(p),open) }};guard()
            for((p,fingerprint) in reads.zip(read))hashed+=DeviceFingerprintEntity(accountId,origin,sessionId,p.item.media.mediaKey(),p.item.revision,fingerprint.key,fingerprint.firstDigest)
            val fresh=reads.map { it.item.media.mediaKey() }.zip(read).toMap()
            val hashRequests=needed.mapNotNull { p -> val key=p.item.media.mediaKey();(known[key]?:fresh[key])?.let { BackupMatchCheck(key,p.item.media.size,fingerprint=it) } }
            if(hashed.isNotEmpty()){guard();library.resolve(hashed.map { DeviceMediaSelection(it.mediaKey,it.revision) });timed("persistMs"){repository.saveMatchingFingerprints(hashed)};for(h in hashed)localHashes[h.mediaKey]=h}
            return Prepared(batch,found,hashRequests)
        }
        /** Everything after the server hash check, applied strictly in batch order so results, receipts and progress never interleave. */
        suspend fun finish(prepared:Prepared,bulk:Map<String,BackupCopy?>?){
            val batch=prepared.batch;val found=prepared.found;val newCopies=mutableListOf<Pair<DeviceMediaSelection,BackupCopy>>()
            val byKey=batch.associateBy { it.item.media.mediaKey() }
            for(request in prepared.hashRequests){guard();val p=byKey.getValue(request.id);var copy=bulk?.get(request.id)
                if(copy!=null&&byId[copy.id]!=copy)throw MatchingCatalogChanged()
                if(copy==null)for(candidate in p.candidates){
                    val fingerprint=if(remoteHashes.containsKey(candidate.id))remoteHashes[candidate.id]else remote("fingerprintMs"){session.verify();api.fingerprint(candidate)}.also { remoteHashes[candidate.id]=it }
                    guard();if(fingerprint==null)continue;if(fingerprint.entry!=candidate)throw MatchingCatalogChanged()
                    if(fingerprintKey(candidate.size,fingerprint.digests)==request.fingerprint!!.key){val available=remote("availableMs"){session.verify();api.available(candidate)};guard();if(available!=null&&available!=candidate)throw MatchingCatalogChanged();if(available!=null){copy=available;break}}
                }
                if(copy!=null){newCopies+=DeviceMediaSelection(request.id,p.item.revision) to copy;found[request.id]=copy}
            }
            if(newCopies.isNotEmpty()){guard();for(job in timed("recordCopyMs"){library.recordMatchingCopies(newCopies,sessionId)}){val source=job.localSource()?.mediaKey();history[source]=history[source].orEmpty()+job}}
            guard();val records=batch.map { p -> val key=p.item.media.mediaKey();val copy=found[key];BackupMatchResultEntity(accountId,origin,sessionId,key,p.item.revision,copy?.id,copy?.revision,p.candidateRevision,clock.nowMillis()) }
            library.resolve(records.map { DeviceMediaSelection(it.mediaKey,it.revision) })
            timed("persistMs"){
                repository.saveBackupMatchResults(records)
                library.cacheStatuses(accountId,origin,sessionId,records.map { DeviceLibrary.StatusHint(DeviceMediaSelection(it.mediaKey,it.revision),if(it.entryId==null)"not-backed-up" else "backed-up",it.entryId) },history)
            }
            checked+=records.size;matched+=found.size;progress(current())
        }
        /** Wait for the oldest server check, then apply it. Timings are added here because the calls themselves run on other threads. */
        suspend fun land(){
            val flight=flights.removeFirst();var bulk:Map<String,BackupCopy?>?=null
            flight.check?.let { check ->
                val (result,elapsed)=check.await();bulk=result
                metrics["hashCheckCalls"]=(metrics["hashCheckCalls"]?:0)+1;metrics["hashCheckMs"]=(metrics["hashCheckMs"]?:0)+elapsed;metrics["remoteCheckMs"]=(metrics["remoteCheckMs"]?:0)+elapsed
            }
            finish(flight.prepared,bulk)
        }
        suspend fun dispatch(scope:CoroutineScope){
            val prepared=prepare()?:return
            val check=if(prepared.hashRequests.isEmpty())null else {session.verify();scope.async{val begun=System.nanoTime();api.check(prepared.hashRequests) to (System.nanoTime()-begun)/1_000_000}}
            flights.addLast(Flight(prepared,check))
            while(flights.size>=REMOTE_CHECKS_IN_FLIGHT)land()
        }
        progress(current())
        coroutineScope {
            for(item in items){
                guard();val key=item.media.mediaKey();val previous=cached[key];val candidateRevision=candidatesStamp[item.media.size]?:emptyStamp
                val fresh=previous!=null&&previous.revision==item.revision&&clock.nowMillis()-previous.checkedAt in 0 until maxAge(previous.entryId)
                val receipt=previous?.entryId?.let { id -> item.backups.any { it.state==UploadJobState.COMPLETE&&it.entryId==id } }==true
                val unchanged=fresh&&if(previous!!.entryId==null)previous.candidateRevision==candidateRevision else receipt&&byId[previous.entryId]?.revision==previous.entryRevision
                if(!force&&unchanged){checked++;if(previous!!.entryId!=null)matched++;reused++;if(checked%25==0)progress(current());continue}
                pending+=Pending(item,bySize[item.media.size].orEmpty(),previous,candidateRevision);if(pending.size==25)dispatch(this)
            }
            dispatch(this);while(flights.isNotEmpty())land()
        }
        guard();if(stamp(copies)!=stamp(catalog()))throw MatchingCatalogChanged()
        val after=timed("localMetadataMs"){library.items()};if(after.map { it.revision }!=items.map { it.revision })throw MatchingCatalogChanged()
        progress(current());return current()
    }
}
