import {test,expect} from 'bun:test';
import {Database} from 'bun:sqlite';
import {isDocumentFile,documentFilesSQL} from '../src/lib/document-files';

test('Documents includes text, PDF and office formats while keeping media and archives elsewhere',()=>{
  for(const [name,mime] of [['no-extension','application/pdf'],['notes.txt','text/plain; charset=utf-8'],['budget.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],['slides.pptm','application/vnd.ms-powerpoint.presentation.macroEnabled.12'],['letter.odt','application/vnd.oasis.opendocument.text'],['report.DOCX','application/octet-stream'],['notes.md',null]])expect(isDocumentFile({kind:'file',name,mime})).toBe(true);
  for(const [name,mime] of [['photo.pdf','image/jpeg'],['video.docx','video/mp4'],['audio.txt','audio/mpeg'],['backup.txt','application/zip'],['backup.zip','application/octet-stream'],['unknown',null]])expect(isDocumentFile({kind:'file',name,mime})).toBe(false);
  expect(isDocumentFile({kind:'folder',name:'Documents.pdf',mime:null})).toBe(false);
});

test('SQLite and D1 document classification matches offline display including missing MIME and parameters',()=>{
  const db=new Database(':memory:');db.exec('CREATE TABLE entries(id INTEGER,kind TEXT,name TEXT,mime TEXT)');
  const items=[['file','Report.PDF','application/octet-stream'],['file','budget','APPLICATION/VND.MS-EXCEL'],['file','readme',' text/plain ; charset=utf-8 '],['file','letter.docx',null],['file','notes.txt','image/png'],['file','video.doc','video/mp4'],['file','audio.pdf','audio/wav'],['file','archive.docx','application/zip'],['file','unknown',null],['folder','letter.pdf','application/pdf']];
  items.forEach(([kind,name,mime],id)=>db.query('INSERT INTO entries VALUES(?,?,?,?)').run(id,kind,name,mime));
  expect(db.query('SELECT id FROM entries WHERE '+documentFilesSQL+' ORDER BY id').all()).toEqual([{id:0},{id:1},{id:2},{id:3}]);
  expect(items.map(([kind,name,mime],id)=>isDocumentFile({kind:kind!,name:name!,mime})?id:-1).filter(id=>id>=0)).toEqual([0,1,2,3]);db.close();
});
