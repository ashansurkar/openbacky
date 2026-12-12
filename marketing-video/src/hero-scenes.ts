// The hero film's silent cut, from scripts/01-hero.md. Narration doubles as captions.
// Clip times are seconds inside the recordings in media/clips (see capture/hero.mjs).
export type Clip = {src: string; from: number; rate?: number};
export type Scene = {
  id: string;
  seconds: number;
  kind: 'print' | 'scatter' | 'brand' | 'app' | 'end';
  clips?: Array<Clip & {seconds: number}>;
  eyebrow?: string;
  headline?: string;
  narration: string;
};

export const fps = 30;

export const hero: Scene[] = [
  {id: 'box', seconds: 5, kind: 'print', narration: 'Every family has a box like this.'},
  {id: 'phones', seconds: 4, kind: 'scatter', narration: "And photos scattered across everyone's phones."},
  {id: 'brand', seconds: 4, kind: 'brand', narration: 'openBacky brings them home.'},
  {id: 'restore', seconds: 9, kind: 'app', clips: [{src: 'clips/restore.mp4', from: 2.8, seconds: 9}],
    eyebrow: 'Restore', headline: 'Old prints.\nNew colour.',
    narration: 'Photograph the old print and tap Restore. ⟨beat⟩ The colours come back, and your original stays untouched.'},
  {id: 'backup', seconds: 7, kind: 'app', clips: [{src: 'clips/backup.mp4', from: 0.5, seconds: 7}],
    eyebrow: 'Back up your phone', headline: 'Your phone.\nBacked up.',
    narration: 'On Android, your phone backs up by itself, in full quality.'},
  {id: 'storage', seconds: 6, kind: 'app', clips: [{src: 'clips/storage.mp4', from: 0.6, seconds: 6}],
    eyebrow: 'Bring your own storage', headline: 'Your photos.\nYour own cloud.',
    narration: 'Keep it all with us, or in your own Backblaze account.'},
  {id: 'sharing', seconds: 9, kind: 'app', clips: [{src: 'clips/sharing.mp4', from: 0.6, seconds: 9}],
    eyebrow: 'Fully featured sharing', headline: 'Share it\nyour way.',
    narration: 'Make an album and invite the family. Choose who can add photos, who can only look, and for how long.'},
  {id: 'together', seconds: 11, kind: 'app', clips: [{src: 'clips/album.mp4', from: 0.9, seconds: 5}, {src: 'clips/story.mp4', from: 0.9, seconds: 6}],
    eyebrow: 'Make more of your moments', headline: 'Good moments.\nBetter together.',
    narration: 'Everyone adds their own. Star the best ones, and the album plays them back as a story.'},
  {id: 'card', seconds: 8, kind: 'app', clips: [{src: 'clips/card.mp4', from: 3.0, rate: 1.15, seconds: 8}],
    eyebrow: 'Make a card', headline: 'One photo.\nOne card.',
    narration: 'And turn the old print into a birthday card, right there.'},
  {id: 'end', seconds: 8, kind: 'end', narration: 'openBacky. Start free today.'},
];

export const totalSeconds = (scenes: Scene[]) => scenes.reduce((sum, scene) => sum + scene.seconds, 0);

// Caption chunks at a normal speaking pace (2.5 words a second). ⟨beat⟩ adds a pause.
export type Chunk = {text: string; start: number; end: number};
export function chunks(narration: string, lead = 0.45, pace = 2.5): Chunk[] {
  const result: Chunk[] = [];
  let time = lead;
  for (const part of narration.split('⟨beat⟩')) {
    const sentences = part.trim().split(/(?<=[.?!])\s+/).filter(Boolean);
    for (const sentence of sentences) {
      // Phrases end at commas; a phrase of one or two words joins its neighbour, and a phrase
      // longer than nine words splits into balanced halves, so lines never break mid-phrase.
      const phrases: string[][] = [];
      let phrase: string[] = [];
      for (const word of sentence.split(/\s+/)) {phrase.push(word); if (/,$/.test(word)) {phrases.push(phrase); phrase = [];}}
      if (phrase.length) phrases.push(phrase);
      const merged: string[][] = [], joined = new Set<string[]>();
      for (const next of phrases) {
        const last = merged[merged.length - 1];
        if (last && (last.length <= 2 || next.length <= 2) && last.length + next.length <= 11) {last.push(...next); joined.add(last);}
        else merged.push([...next]);
      }
      // A joined group stays whole (two lines at most); it already ends at natural pauses.
      const groups = merged.flatMap((words) => {
        if (words.length <= 9 || joined.has(words)) return [words];
        const half = Math.ceil(words.length / 2);
        return [words.slice(0, half), words.slice(half)];
      });
      for (const words of groups) {
        const length = words.length / pace;
        result.push({text: words.join(' '), start: time, end: time + length + 0.2});
        time += length;
      }
      time += 0.25;
    }
    time += 0.9;
  }
  return result;
}
