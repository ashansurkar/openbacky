package app.openbacky.sync.upload

import android.net.Uri
import app.openbacky.sync.auth.DeviceCredential
import app.openbacky.sync.state.MediaObservedState
import app.openbacky.sync.state.MediaRecord
import app.openbacky.sync.state.NewUploadJob
import app.openbacky.sync.state.SourceSignature
import app.openbacky.sync.state.SyncDestination
import app.openbacky.sync.state.SyncEnvironment
import app.openbacky.sync.state.SyncProfile
import app.openbacky.sync.state.UploadJob
import app.openbacky.sync.state.UploadJobState
import app.openbacky.sync.testContext

const val TEST_JOB_ID: String = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const val TEST_PARENT: String = "33333333-3333-4333-8333-333333333333"
const val TEST_MEDIA_ID: String = "10001"

fun installFakeMediaProvider() {
    val provider = FakeMediaContentProvider()
    provider.attachInfo(
        testContext(),
        android.content.pm.ProviderInfo().apply { authority = FakeMediaContentProvider.AUTHORITY },
    )
    org.robolectric.shadows.ShadowContentResolver.registerProviderInternal(
        FakeMediaContentProvider.AUTHORITY,
        provider,
    )
}

fun seedBytes(id: String = TEST_MEDIA_ID, size: Int = 2_500, fill: Byte = 7): Pair<Uri, ByteArray> {
    val bytes = ByteArray(size) { fill }
    val uri: Uri = FakeMediaContentProvider.put(testContext().cacheDir, id, bytes)
    return uri to bytes
}

suspend fun enroll(env: SyncEnvironment, origin: String, secret: String) {
    env.repository.upsertProfile(
        SyncProfile("profile-1", origin, "session-1", true, env.clock.nowMillis(), env.clock.nowMillis()),
    )
    env.repository.saveCredential(
        DeviceCredential("session-1", origin, secret, listOf("device.upload"), env.clock.nowMillis(), "Pixel"),
    )
}

suspend fun enqueueMediaJob(
    env: SyncEnvironment,
    uri: Uri,
    size: Long,
    id: String = TEST_JOB_ID,
    mediaId: String = TEST_MEDIA_ID,
    generation: Long? = 7,
    mime: String? = "image/jpeg",
    organization: String? = null,
): UploadJob {
    env.repository.upsertMediaRecord(
        MediaRecord(
            volume = "external",
            mediaId = mediaId,
            uri = uri.toString(),
            generation = generation,
            dateModified = 1_789_718_000_000L,
            size = size,
            mime = mime,
            bucket = "Camera",
            observedState = MediaObservedState.ACCESSIBLE,
            updatedAt = env.clock.nowMillis(),
        ),
    )
    return env.repository.enqueue(
        NewUploadJob(
            id = id,
            source = SourceSignature("external", mediaId, generation, size, 1_789_718_000_000L, mime),
            destination = SyncDestination(null, TEST_PARENT),
            initialState = UploadJobState.QUEUED,
            organization = organization,
        ),
    )
}

class RecordingTracer : UploadTracer {
    val events: MutableList<Pair<String, Map<String, Any?>>> = mutableListOf()
    override fun event(name: String, detail: Map<String, Any?>) {
        events += name to detail
    }

    fun rendered(): String = events.joinToString { "${it.first}:${it.second}" }
}

class BoundaryKill(private val at: TransferBoundary) : TransferHook {
    var hits: Int = 0
    override fun onBoundary(boundary: TransferBoundary) {
        if (boundary == at) {
            hits += 1
            if (hits == 1) throw InterruptedTransferException(boundary)
        }
    }
}
