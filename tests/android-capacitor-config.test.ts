import {describe,expect,test} from 'bun:test';
import {join} from 'node:path';

const root=join(import.meta.dir,'..');

function loadConfig(serverUrl?:string){
  const env={...process.env};
  if(serverUrl===undefined)delete env.CAP_SERVER_URL;
  else env.CAP_SERVER_URL=serverUrl;
  const result=Bun.spawnSync({cmd:[process.execPath,'-e',"import config from './capacitor.config.ts'; console.log(JSON.stringify(config));"],cwd:root,env});
  expect(result.exitCode).toBe(0);
  return JSON.parse(result.stdout.toString());
}

describe('Android Capacitor server',()=>{
  test('release defaults to hosted API with WebView debugging disabled',()=>{
    const config=loadConfig();
    expect(config.server.url).toBe('https://app.openbacky.com');
    expect(config.server.cleartext).toBe(false);
    expect(config.android.webContentsDebuggingEnabled).toBe(false);
  });

  test('explicit development server overrides the hosted URL',()=>{
    const config=loadConfig('http://192.0.2.10:8081/');
    expect(config.server.url).toBe('http://192.0.2.10:8081');
    expect(config.server.cleartext).toBe(true);
    expect(config.android.webContentsDebuggingEnabled).toBe(true);
  });
});
