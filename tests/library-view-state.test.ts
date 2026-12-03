import {describe,expect,test} from 'bun:test';
import {readLibraryMode,readLibraryViewState,writeLibraryViewState} from '../src/lib/library-view-state';

describe('Library URL state',()=>{
  test('round trips filters and view settings alongside folder and storage parameters',()=>{
    const params=new URLSearchParams('storage=managed&mode=files'),state={sort:'created' as const,direction:'asc' as const,grouping:'month' as const,favourite:true,tag:'12345678-1234-1234-1234-123456789abc',from:'2026-01-01',to:'2026-09-30',name:'Holiday & family',fileType:'pdf' as const,grid:false};
    writeLibraryViewState(params,state);expect(readLibraryViewState(params)).toEqual(state);expect(params.get('storage')).toBe('managed');expect(params.get('mode')).toBe('files');
  });
  test('Documents defaults to list, accepts an explicit grid and preserves legacy Files URLs',()=>{
    const params=new URLSearchParams('mode=documents&storage=managed'),state=readLibraryViewState(params);expect(readLibraryMode(params)).toBe('documents');expect(state.grid).toBe(false);expect(writeLibraryViewState(params,state).get('layout')).toBeNull();
    const grid={...state,grid:true};writeLibraryViewState(params,grid);expect(params.get('layout')).toBe('grid');expect(readLibraryViewState(params).grid).toBe(true);
    expect(readLibraryMode(new URLSearchParams('mode=files'))).toBe('files');expect(readLibraryViewState(new URLSearchParams('mode=files')).grid).toBe(true);expect(readLibraryMode(new URLSearchParams('mode=unknown'))).toBe('media');
  });
  test('invalid URL inputs cannot create invalid API filters',()=>{
    const state=readLibraryViewState(new URLSearchParams('sort=unknown&direction=bad&group=unknown&favourite=wrong&tag=invalid&fileType=unknown&from=2026-02-30&to=bad&filterName='+ 'x'.repeat(300)));
    expect(state).toEqual({sort:'created',direction:'desc',grouping:'month',favourite:false,tag:'',from:'',to:'',name:'x'.repeat(200),fileType:'',grid:true});
    expect(readLibraryViewState(new URLSearchParams('from=2026-09-01&to=2026-01-01')).to).toBe('');
  });
  test('name sorting disables date grouping and default settings keep a clean URL',()=>{
    expect(readLibraryViewState(new URLSearchParams('sort=name&group=month')).grouping).toBe('none');
    expect(readLibraryViewState(new URLSearchParams('sort=size&group=month&fileType=png'))).toMatchObject({sort:'size',grouping:'none',fileType:'png'});
    expect(writeLibraryViewState(new URLSearchParams(),readLibraryViewState(new URLSearchParams())).toString()).toBe('');
  });
});
