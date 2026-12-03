import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {androidAssetLinks,androidPasskeyOrigins,ANDROID_PASSKEY_CERTS,ANDROID_SHA256_CERTS} from '../server/android-assetlinks';

test('hosted and static asset links agree and only release certificates delegate credentials',()=>{
  expect(JSON.parse(readFileSync('static/.well-known/assetlinks.json','utf8'))).toEqual(androidAssetLinks());
  const entry=androidAssetLinks().find(entry=>entry.relation.includes('delegate_permission/common.get_login_creds'))!;
  expect(entry.target.sha256_cert_fingerprints).toEqual(ANDROID_PASSKEY_CERTS);
  expect(entry.target.sha256_cert_fingerprints).not.toContain(ANDROID_SHA256_CERTS[0]);
  expect(androidPasskeyOrigins()).toEqual(ANDROID_PASSKEY_CERTS.map(cert=>'android:apk-key-hash:'+Buffer.from(cert.replaceAll(':',''),'hex').toString('base64url')));
});

test('Android 17 Play installs can delegate credentials with the rotated ML-DSA signer',()=>{
  // Play signs Android 17 installs with this certificate; providers reject apps whose signer is not linked.
  const signer='FA:80:43:22:9C:2A:DF:99:E9:4E:34:2A:A2:8B:E2:B8:5C:99:FE:8B:6B:6E:F9:99:EB:5B:E7:55:B5:6A:24:E6';
  for(const entry of androidAssetLinks())expect(entry.target.sha256_cert_fingerprints).toContain(signer);
  expect(androidPasskeyOrigins()).toContain('android:apk-key-hash:'+Buffer.from(signer.replaceAll(':',''),'hex').toString('base64url'));
});
