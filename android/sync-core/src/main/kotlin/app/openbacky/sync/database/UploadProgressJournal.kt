package app.openbacky.sync.database

/** Bounded row-change journal; triggers participate in the job transaction, including rollback. */
object UploadProgressJournal {
    const val WINDOW = 4096L
    fun install(exec: (String) -> Unit) {
        exec("INSERT OR IGNORE INTO upload_progress_clock(id,revision) VALUES(1,0)")
        for ((name,event,row) in listOf(
            Triple("insert","INSERT","NEW"),
            Triple("update","UPDATE OF state,confirmedOffset,size,mime,organization,destinationConnectorId,destinationParentId,destinationConfigured,destinationAlbumId,destinationAlbumShareId,errorCode,entryId,nextAttemptAt,attempts","NEW"),
            Triple("delete","DELETE","OLD"))) {
            exec("""CREATE TRIGGER IF NOT EXISTS upload_progress_$name AFTER $event ON upload_jobs BEGIN
                UPDATE upload_progress_clock SET revision=revision+1 WHERE id=1;
                DELETE FROM upload_progress_changes WHERE id=$row.id;
                INSERT INTO upload_progress_changes(id,revision) SELECT $row.id,revision FROM upload_progress_clock WHERE id=1;
                DELETE FROM upload_progress_changes WHERE revision < (SELECT revision-$WINDOW FROM upload_progress_clock WHERE id=1);
            END""")
        }
    }
}
