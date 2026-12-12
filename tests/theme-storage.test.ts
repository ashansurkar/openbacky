import {expect,test} from 'bun:test';
import {readFileSync} from 'node:fs';

test('first paint honours saved modes, migrates the Ink palettes and follows the system otherwise',()=>{
  const html=readFileSync(new URL('../src/app.html',import.meta.url),'utf8');
  const script=/<script>([^<]+)<\/script>/.exec(html)![1];
  for(const dark of [false,true]){
    for(const value of ['light','dark','ink','coral','harbour','cobalt','plum',null,Error('blocked')]){
      const root={dataset:{} as Record<string,string>},meta={content:''};
      const storage={getItem(){if(value instanceof Error)throw value;return value;}};
      new Function('localStorage','document','matchMedia',script)(storage,{documentElement:root,querySelector:()=>meta},()=>({matches:dark}));
      const expected=value==='dark'||value==='ink'||(dark&&value!=='light'&&value!=='coral');
      expect(root.dataset.theme).toBe(expected?'ink':'coral');
      expect(meta.content).toBe(expected?'#0e1016':'#f6f4f1');
    }
  }
});
