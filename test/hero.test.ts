import { describe, expect, it } from 'vitest';


import ram from '../src/heroes/ram';
import { coastDistance, defineHero, initHero, resolveHero, stepHero, type HeroState, type HeroStep, type ResolvedHero, type Strike } from '../src/sim/hero';
import { DT, wrapAngle, type Radians, type Vec3 } from '../src/sim/math';
import { character, input, type Pad } from './hero-fixture';

const RAM = resolveHero(ram, character());
const deg = (d: number) => (d * Math.PI) / 180;
const speedOf = (v: Vec3) => Math.hypot(v[0], v[2]);
const G = 9.81;

/** The largest braking and sideways accelerations over a run of rows, in g, from tick-to-tick velocity. */
function accelG(rows: readonly Row[]): { brake: number; side: number } {
  let brake = 0, side = 0;
  for (let i = 1; i < rows.length; i += 1) {
    const a = rows[i - 1]!.step.want, b = rows[i]!.step.want;
    const s = speedOf(a);
    if (s < 1e-6) continue;
    const ax = (b[0] - a[0]) / DT, az = (b[2] - a[2]) / DT;
    brake = Math.max(brake, -(ax * a[0] + az * a[2]) / s / G);
    side = Math.max(side, Math.abs(ax * a[2] - az * a[0]) / s / G);
  }
  return { brake, side };
}

interface Script {
  readonly pad?: (tick: number) => Pad;
  readonly strikes?: (tick: number) => readonly Strike[];
  readonly cameraYaw?: (tick: number) => Radians;
  readonly look?: Vec3;
}

interface Row {
  readonly tick: number;
  readonly step: HeroStep;
  /** Where the capsule stands after this tick, on open flat ground. */
  readonly pos: Vec3;
}

/** The hero on open flat ground: the capsule moves exactly as wanted, so every number here is the controller's. */
function play(ticks: number, s: Script = {}, def: ResolvedHero = RAM, from: HeroState = initHero(0, 0)): Row[] {
  let state = from;
  let pos: Vec3 = [0, 0, 0];
  const rows: Row[] = [];
  for (let tick = 0; tick < ticks; tick += 1) {
    const step = stepHero(state, input(tick, s.pad?.(tick)), {
      tick, def, cameraYaw: s.cameraYaw?.(tick) ?? 0, pos, grounded: true, strikes: s.strikes?.(tick) ?? [], look: s.look ?? null,
    });
    pos = [pos[0] + step.want[0] * DT, 0, pos[2] + step.want[2] * DT];
    state = { ...step.state, vel: step.want };
    rows.push({ tick, step, pos });
  }
  return rows;
}

const forward = { stick: [0, 1] } as const;

describe('the hero answers on the tick the input arrives', () => {
  it('a stick push moves him on its own tick', () => {
    const rows = play(30, { pad: (t) => (t >= 10 ? forward : {}) });
    expect(speedOf(rows[9]!.step.want)).toBe(0);
    expect(rows[10]!.step.want[2]).toBeGreaterThan(0.8);
  });

  it('B dashes and A draws the bow on the tick they are pressed', () => {
    const b = play(12, { pad: (t) => ({ pressed: t === 10 ? ['b'] : [] }) });
    expect(b[10]!.step.events).toContain('dash');
    expect(speedOf(b[10]!.step.want)).toBeGreaterThan(RAM.move.sprint);
    const a = play(12, { pad: (t) => ({ pressed: t === 10 ? ['a'] : [] }) });
    expect(a[10]!.step.events).toContain('attack');
    expect(a[10]!.step.act?.clip.name).toBe('bow_draw');
  });
});

describe('running', () => {
  it('reaches 90% of run speed from rest in 0.2 to 0.25 s: quick, with weight', () => {
    const rows = play(60, { pad: () => forward });
    const t = rows.findIndex((r) => speedOf(r.step.want) >= 0.9 * RAM.move.run) + 1;
    expect(t * DT).toBeGreaterThanOrEqual(0.2);
    expect(t * DT).toBeLessThanOrEqual(0.25);
  });

  it('runs at 5.6 m/s and sprints at 7.8 m/s', () => {
    expect(speedOf(play(90, { pad: () => forward }).at(-1)!.step.want)).toBeCloseTo(5.6, 3);
    const held = play(120, { pad: (t) => ({ ...forward, pressed: t === 0 ? ['b'] : [], held: ['b'] }) });
    expect(held.at(-1)!.step.state.action).toEqual({ kind: 'move', sprint: true });
    expect(speedOf(held.at(-1)!.step.want)).toBeCloseTo(7.8, 3);
  });

  it('stops from a run in coastDistance, about 0.63 m, within 0.3 s, braking no harder than 2.5 g, and comes to rest', () => {
    const rows = play(240, { pad: (t) => (t < 90 ? forward : {}) }).slice(89);
    const slid = rows.at(-1)!.pos[2] - rows[0]!.pos[2];
    expect(slid).toBeCloseTo(coastDistance(RAM.move, RAM.move.run), 6);
    expect(slid).toBeGreaterThan(0.55);
    expect(slid).toBeLessThan(0.7);
    expect(rows.findIndex((r) => speedOf(r.step.want) === 0) * DT).toBeLessThanOrEqual(0.3);
    expect(accelG(rows).brake).toBeLessThanOrEqual(2.5 + 1e-9);
  });

  it('reverses 180 degrees by planting: brakes along his heading at 2.5 g, pivots as he stops, faces back by 0.4 s, runs back at 90% by 0.55 s', () => {
    const rows = play(180, { pad: (t) => (t < 90 ? forward : { stick: [0, -1] }) }).slice(89);
    const braking = rows.slice(0, rows.findIndex((r) => r.step.want[2] <= 0));
    expect(Math.max(...braking.map((r) => Math.abs(r.step.want[0])))).toBeLessThan(1e-9);
    expect(accelG(braking).brake).toBeLessThanOrEqual(2.5 + 1e-9);
    const faced = rows.findIndex((r) => Math.abs(wrapAngle(r.step.state.facing - Math.PI)) < deg(10));
    const back = rows.findIndex((r) => -r.step.want[2] >= 0.9 * RAM.move.run);
    expect(braking.length * DT).toBeGreaterThan(0.2);
    expect(faced * DT).toBeLessThanOrEqual(0.4);
    expect(back * DT).toBeLessThanOrEqual(0.55);
    // He turns on the spot: until he faces within pivotHold of the stick he creeps toward it no faster than pivotCreep.
    const pivot = rows.slice(braking.length).filter((r) => Math.abs(wrapAngle(r.step.state.facing - Math.PI)) > RAM.move.pivotHold);
    expect(pivot.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...pivot.map((r) => speedOf(r.step.want)))).toBeLessThanOrEqual(RAM.move.pivotCreep + 1e-9);
  });

  it('carves a 90 degree turn at full speed inside 2.5 g sideways, on a 1.3 m radius, and faces the new way within 0.45 s', () => {
    const rows = play(180, { pad: (t) => (t < 90 ? forward : { stick: [1, 0] }) }).slice(89);
    expect(Math.min(...rows.map((r) => speedOf(r.step.want)))).toBeGreaterThan(0.99 * RAM.move.run);
    expect(accelG(rows).side).toBeLessThanOrEqual(2.5 + 1e-6);
    expect(RAM.move.run ** 2 / RAM.move.maxTurn).toBeCloseTo(1.28, 2);
    const faced = rows.findIndex((r) => Math.abs(wrapAngle(r.step.state.facing + Math.PI / 2)) < deg(10));
    expect(faced * DT).toBeGreaterThan(0.25);
    expect(faced * DT).toBeLessThanOrEqual(0.45);
  });

  it('the stick reads against the camera: right is the camera’s right, forward is away from it', () => {
    const yaw = deg(30);
    const right = play(60, { pad: () => ({ stick: [1, 0] }), cameraYaw: () => yaw }).at(-1)!.step.want;
    const away = play(60, { pad: () => forward, cameraYaw: () => yaw }).at(-1)!.step.want;
    const camForward = [Math.sin(yaw), Math.cos(yaw)], camRight = [-Math.cos(yaw), Math.sin(yaw)];
    expect((right[0] * camRight[0]! + right[2] * camRight[1]!) / RAM.move.run).toBeCloseTo(1, 3);
    expect((away[0] * camForward[0]! + away[2] * camForward[1]!) / RAM.move.run).toBeCloseTo(1, 3);
  });

  it('a camera swinging round a held straight run does not bend it; a swing of the stick past 35° or an orbit re-reads it', () => {
    const swing = (t: number) => (t < 30 ? 0 : Math.min(deg(60), (t - 30) * deg(2)));
    const straight = play(120, { pad: () => forward, cameraYaw: swing });
    expect(Math.atan2(straight.at(-1)!.step.want[0], straight.at(-1)!.step.want[2])).toBeCloseTo(0, 6);

    const nudged = play(120, { pad: (t) => ({ stick: t < 90 ? [0, 1] : [Math.sin(deg(40)), Math.cos(deg(40))] }), cameraYaw: swing });
    expect(wrapAngle(Math.atan2(nudged.at(-1)!.step.want[0], nudged.at(-1)!.step.want[2]) - (deg(60) - deg(40)))).toBeCloseTo(0, 2);

    const orbit = play(120, { pad: (t) => ({ ...forward, held: t >= 30 ? ['r'] : [] }), cameraYaw: swing });
    expect(Math.atan2(orbit.at(-1)!.step.want[0], orbit.at(-1)!.step.want[2])).toBeCloseTo(deg(60), 2);
  });
});

describe('the dash', () => {
  const dashAt = (t0: number, pad: Pad = forward) => play(t0 + 40, { pad: (t) => ({ ...pad, pressed: t === t0 ? ['b'] : [] }) });

  it('covers 4.2 m in 18 ticks (0.3 s), then runs on from where it ends', () => {
    const rows = dashAt(60, {});
    const dashing = rows.filter((r) => r.step.state.action.kind === 'dash');
    expect(dashing.map((r) => r.tick)).toEqual(Array.from({ length: 18 }, (_, i) => 60 + i));
    expect(rows[77]!.pos[2] - rows[59]!.pos[2]).toBeCloseTo(4.2, 6);
    expect(rows[78]!.step.state.action.kind).toBe('move');
  });

  it('a strike on dash ticks 2 to 13 is dodged; on tick 1 or 14 it lands', () => {
    const t0 = 60;
    const outcome = (k: number) => {
      const rows = play(t0 + 30, {
        pad: (t) => ({ ...forward, pressed: t === t0 ? ['b'] : [] }),
        strikes: (t) => (t === t0 + k ? [{ at: [0, 1, 0], radius: 100, power: 1 }] : []),
      });
      return rows[t0 + k]!.step.events.find((e) => e === 'dodged' || e === 'hurt');
    };
    expect(outcome(1)).toBe('hurt');
    for (let k = 2; k <= 13; k += 1) expect(outcome(k)).toBe('dodged');
    expect(outcome(14)).toBe('hurt');
  });

  it('a hit knocks him back from the strike and holds him 0.6 s, the hurt clip’s length', () => {
    const rows = play(90, { pad: () => forward, strikes: (t) => (t === 30 ? [{ at: [0, 1, -1], radius: 100, power: 1 }] : []) });
    const hurt = rows.filter((r) => r.step.state.action.kind === 'hurt');
    expect(hurt.map((r) => r.tick)).toEqual(Array.from({ length: 36 }, (_, i) => 30 + i));
    expect(rows[30]!.step.act?.clip.name).toBe('hurt');
    expect(rows[30]!.step.state.vel[2]).toBeCloseTo(5, 6);
  });
});

describe('the bow', () => {
  const tapA = (t0: number) => (t: number): Pad => ({ pressed: t === t0 ? ['a'] : [] });

  it('looses the arrow 20 ticks after A, at what he looks at, and plants him meanwhile', () => {
    const post: Vec3 = [6, 1.4, 9];
    const rows = play(60, { pad: tapA(10), look: post });
    const shot = rows.filter((r) => r.step.hit !== null);
    expect(shot.map((r) => r.tick)).toEqual([30]);
    const hit = shot[0]!.step.hit!;
    expect(hit.kind).toBe('ray');
    if (hit.kind === 'ray') expect(Math.atan2(hit.dir[0], hit.dir[2])).toBeCloseTo(Math.atan2(6, 9), 6);
    expect(Math.abs(wrapAngle(rows[29]!.step.state.facing - Math.atan2(6, 9)))).toBeLessThan(deg(2));
  });

  it('B cuts Ram’s draw on the tick it is pressed', () => {
    const rows = play(40, { pad: (t) => ({ pressed: t === 10 ? ['a'] : t === 16 ? ['b'] : [] }) });
    expect(rows[16]!.step.state.action.kind).toBe('dash');
    expect(rows[16]!.step.events).toEqual(['dash']);
  });

  // A bow whose dash windows open late: 0.2 s into the draw, and at a release 0.25 s into the second clip.
  const late = resolveHero(
    defineHero({
      file: 'rama',
      clips: { bow_draw: { need: 'required' }, bow_release: { need: 'required' } },
      dash: ram.dash,
      attack: [
        { clip: 'bow_draw', active: null, dashCancel: [0.2, 'end'], moveCancel: 'end', next: { on: 'auto' } },
        { clip: 'bow_release', active: { event: 'release' }, reach: { kind: 'ray', range: 30 }, dashCancel: [{ event: 'release' }, 'end'], moveCancel: 'end' },
      ],
    }),
    character({ bow_release: { events: { release: 0.25 } } }),
  );

  it('B outside the dash window is buffered and fires on the tick the window opens', () => {
    // A at 10: the draw runs ticks 10-29, its window opens at t = 0.2 s, tick 22. B at 16 waits 6 ticks.
    const rows = play(40, { pad: (t) => ({ pressed: t === 10 ? ['a'] : t === 16 ? ['b'] : [] }) }, late);
    expect(rows[16]!.step.events).toEqual(['buffered']);
    expect(rows.slice(17, 22).every((r) => r.step.state.action.kind === 'attack')).toBe(true);
    expect(rows[22]!.step.state.action.kind).toBe('dash');
  });

  it('a buffered press lives 9 ticks (150 ms) and no longer', () => {
    // The release step runs from tick 30 and its window opens at the release, tick 45. B 9 ticks before still fires.
    const at = (b: number) => play(60, { pad: (t) => ({ pressed: t === 10 ? ['a'] : t === b ? ['b'] : [] }) }, late);
    const fired = at(36);
    expect(fired[36]!.step.events).toEqual(['buffered']);
    expect(fired[44]!.step.state.action.kind).toBe('attack');
    expect(fired[45]!.step.state.action.kind).toBe('dash');
    const lost = at(35);
    expect(lost[35]!.step.events).toEqual(['buffered']);
    expect(lost.slice(35).some((r) => r.step.state.action.kind === 'dash')).toBe(false);
  });
});

describe('loading a hero', () => {
  it('names the hero file, the step and the event when a window points at an event the sidecar lacks', () => {
    expect(() => resolveHero(ram, character({ bow_release: { events: {} } }))).toThrow(/rama: attack step 1 names event "release", which clip "bow_release" in rama.json lacks/);
  });
});
