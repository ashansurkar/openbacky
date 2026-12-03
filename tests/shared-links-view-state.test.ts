import {test,expect} from 'bun:test';
import {readSharedLinksViewState,writeSharedLinksViewState,sharedLinksQuery} from '../src/lib/shared-links-view-state';
test('Shared links controls round-trip across reload with independent household scope',()=>{
 const input=new URLSearchParams('sort=name&direction=asc&filterName=Family&all=1&favourite=1&tag=11111111-1111-1111-1111-111111111111&from=2026-10-01&to=2026-10-09');
 const state=readSharedLinksViewState(input),route=writeSharedLinksViewState(new URLSearchParams(),state);expect(readSharedLinksViewState(route)).toEqual(state);expect(state.grouping).toBe('none');expect(sharedLinksQuery(state,true)).toContain('all=1');expect(sharedLinksQuery(state,false)).not.toContain('all=1');
});
test('Shared links route defaults and invalid filters are normalized',()=>{
 expect(readSharedLinksViewState(new URLSearchParams())).toMatchObject({sort:'uploaded',grouping:'none',all:false});
 expect(readSharedLinksViewState(new URLSearchParams('sort=type&from=2026-02-30&tag=invalid&group=bad'))).toMatchObject({sort:'uploaded',from:'',tag:'',grouping:'none'});
 const grouped=readSharedLinksViewState(new URLSearchParams('group=month'));expect(writeSharedLinksViewState(new URLSearchParams(),grouped).get('group')).toBe('month');
});
