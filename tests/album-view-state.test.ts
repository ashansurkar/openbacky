import {expect,test} from 'bun:test';
import {readAlbumViewState,writeAlbumViewState} from '../src/lib/album-view-state';
test('album URL state preserves list settings alongside independent detail settings',()=>{
 const list={...readAlbumViewState(new URLSearchParams()),sort:'name' as const,direction:'asc' as const,name:'Holiday & family',archived:true},detail={...readAlbumViewState(new URLSearchParams(),true),favourite:true,fileType:'video' as const,grouping:'month' as const};
 const params=new URLSearchParams();writeAlbumViewState(params,list,false,'list.');writeAlbumViewState(params,detail,true);expect(readAlbumViewState(params,false,'list.')).toEqual(list);expect(readAlbumViewState(params,true)).toEqual(detail);
 expect(params.get('kind')).toBe('video');
 const media=readAlbumViewState(new URLSearchParams('sort=size&fileType=jpeg'),true);
 expect(readAlbumViewState(writeAlbumViewState(new URLSearchParams(),media,true),true)).toMatchObject({sort:'size',fileType:'jpeg',grouping:'none'});
 expect(writeAlbumViewState(new URLSearchParams(),readAlbumViewState(new URLSearchParams())).toString()).toBe('');expect(readAlbumViewState(new URLSearchParams('group=day')).grouping).toBe('day');
 expect(readAlbumViewState(new URLSearchParams('group=bad&kind=pdf&filterName='+ 'x'.repeat(250)))).toMatchObject({grouping:'month',fileType:'',name:'x'.repeat(200)});
});
