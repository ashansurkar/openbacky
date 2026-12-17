import {test,expect} from 'bun:test';
import {groupLinks,readSharedLinksViewState,writeSharedLinksViewState,sharedLinksQuery} from '../src/lib/shared-links-view-state';
test('Shared links controls round-trip across reload with independent household scope',()=>{
 const input=new URLSearchParams('sort=name&direction=asc&filterName=Family&all=1&favourite=1&tag=11111111-1111-1111-1111-111111111111&from=2026-10-01&to=2026-10-09');
 const state=readSharedLinksViewState(input),route=writeSharedLinksViewState(new URLSearchParams(),state);expect(readSharedLinksViewState(route)).toEqual(state);expect(state.grouping).toBe('none');expect(sharedLinksQuery(state,true)).toContain('all=1');expect(sharedLinksQuery(state,false)).not.toContain('all=1');
});
test('Shared links route defaults and invalid filters are normalized',()=>{
 expect(readSharedLinksViewState(new URLSearchParams())).toMatchObject({sort:'updated',grouping:'none',all:false});
 expect(readSharedLinksViewState(new URLSearchParams('sort=type&from=2026-02-30&tag=invalid&group=bad'))).toMatchObject({sort:'updated',from:'',tag:'',grouping:'none'});
 const grouped=readSharedLinksViewState(new URLSearchParams('group=month'));expect(writeSharedLinksViewState(new URLSearchParams(),grouped).get('group')).toBe('month');
});

test('Link dates use update, creation and unknown groups without inventing dates',()=>{
 const state=readSharedLinksViewState(new URLSearchParams('group=year'));
 const links=[{created:Date.UTC(2023,2),updated:Date.UTC(2026,2)},{created:Date.UTC(2025,6)},{created:null}];
 expect(groupLinks(links,state).map(group=>group.label)).toEqual(['2026','2025','Date unavailable']);
 for(const sort of ['created','uploaded']){
  const created=readSharedLinksViewState(new URLSearchParams('sort='+sort+'&group=year'));
  expect(writeSharedLinksViewState(new URLSearchParams(),created).get('sort')).toBe('created');
  expect(groupLinks(links,created).map(group=>group.label)).toEqual(['2025','2023','Date unavailable']);
 }
});
