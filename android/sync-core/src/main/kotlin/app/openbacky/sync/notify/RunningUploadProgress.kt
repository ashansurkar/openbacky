package app.openbacky.sync.notify

import app.openbacky.sync.state.*

/** Rebuilt once after process death; otherwise subtract old rows and add changed rows only. */
internal class RunningUploadProgress(var revision:Long,var batchId:String?) {
    val jobs=linkedMapOf<String,UploadJobSummary>()
    private val overall=Totals()
    private val routes=linkedMapOf<UploadProgressRoute,Totals>()
    private val issues=mutableMapOf<Pair<UploadJobState,NativeErrorCode?>,Int>()
    val finished get()=jobs.isEmpty() || overall.count(UploadJobState.COMPLETE)==jobs.size
    fun remove(id:String) {
        val old=jobs.remove(id) ?: return
        apply(old,-1)
    }
    fun put(job:UploadJobSummary) {
        remove(job.id);jobs[job.id]=job;apply(job,1)
    }
    fun clear() { jobs.keys.toList().forEach(::remove) }
    private fun apply(job:UploadJobSummary,direction:Int) {
        overall.apply(job,direction)
        val route=UploadProgressRoute(if(isPickedMediaKey(job.mediaKey)) "picked" else "media",job.sourceFolder,job.destination)
        val totals=routes.getOrPut(route){Totals()};totals.apply(job,direction)
        if(totals.size==0)routes.remove(route)
        val key=job.state to job.errorCode
        val count=(issues[key] ?: 0)+direction
        if(count==0)issues.remove(key) else issues[key]=count
    }
    fun view()=UploadBatchProgress(batchId,overall.view(),routes.map { (key,value)->UploadProgressGroup(key,value.view()) })
    fun preview()=jobs.values.asSequence().take(5).map { BackupFileProgress(it.state,it.confirmedOffset,it.size,it.mime,it.errorCode) }.toList()
    fun blocked()=issues.keys.filter { it.first in setOf(UploadJobState.BLOCKED_AUTH,UploadJobState.BLOCKED_PERMISSION,UploadJobState.NEEDS_DESTINATION) }
        .map { BackupFileProgress(it.first,0,0,null,it.second) }
    fun retries()=overall.count(UploadJobState.FAILED_RETRYABLE)

    private class Totals {
        private val counts=IntArray(UploadJobState.entries.size)
        var size=0;private var bytes=0L;private var confirmed=0L
        fun apply(job:UploadJobSummary,sign:Int) {
            counts[job.state.ordinal]+=sign;size+=sign;bytes+=sign*job.size
            confirmed+=sign*(if(job.state==UploadJobState.COMPLETE)job.size else job.confirmedOffset.coerceIn(0,job.size))
        }
        fun count(vararg states:UploadJobState)=states.sumOf { counts[it.ordinal] }
        fun view()=UploadProgressTotals(SyncCounts(
            count(UploadJobState.DISCOVERED,UploadJobState.QUEUED),
            count(UploadJobState.CREATING_SESSION,UploadJobState.UPLOADING_PARTS,UploadJobState.COMPLETING),
            count(UploadJobState.COMPLETE),count(UploadJobState.WAITING_CONSTRAINTS),
            count(UploadJobState.BLOCKED_AUTH,UploadJobState.BLOCKED_PERMISSION,UploadJobState.NEEDS_DESTINATION),
            count(UploadJobState.FAILED_RETRYABLE,UploadJobState.FAILED_PERMANENT)),size,confirmed,bytes)
    }
}
