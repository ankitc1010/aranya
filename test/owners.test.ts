import { execFileSync, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { rules, ruleOf } from '../tools/owners.mjs';

const root = resolve(import.meta.dirname, '..');
const OWNERS = ['P1', 'F1', 'M1', 'X1', 'X2', 'S2', 'S3', 'S4', 'shared', 'coordinator'];

describe('ownership', () => {
  it('every rule names a known owner, and the last rule is the catch-all', () => {
    expect(rules.filter((r) => !OWNERS.includes(r.owner)).map((r) => `${r.glob} -> ${r.owner}`)).toEqual([]);
    expect(rules.at(-1)).toEqual({ glob: '**', owner: 'coordinator' });
  });

  it('every tracked file under src is claimed by a rule before the catch-all', () => {
    const tracked = execFileSync('git', ['ls-files', 'src'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
    const last = rules.length - 1;
    expect(tracked.length).toBeGreaterThan(20);
    expect(tracked.filter((f) => ruleOf(f).index === last).map((f) => `${f} matches no rule: add it to tools/owners.json`)).toEqual([]);
  });

  it('the first matching rule wins, so a specific rule beats a broad one', () => {
    expect(ruleOf('src/render/props.ts').owner).toBe('F1');
    expect(ruleOf('src/render/hero.ts').owner).toBe('P1');
    expect(ruleOf('src/sim/anim/look.ts').owner).toBe('P1');
    expect(ruleOf('src/sim/anim/feet.ts').owner).toBe('M1');
  });

  it('the CLI exits 1 when a unit touched a file it does not own', () => {
    const r = spawnSync('node', ['tools/owners.mjs', 'P1', '09948a5'], { cwd: root, encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('FOREIGN');
  });
});
