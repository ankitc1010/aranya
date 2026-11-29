import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Every line chapter 1 puts on screen is the owner's, word for word from the archived SCRIPT.md or the archived stage
 * files (which hold the tutorial prompts and summaries SCRIPT.md leaves out), or is marked `// new line` on its source
 * line. A line is any single-quoted string of three words or more in a chapter file, except a beat's name.
 */
const ROOT = join(import.meta.dirname, '..', '..');
const ARCHIVE = join(ROOT, '..', 'archive', 'aranya-mobile');
const SCRIPT = join(ARCHIVE, 'docs', 'SCRIPT.md');
const STAGES = ['30-panchavati-ram.ts', '30-panchavati-laxman.ts', '40-abduction.ts'].map((f) => join(ARCHIVE, 'src', 'stages', f));
const CHAPTERS = ['30-panchavati-ram.ts', '31-panchavati-laxman.ts', '40-abduction.ts'];

function lines(file: string): { readonly text: string; readonly marked: boolean; readonly at: number }[] {
  const source = readFileSync(join(ROOT, 'src', 'chapters', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
  return source.split('\n').flatMap((row, i) => {
    const marked = row.includes('// new line');
    const code = row.replace(/\/\/.*$/, '');
    return [...code.matchAll(/(name: )?'([^'\\]*)'/g)].filter((m) => m[1] === undefined).map((m) => m[2]!).filter((t) => t.trim().split(/\s+/).length >= 3).map((text) => ({ text, marked, at: i + 1 }));
  });
}

describe('chapter 1 speaks the owner’s lines', () => {
  it('finds the archived script and stages', () => expect([SCRIPT, ...STAGES].filter((p) => !existsSync(p))).toEqual([]));

  it.each(CHAPTERS)('%s: each line is in the archive word for word, or marked as new', (file) => {
    const script = [SCRIPT, ...STAGES].map((p) => readFileSync(p, 'utf8')).join('\n');
    const all = lines(file);
    const stray = all.filter((l) => !l.marked && !script.includes(l.text)).map((l) => `${file}:${l.at} ${l.text}`);
    const fresh = all.filter((l) => l.marked).map((l) => `${file}:${l.at} ${l.text}`);
    console.log(`${file}: ${all.length} lines, ${fresh.length} new:\n  ${fresh.join('\n  ')}`);
    expect(all.length).toBeGreaterThan(5);
    expect(stray).toEqual([]);
  });
});
