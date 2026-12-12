import {describe,expect,test} from 'bun:test';
import {createSystemBarsStack,requestSystemBars,setSystemBarsBase,type SystemBarsState} from '../src/lib/system-bars';

const stack=()=>{const applied:SystemBarsState[]=[];return {applied,bars:createSystemBarsStack(state=>applied.push(state))};};

describe('system bar style stack',()=>{
  test('the base keeps the navigation bar light and only applies changes',()=>{
    const {applied,bars}=stack();
    bars.setBase('dark');bars.setBase('dark');
    expect(applied).toEqual([{status:'dark',navigation:'light'}]);
    bars.setBase('light');
    expect(applied.at(-1)).toEqual({status:'light',navigation:'light'});
    expect(applied).toHaveLength(2);
  });

  test('a request styles both bars and releasing it restores the base',()=>{
    const {applied,bars}=stack();
    bars.setBase('dark');
    const viewer=bars.request('light');
    expect(bars.current()).toEqual({status:'light',navigation:'light'});
    viewer.set('dark');
    expect(applied.at(-1)).toEqual({status:'dark',navigation:'dark'});
    viewer.release();
    expect(bars.current()).toEqual({status:'dark',navigation:'light'});
    expect(applied.at(-1)).toEqual({status:'dark',navigation:'light'});
  });

  test('the newest request wins and releasing it uncovers the one beneath, in any order',()=>{
    const {bars}=stack();
    bars.setBase('dark');
    const search=bars.request('light'),viewer=bars.request('dark');
    expect(bars.current().status).toBe('dark');
    // An older request changing underneath does not show through.
    search.set('dark');search.set('light');
    expect(bars.current().status).toBe('dark');
    viewer.release();
    expect(bars.current()).toEqual({status:'light',navigation:'light'});
    search.release();
    expect(bars.current()).toEqual({status:'dark',navigation:'light'});
  });

  test('releasing out of order keeps the newest request on top',()=>{
    const {bars}=stack();
    const first=bars.request('light'),second=bars.request('dark');
    first.release();
    expect(bars.current().status).toBe('dark');
    second.release();
    expect(bars.current()).toEqual({status:'light',navigation:'light'});
  });

  test('a released request is inert, and the base changes beneath an open request without showing',()=>{
    const {applied,bars}=stack();
    const viewer=bars.request('light');
    bars.setBase('dark');
    expect(bars.current().status).toBe('light');
    viewer.release();viewer.release();viewer.set('light');
    expect(bars.current()).toEqual({status:'dark',navigation:'light'});
    expect(applied.at(-1)).toEqual({status:'dark',navigation:'light'});
  });

  test('the app-wide stack does nothing on the web',()=>{
    expect(()=>{setSystemBarsBase('dark');const request=requestSystemBars('light');request.set('dark');request.release();}).not.toThrow();
  });
  test('a colour theme change follows the shell only when the base sits over the shell header',()=>{
    const {applied,bars}=stack();
    bars.setBase('dark',true);
    bars.refreshShell('light');
    expect(bars.current()).toEqual({status:'light',navigation:'light'});
    bars.refreshShell('dark');
    expect(applied.at(-1)).toEqual({status:'dark',navigation:'light'});
    // Sent again even when unchanged, so the bars catch up after a theme switch.
    const count=applied.length;bars.refreshShell('dark');expect(applied).toHaveLength(count+1);
    bars.setBase('light');bars.refreshShell('dark');
    expect(bars.current()).toEqual({status:'light',navigation:'light'});
  });
  test('the navigation bar follows the page surface of the dark theme and back',()=>{
    const {applied,bars}=stack();
    bars.setBase('dark',true);
    bars.refreshShell('dark','dark');
    expect(applied.at(-1)).toEqual({status:'dark',navigation:'dark'});
    // A page without a shell header keeps the theme's page surface for both bars.
    bars.setBase('dark');
    expect(bars.current()).toEqual({status:'dark',navigation:'dark'});
    bars.refreshShell('dark','light');
    expect(bars.current()).toEqual({status:'light',navigation:'light'});
    // A full-screen layer still wins over both bars.
    const viewer=bars.request('dark');expect(bars.current()).toEqual({status:'dark',navigation:'dark'});
    viewer.release();expect(bars.current()).toEqual({status:'light',navigation:'light'});
  });
});
