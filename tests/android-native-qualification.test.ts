import {describe,expect,test} from 'bun:test';
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {androidAssetLinks} from '../server/android-assetlinks';
import {HOSTED_RUNTIME} from './runtimes';

const root=join(import.meta.dir,'..');
function read(path:string){return readFileSync(join(root,path),'utf8');}

describe('Android native Slice 9/10 hardening artifacts',()=>{
  test('release backup cannot clone Keystore credentials or Room state',()=>{
    const manifest=read('android/app/src/main/AndroidManifest.xml');
    expect(manifest).toContain('android:allowBackup="false"');
    expect(manifest).toContain('android:host="app.openbacky.com"');
    expect(manifest).toContain('android:path="/login"');
    expect(manifest).toContain('android:autoVerify="true"');
    expect(manifest).toContain('android:pathPrefix="/login"');
    expect(manifest).toContain('android:pathPrefix="/a/"');
    expect(manifest).toContain('@xml/backup_rules');
    expect(manifest).toContain('@xml/data_extraction_rules');
    for(const file of ['android/app/src/main/res/xml/backup_rules.xml','android/app/src/main/res/xml/data_extraction_rules.xml']){
      const xml=read(file);
      expect(xml).toContain('openbacky.device.credentials.xml');
      expect(xml).toContain('openbacky-sync.db');
      expect(xml).toContain('openbacky.native.push.xml');
      // Kept Auto Backup choices must not follow a transfer to a new phone, where every photo looks newly added.
      expect(xml).toContain('openbacky_backup_resume.xml');
    }
  });

  test('hosted openBacky stays HTTPS-only with system CAs; self-hosted servers may use HTTP or a user CA',()=>{
    const xml=read('android/app/src/main/res/xml/network_security_config.xml');
    const hosted=/<domain-config cleartextTrafficPermitted="false">([\s\S]*?)<\/domain-config>/.exec(xml)?.[1]??'';
    expect(hosted).toContain('<domain includeSubdomains="true">openbacky.com</domain>');
    expect(hosted).toContain('certificates src="system"');
    expect(hosted).not.toContain('src="user"');
    expect(xml).not.toContain('debug-overrides');
    expect(xml).not.toContain('overridePins');
    expect(existsSync(join(root,'android/app/src/debug/res/xml/network_security_config.xml'))).toBe(false);
  });

  test('a self-hosted server page can never use hosted Google sign-in or app-mode passkeys',()=>{
    const main=read('android/app/src/main/java/app/openbacky/android/MainActivity.kt');
    expect(main).toContain('override fun googleSignInAllowed() = appLock?.isLocked() == false && !ServerConfig.custom(this)');
    expect(main).toContain('if (!ServerConfig.custom(this)) PasskeyWebView.configure(bridge.webView, origin)');
    expect(main.match(/PasskeyWebView\.configure\(/g)?.length).toBe(1);
    const passkeys=read('src/lib/passkeys.ts');
    expect(passkeys).toContain('return !(await serverChoiceStatus())?.custom;');
  });

  test('Digital Asset Links match debug, Play, and directly installed release packages',()=>{
    const links=JSON.parse(read('static/.well-known/assetlinks.json'));
    expect(links[0].target.package_name).toBe('app.openbacky.android');
    expect(links[0].relation).toContain('delegate_permission/common.handle_all_urls');
    expect(links[0].target.sha256_cert_fingerprints).toEqual([
      'C7:23:7D:96:23:DE:66:12:39:20:C0:02:56:EA:BB:95:E5:1F:E4:19:20:18:3D:42:B2:F9:B1:48:AB:7C:A2:D0',
      'A5:61:9A:36:31:37:B5:8B:B4:C4:0E:A5:A4:EF:F2:02:15:E5:05:77:99:8E:3C:B6:60:82:3C:A1:59:10:08:EA',
      'E8:85:ED:8D:AD:26:82:C6:51:AF:00:F0:EC:D7:57:6D:5D:D0:EF:07:1F:5D:56:F6:CE:6C:5D:CE:0E:3A:87:C7',
      '16:3E:81:33:D7:A4:D2:21:70:F4:BC:3B:52:0E:B9:A0:76:47:98:D7:9F:56:47:4A:A7:14:B4:CF:AD:EA:85:10',
      'FA:80:43:22:9C:2A:DF:99:E9:4E:34:2A:A2:8B:E2:B8:5C:99:FE:8B:6B:6E:F9:99:EB:5B:E7:55:B5:6A:24:E6',
    ]);
    expect(androidAssetLinks()).toEqual(links);
    if(HOSTED_RUNTIME)expect(read('wrangler.jsonc')).toContain('/.well-known/assetlinks.json');
  });

  test('WebView chrome uses Capacitor SystemBars insets instead of a second UI',()=>{
    const config=read('capacitor.config.ts');
    const css=read('src/app.css');
    const html=read('src/app.html');
    expect(config).toContain("insetsHandling: 'css'");
    expect(config).toContain("style: 'LIGHT'");
    expect(html).toContain('viewport-fit=cover');
    expect(css).toContain('--safe-top:var(--safe-area-inset-top,env(safe-area-inset-top,0px))');
    expect(css).toContain('.main-shell{padding-top:var(--safe-top)');
    expect(css).toContain('.auth-shell{padding-top:calc(36px + var(--safe-top))');
    expect(read('src/lib/native-sync.ts')).toContain('applyNativeSystemBars');
  });

  test('qualification docs refuse general availability',()=>{
    const qualification=read('docs/ANDROID_NATIVE_QUALIFICATION.md');
    const threats=read('docs/ANDROID_NATIVE_THREATS.md');
    expect(qualification).toContain('not** generally available');
    expect(qualification).toContain('google-services.json');
    expect(qualification).toContain('Do not run');
    expect(threats).toContain('Pause all backup');
    expect(threats).toContain('Revoke');
  });
});
