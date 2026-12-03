import {afterEach,describe,expect,test} from 'bun:test';
import {backupTypesLabel,readInstantBackup,saveInstantBackup,type InstantBackupSettings} from '../src/lib/instant-backup';

const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
afterEach(()=>{if(original)Object.defineProperty(globalThis,'localStorage',original);else Reflect.deleteProperty(globalThis,'localStorage');});
function storage(){const values=new Map<string,string>();Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value)}});return values;}
const profile:InstantBackupSettings={destination:{connectorId:null,parentId:null},mediaTypes:['image','document'],sourceFolders:null,preserveFolders:true,createAlbums:false};
describe('Instant Backup preferences',()=>{
  test('preferences belong to one enrolled device session',()=>{
    storage();saveInstantBackup('first',profile);expect(readInstantBackup('first')).toEqual(profile);expect(readInstantBackup('second')).toBeNull();expect(readInstantBackup(null)).toBeNull();
    expect(backupTypesLabel(profile.mediaTypes)).toBe('Photos, Documents');
  });
  test('corrupt and unsupported stored settings return to setup',()=>{
    const values=storage(),key='openbacky.instant-backup.first';
    for(const value of ['{',JSON.stringify({...profile,mediaTypes:[]}),JSON.stringify({...profile,mediaTypes:['audio']}),JSON.stringify({...profile,sourceFolders:[]}),JSON.stringify({...profile,destination:{connectorId:5,parentId:null}})]){values.set(key,value);expect(readInstantBackup('first')).toBeNull();}
  });
});
