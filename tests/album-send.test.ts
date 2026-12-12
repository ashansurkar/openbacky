import {test,expect,describe} from 'bun:test';
import {albumPeople,arrivedSince,personUnavailable,roleLabel,ALBUM_SEND_PREVIEW} from '../src/lib/album-send';

describe('sharing an album from the share flow',()=>{
  test('people with access are household grants and active account shares, named for people',()=>{
    const people=albumPeople({grants:[{user_id:'asha',permission:'CONTRIBUTE',display_name:'Asha'},{user_id:'mo',permission:'VIEW',username:'mo'}],recipients:[{recipient:'ravi',permission:'VIEW',status:'active',email:'ravi@example.test'},{recipient:'old',permission:'VIEW',status:'expired',display_name:'Old'}]});
    expect(people).toEqual([{id:'asha',name:'Asha',role:'CONTRIBUTE',household:true},{id:'mo',name:'@mo',role:'VIEW',household:true},{id:'ravi',name:'ravi@example.test',role:'VIEW',household:false},{id:'old',name:'Old',role:'VIEW',household:false,expired:true}]);
    expect(['VIEW','CONTRIBUTE','MANAGE'].map(role=>roleLabel(role))).toEqual(['Can view','Can add photos','Can manage']);expect(roleLabel('VIEW',true)).toBe('Access expired');
  });
  test('nobody is added twice, the owner is not added, guests are not accounts, and managers stay in the household',()=>{
    const people=[{id:'asha',name:'Asha',role:'CONTRIBUTE',household:true}];
    const person=(id:string,household:boolean,kind:'account'|'guest'='account')=>({key:kind+':'+id,id,kind,hasAccount:kind==='account',household});
    expect(personUnavailable(person('asha',true),people,{outside:true,ownerId:'me'})).toBe('Already has access.');
    // An expired account share would refuse a second share; renewing happens in the album's Share sheet.
    expect(personUnavailable(person('old',false),[...people,{id:'old',name:'Old',role:'VIEW',household:false,expired:true}],{outside:true,ownerId:'me'})).toContain('Access expired');
    expect(personUnavailable(person('me',true),people,{outside:true,ownerId:'me'})).toBe('Owns this album.');
    expect(personUnavailable(person('x@example.test',false,'guest'),people,{outside:true,ownerId:'me'})).toContain('No openBacky account');
    expect(personUnavailable(person('zara',false),people,{outside:false,ownerId:'owner'})).toBe('Only the album owner can add people outside your household.');
    expect(personUnavailable(person('zara',false),people,{outside:true,ownerId:'me'})).toBe('');
    expect(personUnavailable(person('mira',true),people,{outside:false,ownerId:'owner'})).toBe('');
  });
  test('arrivals count the album’s growth since the upload began, within what was queued',()=>{
    expect(arrivedSince(12,12,3)).toBe(0);expect(arrivedSince(12,14,3)).toBe(2);expect(arrivedSince(12,20,3)).toBe(3);expect(arrivedSince(12,10,3)).toBe(0);
  });
  test('the chat preview names the album and shows its cover by default in this flow',()=>{expect(ALBUM_SEND_PREVIEW).toBe(true);});
});
