/** Time-left estimate for the native uploaded-file check, from how fast `checked` rose over the last minute. */
export type MatchSample={at:number;checked:number};
const WINDOW_MS=60_000,MIN_SPAN_MS=8_000;

/** Keeps a one-minute window; a smaller count or a new total starts over. */
export function nextSamples(samples:MatchSample[],checked:number,total:number,previousTotal:number,at=Date.now()):MatchSample[]{
  const last=samples.at(-1);
  if(total!==previousTotal||last&&checked<last.checked)return [{at,checked}];
  if(last&&last.checked===checked)return samples;
  return [...samples.filter(sample=>at-sample.at<=WINDOW_MS),{at,checked}];
}

/** Null until there is enough recent progress to say something honest. */
export function remainingMs(samples:MatchSample[],total:number):number|null{
  const first=samples[0],last=samples.at(-1);
  if(!first||!last||last.at-first.at<MIN_SPAN_MS||last.checked<=first.checked||total<=last.checked)return null;
  return (total-last.checked)/((last.checked-first.checked)/(last.at-first.at));
}

export function remainingText(ms:number|null):string{
  if(ms===null)return '';
  if(ms<60_000)return 'less than a minute left';
  const minutes=Math.ceil(ms/60_000);
  if(minutes<90)return `about ${minutes} min left`;
  return `about ${Math.round(minutes/60)} h left`;
}
