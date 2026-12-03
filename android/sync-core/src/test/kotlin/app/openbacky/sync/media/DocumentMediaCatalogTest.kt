package app.openbacky.sync.media

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Intent
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.provider.DocumentsContract
import app.openbacky.sync.state.MediaKind
import app.openbacky.sync.testContext
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.shadows.ShadowContentResolver

@RunWith(RobolectricTestRunner::class)
class DocumentMediaCatalogTest {
    private val tree = Uri.parse("content://app.openbacky.documents.fixture/tree/root")
    private val resolver get() = testContext().contentResolver
    @Before fun install() {
        val provider=Robolectric.buildContentProvider(DocumentFixtureProvider::class.java).create().get()
        ShadowContentResolver.registerProviderInternal(tree.authority!!,provider)
        DocumentFixtureProvider.denied=false
    }
    @Test fun withoutATreeGrantNoDocumentCanBeDiscovered() {
        assertTrue(DocumentMediaCatalog(resolver).query(MediaAccess.FULL,setOf(MediaKind.DOCUMENT)).isEmpty())
    }
    @Test fun explicitTreesWorkWithoutPhotoPermissionAndRetainNestedFolderIdentity() {
        resolver.takePersistableUriPermission(tree,Intent.FLAG_GRANT_READ_URI_PERMISSION)
        val catalog=DocumentMediaCatalog(resolver)
        val items=catalog.query(MediaAccess.NONE,setOf(MediaKind.DOCUMENT))
        assertEquals(listOf("note.txt","report.pdf"),items.mapNotNull { it.displayName }.sorted())
        assertEquals(setOf("Documents","Documents/Reports"),items.map { it.folderPath() }.toSet())
        assertTrue(items.all { it.kind==MediaKind.DOCUMENT && it.volume.startsWith("documents-") })
        assertTrue(items.all { DocumentsContract.isDocumentUri(testContext(),Uri.parse(it.uri)) || it.uri.contains("/document/") })
        assertEquals(items.map { it.signature() },catalog.query(MediaAccess.NONE,setOf(MediaKind.DOCUMENT)).map { it.signature() })
        assertTrue(catalog.query(MediaAccess.FULL,setOf(MediaKind.IMAGE,MediaKind.VIDEO)).isEmpty())
        resolver.releasePersistableUriPermission(tree,Intent.FLAG_GRANT_READ_URI_PERMISSION)
        assertTrue(catalog.query(MediaAccess.FULL,setOf(MediaKind.DOCUMENT)).isEmpty())
    }
    @Test fun revokedProviderAccessReturnsNoFiles() {
        resolver.takePersistableUriPermission(tree,Intent.FLAG_GRANT_READ_URI_PERMISSION)
        DocumentFixtureProvider.denied=true
        assertTrue(DocumentMediaCatalog(resolver).query(MediaAccess.FULL,setOf(MediaKind.DOCUMENT)).isEmpty())
    }
}

class DocumentFixtureProvider : ContentProvider() {
    override fun onCreate()=true
    override fun query(uri:Uri,projection:Array<out String>?,selection:String?,selectionArgs:Array<out String>?,sortOrder:String?):Cursor {
        if(denied)throw SecurityException("Revoked fixture grant")
        val columns=projection?:arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
        val cursor=MatrixCursor(columns)
        val rows=if(uri.lastPathSegment=="children") {
            if(DocumentsContract.getDocumentId(uri)=="root") listOf(
                listOf("note","note.txt","text/plain",20L,1000L),
                listOf("photo","photo.jpg","image/jpeg",30L,1000L),
                listOf("reports","Reports",DocumentsContract.Document.MIME_TYPE_DIR,0L,0L)
            ) else listOf(listOf("pdf","report.pdf","application/pdf",40L,2000L))
        } else listOf(listOf("root","Documents",DocumentsContract.Document.MIME_TYPE_DIR,0L,0L))
        val names=listOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID,DocumentsContract.Document.COLUMN_DISPLAY_NAME,DocumentsContract.Document.COLUMN_MIME_TYPE,DocumentsContract.Document.COLUMN_SIZE,DocumentsContract.Document.COLUMN_LAST_MODIFIED)
        rows.forEach { row->cursor.addRow(columns.map<String,Any?> { column->names.indexOf(column).takeIf { it>=0 }?.let { row[it] } }.toTypedArray()) }
        return cursor
    }
    override fun getType(uri:Uri)="application/pdf"
    override fun insert(uri:Uri,values:ContentValues?):Uri?=null
    override fun delete(uri:Uri,selection:String?,selectionArgs:Array<out String>?)=0
    override fun update(uri:Uri,values:ContentValues?,selection:String?,selectionArgs:Array<out String>?)=0
    companion object { var denied=false }
}
