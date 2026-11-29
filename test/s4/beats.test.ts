import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import chase from '../../src/chapters/50-chase';
import jatayu from '../../src/chapters/60-jatayu';
import vow from '../../src/chapters/70-vow';
import type { Chapter } from '../../src/story/api';
import { runChapter, type Said } from './runner';

const here = import.meta.dirname;
const script = readFileSync(resolve(here, 'SCRIPT-chase-jatayu-vow.md'), 'utf8');
const sources = ['50-chase', '60-jatayu', '70-vow'].map((f) => readFileSync(resolve(here, '..', '..', 'src', 'chapters', `${f}.ts`), 'utf8').split('\n'));

const CHAPTERS: readonly [string, Chapter][] = [['the chase', chase], ['Jatayu', jatayu], ['the vow', vow]];
const LEADS = ['rama', 'laxman'] as const;

/** The SCRIPT.md section for a chapter on a path: its tables' Words column, in order. */
function words(title: string, lead: 'rama' | 'laxman'): string[] {
  const path = title === 'the vow' ? 'The vow, on both paths' : `${title === 'the chase' ? 'The chase' : 'Jatayu'}, on ${lead === 'rama' ? 'Ram’s' : 'Laxman’s'} path`;
  const from = script.indexOf(`## ${path}`);
  const to = script.indexOf('\n## ', from + 4);
  return script.slice(from, to < 0 ? undefined : to).split('\n').filter((l) => l.startsWith('| ') && !l.startsWith('|  |') && !l.startsWith('| ---')).map((l) => l.split(' | ').at(-1)!.replace(/ \|$/, ''));
}

const marked = (text: string) => sources.some((lines) => lines.some((l) => l.includes(text) && l.includes('// new line')));

describe('S4 chapters, headless', () => {
  for (const [title, chapter] of CHAPTERS) {
    for (const lead of LEADS) {
      it(`${title} on ${lead}'s path plays every beat to its end`, () => {
        const r = runChapter(chapter, lead);
        expect(r.finished, `stuck in a beat after ${r.ticks} ticks; done: ${r.done.join(', ')}`).toBe(true);
        expect(r.done).toEqual(chapter.spec.beats.map((b) => b.name));
      });

      it(`${title} on ${lead}'s path: every beat also plays from its own start, as Continue enters it`, () => {
        chapter.spec.beats.forEach((b, i) => {
          const r = runChapter(chapter, lead, { from: i });
          expect(r.finished, `${b.name} from its start`).toBe(true);
        });
      });

      it(`${title} on ${lead}'s path says every line word for word from SCRIPT.md, in its order, or marks it new`, () => {
        const said: readonly Said[] = runChapter(chapter, lead).said;
        const lines = words(title, lead);
        const unknown = said.filter((x) => !lines.includes(x.text) && !marked(x.text));
        expect(unknown.map((x) => `${x.beat}: ${x.text}`)).toEqual([]);
        const spoken = said.filter((x) => x.kind === 'say').map((x) => x.text);
        const scripted = lines.filter((l) => spoken.includes(l));
        expect(spoken.filter((l) => scripted.includes(l))).toEqual(scripted);
        // Every spoken line of the section is spoken.
        const dialogue = lines.filter((l) => said.some((x) => x.text === l) || !/^(After|Cut|Fight|They hold|Bowmen|The last|Follow|Kneel|Light)/.test(l));
        for (const l of dialogue) expect(said.map((x) => x.text), `missing: ${l}`).toContain(l);
      });
    }
  }
});
