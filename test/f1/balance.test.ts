import { describe, expect, it } from 'vitest';
import { ZONE_DAMAGE } from '../../src/sim/combat/actor';
import type { AttackDef, CategoryDef } from '../../src/sim/combat/foe';
import ram from '../../src/heroes/ram-combat';
import brute from '../../src/foes/brute';
import archer from '../../src/foes/archer';
import spear from '../../src/foes/spear';
import sword from '../../src/foes/sword';

/**
 * The counters against Ram's arrows, with poise scaled by the hit zone as damage is and a flinch never cutting a body
 * attack: only a poise break does. A full-draw arrow is Ram's strongest single hit at range.
 */
const ARROW = ram.moves.release.hits![0]!.poise;
const HEAD = ZONE_DAMAGE.head;
const rows = [brute, archer, spear, sword].flatMap((c) => c.attacks.map((a) => [`${c.id}.${a.id}`, c, a] as const));
const scale = (a: AttackDef) => a.poise?.scale ?? 1;
const breaks = (c: CategoryDef<string>, a: AttackDef, zone: number) => ARROW * zone * scale(a) >= c.vitals.poise;

describe('the counters hold against Ram arrows', () => {
  it.each(rows.filter(([, , a]) => a.counter === 'interrupt'))('%s: one full-draw body shot in the windup breaks it', (_, c, a) => {
    expect(a.poise?.window).toEqual([['windup', 0], ['windup', 1]]);
    expect(breaks(c, a, 1)).toBe(true);
  });

  it.each(rows.filter(([, , a]) => a.counter === 'headshot'))('%s: a body shot does not break it in its open window, a headshot does', (_, c, a) => {
    expect([breaks(c, a, 1), breaks(c, a, HEAD)]).toEqual([false, true]);
  });

  it.each(rows.filter(([, , a]) => a.counter !== 'interrupt' && a.counter !== 'headshot'))('%s: no single arrow breaks it, so its own counter is the way through', (_, c, a) => {
    expect(breaks(c, a, a.poise && a.poise.scale < 1 ? HEAD : 1)).toBe(false);
  });
});
