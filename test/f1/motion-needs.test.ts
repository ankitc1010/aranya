import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CategoryDef } from '../../src/sim/combat/foe';

/**
 * src/foes/motion-needs.json is the motion table unit M1 bakes the demons' attacks from: every attack's tag, its phases in
 * seconds, its telegraph and its key poses, every reaction and death, and its dodge. It is generated from the category files; run
 * `F1_WRITE_NEEDS=1 npx vitest run test/f1/motion-needs.test.ts` after editing one.
 */
const FILE = join(import.meta.dirname, '..', '..', 'src', 'foes', 'motion-needs.json');
const files = import.meta.glob<{ default: CategoryDef<string> }>('../../src/foes/*.ts', { eager: true });

function table() {
  return Object.fromEntries(Object.values(files).map((m) => m.default).sort((a, b) => a.id.localeCompare(b.id)).map((c) => [c.id, {
    model: c.model,
    attacks: c.attacks.map((a) => ({
      tag: a.motion.tag,
      describe: a.motion.describe,
      track: a.track ?? 'body',
      phases: { windup: a.windup, active: a.active, recover: a.recover },
      telegraph: a.telegraph,
      ...(a.drive ? { drive: a.drive } : {}),
      keys: a.motion.keys.map((k) => ({ phase: k.at[0], u: k.at[1], at: Number(((k.at[0] === 'windup' ? 0 : k.at[0] === 'active' ? a.windup : a.windup + a.active) + k.at[1] * a[k.at[0]]).toFixed(3)), pose: k.pose })),
    })),
    reactions: Object.fromEntries(Object.entries(c.reactions).map(([r, d]) => [r, { tag: d.motion.tag, describe: d.motion.describe, fallback: d.motion.fallback, phases: d.phases }])),
    death: { tag: c.death.motion.tag, describe: c.death.motion.describe, fallback: c.death.motion.fallback, phases: c.death.phases },
    dodge: {
      tag: c.dodge.motion.tag, describe: c.dodge.motion.describe, fallback: c.dodge.motion.fallback,
      phases: { tell: c.dodge.tell, go: c.dodge.go, recover: c.dodge.recover }, distance: c.dodge.distance, way: c.dodge.way, ...(c.dodge.air !== undefined ? { air: c.dodge.air } : {}),
    },
  }]));
}

describe('the motion table for M1', () => {
  it('src/foes/motion-needs.json is the category files as they are', () => {
    const want = `${JSON.stringify(table(), null, 1)}\n`;
    if (process.env.F1_WRITE_NEEDS) writeFileSync(FILE, want);
    expect(readFileSync(FILE, 'utf8')).toBe(want);
  });
});
