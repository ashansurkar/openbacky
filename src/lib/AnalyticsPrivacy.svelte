<script lang="ts">
  import {onMount} from 'svelte';
  import {analyticsAvailable,analyticsChoice,analyticsIsAndroid,analyticsPrivacySignal,analyticsReminderAvailable,chooseAnalytics,onAnalyticsChange,postponeAnalyticsReminder,prepareAnalyticsDeletion} from './analytics';
  import {ChartNoAxesColumn,ShieldCheck} from '@lucide/svelte';
  import './you-sections.css';

  export let reminder=false;
  let available=false,enabled=false,restricted=false,due=false,android=false;
  let deletion:ReturnType<typeof prepareAnalyticsDeletion>|null=null;
  function update(){available=analyticsAvailable();enabled=analyticsChoice()==='allow';restricted=analyticsPrivacySignal();due=analyticsReminderAvailable();android=analyticsIsAndroid();deletion=null;}
  function toggle(event:Event){const input=event.currentTarget as HTMLInputElement;chooseAnalytics(input.checked?'allow':'decline');update();input.checked=enabled;}
  onMount(()=>{update();const stop=onAnalyticsChange(update);const visible=()=>{if(document.visibilityState==='visible')update();};document.addEventListener('visibilitychange',visible);return ()=>{stop();document.removeEventListener('visibilitychange',visible);};});
</script>

{#if available}
  {#if reminder}
    {#if due}<aside class="analytics-reminder you-card you-reveal" aria-label="Optional usage analytics">
      <div class="you-card-head"><span class="you-icon" aria-hidden="true"><ChartNoAxesColumn size={20}/></span><div><h2>Help improve openBacky?</h2></div></div>
      <p>Usage analytics are off. You can choose to share visits, feature use and app errors in Privacy.</p>
      <div class="reminder-actions"><a class="secondary button" href="#analytics-privacy">Review privacy</a><button type="button" class="secondary" onclick={postponeAnalyticsReminder}>Not now</button></div>
      <p class="you-help">If you choose Not now, we’ll ask again in six months.</p>
    </aside>{/if}
  {:else}
    <section id="analytics-privacy" class="analytics-privacy you-reveal" aria-labelledby="analytics-privacy-heading" tabindex="-1">
      <div class="you-card-head"><span class="you-icon" aria-hidden="true"><ShieldCheck size={20}/></span><div><h2 id="analytics-privacy-heading">Privacy</h2></div></div>
      <label class="analytics-toggle you-switch-row"><span>Share usage analytics</span><input class="you-switch" type="checkbox" role="switch" name="usage-analytics" checked={enabled} disabled={restricted} aria-describedby="analytics-description analytics-privacy-status" onchange={toggle}/></label>
      <p id="analytics-description">Help improve openBacky by sending page visits, feature use, upload success or failure counts and sanitized app error reports to PostHog. An analytics identifier and your account ID link activity. File contents, filenames and search terms are excluded. No session recordings.</p>
      <p>You can use every feature with analytics off and change this choice anytime. Turning it off stops new collection; it doesn’t delete past analytics.</p>
      <a href="https://openbacky.com/privacy/?from=app#analytics" target="_blank" rel="noopener noreferrer">Analytics privacy details</a>
      <p id="analytics-privacy-status" class="analytics-status" class:off={!enabled} role="status">{restricted?'Your browser’s privacy preference keeps analytics off.':enabled?`Usage analytics are on for this ${android?'app installation':'browser'}.`:`Usage analytics are off for this ${android?'app installation':'browser'}.`}</p>
      <details class="analytics-deletion"><summary>Delete previous analytics</summary><p>Prepare an email request to delete your analytics while keeping your account. This turns analytics off here. A request is reviewed and verified before deletion.</p><button type="button" class="secondary" onclick={()=>deletion=prepareAnalyticsDeletion()}>Prepare deletion request</button>
        {#if deletion}<div role="status"><p>{deletion.reference?'Include this reference in your request:':'No analytics reference is available here. Include your sign-in email if you have an account.'}</p>{#if deletion.reference}<code class="analytics-reference">{deletion.reference}</code>{/if}<p><a href={deletion.href}>Open deletion request email</a></p><p>Nothing has been sent or deleted. Your email app opens a draft for you to review and send.</p></div>{/if}
      </details>
    </section>
  {/if}
{/if}

<style>
  .analytics-privacy{display:grid;gap:12px;min-width:0;scroll-margin-top:96px}.analytics-privacy h2,.analytics-reminder h2{margin:0;font-size:1.125rem;font-weight:650;line-height:1.3;text-wrap:balance}.analytics-privacy p,.analytics-reminder p{margin:0}.analytics-toggle{margin:0 -10px;padding:10px;background:var(--bg)}.analytics-privacy a{justify-self:start;display:inline-flex;align-items:center;min-height:44px;color:var(--accent);font-weight:600;text-underline-offset:3px}.analytics-privacy:focus-visible{outline:3px solid var(--accent);outline-offset:4px;border-radius:8px}.analytics-status{justify-self:start;padding:6px 12px;border-radius:var(--radius-pill);background:var(--tint);color:var(--accent)!important;font-size:.8125rem;font-weight:600}.analytics-status.off{background:var(--bg);color:var(--muted)!important}
  .analytics-reminder{display:grid;gap:12px}.reminder-actions{display:flex;flex-wrap:wrap;gap:10px}.reminder-actions button,.reminder-actions a{min-height:48px}
  .analytics-deletion{border-top:1px solid var(--line);padding-top:4px}.analytics-deletion summary{cursor:pointer;min-height:48px;display:list-item;align-content:center;font-weight:600;color:var(--ink)}.analytics-deletion summary:focus-visible{outline:3px solid var(--accent);outline-offset:4px}.analytics-deletion>p,.analytics-deletion [role=status]>p{margin:0 0 12px}.analytics-deletion button{min-height:48px;margin-bottom:12px}.analytics-reference{display:block;margin:0 0 12px;padding:10px 12px;border-radius:var(--radius-field);background:var(--bg);overflow-wrap:anywhere;user-select:all}
</style>
