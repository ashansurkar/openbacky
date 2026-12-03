package app.openbacky.sync.state

data class JobClaim(
    val job: UploadJob,
    val workerId: String,
    val claimedAt: Long,
)
