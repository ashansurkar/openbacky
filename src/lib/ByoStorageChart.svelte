<script lang="ts">
  import type {StorageReport} from './admin-reports';
  import {bytes} from './api';
  import {connectorProviderName} from './connector-providers';

  export let providers:StorageReport['byoByProvider'];
  export let totalBytes:number;

  const percent=new Intl.NumberFormat(undefined,{style:'percent',maximumFractionDigits:1});
  const count=(n:number,unit:string)=>n.toLocaleString()+' '+unit+(n===1?'':'s');
  function shareLabel(share:number){
    if(share>0&&share<0.001)return '<'+percent.format(0.001);
    if(share<1&&share>0.999)return '>'+percent.format(0.999);
    return percent.format(share);
  }
</script>

<figure>
  <figcaption>{totalBytes>0?'Share of '+bytes(totalBytes)+' stored on BYO connections':'No BYO bytes stored yet.'}</figcaption>
  <ul role="list">
    {#each providers as row (row.provider)}
      {@const share=totalBytes>0?row.bytes/totalBytes:0}
      <li>
        <div class="values">
          <strong>{connectorProviderName(row.provider)}</strong>
          <span><data value={row.bytes} title={count(row.bytes,'byte')}>{bytes(row.bytes)}</data>{#if totalBytes>0}{' · '+shareLabel(share)}{/if}</span>
        </div>
        {#if totalBytes>0}
          <div class="track" aria-hidden="true"><span style:width={share*100+'%'}></span></div>
        {/if}
        <div class="counts"><span>{count(row.files,'file')}</span> · <span>{count(row.accounts,'account')} with files</span> · <span>{count(row.connections,'connection')}</span></div>
      </li>
    {/each}
  </ul>
</figure>

<style>
  figure{margin:0;padding:16px 20px;border:1px solid var(--line);border-radius:var(--radius-card);background:var(--surface)}
  figcaption,.counts{color:var(--muted);font-size:var(--type-small);line-height:1.5}
  ul{list-style:none;margin:12px 0 0;padding:0}
  li+li{margin-top:14px;padding-top:14px;border-top:1px solid var(--line)}
  .values{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:2px 12px}
  strong{overflow-wrap:anywhere}
  .values>span,.counts{color:var(--muted);font-variant-numeric:tabular-nums}
  .values>span{margin-inline-start:auto;white-space:nowrap}
  data{color:var(--ink);font-weight:650}
  .track{height:6px;margin-top:7px;overflow:hidden;background:var(--line);border-radius:var(--radius-pill)}
  .track>span{display:block;height:100%;border-radius:inherit;background:var(--accent)}
  .counts{margin-top:6px}.counts span{display:inline-block}
  @media(forced-colors:active){.track{forced-color-adjust:none;background:Canvas;outline:1px solid CanvasText}.track>span{background:CanvasText}}
</style>
