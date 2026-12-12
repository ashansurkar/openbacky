// One timeline for the "Two families. One album." film: the 16:9 cut, the 9:16 cut and the
// YouTube captions all read scene starts and caption phrases from here, so they cannot drift.
import timing from '../media/voice/hero/timing.json';

export const fps = 30;
export type Word = {text: string; start: number; end: number};
export type Line = {id: string; text: string; file: string; seconds: number; words: Word[]};

// Kokoro hears "open Backy"; captions show the brand spelling as one word.
const brand = (words: Word[]) => words.reduce<Word[]>((list, word) => {
  const last = list[list.length - 1];
  if (last?.text === 'open' && /^Backy/.test(word.text)) list[list.length - 1] = {...last, text: 'openBacky' + word.text.slice(5), end: word.end};
  else list.push(word);
  return list;
}, []);
export const lines: Record<string, Line> = Object.fromEntries((timing.lines as Line[]).map((line) => [line.id, {...line, words: brand(line.words)}]));

// Scene starts: a 2.4 s hook, then each narration line after a short breath.
export const order = ['weekends', 'phones', 'album', 'adds', 'grandparents', 'story', 'card', 'yours', 'end'] as const;
export type Id = (typeof order)[number];
export const T = {} as Record<Id, number>;
{let at = 2.4; for (const id of order) {T[id] = at; at += lines[id].seconds + (id === 'weekends' ? 0.4 : 0.6);}}
export const sceneEnd = (id: Id) => {const next = order[order.indexOf(id) + 1]; return next ? T[next] : T.end + 5.2;};
export const familiesSeconds = sceneEnd('end');
export const frames = (seconds: number) => Math.round(seconds * fps);
export const wordAt = (id: Id, text: string) => T[id] + (lines[id].words.find((word) => word.text.startsWith(text))?.start ?? 0);

// Caption phrases: break after sentence ends, and after commas once a phrase has three words.
export function captionGroups(line: Line): Word[][] {
  const groups: Word[][] = [];
  let group: Word[] = [];
  for (const word of line.words) {
    if (/\w/.test(word.text)) group.push(word);
    if ((/^[.?!,]$/.test(word.text) && group.length >= 3) || /^[.?!]$/.test(word.text)) {if (group.length) groups.push(group); group = [];}
  }
  if (group.length) groups.push(group);
  return groups;
}
