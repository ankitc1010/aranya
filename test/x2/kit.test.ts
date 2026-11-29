import { describe, expect, it } from 'vitest';
import kit, { ENTRIES } from '../../src/heroes/laxman-combat';
import laxman from '../../src/heroes/laxman';
import { kitFindings } from '../../docs/laxman/check';
import { windowSpan, type Window } from '../../src/sim/combat/moves';

/**
 * Laxman's kit as data: docs/laxman/check.ts's checks (windows name real phases, every fallback is one of his clips,
 * every baked move keys every phase, a parry window inside its guard and never held for ever, every hit in exactly one
 * entry, the eight entries apart in shape and reach, purpose and answer, motion-needs.json fresh), and the numbers
 * DESIGN_LAXMAN quotes from it.
 */
describe("Laxman's kit", () => {
  it('passes every check in docs/laxman/check.ts', () => {
    expect(kitFindings).toEqual([]);
  });

  it('is the hero file the stage imports', () => {
    expect(laxman.file).toBe('laxman');
    expect(laxman.kit).toBe(kit);
  });

  it('chains the four strikes in 1.57 s for 84 damage, as the design says', () => {
    const chain = ['strike1', 'strike2', 'strike3', 'strike4'] as const;
    let t = 0, dmg = 0;
    chain.forEach((m, i) => {
      const d = kit.moves[m];
      const next = chain[i + 1];
      dmg += (d.hits ?? []).reduce((n, h) => n + h.damage, 0);
      t += next === undefined ? d.phases.reduce((n, p) => n + p.dur, 0) : windowSpan(d.phases, (d.cancels as Record<string, Window>)[next]!)[0];
    });
    expect([Math.round(t * 100) / 100, dmg]).toEqual([1.57, 84]);
  });

  it('runs his body fast in slow motion, is forced down while down, and names his guarded moves', () => {
    expect(kit.fast).toBe('body');
    expect(kit.down).toBe('downed');
    expect(kit.guarded).toEqual({ block: 'guardHit', parry: 'deflect', broken: 'guardBreak' });
  });

  it('has eight attacking entries, each a move he owns', () => {
    expect(Object.keys(ENTRIES)).toHaveLength(8);
    for (const e of Object.values(ENTRIES)) for (const m of e.moves) expect(m in kit.moves, m).toBe(true);
  });
});
