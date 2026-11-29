import { describe, expect, it } from 'vitest';


import { createProbe, type SlideGroup, type TickRecord } from '../src/sim/probe';
import type { Vec2, Vec3 } from '../src/sim/math';
import { input, type Pad } from './hero-fixture';

interface Rec {
  readonly pad?: Pad;
  readonly wish?: Vec2;
  readonly action?: Action;
  readonly events?: readonly HeroEvent[];
  readonly vel?: Vec3;
  readonly lastVel?: Vec3;
  readonly feet?: { readonly l?: [x: number, planted: boolean, stepping?: boolean]; readonly r?: [x: number, planted: boolean, stepping?: boolean] };
  readonly blend?: { readonly jump: number; readonly natural: number; readonly from?: string; readonly to?: string; readonly joint?: string };
  readonly lean?: { readonly applied: number; readonly physical: number; readonly air?: boolean };
}

/** The lean limit these records carry, degrees. */
const LIMIT = 18;

/** What the hero does in a record: moving freely, or a move of a group, numbered so a new one is a change. */
type Action = { readonly kind: 'move' } | { readonly kind: Exclude<SlideGroup, 'loco'>; readonly id: number };
type HeroEvent = 'buffered';

const MOVE: Action = { kind: 'move' };

function record(tick: number, r: Rec = {}): TickRecord {
  const foot = (f: [number, boolean, boolean?] | undefined) => {
    const at: Vec3 = [f?.[0] ?? 0, 0, 0];
    return { at, source: at, planted: f?.[1] ?? false, locked: f?.[1] ?? false, stepping: f?.[2] ?? false };
  };
  const a = r.action ?? MOVE;
  return {
    input: input(tick, r.pad),
    wish: r.wish ?? [0, 0],
    action: a.kind === 'move' ? '|' : `${a.kind}:${a.id}|`,
    doing: a.kind === 'move' ? 'loco' : a.kind,
    asked: (r.pad?.pressed ?? []).filter((b) => b === 'fire' || b === 'dodge').length,
    buffered: (r.events ?? []).includes('buffered'),
    free: a.kind === 'move',
    vel: r.vel ?? [0, 0, 0],
    lastVel: r.lastVel ?? [0, 0, 0],
    anim: {
      blending: r.blend !== undefined,
      jumpDeg: r.blend?.jump ?? 0,
      jumpJoint: r.blend?.joint ?? 'spine',
      naturalDeg: r.blend?.natural ?? 1,
      source: r.blend?.to ?? 'cycle',
      from: r.blend?.from ?? 'cycle',
      face: 'neutral',
      feet: { l: foot(r.feet?.l), r: foot(r.feet?.r) },
      lean: {
        appliedDeg: r.lean?.applied ?? 0,
        physicalDeg: r.lean?.physical ?? 0,
        targetDeg: Math.max(-LIMIT, Math.min(LIMIT, r.lean?.physical ?? 0)),
        limitDeg: LIMIT,
        airborne: r.lean?.air ?? false,
      },
    },
  };
}

/** Feeds the probe one record per tick from `script`. */
function feed(n: number, script: (t: number) => Rec) {
  const p = createProbe();
  for (let t = 0; t < n; t += 1) p.record(record(t, script(t)));
  return p;
}

describe('input to motion', () => {
  it('a stick push the velocity answers on its own tick is 0; one answered three ticks later is 3', () => {
    const fwd: Vec2 = [0, 1];
    const m = feed(20, (t) => {
      if (t === 2) return { pad: { stick: fwd }, wish: fwd, vel: [0, 0, 0.8] };
      if (t > 2 && t < 8) return { pad: { stick: fwd }, wish: fwd, vel: [0, 0, 0.8] };
      if (t >= 10 && t < 13) return { pad: { stick: fwd }, wish: fwd };
      if (t === 13) return { pad: { stick: fwd }, wish: fwd, vel: [0, 0, 0.5] };
      return {};
    }).read().inputToMotion;
    expect(m).toEqual({ samples: 2, max: 3, mean: 1.5, worst: { tick: 10, by: 'stick', ticks: 3 } });
  });

  it('a stick swing past 45 degrees is an input and a smaller one is not; neither counts while he dashes', () => {
    const at = (deg: number): Vec2 => [Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180)];
    const dash: Action = { kind: 'dash', id: 3 };
    const m = feed(45, (t) => {
      if (t < 3) return { pad: { stick: at(0) }, wish: at(0), vel: [0, 0, 1] };
      if (t < 6) return { pad: { stick: at(30) }, wish: at(30) };
      if (t < 9) return { pad: { stick: at(90) }, wish: at(90), action: dash };
      return { pad: { stick: at(180) }, wish: at(180), vel: t === 9 ? [0, 0, -1] : [0, 0, 0], lastVel: [0, 0, 0] };
    }).read().inputToMotion;
    expect(m).toEqual({ samples: 2, max: 0, mean: 0, worst: { tick: 0, by: 'stick', ticks: 0 } });
  });

  it('a swing he turns toward is answered on that tick, and one he ignores counts 30', () => {
    const at = (deg: number): Vec2 => [Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180)];
    const run = (deg: number): Vec3 => [5.6 * Math.sin((deg * Math.PI) / 180), 0, 5.6 * Math.cos((deg * Math.PI) / 180)];
    const turning = feed(40, (t) => (t < 3 ? { pad: { stick: at(0) }, wish: at(0), vel: run(0), lastVel: run(0) } : { pad: { stick: at(60) }, wish: at(60), vel: run(Math.min(60, (t - 2) * 8)), lastVel: run(Math.min(60, (t - 3) * 8)) })).read().inputToMotion;
    expect(turning.max).toBe(0);
    const ignoring = feed(40, (t) => ({ pad: { stick: at(t < 3 ? 0 : 60) }, wish: at(t < 3 ? 0 : 60), vel: run(0), lastVel: run(0) })).read().inputToMotion;
    expect(ignoring.max).toBe(30);
  });

  it('a press counts 0 when the action changes on its tick, a buffered press is left out, and a lost one counts 30', () => {
    const dash = (id: number): Action => ({ kind: 'dash', id });
    const m = feed(60, (t) => {
      if (t === 1) return { pad: { pressed: ['dodge'] }, action: dash(1) };
      if (t === 5) return { pad: { pressed: ['dodge'] }, action: dash(1), events: ['buffered'] };
      if (t > 1 && t < 5) return { action: dash(1) };
      if (t === 10) return { pad: { pressed: ['fire'] } };
      return {};
    }).read().inputToMotion;
    expect(m).toEqual({ samples: 2, max: 30, mean: 15, worst: { tick: 10, by: 'press', ticks: 30 } });
  });
});

describe('foot slide', () => {
  it('is the farthest a planted foot gets from where it landed, per contact, in cm', () => {
    const xs = [0, 0.004, 0.015, 0.01, 0.005];
    const m = feed(20, (t) => {
      if (t < 5) return { feet: { l: [1 + xs[t]!, true] } };
      if (t < 8) return { feet: { l: [2, false] } };
      if (t < 12) return { feet: { l: [3 + 0.002 * (t - 8), true], r: [5, true] } };
      return { feet: { l: [3, false], r: [5.03, true] } };
    }).read().footSlideCm;
    expect([m.loco.contacts, m.loco.held]).toEqual([3, 3]);
    expect(m.loco.max).toBeCloseTo(3, 6);
    expect(m.loco.p95).toBeCloseTo(3, 6);
  });

  it('reports a contact that touches a dash under the dash, and one that touches a hit under the hit, never dropping one', () => {
    const dash: Action = { kind: 'dash', id: 1 };
    const hurt: Action = { kind: 'hurt', id: 2 };
    const m = feed(30, (t) => {
      if (t < 4) return { feet: { l: [0.01 * t, true] } };
      if (t < 6) return { feet: { l: [0.2 * t, true] }, action: dash };
      if (t < 10) return { feet: { l: [0, false], r: [0.001 * t, true] } };
      if (t < 12) return { feet: { r: [0.05 * t, true] }, action: hurt };
      return { feet: { r: [0, false] } };
    }).read().footSlideCm;
    expect(m.loco.contacts).toBe(0);
    expect([m.dash.contacts, m.dash.max]).toEqual([1, expect.closeTo(100, 6)]);
    expect([m.hurt.contacts, m.hurt.max]).toEqual([1, expect.closeTo(55 - 0.6, 6)]);
    expect(m.attack).toEqual({ contacts: 0, held: 0, max: 0, p95: 0 });
  });

  it('counts each step a foot takes when its plant cannot hold, apart from the contacts either side of it', () => {
    const p = feed(20, (t) => (t < 5 ? { feet: { l: [0, true] } } : t < 9 ? { feet: { l: [0.1 * t, false, true] } } : { feet: { l: [0.9, true] } }));
    expect(p.read().footSteps).toBe(1);
    expect(p.read().footSlideCm.loco).toEqual({ contacts: 2, held: 2, max: 0, p95: 0 });
  });
});

describe('pose jump', () => {
  it('judges every tick against the clips’ own motion and names the worst: its tick, transition, joint and whether it blended', () => {
    const blend = feed(10, (t) => (t === 2 ? { blend: { jump: 4, natural: 2, from: 'cycle', to: 'bow_draw', joint: 'forearm_R' } } : t === 3 ? { blend: { jump: 6, natural: 5 } } : {})).read().poseJumpDeg;
    expect(blend).toEqual({ blendTicks: 2, max: 6, worstRatio: 2, worst: { tick: 2, from: 'cycle', to: 'bow_draw', joint: 'forearm_R', jumpDeg: 4, naturalDeg: 2, lastDeg: 0, blending: true } });
    const p = createProbe();
    for (let t = 0; t < 6; t += 1) {
      const r = record(t);
      p.record(t === 4 ? { ...r, anim: { ...r.anim, jumpDeg: 3, naturalDeg: 1, jumpJoint: 'thigh_R' } } : r);
    }
    expect(p.read().poseJumpDeg).toEqual({ blendTicks: 0, max: 3, worstRatio: 3, worst: { tick: 4, from: 'cycle', to: 'cycle', joint: 'thigh_R', jumpDeg: 3, naturalDeg: 1, lastDeg: 0, blending: false } });
  });

  it('catches a pop that ramps up over several ticks, judging each against the clips alone', () => {
    const ramp = feed(6, (t) => ({ blend: { jump: [0.5, 1, 2, 3, 4, 4][t]!, natural: 2 } })).read().poseJumpDeg;
    expect(ramp.worstRatio).toBeCloseTo(4 / 2, 6);
    expect(ramp.worst?.tick).toBe(4);
    const within = feed(6, (t) => ({ blend: { jump: [0.5, 1, 2, 2.5, 2.9, 1][t]!, natural: 2 } })).read().poseJumpDeg;
    expect(within.worstRatio).toBeLessThanOrEqual(1.5);
  });
});

describe('lean', () => {
  it('finds the lag that fits, and the error, gain and saturation at it', () => {
    const physical = (t: number) => 10 * Math.sin(t / 7);
    const late = feed(120, (t) => ({ lean: { physical: physical(t), applied: t >= 4 ? physical(t - 4) + 0.5 : 0.5 } })).read().lean;
    expect(late.lagTicks).toBe(4);
    expect(late.rmsErrorDeg).toBeCloseTo(0.5, 6);
    expect(late.maxDeg).toBeCloseTo(0.5, 6);
    expect(late.samples).toBe(120);
    expect(late.gain).toBeCloseTo(1, 1);
    expect(late.saturated).toBe(0);
  });

  it('judges the roll against the lean clamped to its limit, and counts the ticks physics asks for more', () => {
    // Physics asks for 30 degrees half the time; the body holds the 18 degree limit then, and half of it otherwise.
    const m = feed(100, (t) => (t % 2 ? { lean: { physical: 30, applied: LIMIT } } : { lean: { physical: 10, applied: 5 } })).read().lean;
    expect(m.lagTicks).toBe(0);
    expect(m.saturated).toBe(0.5);
    expect(m.gain).toBeCloseTo(0.5, 6);
    expect(m.rmsErrorDeg).toBeCloseTo(Math.sqrt(12.5), 6);
  });

  it('leaves the air out of the fit, and counts it', () => {
    const m = feed(40, (t) => (t >= 10 && t < 20 ? { lean: { physical: 60, applied: 0, air: true } } : { lean: { physical: 5, applied: 5 } })).read().lean;
    expect([m.airborne, m.rmsErrorDeg, m.saturated]).toEqual([10, 0, 0]);
  });
});

describe('segments', () => {
  it('reset starts a fresh segment and does not invent inputs from the stick already held', () => {
    const p = createProbe();
    const fwd: Vec2 = [0, 1];
    for (let t = 0; t < 5; t += 1) p.record(record(t, { pad: { stick: fwd }, wish: fwd, vel: [0, 0, t], lastVel: [0, 0, t - 1], blend: { jump: 9, natural: 1 } }));
    p.reset();
    for (let t = 5; t < 10; t += 1) p.record(record(t, { pad: { stick: fwd }, wish: fwd }));
    const m = p.read();
    expect(m.ticks).toBe(5);
    expect(m.inputToMotion.samples).toBe(0);
    expect(m.poseJumpDeg).toMatchObject({ blendTicks: 0, max: 0, worstRatio: 0 });
  });
});
