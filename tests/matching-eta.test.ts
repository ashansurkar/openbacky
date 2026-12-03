import {test,expect} from 'bun:test';
import {nextSamples,remainingMs,remainingText,type MatchSample} from '../src/lib/matching-eta';

test('estimates time left from the last minute of progress only',()=>{
  let samples:MatchSample[]=[];
  samples=nextSamples(samples,1000,4733,0,0);
  expect(remainingMs(samples,4733)).toBeNull();
  samples=nextSamples(samples,1100,4733,4733,5_000);
  // Too little history to estimate honestly.
  expect(remainingMs(samples,4733)).toBeNull();
  samples=nextSamples(samples,1300,4733,4733,15_000);
  // 300 files in 15 s is 20 files/s; 3,433 left is about 172 s.
  expect(Math.round(remainingMs(samples,4733)!/1000)).toBe(172);
  expect(remainingText(remainingMs(samples,4733))).toBe('about 3 min left');
  // Samples older than a minute fall out, so a slow start does not skew a fast finish.
  samples=nextSamples(samples,1400,4733,4733,70_000);
  expect(samples[0].at).toBe(15_000);
});

test('starts over when the check restarts or its total changes, and ignores repeated counts',()=>{
  const samples=[{at:0,checked:500},{at:10_000,checked:900}];
  expect(nextSamples(samples,900,4733,4733,12_000)).toBe(samples);
  expect(nextSamples(samples,100,4733,4733,12_000)).toEqual([{at:12_000,checked:100}]);
  expect(nextSamples(samples,950,4734,4733,12_000)).toEqual([{at:12_000,checked:950}]);
  expect(remainingMs([{at:0,checked:10},{at:20_000,checked:10}],100)).toBeNull();
  expect(remainingMs([{at:0,checked:10},{at:20_000,checked:100}],100)).toBeNull();
});

test('time-left text stays short and rounds up',()=>{
  expect(remainingText(null)).toBe('');
  expect(remainingText(30_000)).toBe('less than a minute left');
  expect(remainingText(61_000)).toBe('about 2 min left');
  expect(remainingText(3*3_600_000)).toBe('about 3 h left');
});
