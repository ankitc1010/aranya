import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/sim/input', async (orig) => (await import('./hero-input')).byTable(await orig()));

import { createProbe, type TickRecord } from '../src/sim/probe';
import { initHero, type Action, type HeroEvent } from '../src/sim/hero';
import type { Vec2, Vec3 } from '../src/sim/math';
import { input, type Pad } from './hero-fixture';

interface Rec {
  readonly pad?: Pad;
  readonly wish?: Vec2;
  readonly action?: Action;
  readonly events?: readonly HeroEvent[];
  readonly vel?: Vec3;
  readonly lastVel?: Vec3;
  readonly feet?: { readonly l?: [x: number, planted: boolean]; readonly r?: [x: number, planted: boolean] };
  readonly blend?: { readonly jump: number; readonly natural: number };
  readonly lean?: { readonly applied: number; readonly physical: number };
}

const MOVE: Action = { kind: 'move', sprint: false };

function record(tick: number, r: Rec = {}): TickRecord {
  const foot = (f: [number, boolean] | undefined) => ({ at: [f?.[0] ?? 0, 0, 0] as Vec3, planted: f?.[1] ?? false });
  return {
    input: input(tick, r.pad),
    wish: r.wish ?? [0, 0],
    hero: {
      state: { ...initHero(0, 0), action: r.action ?? MOVE },
      want: [0, 0, 0],
      intent: { dir: r.wish ?? [0, 0], speed: 0 },
      act: null,
      hit: null,
      invulnerable: false,
      events: r.events ?? [],
    },
    vel: r.vel ?? [0, 0, 0],
    lastVel: r.lastVel ?? [0, 0, 0],
    anim: {
      blending: r.blend !== undefined,
      jumpDeg: r.blend?.jump ?? 0,
      naturalDeg: r.blend?.natural ?? 1,
      feet: { l: foot(r.feet?.l), r: foot(r.feet?.r) },
      lean: { appliedDeg: r.lean?.applied ?? 0, physicalDeg: r.lean?.physical ?? 0 },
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
    expect(m).toEqual({ samples: 2, max: 3, mean: 1.5 });
  });

  it('a stick swing past 45 degrees is an input and a smaller one is not; neither counts while he dashes', () => {
    const at = (deg: number): Vec2 => [Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180)];
    const dash: Action = { kind: 'dash', t: 0, dir: [0, 1], exit: 0, id: 3 };
    const m = feed(45, (t) => {
      if (t < 3) return { pad: { stick: at(0) }, wish: at(0), vel: [0, 0, 1] };
      if (t < 6) return { pad: { stick: at(30) }, wish: at(30) };
      if (t < 9) return { pad: { stick: at(90) }, wish: at(90), action: dash };
      return { pad: { stick: at(180) }, wish: at(180), vel: t === 9 ? [0, 0, -1] : [0, 0, 0], lastVel: [0, 0, 0] };
    }).read().inputToMotion;
    expect(m).toEqual({ samples: 2, max: 0, mean: 0 });
  });

  it('a press counts 0 when the action changes on its tick, a buffered press is left out, and a lost one counts 30', () => {
    const dash = (id: number): Action => ({ kind: 'dash', t: 0, dir: [0, 1], exit: 0, id });
    const m = feed(60, (t) => {
      if (t === 1) return { pad: { pressed: ['b'] }, action: dash(1), events: ['dash'] };
      if (t === 5) return { pad: { pressed: ['b'] }, action: dash(1), events: ['buffered'] };
      if (t > 1 && t < 5) return { action: dash(1) };
      if (t === 10) return { pad: { pressed: ['a'] } };
      return {};
    }).read().inputToMotion;
    expect(m).toEqual({ samples: 2, max: 30, mean: 15 });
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
    expect(m.contacts).toBe(3);
    expect(m.max).toBeCloseTo(3, 6);
    expect(m.p95).toBeCloseTo(3, 6);
  });
});

describe('pose jump', () => {
  it('reads only blending ticks: the largest change and the worst ratio to the clips’ own motion', () => {
    const m = feed(10, (t) => (t === 2 ? { blend: { jump: 4, natural: 2 } } : t === 3 ? { blend: { jump: 6, natural: 5 } } : {})).read().poseJumpDeg;
    expect(m).toEqual({ blendTicks: 2, max: 6, worstRatio: 2 });
  });
});

describe('lean', () => {
  it('finds the lag that fits, and the error at it', () => {
    const physical = (t: number) => 10 * Math.sin(t / 7);
    const late = feed(120, (t) => ({ lean: { physical: physical(t), applied: t >= 4 ? physical(t - 4) + 0.5 : 0.5 } })).read().lean;
    expect(late.lagTicks).toBe(4);
    expect(late.rmsErrorDeg).toBeCloseTo(0.5, 6);
    expect(late.maxDeg).toBeCloseTo(0.5, 6);
    expect(late.samples).toBe(120);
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
    expect(m.poseJumpDeg).toEqual({ blendTicks: 0, max: 0, worstRatio: 0 });
  });
});
