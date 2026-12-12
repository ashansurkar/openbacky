package app.openbacky.sync.media

import android.content.Context
import android.net.Uri
import android.os.SystemClock
import androidx.work.*
import app.openbacky.sync.SyncRuntime
import app.openbacky.sync.auth.DeviceCredential
import app.openbacky.sync.network.*
import app.openbacky.sync.state.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

/** Shape mirrors BackupMatchingStatus in native-sync-contract.ts. Preferences contain no secrets. */
data class BackupMatchingStatus(
    val state: String = "idle", val accountId: String? = null, val deviceSessionId: String? = null,
    val origin: String? = null, val total: Int = 0, val checked: Int = 0, val matched: Int = 0,
    val reused: Int = 0, val updatedAt: Long = 0, val completedAt: Long? = null, val errorCode: NativeErrorCode? = null, val metrics:Map<String,Long> = emptyMap(),
)

class DeviceBackupMatching(private val runtime: SyncRuntime) {
    private val prefs = runtime.context.getSharedPreferences("backup_matching", Context.MODE_PRIVATE)
    private val manager get() = WorkManager.getInstance(runtime.context)
    private fun key(credential: DeviceCredential) = credential.deviceSessionId + "@" + credential.origin
    private suspend fun credential(): DeviceCredential? {
        if (runtime.repository.snapshot().stopped) return null
        val credential = runtime.repository.loadCredential() ?: return null
        val profile = runtime.repository.getProfile() ?: return null
        return credential.takeIf { it.deviceSessionId == profile.deviceSessionId && it.origin == profile.origin }
    }
    suspend fun status(): BackupMatchingStatus {
        val credential = credential() ?: return BackupMatchingStatus()
        return synchronized(stateLock) {
        if (prefs.getString("scope", null) != key(credential)) return@synchronized BackupMatchingStatus(deviceSessionId=credential.deviceSessionId,origin=credential.origin)
        BackupMatchingStatus(prefs.getString("state", "idle")!!,prefs.getString("account",null),credential.deviceSessionId,credential.origin,
            prefs.getInt("total",0),prefs.getInt("checked",0),prefs.getInt("matched",0),prefs.getInt("reused",0),prefs.getLong("updated",0),
            prefs.getLong("completed",0).takeIf { it>0 },prefs.getString("error",null)?.let { raw -> NativeErrorCode.entries.firstOrNull { it.name==raw } },readMetrics())
        }
    }
    private fun readMetrics():Map<String,Long> = runCatching {
        val value=JSONObject(prefs.getString("metrics","{}")!!)
        METRICS.filter { value.has(it) }.associateWith { value.getLong(it).coerceAtLeast(0) }
    }.getOrDefault(emptyMap())
    private suspend fun write(expected: DeviceCredential, state: String, account: String? = null, progress: BackupMatchProgress? = null, error: NativeErrorCode? = null) {
        val current = credential() ?: return
        synchronized(stateLock) {
        if (key(current) != key(expected) || prefs.getString("scope",null) != key(expected)) return@synchronized
        prefs.edit().apply {
            putString("state",state);putLong("updated",runtime.clock.nowMillis());putString("error",error?.name)
            if(account!=null)putString("account",account)
            if(progress!=null){putInt("total",progress.total);putInt("checked",progress.checked);putInt("matched",progress.matched);putInt("reused",progress.reused);putString("metrics",JSONObject(progress.metrics).toString())}
            if(state=="complete")putLong("completed",runtime.clock.nowMillis())
        }.commit()
        }
    }
    /** Queue immediately after grants/enrollment. KEEP prevents repeated UI events restarting work.
     *  [userInitiated] is set only by the visible app; it lets this run (or the one already running) become a foreground job. */
    suspend fun request(force: Boolean = false, userInitiated: Boolean = false) = requestLock.withLock { enqueue(force,userInitiated) }
    private suspend fun enqueue(force: Boolean, userInitiated: Boolean) {
        val credential = credential() ?: return
        val access=AndroidMediaPermissionReader(runtime.context).current()
        if(!access.images&&!access.videos){manager.cancelUniqueWork(WORK);write(credential,"unavailable",error=NativeErrorCode.PERMISSION_REQUIRED);return}
        val changed=synchronized(stateLock) {
            (prefs.getString("scope",null)!=key(credential)).also { if(it)prefs.edit().clear().putString("scope",key(credential)).commit() }
        }
        val network=if(BackupConstraint.UNMETERED in runtime.repository.getSettings().constraints)NetworkType.UNMETERED else NetworkType.CONNECTED
        val networkChanged=synchronized(stateLock){
            (prefs.getString("network",null)!=network.name).also { prefs.edit().putString("network",network.name).commit() }
        }
        val current=status()
        // A local metadata signature costs milliseconds and catches new/edited/revoked media.
        val signature=DocumentMediaCatalog.digest(runtime.deviceLibrary.accessible().sortedBy { it.mediaKey() }.joinToString("\n") { it.signature().encode() })
        val age=runtime.clock.nowMillis()-(current.completedAt?:0)
        if(!force&&!changed&&!networkChanged&&current.state=="complete"&&age in 0 until TimeUnit.MINUTES.toMillis(15)&&prefs.getString("local",null)==signature)return
        if(current.state!="running")write(credential,"queued")
        if(userInitiated)UserInitiatedMatching.mark()
        // A visible request should not sit out a retry backoff; a running scan is kept and promoted instead.
        val waiting=userInitiated&&kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO){runCatching { manager.getWorkInfosForUniqueWork(WORK).get().none { it.state==WorkInfo.State.RUNNING } }.getOrDefault(false)}
        manager.enqueueUniqueWork(WORK,if(changed||networkChanged||waiting)ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP,
            OneTimeWorkRequestBuilder<BackupMatchWorker>().setConstraints(Constraints.Builder().setRequiredNetworkType(network).build())
                .setInputData(workDataOf("scope" to key(credential))).setBackoffCriteria(BackoffPolicy.EXPONENTIAL,15,TimeUnit.SECONDS).build())
        manager.enqueueUniquePeriodicWork(PERIODIC,ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<BackupMatchRefreshWorker>(6,TimeUnit.HOURS).build())
    }
    /** [foreground] promotes the worker; it is called only for a recent user request and only once a run outlasts a cached pass. */
    suspend fun run(expectedScope: String, foreground: (suspend (BackupMatchProgress) -> Unit)? = null): ListenableWorker.Result {
        val credential=credential()?:return ListenableWorker.Result.success()
        if(expectedScope!=key(credential)||prefs.getString("scope",null)!=expectedScope)return ListenableWorker.Result.success()
        try {
            val client=DeviceApiClient(credential.origin,credential.secret,runtime.cleartextAllowed,timeouts=HttpTimeouts.DEFAULT.copy(readMs=120_000),cleartextOrigin=runtime.cleartextOrigin)
            val identity=JSONObject(client.json("GET","/api/auth/status").body).getJSONObject("user").getString("id")
            write(credential,"running",identity)
            val api=DeviceMatchingApi(client)
            var lastProgressAt:Long?=null;val startedAt=SystemClock.elapsedRealtime();var wanted=false;var promoted=false
            val result=BackupMatchEngine(runtime.repository,runtime.deviceLibrary,runtime.clock,identity,credential.origin,credential.deviceSessionId,api,
                { uri -> runtime.context.contentResolver.openInputStream(Uri.parse(uri))?:throw java.io.FileNotFoundException() }).run { progress ->
                    val now=System.nanoTime()
                    // Room checkpoints every batch; UI status need not decrypt credentials and fsync for each cached batch.
                    if(lastProgressAt==null||now-lastProgressAt!!>=250_000_000L){
                        write(credential,"running",identity,progress);lastProgressAt=System.nanoTime()
                        if(foreground!=null){
                            wanted=wanted||UserInitiatedMatching.consume()
                            // One failed start (app already hidden on Android 12+) ends promotion for this run; a new visible request marks again.
                            if(wanted&&(promoted||SystemClock.elapsedRealtime()-startedAt>=PROMOTE_AFTER_MS&&progress.checked<progress.total)){
                                promoted=runCatching { foreground(progress) }.isSuccess;wanted=promoted
                            }
                        }
                    }
                }
            val current=credential()
            if(current==null||key(current)!=expectedScope)return ListenableWorker.Result.success()
            val signature=DocumentMediaCatalog.digest(runtime.deviceLibrary.accessible().sortedBy { it.mediaKey() }.joinToString("\n") { it.signature().encode() })
            synchronized(stateLock){if(prefs.getString("scope",null)==expectedScope)prefs.edit().putString("local",signature).commit()}
            write(credential,"complete",identity,result);return ListenableWorker.Result.success()
        }catch(error:CancellationException){write(credential,"waiting");throw error}
        catch(_:MatchingCatalogChanged){write(credential,"waiting");return ListenableWorker.Result.retry()}
        catch(error:ApiException){
            val state=if(error.status==404)"unsupported" else if(error.retryable)"waiting" else "unavailable"
            write(credential,state,error=error.code)
            return if(error.retryable)ListenableWorker.Result.retry() else ListenableWorker.Result.success()
        }catch(_:SecurityException){write(credential,"unavailable",error=NativeErrorCode.PERMISSION_REQUIRED);return ListenableWorker.Result.success()}
        catch(_:Exception){write(credential,"waiting");return ListenableWorker.Result.retry()}
    }
    fun stop(){UserInitiatedMatching.clear();manager.cancelUniqueWork(WORK);manager.cancelUniqueWork(PERIODIC);synchronized(stateLock){prefs.edit().clear().commit()}}
    companion object {const val PROMOTE_AFTER_MS=1_500L;const val WORK="openbacky.matching";const val PERIODIC="openbacky.matching.refresh";private val METRICS=setOf("prefixHashMs","prefixCheckMs","prefixCheckCalls","prefixRuledOut","elapsedMs","sessionMs","catalogMs","localMetadataMs","cacheReadMs","hashMs","remoteCheckMs","persistMs","sessionChecks","receiptCheckMs","receiptCheckCalls","hashCheckMs","hashCheckCalls","fingerprintMs","fingerprintCalls","availableMs","availableCalls","recordCopyMs");private val stateLock=Any();private val requestLock=Mutex()}
}

internal class DeviceMatchingApi(private val client: DeviceApiClient):BackupMatchApi {
    private var unversionedPages=false
    private var accountId:String?=null
    private var bulkEnabled=false
    override var prefixChecks=false;private set
    private fun parseCopy(value:JSONObject)=BackupCopyJson.decode(value)
    override suspend fun catalog(cursor:String?,knownRevision:String?):BackupCopyPage {
        val query=cursor?.let { "?cursor="+URLEncoder.encode(it,"UTF-8")+if(unversionedPages)"&paged=1" else "" }?:knownRevision?.let { "?knownRevision="+it }?:""
        val body=JSONObject(client.json("GET","/api/device-sync/matches"+query).body)
        val list=body.getJSONArray("entries");require(list.length()<=200)
        val next=body.optString("nextCursor").takeIf { it.isNotBlank()&&it!="null" }
        val revision=body.optString("revision").takeIf { it.isNotBlank()&&it!="null" }?.also { require(it.matches(Regex("[a-f0-9]{64}"))) }
        accountId=body.getString("accountId")
        bulkEnabled=body.optBoolean("bulk",false)
        prefixChecks=bulkEnabled&&body.optBoolean("prefix",false)
        if(cursor==null)unversionedPages=bulkEnabled&&revision==null
        return BackupCopyPage(body.getString("accountId"),(0 until list.length()).map { parseCopy(list.getJSONObject(it)) },next,revision,body.optBoolean("unchanged",false),bulkEnabled)
    }
    override suspend fun check(items:List<BackupMatchCheck>):Map<String,BackupCopy?>? {
        if(items.isEmpty())return emptyMap()
        if(!bulkEnabled)return null
        require(items.size<=25)
        val encoded=org.json.JSONArray(items.mapIndexed { i,item -> JSONObject().put("id",i.toString()).put("size",item.size).apply {
            if(item.copy!=null){put("entryId",item.copy.id);put("revision",item.copy.revision)}else{put("fingerprint",item.fingerprint!!.key);put("firstDigest",item.fingerprint.firstDigest)}
        } })
        val body=try { JSONObject(client.json("POST","/api/device-sync/matches/check",JSONObject().put("items",encoded).toString()).body) }
            catch(error:ApiException){if(error.status==404||error.code==NativeErrorCode.DEVICE_SCOPE_DENIED){bulkEnabled=false;return null};throw error}
        require(body.getString("accountId")==accountId) { "Device connection changed during matching." }
        val results=body.getJSONArray("results");require(results.length()==items.size)
        val found=mutableMapOf<String,BackupCopy?>();val seen=mutableSetOf<Int>()
        for(i in 0 until results.length()){val row=results.getJSONObject(i);val index=row.getString("id").toInt();require(index in items.indices&&seen.add(index))
            val copy=row.optJSONObject("entry")?.let(::parseCopy);require(copy==null||copy.size==items[index].size)
            found[items[index].id]=copy
        }
        return found
    }
    override suspend fun ruledOut(items:List<BackupMatchCheck>):Set<String> {
        if(items.isEmpty()||!prefixChecks)return emptySet()
        require(items.size<=25)
        val encoded=org.json.JSONArray(items.mapIndexed { i,item -> JSONObject().put("id",i.toString()).put("size",item.size).put("firstDigest",item.firstDigest!!).put("prefix",true) })
        val body=try { JSONObject(client.json("POST","/api/device-sync/matches/check",JSONObject().put("items",encoded).toString()).body) }
            catch(error:ApiException){if(error.status==400||error.status==404){prefixChecks=false;return emptySet()};throw error}
        require(body.getString("accountId")==accountId) { "Device connection changed during matching." }
        val results=body.getJSONArray("results");require(results.length()==items.size)
        val none=mutableSetOf<String>();val seen=mutableSetOf<Int>()
        for(i in 0 until results.length()){val row=results.getJSONObject(i);val index=row.getString("id").toInt();require(index in items.indices&&seen.add(index)&&row.isNull("entry"))
            if(row.optString("prefix")=="none")none+=items[index].id
        }
        return none
    }
    private suspend fun read(entryId:String,kind:String):JSONObject? = try {
        JSONObject(client.json("GET","/api/device-sync/matches/$entryId/$kind").body)
    }catch(error:ApiException){if(error.status==404)null else throw error}
    override suspend fun available(entry:BackupCopy):BackupCopy?=read(entry.id,"status")?.getJSONObject("entry")?.let(::parseCopy)
    override suspend fun fingerprint(entry:BackupCopy):BackupCopyFingerprint? = fingerprint(entry.id)

    suspend fun fingerprint(entryId: String): BackupCopyFingerprint? {
        if (!entryId.matches(Regex("[a-f0-9-]{36}"))) return null
        val body=read(entryId,"fingerprint")?:return null;val current=parseCopy(body.getJSONObject("entry"));val digests=body.getJSONArray("digests")
        require(body.getString("algorithm")=="sha256-8m-v1"&&body.getInt("chunkSize")==8*1024*1024&&body.getLong("size")==current.size&&
            digests.length()<=4096&&digests.length().toLong()==(current.size+8*1024*1024-1)/(8*1024*1024))
        return BackupCopyFingerprint(current,(0 until digests.length()).map { digests.getString(it).also { digest -> require(digest.matches(Regex("[a-f0-9]{64}"))) } })
    }
}

/** One process-wide, time-limited marker. A scan started by the visible app may promote; refreshes, retries and boot recovery cannot. */
internal object UserInitiatedMatching {
    private const val MAX_AGE_MS=60_000L
    private var markedAt:Long?=null
    @Synchronized fun mark(){markedAt=SystemClock.elapsedRealtime()}
    @Synchronized fun consume():Boolean{val at=markedAt?:return false;markedAt=null;return SystemClock.elapsedRealtime()-at<=MAX_AGE_MS}
    @Synchronized fun clear(){markedAt=null}
}

class BackupMatchWorker(context:Context,parameters:WorkerParameters):CoroutineWorker(context,parameters){
    override suspend fun doWork():Result{
        val notifier=app.openbacky.sync.notify.BackupNotifier(applicationContext)
        return SyncRuntime.get(applicationContext).backupMatching.run(inputData.getString("scope")?:""){ setForeground(notifier.matchingForegroundInfo(it.checked,it.total)) }
    }
}
class BackupMatchRefreshWorker(context:Context,parameters:WorkerParameters):CoroutineWorker(context,parameters){
    override suspend fun doWork():Result{SyncRuntime.get(applicationContext).backupMatching.request(force=true);return Result.success()}
}
