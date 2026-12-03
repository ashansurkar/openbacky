package app.openbacky.sync.media

import app.openbacky.sync.auth.DeviceCredential
import app.openbacky.sync.auth.InMemoryDeviceCredentialStore
import app.openbacky.sync.state.*
import app.openbacky.sync.testContext
import app.openbacky.sync.upload.enroll
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.ByteArrayInputStream

@RunWith(RobolectricTestRunner::class)
class BackupMatchEngineTest {
    private val origin="https://example.com"
    private val destination=SyncDestination(null,null)
    private fun media(id:String,size:Int)=DiscoveredMedia("external",id,"content://media/external/images/media/$id",1,1000,2000,size.toLong(),"image/jpeg","Camera",MediaKind.IMAGE,MediaObservedState.ACCESSIBLE,relativePath="DCIM/Camera",displayName="fixture.jpg")
    private fun copy(id:String,size:Int,revision:Char='a')=BackupCopy(id,size.toLong(),destination,revision.toString().repeat(64))
    private fun digest(bytes:ByteArray)=app.openbacky.sync.upload.ContentPartReader.hex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes))
    private fun chunks(bytes:ByteArray)=(0 until bytes.size step BackupMatchEngine.CHUNK.toInt()).map { digest(bytes.copyOfRange(it,minOf(bytes.size,it+BackupMatchEngine.CHUNK.toInt()))) }
    private inner class Api(var copies:List<BackupCopy>,val bytes:MutableMap<String,ByteArray>):BackupMatchApi {
        var bulk=false;var concurrent=0;var maxConcurrent=0;var checkDelay=0L;var checks=0;var catalogVersion=false;var unchangedPages=0;var catalogs=0;var heads=0;var fingerprints=0;var owner="account";var beforeFingerprint:suspend()->Unit={}
        override suspend fun catalog(cursor:String?,knownRevision:String?):BackupCopyPage{
            catalogs++;val version=if(catalogVersion)DocumentMediaCatalog.digest(copies.joinToString { it.id+it.revision }) else null
            if(version!=null&&version==knownRevision){unchangedPages++;return BackupCopyPage(owner,emptyList(),null,version,true,bulk)}
            return BackupCopyPage(owner,copies,null,version,bulk=bulk)
        }
        override suspend fun check(items:List<BackupMatchCheck>):Map<String,BackupCopy?>? {
            if(!bulk)return null;checks++;concurrent++;maxConcurrent=maxOf(maxConcurrent,concurrent)
            try{if(checkDelay>0)kotlinx.coroutines.delay(checkDelay)}finally{concurrent--}
            return items.associate { item -> item.id to if(item.copy!=null)copies.find { it==item.copy } else copies.find { it.size==item.size&&fingerprintKey(it.size,chunks(bytes.getValue(it.id)))==item.fingerprint?.key } }
        }
        var prefix=false;var probed=0
        override val prefixChecks get()=prefix
        override suspend fun ruledOut(items:List<BackupMatchCheck>):Set<String>{probed+=items.size
            return items.filter { item -> copies.filter { it.size==item.size }.none { digest(bytes.getValue(it.id).copyOf(minOf(it.size,BackupMatchEngine.CHUNK).toInt()))==item.firstDigest } }.map { it.id }.toSet()}
        override suspend fun available(entry:BackupCopy):BackupCopy?{heads++;return copies.find { it.id==entry.id }}
        override suspend fun fingerprint(entry:BackupCopy):BackupCopyFingerprint?{fingerprints++;beforeFingerprint();return copies.find { it.id==entry.id }?.let { BackupCopyFingerprint(it,chunks(bytes.getValue(it.id))) }}
        fun reset(){catalogs=0;heads=0;fingerprints=0;checks=0;unchangedPages=0}
    }
    @Test fun unchangedLargeLibraryBoundsCredentialReads():Unit=runBlocking {
        val delegate=InMemoryDeviceCredentialStore();var loads=0
        val credentials=object:app.openbacky.sync.auth.DeviceCredentialStore by delegate {
            override suspend fun load():DeviceCredential?{loads++;return delegate.load()}
        }
        SyncEnvironment.inMemory(testContext(),credentials=credentials).use { env ->
            enroll(env,origin,"fixture-only")
            val items=(1..3776).map { media(it.toString(),12) };val lib=DeviceLibrary(env.repository,FakeMediaCatalog(items.toMutableList()),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            val empty=DocumentMediaCatalog.digest("")
            for(batch in items.chunked(100))env.database.backupMatches().upsert(batch.map { app.openbacky.sync.database.BackupMatchResultEntity("account",origin,"session-1",it.mediaKey(),it.signature().encode(),null,null,empty,env.clock.nowMillis()) })
            loads=0;val start=System.nanoTime();val api=Api(emptyList(),mutableMapOf())
            val result=BackupMatchEngine(env.repository,lib,env.clock,"account",origin,"session-1",api,{error("Unchanged files must not be read")}).run()
            println("MATCH_PROFILE files=${result.checked} reused=${result.reused} credentialLoads=$loads elapsedMs=${(System.nanoTime()-start)/1_000_000}")
            assertEquals(3776,result.reused);assertEquals(0,api.heads);assertEquals(0,api.fingerprints);assertTrue("Credential reads must be bounded per run, not per file: $loads",loads<100)
        }
    }
    @Test fun unchangedSecondScanUsesMetadataOnlyAndChangedFilesAreIncremental():Unit=runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,origin,"secret")
            val a=media("1",12);val b=media("2",15);val catalog=FakeMediaCatalog(mutableListOf(a,b))
            val lib=DeviceLibrary(env.repository,catalog,FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            val remote=copy("one",12);val api=Api(listOf(remote),mutableMapOf("one" to ByteArray(12){1}));val reads=java.util.concurrent.atomic.AtomicInteger()
            val local=mutableMapOf(a.uri to ByteArray(12){1},b.uri to ByteArray(15){2})
            fun engine()=BackupMatchEngine(env.repository,lib,env.clock,"account",origin,"session-1",api,{uri->reads.incrementAndGet();ByteArrayInputStream(local.getValue(uri))})
            val first=engine().run();assertEquals(2,first.checked);assertEquals(1,first.matched);assertEquals(0,first.reused)
            assertEquals(1,reads.get());assertEquals(1,api.fingerprints);assertEquals(2,env.repository.backupMatchResults("account").size)
            assertTrue(env.scheduler.scheduled.none { it.kind==app.openbacky.sync.scheduler.ScheduleKind.TRANSFER||it.kind==app.openbacky.sync.scheduler.ScheduleKind.PICKED_TRANSFER })
            api.reset();reads.set(0)
            val second=engine().run();assertEquals(2,second.reused);assertEquals(2,api.catalogs);assertEquals(0,api.heads);assertEquals(0,api.fingerprints);assertEquals(0,reads.get())
            assertEquals(1,lib.matchedFolderUploads("account","session-1").getValue(a.folderKey()).images)
            val c=media("3",20);catalog.add(c);local[c.uri]=ByteArray(20){3};api.copies+=copy("three",20,'c');api.bytes["three"]=local.getValue(c.uri)
            api.reset();reads.set(0)
            val added=engine().run();assertEquals(2,added.reused);assertEquals(2,added.matched);assertEquals(1,api.fingerprints);assertEquals(1,reads.get())
            // An edited source invalidates only its own result, even at the same byte size.
            catalog.remove(a.mediaKey());catalog.add(a.copy(generation=2));local[a.uri]=ByteArray(12){9}
            api.reset();reads.set(0)
            val edited=engine().run();assertEquals(2,edited.reused);assertEquals(1,edited.matched);assertEquals(1,reads.get())
        }
    }
    @Test fun remoteChangesInvalidateOnlyAffectedSizeGroupsAndDeletedCopiesStopCounting():Unit=runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,origin,"secret");val a=media("1",12);val b=media("2",15)
            val lib=DeviceLibrary(env.repository,FakeMediaCatalog(mutableListOf(a,b)),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            val local=mapOf(a.uri to ByteArray(12){1},b.uri to ByteArray(15){2});val api=Api(listOf(copy("one",12)),mutableMapOf("one" to local.getValue(a.uri)))
            fun engine()=BackupMatchEngine(env.repository,lib,env.clock,"account",origin,"session-1",api,{ByteArrayInputStream(local.getValue(it))})
            engine().run();api.copies+=copy("two",15,'b');api.bytes["two"]=local.getValue(b.uri);api.reset()
            val added=engine().run();assertEquals(1,added.reused);assertEquals(2,added.matched);assertEquals(1,api.fingerprints)
            api.copies=api.copies.filter { it.id!="one" };api.reset()
            val removed=engine().run();assertEquals(1,removed.reused);assertEquals(1,removed.matched)
            assertEquals(1,lib.matchedFolderUploads("account","session-1").getValue(a.folderKey()).images)
            // A same-size remote edit must compare bytes, not reuse an old completed receipt.
            api.copies=listOf(copy("two",15,'d'));api.bytes["two"]=ByteArray(15){7};api.reset()
            val changed=engine().run();assertEquals(0,changed.matched);assertEquals(1,api.fingerprints)
            // Invalidating the negative result must not resurrect the rejected completed receipt.
            api.copies+=copy("unrelated",15,'e');api.bytes["unrelated"]=ByteArray(15){8};api.reset()
            assertEquals(0,engine().run().matched);assertEquals(2,api.fingerprints)
            env.clock.advance(BackupMatchEngine.MISSING_MAX_AGE_MS);api.reset()
            assertEquals(0,engine().run().matched);assertEquals(2,api.fingerprints)
        }
    }
    @Test fun bulkMatchingCachesLocalHashesAndTransfersOnlyChangedCatalogs():Unit=runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,origin,"fixture-only");val source=media("1",12);val lib=DeviceLibrary(env.repository,FakeMediaCatalog(mutableListOf(source)),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            val first=copy("11111111-1111-4111-8111-111111111111",12)
            val api=Api(listOf(first),mutableMapOf(first.id to ByteArray(12){9})).apply { bulk=true;catalogVersion=true };val reads=java.util.concurrent.atomic.AtomicInteger()
            fun engine()=BackupMatchEngine(env.repository,lib,env.clock,"account",origin,"session-1",api,{reads.incrementAndGet();ByteArrayInputStream(ByteArray(12){1})})
            assertEquals(0,engine().run().matched);assertEquals(1,reads.get());assertEquals(1,env.repository.matchingFingerprints("account").size)
            val second=copy("22222222-2222-4222-8222-222222222222",12,'b');api.copies+=second;api.bytes[second.id]=ByteArray(12){1};api.reset();reads.set(0)
            assertEquals(1,engine().run().matched);assertEquals(0,reads.get());assertEquals(1,api.checks);assertEquals(0,api.heads);assertEquals(0,api.fingerprints)
            api.reset();val repeat=engine().run();assertEquals(1,repeat.reused);assertEquals(2,api.unchangedPages);assertEquals(0,api.checks);assertEquals(0,reads.get())
            env.repository.clearControlledState();assertTrue(env.database.matchingCache().fingerprints("account",origin,"session-1").isEmpty());assertNull(env.database.matchingCache().catalog("account",origin,"session-1"))
        }
    }

    @Test fun remoteMetricsSeparateReceiptHashAndFingerprintCalls():Unit=runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,origin,"fixture-only");val source=media("1",12);val lib=DeviceLibrary(env.repository,FakeMediaCatalog(mutableListOf(source)),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            val other=copy("11111111-1111-4111-8111-111111111111",12)
            val api=Api(listOf(other),mutableMapOf(other.id to ByteArray(12){9})).apply { bulk=true;catalogVersion=true }
            val first=BackupMatchEngine(env.repository,lib,env.clock,"account",origin,"session-1",api,{ByteArrayInputStream(ByteArray(12){1})}).run()
            assertEquals(1L,first.metrics["hashCheckCalls"]);assertEquals(1L,first.metrics["fingerprintCalls"]);assertNull(first.metrics["receiptCheckCalls"])
            assertTrue(first.metrics.containsKey("remoteCheckMs"));assertTrue(first.metrics.containsKey("hashCheckMs"));assertTrue(first.metrics.containsKey("fingerprintMs"))
        }
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,origin,"fixture-only");val sources=(1..3).map { media(it.toString(),12) };val lib=DeviceLibrary(env.repository,FakeMediaCatalog(sources.toMutableList()),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            val remote=copy("11111111-1111-4111-8111-111111111111",12);val api=Api(listOf(remote),mutableMapOf(remote.id to ByteArray(12){1})).apply{bulk=true}
            for(item in sources)env.repository.recordVerifiedCopy(item.signature(),remote.id,destination,"session-1")
            val receipts=BackupMatchEngine(env.repository,lib,env.clock,"account",origin,"session-1",api,{error("Receipts must not rehash sources")}).run()
            assertEquals(1L,receipts.metrics["receiptCheckCalls"]);assertNull(receipts.metrics["hashCheckCalls"]);assertTrue(receipts.metrics.containsKey("receiptCheckMs"))
        }
    }

    @Test fun matchesAcrossBatchesAreRecordedTogetherAndCachedAsBackedUp():Unit=runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,origin,"fixture-only");val sources=(1..30).map { media(it.toString(),12) }
            val lib=DeviceLibrary(env.repository,FakeMediaCatalog(sources.toMutableList()),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            val remote=copy("11111111-1111-4111-8111-111111111111",12)
            val api=Api(listOf(remote),mutableMapOf(remote.id to ByteArray(12){1})).apply { bulk=true;catalogVersion=true }
            val result=BackupMatchEngine(env.repository,lib,env.clock,"account",origin,"session-1",api,{ByteArrayInputStream(ByteArray(12){1})}).run()
            assertEquals(30,result.matched);assertEquals(30,env.repository.localUploadHistory().size)
            val cached=lib.cachedStatuses(lib.items(),"account")
            assertEquals(30,cached.size);assertTrue(cached.values.all { it.state=="backed-up"&&it.entryId==remote.id })
        }
    }

    @Test fun aChangedFileRejectsItsWholeRecordingChunk():Unit=runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,origin,"fixture-only");val sources=listOf(media("1",12),media("2",12))
            val lib=DeviceLibrary(env.repository,FakeMediaCatalog(sources.toMutableList()),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            fun selection(source:DiscoveredMedia)=DeviceMediaSelection(source.mediaKey(),source.signature().encode())
            try {
                lib.recordMatchingCopies(listOf(selection(sources[0]) to copy("11111111-1111-4111-8111-111111111111",12),selection(sources[1]) to copy("22222222-2222-4222-8222-222222222222",13,'b')),"session-1")
                fail("A changed file must reject the chunk")
            } catch (_: IllegalArgumentException) {}
            assertTrue(env.repository.localUploadHistory().isEmpty())
        }
    }

    @Test fun serverHashChecksOverlapUpToTheLimitAndResultsStayInOrder():Unit=runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,origin,"fixture-only");val sources=(1..125).map { media(it.toString(),12) }
            val lib=DeviceLibrary(env.repository,FakeMediaCatalog(sources.toMutableList()),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            val remote=copy("11111111-1111-4111-8111-111111111111",12)
            val api=Api(listOf(remote),mutableMapOf(remote.id to ByteArray(12){1})).apply { bulk=true;catalogVersion=true;checkDelay=30 }
            val progress=mutableListOf<Int>()
            val result=BackupMatchEngine(env.repository,lib,env.clock,"account",origin,"session-1",api,{ByteArrayInputStream(ByteArray(12){1})}).run { progress+=it.checked }
            assertEquals(125,result.checked);assertEquals(125,result.matched);assertEquals(125,env.repository.backupMatchResults("account").size)
            assertTrue("Checks should overlap but stay within the limit, saw ${api.maxConcurrent}",api.maxConcurrent in 2..BackupMatchEngine.REMOTE_CHECKS_IN_FLIGHT)
            assertEquals(progress.sorted(),progress)
            assertEquals(5L,result.metrics["hashCheckCalls"])
        }
    }

    @Test fun knownReceiptChecksAreBatchedInsteadOfPerFile():Unit=runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,origin,"fixture-only");val sources=(1..25).map { media(it.toString(),12) };val lib=DeviceLibrary(env.repository,FakeMediaCatalog(sources.toMutableList()),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            val remote=copy("11111111-1111-4111-8111-111111111111",12);val api=Api(listOf(remote),mutableMapOf(remote.id to ByteArray(12){1})).apply{bulk=true}
            for(item in sources)env.repository.recordVerifiedCopy(item.signature(),remote.id,destination,"session-1")
            val result=BackupMatchEngine(env.repository,lib,env.clock,"account",origin,"session-1",api,{error("Receipts must not rehash sources")}).run()
            assertEquals(25,result.matched);assertEquals(1,api.checks);assertEquals(0,api.heads);assertEquals(0,api.fingerprints)
        }
    }

    @Test fun interruptionPersistsResultsAndReopenResumesWithoutRecheckingCompletedSources():Unit=runBlocking {
        val name="backup-match-${java.util.UUID.randomUUID()}.db";val credentials=InMemoryDeviceCredentialStore();val clock=FakeSyncClock(1_789_718_000_000L)
        val items=(1..30).map { media(it.toString(),12) };val catalog=FakeMediaCatalog(items.toMutableList());val bytes=ByteArray(12){1}
        val api=Api(listOf(copy("one",12)),mutableMapOf("one" to bytes));val reads=java.util.concurrent.atomic.AtomicInteger()
        SyncEnvironment.onFile(testContext(),name,clock,credentials).use { env ->
            enroll(env,origin,"secret");val lib=DeviceLibrary(env.repository,catalog,FakeMediaPermissionReader(MediaAccess.FULL),clock)
            try{BackupMatchEngine(env.repository,lib,clock,"account",origin,"session-1",api,{if(reads.incrementAndGet()==26)throw CancellationException();ByteArrayInputStream(bytes)}).run();fail("Expected interruption")}catch(_:CancellationException){}
            // Hashes are saved as soon as a batch is hashed; results land when the batch's server check finishes, so up to two batches may still be unsaved.
            assertEquals(25,env.repository.matchingFingerprints("account").size);assertTrue(env.repository.backupMatchResults("account").size<=25)
        }
        SyncEnvironment.onFile(testContext(),name,clock,credentials).use { env ->
            val lib=DeviceLibrary(env.repository,catalog,FakeMediaPermissionReader(MediaAccess.FULL),clock);reads.set(0);api.reset()
            val result=BackupMatchEngine(env.repository,lib,clock,"account",origin,"session-1",api,{reads.incrementAndGet();ByteArrayInputStream(bytes)}).run()
            assertEquals(30,result.checked);assertEquals(30,result.matched);assertTrue(result.reused<=25);assertEquals(5,reads.get())
        }
        testContext().deleteDatabase(name)
    }
    @Test fun accountOrSessionChangeCannotCommitResults():Unit=runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,origin,"secret");val a=media("1",12);val lib=DeviceLibrary(env.repository,FakeMediaCatalog(mutableListOf(a)),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            val api=Api(listOf(copy("one",12)),mutableMapOf("one" to ByteArray(12)))
            api.owner="other-account"
            fun engine()=BackupMatchEngine(env.repository,lib,env.clock,"account",origin,"session-1",api,{ByteArrayInputStream(ByteArray(12))})
            try{engine().run();fail("Wrong account must fail")}catch(_:IllegalArgumentException){}
            assertTrue(env.repository.backupMatchResults("account").isEmpty())
            api.owner="account";api.beforeFingerprint={env.repository.enroll(DeviceCredential("new-session",origin,"new-secret",listOf("device.sync.read"),1,null))}
            try{engine().run();fail("Session change must fail")}catch(_:IllegalArgumentException){}
            assertTrue(env.repository.backupMatchResults("account").isEmpty());assertTrue(env.repository.localUploadHistory().isEmpty())
        }
    }

    @Test fun hashingRunsInBoundedLanesAndKeepsResultsInOrder():Unit=runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,origin,"fixture-only");val sources=(1..30).map { media(it.toString(),12) }
            val lib=DeviceLibrary(env.repository,FakeMediaCatalog(sources.toMutableList()),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            val remote=copy("11111111-1111-4111-8111-111111111111",12)
            val api=Api(listOf(remote),mutableMapOf(remote.id to ByteArray(12){1})).apply { bulk=true;catalogVersion=true }
            val open=java.util.concurrent.atomic.AtomicInteger();val peak=java.util.concurrent.atomic.AtomicInteger()
            // Even-numbered files differ, so ordering mistakes would attach the wrong verdicts.
            val result=BackupMatchEngine(env.repository,lib,env.clock,"account",origin,"session-1",api,{ uri ->
                peak.accumulateAndGet(open.incrementAndGet(),::maxOf);Thread.sleep(20);open.decrementAndGet()
                ByteArrayInputStream(ByteArray(12){ if(uri.substringAfterLast('/').toInt()%2==0)2 else 1 })
            }).run()
            assertEquals(30,result.checked);assertEquals(15,result.matched)
            assertTrue("Reads should overlap within the lane limit, saw ${peak.get()}",peak.get() in 2..BackupMatchEngine.HASH_LANES)
            val matched=env.repository.backupMatchResults("account").filter { it.entryId!=null }.map { it.mediaKey }.toSet()
            assertEquals(sources.filter { it.mediaId.toInt()%2==1 }.map { it.mediaKey() }.toSet(),matched)
        }
    }

    @Test fun firstChunkProbeSkipsFullReadsOnlyForProvenMisses():Unit=runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val size=(BackupMatchEngine.CHUNK+1).toInt();enroll(env,origin,"fixture-only")
            val same=media("1",size);val differentStart=media("2",size);val differentEnd=media("3",size);val small=media("4",12)
            val lib=DeviceLibrary(env.repository,FakeMediaCatalog(mutableListOf(same,differentStart,differentEnd,small)),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            val original=ByteArray(size){1};val remote=copy("11111111-1111-4111-8111-111111111111",size);val smallRemote=copy("22222222-2222-4222-8222-222222222222",12,'b')
            val api=Api(listOf(remote,smallRemote),mutableMapOf(remote.id to original,smallRemote.id to ByteArray(12){5})).apply { bulk=true;catalogVersion=true;prefix=true }
            val local=mapOf(same.uri to original,differentStart.uri to ByteArray(size){1}.also { it[0]=9 },differentEnd.uri to ByteArray(size){1}.also { it[size-1]=9 },small.uri to ByteArray(12){6})
            val bytesRead=java.util.concurrent.ConcurrentHashMap<String,Long>()
            val result=BackupMatchEngine(env.repository,lib,env.clock,"account",origin,"session-1",api,{ uri -> object:java.io.FilterInputStream(ByteArrayInputStream(local.getValue(uri))){
                override fun read(b:ByteArray,off:Int,len:Int):Int=super.read(b,off,len).also { if(it>0)bytesRead.merge(uri,it.toLong(),Long::plus) }
            } }).run()
            assertEquals(1,result.matched);assertEquals(4,result.checked)
            // Only large files are probed; a probe never stands in for a match.
            assertEquals(3,api.probed);assertEquals(1L,result.metrics["prefixRuledOut"])
            assertEquals(BackupMatchEngine.CHUNK,bytesRead[differentStart.uri])
            assertEquals(BackupMatchEngine.CHUNK+size,bytesRead[differentEnd.uri]);assertEquals(BackupMatchEngine.CHUNK+size,bytesRead[same.uri])
            assertEquals(setOf(same.mediaKey(),differentEnd.mediaKey(),small.mediaKey()),env.repository.matchingFingerprints("account").map { it.mediaKey }.toSet())
            val verdicts=env.repository.backupMatchResults("account").associate { it.mediaKey to it.entryId }
            assertEquals(remote.id,verdicts[same.mediaKey()]);assertNull(verdicts[differentStart.mediaKey()]);assertNull(verdicts[differentEnd.mediaKey()])
        }
        // Servers without probes keep the plain full read.
        SyncEnvironment.inMemory(testContext()).use { env ->
            val size=(BackupMatchEngine.CHUNK+1).toInt();enroll(env,origin,"fixture-only");val source=media("1",size)
            val lib=DeviceLibrary(env.repository,FakeMediaCatalog(mutableListOf(source)),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            val remote=copy("11111111-1111-4111-8111-111111111111",size);val api=Api(listOf(remote),mutableMapOf(remote.id to ByteArray(size){1})).apply { bulk=true }
            val result=BackupMatchEngine(env.repository,lib,env.clock,"account",origin,"session-1",api,{ByteArrayInputStream(ByteArray(size){1}.also { it[0]=9 })}).run()
            assertEquals(0,result.matched);assertEquals(0,api.probed);assertNull(result.metrics["prefixRuledOut"])
        }
    }
}
