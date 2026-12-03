import {expect,test} from 'bun:test';
import {librarySlots,type PendingUpload} from '../src/lib/library-pending';
import type {Entry} from '../src/lib/api';
const upload:PendingUpload={id:'p',name:'B.png',mime:'image/png',parent:'dcim',size:3,connector_id:null,created:2};
const existing:Entry[]=['A','C'].map((name,i)=>({...upload,id:name,name:name+'.png',created:i+1,kind:'file',modified:i+1}));
const scope={mode:'media',parent:null,location:'root',feed:true,name:'',from:'',to:'',sort:'name' as const,direction:'asc' as const,more:false};
test('place only relevant pending uploads in their sorted, loaded Library position',()=>{
 const slots=(options={},p=upload)=>librarySlots(existing,[p],{...scope,...options}).map(x=>x.id);
 expect(slots()).toEqual(['A','p','C']);
 for(const options of [{mode:'files',feed:false},{mode:'documents'},{location:'other'},{name:'unrelated'}])expect(slots(options)).toEqual(['A','C']);
 expect(slots({mode:'files',parent:'dcim',feed:false})).toEqual(['A','p','C']);
 expect(slots({more:true},{...upload,name:'Z.png'})).toEqual(['A','C']);
 expect(slots({},{...upload,id:'A'})).toEqual(['A','C']);
});
