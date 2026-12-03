import {describe,expect,test} from 'bun:test';
import {androidAppMagicUrl,parseMagicHandoff,shouldHandoffMagic} from '../src/lib/magic-handoff.ts';

const token='A'.repeat(43);

describe('magic handoff',()=>{
  test('parses fragment tokens and optional android client',()=>{
    expect(parseMagicHandoff(`#magic=${token}`)).toEqual({token,client:null});
    expect(parseMagicHandoff(`https://app.openbacky.com/login#magic=${token}&client=android`)).toEqual({token,client:'android'});
    expect(parseMagicHandoff(`openbacky://app/login#magic=${token}&client=android`)).toEqual({token,client:'android'});
    expect(parseMagicHandoff(`openbacky://app/login?magic=${token}&client=android`)).toEqual({token,client:'android'});
    expect(parseMagicHandoff(`https://app.openbacky.com/login?magic=${token}&client=android`)).toBeNull();
    expect(parseMagicHandoff('#magic=short')).toBeNull();
    expect(parseMagicHandoff('https://app.openbacky.com/login')).toBeNull();
  });

  test('hands android-requested links off outside the Capacitor WebView',()=>{
    const handoff={token,client:'android' as const};
    expect(shouldHandoffMagic(handoff,'other')).toBe(true);
    expect(shouldHandoffMagic(handoff,'android-browser')).toBe(true);
    expect(shouldHandoffMagic(handoff,'native-android')).toBe(false);
    expect(shouldHandoffMagic({token,client:null},'other')).toBe(false);
    expect(androidAppMagicUrl(handoff)).toBe(`intent://app/login?magic=${token}&client=android#Intent;scheme=openbacky;package=app.openbacky.android;end`);
  });
});
