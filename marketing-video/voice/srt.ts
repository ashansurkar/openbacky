// YouTube captions (.srt) for the hero, from the same timeline as the video, so they match exactly.
// usage: bun voice/srt.ts > out/post/openbacky-hero.en.srt
import {lines, order, T} from '../src/families-timeline';

const stamp = (seconds: number) => {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};
// Two lines of at most 42 characters.
const wrap = (text: string) => {
  if (text.length <= 42) return text;
  const words = text.split(' ');
  let best = 1, score = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
    const s = Math.max(a.length, b.length);
    if (s < score) {score = s; best = i;}
  }
  return words.slice(0, best).join(' ') + '\n' + words.slice(best).join(' ');
};

const cues: {start: number; end: number; text: string}[] = [];
for (const id of order) {
  const line = lines[id];
  // Phrases end at sentence ends, or at commas once they have three words; punctuation stays attached.
  let words: string[] = [], start = 0, count = 0;
  const flush = (end: number) => {if (words.length) cues.push({start: T[id] + start, end: T[id] + end, text: words.join(' ')}); words = []; count = 0;};
  for (const word of line.words) {
    if (/\w/.test(word.text)) {if (!words.length) start = word.start; words.push(word.text); count++;}
    else if (words.length) words[words.length - 1] += word.text;
    if ((/^[.?!,]$/.test(word.text) && count >= 3) || /^[.?!]$/.test(word.text)) flush(word.end + 0.15);
  }
  flush(line.seconds);
}
cues.forEach((cue, i) => {
  const end = Math.min(cue.end, cues[i + 1]?.start ?? cue.end);
  console.log(`${i + 1}\n${stamp(cue.start)} --> ${stamp(end)}\n${wrap(cue.text)}\n`);
});
