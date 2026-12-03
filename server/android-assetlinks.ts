export const ANDROID_PACKAGE = 'app.openbacky.android';
export const ANDROID_SHA256_CERTS = [
  // Debug.
  'C7:23:7D:96:23:DE:66:12:39:20:C0:02:56:EA:BB:95:E5:1F:E4:19:20:18:3D:42:B2:F9:B1:48:AB:7C:A2:D0',
  // Play app signing (original RSA key).
  'A5:61:9A:36:31:37:B5:8B:B4:C4:0E:A5:A4:EF:F2:02:15:E5:05:77:99:8E:3C:B6:60:82:3C:A1:59:10:08:EA',
  // Upload key, used for directly installed release APKs.
  'E8:85:ED:8D:AD:26:82:C6:51:AF:00:F0:EC:D7:57:6D:5D:D0:EF:07:1F:5D:56:F6:CE:6C:5D:CE:0E:3A:87:C7',
  // Play's rotated signing lineage after A5. Android 17 reports the ML-DSA-65
  // FA:80 certificate as the app signer, and credential providers check it.
  '16:3E:81:33:D7:A4:D2:21:70:F4:BC:3B:52:0E:B9:A0:76:47:98:D7:9F:56:47:4A:A7:14:B4:CF:AD:EA:85:10',
  'FA:80:43:22:9C:2A:DF:99:E9:4E:34:2A:A2:8B:E2:B8:5C:99:FE:8B:6B:6E:F9:99:EB:5B:E7:55:B5:6A:24:E6',
];
// Debug signing remains valid for navigation only. Credential delegation uses
// the Play app-signing lineage and directly installed release certificates.
export const ANDROID_PASSKEY_CERTS=ANDROID_SHA256_CERTS.slice(1);
export const androidPasskeyOrigins=()=>ANDROID_PASSKEY_CERTS.map(cert=>'android:apk-key-hash:'+btoa(String.fromCharCode(...cert.split(':').map(byte=>parseInt(byte,16)))).replaceAll('+','-').replaceAll('/','_').replaceAll('=',''));

export function androidAssetLinks() {
  return [{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: {
      namespace: 'android_app',
      package_name: ANDROID_PACKAGE,
      sha256_cert_fingerprints: ANDROID_SHA256_CERTS,
    },
  },{relation:['delegate_permission/common.get_login_creds'],target:{namespace:'android_app',package_name:ANDROID_PACKAGE,sha256_cert_fingerprints:ANDROID_PASSKEY_CERTS}}];
}

export function androidAssetLinksResponse() {
  return new Response(JSON.stringify(androidAssetLinks()), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
