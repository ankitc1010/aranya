import { describe, expect, it } from 'vitest';
import ramPath from '../../src/chapters/30-panchavati-ram';
import laxmanPath from '../../src/chapters/31-panchavati-laxman';
import abduction from '../../src/chapters/40-abduction';
import { playChapter } from './bot';

const names = (c: typeof ramPath) => c.spec.beats.map((b) => b.name);

const PLAYS = [
  ['Ram’s path', ramPath, 'rama'],
  ['Laxman’s path', laxmanPath, 'laxman'],
  ['the abduction, after Ram’s path', abduction, 'rama'],
  ['the abduction, after Laxman’s path', abduction, 'laxman'],
] as const;

describe.each([
  ['skipped', false],
  ['watched', true],
] as const)('chapter 1 plays headless with every scene %s, every beat reached and finished', (_, watch) => {
  it.each(PLAYS)('%s', async (_, chapter, lead) => {
    const run = await playChapter(chapter, lead, { seconds: 1200, watch });
    console.log(`${chapter.spec.title} (${lead}): ${run.state} in ${run.seconds.toFixed(0)} s; beats ${run.beats.join(' > ')}; falls ${run.falls.join(', ') || 'none'}\n  last: ${run.last}\n  ${run.log.filter((l) => !l.startsWith('said')).join('\n  ')}`);
    expect(run.state).toBe('done');
    expect(run.beats).toEqual(expect.arrayContaining(names(chapter)));
  }, 240_000);
});
