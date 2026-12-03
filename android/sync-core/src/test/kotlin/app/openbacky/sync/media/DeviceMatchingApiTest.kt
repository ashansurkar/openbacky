package app.openbacky.sync.media

import app.openbacky.sync.network.ApiException
import app.openbacky.sync.network.DeviceApiClient
import app.openbacky.sync.state.SyncDestination
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class DeviceMatchingApiTest {
    private val id="11111111-1111-4111-8111-111111111111"
    private val copy=BackupCopy(id,12,SyncDestination(null,null),"a".repeat(64))
    private fun entry()=JSONObject().put("id",id).put("size",12).put("connectorId",JSONObject.NULL).put("parentId",JSONObject.NULL).put("revision","a".repeat(64))
    @Test fun manifestIdentityMatchesTheSharedContractFixture() {
        val fixture=javaClass.classLoader!!.getResourceAsStream("plugin-responses.json")!!.bufferedReader().use { JSONObject(it.readText()) }.getJSONObject("matchingOptimization")
        val digests=fixture.getJSONArray("digests")
        assertEquals(fixture.getString("fingerprint"),fingerprintKey(fixture.getLong("size"),(0 until digests.length()).map { digests.getString(it) }))
    }
    @Test fun catalogStatusAndFingerprintsUseOnlyRestrictedDeviceRoutes():Unit=runBlocking {
        MockWebServer().use { server ->
            server.start();val api=DeviceMatchingApi(DeviceApiClient(server.url("/").toString(),"fixture-only",true))
            server.enqueue(MockResponse().setBody(JSONObject().put("accountId","account").put("entries",org.json.JSONArray().put(entry())).put("nextCursor",JSONObject.NULL).toString()))
            assertEquals(BackupCopyPage("account",listOf(copy),null),api.catalog(null))
            server.enqueue(MockResponse().setBody(JSONObject().put("entry",entry()).toString()));assertEquals(copy,api.available(copy))
            server.enqueue(MockResponse().setBody(JSONObject().put("entry",entry()).put("algorithm","sha256-8m-v1").put("size",12).put("chunkSize",8388608).put("digests",org.json.JSONArray().put("b".repeat(64))).toString()))
            assertEquals(BackupCopyFingerprint(copy,listOf("b".repeat(64))),api.fingerprint(copy))
            for(path in listOf("/api/device-sync/matches","/api/device-sync/matches/$id/status","/api/device-sync/matches/$id/fingerprint")){
                val request=server.takeRequest();assertEquals("GET",request.method);assertEquals(path,request.path);assertEquals("Bearer fixture-only",request.getHeader("Authorization"));assertNull(request.getHeader("Cookie"))
            }
            server.enqueue(MockResponse().setResponseCode(404).setBody("{}"));assertNull(api.available(copy))
            server.enqueue(MockResponse().setResponseCode(403).setBody("{}"))
            try{api.fingerprint(copy);fail("Revoked access must fail closed")}catch(error:ApiException){assertEquals(403,error.status)}
        }
    }
    @Test fun catalogPaginationSendsCursorAsQueryInsteadOfPath():Unit=runBlocking {
        MockWebServer().use { server ->
            server.start();val api=DeviceMatchingApi(DeviceApiClient(server.url("/").toString(),"fixture-only",true))
            server.enqueue(MockResponse().setBody(JSONObject().put("accountId","account").put("entries",org.json.JSONArray().put(entry())).put("nextCursor",id).toString()))
            server.enqueue(MockResponse().setBody(JSONObject().put("accountId","account").put("entries",org.json.JSONArray()).put("nextCursor",JSONObject.NULL).toString()))
            val first=api.catalog(null);assertEquals(id,first.nextCursor)
            assertNull(api.catalog(first.nextCursor).nextCursor)
            assertEquals("/api/device-sync/matches",server.takeRequest().path)
            val second=server.takeRequest();assertEquals("/api/device-sync/matches",second.requestUrl!!.encodedPath)
            assertEquals(id,second.requestUrl!!.queryParameter("cursor"))
        }
    }
    @Test fun bulkChecksUseOpaqueBatchSlotsAndFailClosedForAnotherAccount():Unit=runBlocking {
        MockWebServer().use { server ->
            server.start();val api=DeviceMatchingApi(DeviceApiClient(server.url("/").toString(),"fixture-only",true))
            server.enqueue(MockResponse().setBody(JSONObject().put("accountId","account").put("entries",org.json.JSONArray().put(entry())).put("nextCursor",JSONObject.NULL).put("bulk",true).put("revision","c".repeat(64)).toString()))
            api.catalog(null)
            server.enqueue(MockResponse().setBody(JSONObject().put("accountId","account").put("results",org.json.JSONArray().put(JSONObject().put("id","0").put("entry",entry()))).toString()))
            assertEquals(copy,api.check(listOf(BackupMatchCheck("private-local-id",12,copy=copy)))!!.getValue("private-local-id"))
            server.takeRequest();val request=server.takeRequest();assertEquals("/api/device-sync/matches/check",request.path);assertEquals("POST",request.method)
            val payload=request.body.readUtf8();assertFalse(payload.contains("private-local-id"));assertEquals("0",JSONObject(payload).getJSONArray("items").getJSONObject(0).getString("id"))
            server.enqueue(MockResponse().setBody(JSONObject().put("accountId","other-account").put("results",org.json.JSONArray().put(JSONObject().put("id","0").put("entry",entry()))).toString()))
            try{api.check(listOf(BackupMatchCheck("local",12,copy=copy)));fail("Another account must fail")}catch(_:IllegalArgumentException){}
            server.enqueue(MockResponse().setResponseCode(404).setBody("{}"));assertNull(api.check(listOf(BackupMatchCheck("local",12,copy=copy))))
        }
    }
    @Test fun unversionedBulkCatalogSkipsSnapshotProbeOnLaterPages():Unit=runBlocking {
        MockWebServer().use { server ->
            server.start();val api=DeviceMatchingApi(DeviceApiClient(server.url("/").toString(),"fixture-only",true))
            fun page(cursor:String?)=JSONObject().put("accountId","account").put("entries",org.json.JSONArray()).put("nextCursor",cursor?:JSONObject.NULL).put("revision",JSONObject.NULL).put("bulk",true).toString()
            server.enqueue(MockResponse().setBody(page(id)));server.enqueue(MockResponse().setBody(page(null)))
            val first=api.catalog(null);api.catalog(first.nextCursor)
            assertEquals("/api/device-sync/matches",server.takeRequest().path)
            val next=server.takeRequest().requestUrl!!
            assertEquals(id,next.queryParameter("cursor"));assertEquals("1",next.queryParameter("paged"))
        }
    }
    @Test fun malformedFingerprintsCannotBecomeMatchingEvidence():Unit=runBlocking {
        MockWebServer().use { server ->
            server.start();val api=DeviceMatchingApi(DeviceApiClient(server.url("/").toString(),"fixture-only",true))
            server.enqueue(MockResponse().setBody(JSONObject().put("entry",entry()).put("algorithm","sha256-8m-v1").put("size",12).put("chunkSize",8388608).put("digests",org.json.JSONArray()).toString()))
            try{api.fingerprint(copy);fail("A nonempty file needs a digest")}catch(_:IllegalArgumentException){}
        }
    }
    @Test fun firstChunkProbesNeedTheCatalogFlagAndOnlyReturnProvenMisses():Unit=runBlocking {
        MockWebServer().use { server ->
            server.start();val api=DeviceMatchingApi(DeviceApiClient(server.url("/").toString(),"fixture-only",true))
            fun catalog(prefix:Boolean)=MockResponse().setBody(JSONObject().put("accountId","account").put("entries",org.json.JSONArray()).put("nextCursor",JSONObject.NULL).put("bulk",true).put("revision","c".repeat(64)).apply { if(prefix)put("prefix",true) }.toString())
            val big=8L*1024*1024+1;val probes=listOf(BackupMatchCheck("private-a",big,firstDigest="1".repeat(64)),BackupMatchCheck("private-b",big,firstDigest="2".repeat(64)))
            server.enqueue(catalog(false));api.catalog(null);server.takeRequest()
            assertFalse(api.prefixChecks);assertEquals(emptySet<String>(),api.ruledOut(probes));assertEquals(1,server.requestCount)
            server.enqueue(catalog(true));api.catalog(null);server.takeRequest();assertTrue(api.prefixChecks)
            server.enqueue(MockResponse().setBody(JSONObject().put("accountId","account").put("results",org.json.JSONArray()
                .put(JSONObject().put("id","1").put("entry",JSONObject.NULL).put("prefix","possible")).put(JSONObject().put("id","0").put("entry",JSONObject.NULL).put("prefix","none"))).toString()))
            assertEquals(setOf("private-a"),api.ruledOut(probes))
            val payload=server.takeRequest().body.readUtf8();assertFalse(payload.contains("private-"))
            val item=JSONObject(payload).getJSONArray("items").getJSONObject(0);assertTrue(item.getBoolean("prefix"));assertEquals(big,item.getLong("size"));assertFalse(item.has("fingerprint"))
            // A probe response can never carry a copy.
            server.enqueue(MockResponse().setBody(JSONObject().put("accountId","account").put("results",org.json.JSONArray().put(JSONObject().put("id","0").put("entry",entry()).put("prefix","none"))).toString()))
            try{api.ruledOut(probes.take(1));fail("A probe must not return a copy")}catch(_:IllegalArgumentException){}
            // An older server rejecting probes turns them off instead of failing the scan.
            server.enqueue(MockResponse().setResponseCode(400).setBody("{}"));assertEquals(emptySet<String>(),api.ruledOut(probes));assertFalse(api.prefixChecks)
        }
    }
}
