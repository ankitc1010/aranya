import { describe, expect, it } from 'vitest';
import gym from '../../src/stages/50-gym';
import ram from '../../src/heroes/ram';
import laxman from '../../src/heroes/laxman';
import { defineStage } from '../../src/sim/stage';
import type { HeroDef } from '../../src/sim/hero';
import { resolve } from '../../src/sim/combat/resolve';
import type { ActorId } from '../../src/sim/combat/actor';
import type { WorldFrame } from '../../src/sim/combat/world';
import { play } from './game';
import { DT, FOE, LAX, duel, firstLanding, standing } from './duel';
import sword from '../../src/foes/sword';
import { kitOf } from '../../src/sim/combat/foe';

/**
 * The swap on the gym with both brothers, driven only through the buttons (DESIGN_LAXMAN section 3). Neither has his AI
 * brain, so whatever moves the brother left behind is the input reaching him.
 */
const still = (h: HeroDef<string>): HeroDef<string> => ({ file: h.file, clips: h.clips, kit: h.kit, brain: h.brain });
const both = defineStage({ ...gym, heroes: [still(ram), still(laxman)] });
const RAM = 1 as ActorId, LAXMAN = 2 as ActorId;
const at = (f: WorldFrame, id: ActorId) => f.actors.find((a) => a.id === id)!;
const flat = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[2]! - b[2]!);

describe('the swap', () => {
  it('starts as Ram with Laxman 1.4 m to his left and 0.8 m behind, and the input moves only the controlled brother', async () => {
    const p = await play(both);
    p.run(2);
    expect(p.cur().hero).toBe(RAM);
    const l0 = at(p.cur(), LAXMAN).pos;
    expect([+l0[0].toFixed(2), +l0[2].toFixed(2)]).toEqual([1.4, -0.8]);
    const r0 = at(p.cur(), RAM).pos;
    p.stick([0, 1]);
    p.run(60);
    expect(flat(at(p.cur(), RAM).pos, r0)).toBeGreaterThan(2);
    expect(flat(at(p.cur(), LAXMAN).pos, l0)).toBeLessThan(0.05);
    p.stick([0, 0]);
    p.run(30);
    p.tap('swap');
    p.run(2);
    expect(p.cur().hero).toBe(LAXMAN);
    expect(p.cur().hud.label.hero).toBe('laxman');
    const r1 = at(p.cur(), RAM).pos, l1 = at(p.cur(), LAXMAN).pos;
    p.stick([0, 1]);
    p.run(60);
    expect(flat(at(p.cur(), LAXMAN).pos, l1)).toBeGreaterThan(2);
    expect(flat(at(p.cur(), RAM).pos, r1)).toBeLessThan(0.05);
  });

  it('slows the world to 0.5 for 0.3 s of real time, and ignores a second press inside 2.0 s', async () => {
    const p = await play(both);
    p.run(10);
    p.tap('swap');
    p.run(1);
    expect(p.cur().events.some((e) => e.kind === 'swap')).toBe(true);
    expect(p.cur().focus.mode).toBe('swap');
    p.run(30);
    expect(p.frames.slice(-30).some((f) => f.focus.scale === 0.5)).toBe(true);
    p.run(20);
    expect(p.cur().focus.mode).toBe('real');
    p.tap('swap');
    p.run(1);
    expect(p.cur().events.some((e) => e.kind === 'swapRefused')).toBe(true);
    expect(p.cur().hud.refused).toBe(true);
    expect(p.cur().hero).toBe(LAXMAN);
    p.run(80);
    p.tap('swap');
    p.run(1);
    expect(p.cur().hero).toBe(RAM);
  });

  it('a held Fire starts nothing after a swap, and a held Aim blocks', async () => {
    const p = await play(both);
    p.run(10);
    p.hold('fire');
    p.run(1);
    p.tap('swap');
    p.run(40);
    expect(p.frames.slice(-40).every((f) => !/^strike|charge/.test(at(f, LAXMAN).move))).toBe(true);
    p.lift('fire');
    p.run(130);
    p.tap('swap');
    p.run(125);
    expect(p.cur().hero).toBe(RAM);
    p.hold('aim');
    p.run(2);
    p.tap('swap');
    p.run(10);
    expect(p.cur().hero).toBe(LAXMAN);
    expect(['block', 'guard']).toContain(at(p.cur(), LAXMAN).upper);
  });

  it('the lens is on the new brother when the 0.35 s glide ends', async () => {
    const p = await play(both);
    p.stick([1, 0]);
    p.run(70);
    p.stick([0, 0]);
    p.run(30);
    p.tap('swap');
    p.run(Math.ceil(0.35 / DT) + 2);
    const f = p.cur();
    const target = f.camera.target;
    expect(flat(target, at(f, LAXMAN).pos)).toBeLessThan(flat(target, at(f, RAM).pos));
    expect(flat(target, at(f, LAXMAN).pos)).toBeLessThan(1.5);
  });

  it('no pose is NaN over ten swaps', async () => {
    const p = await play(both);
    for (let k = 0; k < 10; k += 1) {
      p.stick([Math.sin(k), Math.cos(k)]);
      p.run(125, (i) => { if (i === 0) p.tap('swap'); });
    }
    expect(p.frames.filter((f) => f.events.some((e) => e.kind === 'swap'))).toHaveLength(10);
    for (const f of p.frames) for (const a of f.actors) expect(a.pose.rot.every(Number.isFinite) && a.pose.pos.every(Number.isFinite) && a.pos.every(Number.isFinite), `tick ${f.tick} actor ${a.id}`).toBe(true);
  });
});

describe('the shield', () => {
  it('a hit on the shielded brother is dropped with nothing logged: no damage, no dodge for the meter', () => {
    const run = duel({ category: sword, attack: 'slash', d: 1.8, press: null });
    const open = firstLanding(run)!;
    expect(open.hit.damage).toBeGreaterThan(0);
    const t = run[open.tick]!;
    const strike = (shielded: boolean) => resolve({
      time: open.tick * DT, dt: DT, projectiles: [], space: { addActor() {}, removeActor() {}, moveActor: () => ({ pos: [0, 0, 0], grounded: true, normal: [0, 1, 0] }), addStatic() {}, ray: () => null, sweep: () => null },
      last: null, controlled: LAX, wards: [],
      actors: [
        { id: LAX, faction: 'ayodhya', body: { pos: [0, 0, 1.8], vel: [0, 0, 0], facing: Math.PI, facingVel: 0, grounded: true }, vitals: { health: 130, poise: 100, lastHit: -10, state: { kind: 'up' } }, act: t.lax, kit: laxman.kit, intent: { move: { dir: [0, 0], speed: 0, stance: 'stand' }, aim: null, want: null, holding: false, target: FOE }, shielded },
        { id: FOE, faction: 'rakshasa', body: { pos: [0, 0, 0], vel: [0, 0, 0], facing: 0, facingVel: 0, grounded: true }, vitals: { health: 160, poise: 60, lastHit: -10, state: { kind: 'up' } }, act: t.foe, kit: kitOf(sword), intent: { move: { dir: [0, 0], speed: 0, stance: 'stand' }, aim: null, want: null, holding: false, target: LAX }, shielded: false },
      ],
      hurtboxes: [...standing(LAX, [0, 0, 1.8]), ...standing(FOE, [0, 0, 0])], bone: () => [0, 0, 0],
    });
    expect(strike(false).hits.map((h) => h.to)).toEqual([LAX]);
    const r = strike(true);
    expect([r.hits, r.dodges]).toEqual([[], []]);
  });
});
