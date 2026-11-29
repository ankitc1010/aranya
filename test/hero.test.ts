import { describe, expect, it } from 'vitest';


import ram from '../src/heroes/ram-combat';
import { createHeroBrain, type RamMove } from '../src/sim/combat/hero-brain';
import { initAct, stepAct, type ActOut, type ActState } from '../src/sim/combat/moves';
import { NO_ORDERS, type ActorId, type Body } from '../src/sim/combat/actor';
import { DEFAULT_SETTINGS } from '../src/sim/combat/controls';
import { buildCover } from '../src/sim/combat/cover';
import { coastDistance, MOVE } from '../src/sim/move';
import { DT, springAngle, wrapAngle, type Radians, type Vec3 } from '../src/sim/math';
import { input, type Pad } from './hero-fixture';

/**
 * Ram's locomotion as the player drives it: his brain reads the pad against the camera, and stepAct runs the velocity
 * law. On open flat ground the capsule moves exactly as wanted, so every number here is the controller's.
 */
const RAM = { move: MOVE };
const deg = (d: number) => (d * Math.PI) / 180;
const speedOf = (v: Vec3) => Math.hypot(v[0], v[2]);
const G = 9.81;

/** The largest braking and sideways accelerations over a run of rows, in g, from tick-to-tick velocity. */
function accelG(rows: readonly Row[]): { brake: number; side: number } {
  let brake = 0, side = 0;
  for (let i = 1; i < rows.length; i += 1) {
    const a = rows[i - 1]!.want, b = rows[i]!.want;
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
  readonly cameraYaw?: (tick: number) => Radians;
}

interface Row {
  readonly tick: number;
  readonly out: ActOut<RamMove>;
  readonly want: Vec3;
  readonly facing: Radians;
  /** Where the capsule stands after this tick, on open flat ground. */
  readonly pos: Vec3;
}

const NO_COVER = buildCover([], []);

function play(ticks: number, s: Script = {}): Row[] {
  const brain = createHeroBrain();
  let act: ActState<RamMove> = initAct<RamMove>();
  let body: Body = { pos: [0, 0, 0], vel: [0, 0, 0], facing: 0, facingVel: 0, grounded: true, cover: null };
  const rows: Row[] = [];
  for (let tick = 0; tick < ticks; tick += 1) {
    const yaw = s.cameraYaw?.(tick) ?? 0;
    const vitals = { health: 100, poise: 60, lastHit: -Infinity, state: { kind: 'up' } } as const;
    if (brain.kind !== 'hero') throw new Error('the hero brain');
    const intent = brain.decide({
      self: 1 as ActorId, body, vitals, act, last: null, cover: NO_COVER, percept: { hostiles: [], threats: [] }, orders: NO_ORDERS, time: tick * DT,
      input: input(tick, s.pad?.(tick)), settings: DEFAULT_SETTINGS, view: { yaw, pitch: -0.24, eye: [0, 2.6, -4.4] }, targets: [],
    });
    const out = stepAct(act, { kit: ram, intent, incoming: [], vitals, body, dt: { body: DT, upper: DT }, time: tick * DT, tick, target: null, landed: [] });
    const [facing, facingVel] = out.facing.goal === null ? [body.facing, 0] : springAngle(body.facing, body.facingVel, out.facing.goal, out.facing.halflife, DT);
    const pos: Vec3 = [body.pos[0] + out.want[0] * DT, 0, body.pos[2] + out.want[2] * DT];
    body = { ...body, pos, vel: out.want, facing, facingVel };
    act = out.state;
    rows.push({ tick, out, want: out.want, facing, pos });
  }
  return rows;
}

const forward = { stick: [0, 1] } as const;

describe('the hero answers on the tick the input arrives', () => {
  it('a stick push moves him on its own tick', () => {
    const rows = play(30, { pad: (t) => (t >= 10 ? forward : {}) });
    expect(speedOf(rows[9]!.want)).toBe(0);
    expect(rows[10]!.want[2]).toBeGreaterThan(0.8);
  });

  it('B rolls and A quick-draws on the tick they are pressed', () => {
    const b = play(12, { pad: (t) => ({ pressed: t === 10 ? ['b'] : [] }) });
    expect(b[10]!.out.state.body?.move).toBe('roll');
    expect(speedOf(b[10]!.want)).toBeGreaterThan(RAM.move.sprint);
    const a = play(12, { pad: (t) => ({ pressed: t === 10 ? ['a'] : [] }) });
    expect(a[10]!.out.state.upper?.move).toBe('quickDraw');
  });
});

describe('running', () => {
  it('reaches 90% of run speed from rest in 0.2 to 0.25 s: quick, with weight', () => {
    const rows = play(60, { pad: () => forward });
    const t = rows.findIndex((r) => speedOf(r.want) >= 0.9 * RAM.move.run) + 1;
    expect(t * DT).toBeGreaterThanOrEqual(0.2);
    expect(t * DT).toBeLessThanOrEqual(0.25);
  });

  it('runs at 5.6 m/s and sprints at 7.8 m/s', () => {
    expect(speedOf(play(90, { pad: () => forward }).at(-1)!.want)).toBeCloseTo(5.6, 3);
    const held = play(120, { pad: (t) => ({ ...forward, pressed: t === 0 ? ['b'] : [], held: ['b'] }) });
    expect(held.at(-1)!.out.state.body).toBeNull();
    expect(held.at(-1)!.out.motion.body).toMatchObject({ kind: 'loco', stance: 'sprint' });
    expect(speedOf(held.at(-1)!.want)).toBeCloseTo(7.8, 3);
  });

  it('stops from a run in coastDistance, about 0.63 m, within 0.3 s, braking no harder than 2.5 g, and comes to rest', () => {
    const rows = play(240, { pad: (t) => (t < 90 ? forward : {}) }).slice(89);
    const slid = rows.at(-1)!.pos[2] - rows[0]!.pos[2];
    expect(slid).toBeCloseTo(coastDistance(RAM.move, RAM.move.run), 6);
    expect(slid).toBeGreaterThan(0.55);
    expect(slid).toBeLessThan(0.7);
    expect(rows.findIndex((r) => speedOf(r.want) === 0) * DT).toBeLessThanOrEqual(0.3);
    expect(accelG(rows).brake).toBeLessThanOrEqual(2.5 + 1e-9);
  });

  it('reverses 180 degrees by planting: brakes along his heading at 2.5 g, pivots as he stops, faces back by 0.4 s, runs back at 90% by 0.55 s', () => {
    const rows = play(180, { pad: (t) => (t < 90 ? forward : { stick: [0, -1] }) }).slice(89);
    const braking = rows.slice(0, rows.findIndex((r) => r.want[2] <= 0));
    expect(Math.max(...braking.map((r) => Math.abs(r.want[0])))).toBeLessThan(1e-9);
    expect(accelG(braking).brake).toBeLessThanOrEqual(2.5 + 1e-9);
    const faced = rows.findIndex((r) => Math.abs(wrapAngle(r.facing - Math.PI)) < deg(10));
    const back = rows.findIndex((r) => -r.want[2] >= 0.9 * RAM.move.run);
    expect(braking.length * DT).toBeGreaterThan(0.2);
    expect(faced * DT).toBeLessThanOrEqual(0.4);
    expect(back * DT).toBeLessThanOrEqual(0.55);
    // He turns on the spot: until he faces within pivotHold of the stick he creeps toward it no faster than pivotCreep.
    const pivot = rows.slice(braking.length).filter((r) => Math.abs(wrapAngle(r.facing - Math.PI)) > RAM.move.pivotHold);
    expect(pivot.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...pivot.map((r) => speedOf(r.want)))).toBeLessThanOrEqual(RAM.move.pivotCreep + 1e-9);
  });

  it('carves a 90 degree turn at full speed inside 2.5 g sideways, on a 1.3 m radius, and faces the new way within 0.45 s', () => {
    const rows = play(180, { pad: (t) => (t < 90 ? forward : { stick: [1, 0] }) }).slice(89);
    expect(Math.min(...rows.map((r) => speedOf(r.want)))).toBeGreaterThan(0.99 * RAM.move.run);
    expect(accelG(rows).side).toBeLessThanOrEqual(2.5 + 1e-6);
    expect(RAM.move.run ** 2 / RAM.move.maxTurn).toBeCloseTo(1.28, 2);
    const faced = rows.findIndex((r) => Math.abs(wrapAngle(r.facing + Math.PI / 2)) < deg(10));
    expect(faced * DT).toBeGreaterThan(0.25);
    expect(faced * DT).toBeLessThanOrEqual(0.45);
  });

  it('the stick reads against the camera: right is the camera’s right, forward is away from it', () => {
    const yaw = deg(30);
    const right = play(60, { pad: () => ({ stick: [1, 0] }), cameraYaw: () => yaw }).at(-1)!.want;
    const away = play(60, { pad: () => forward, cameraYaw: () => yaw }).at(-1)!.want;
    const camForward = [Math.sin(yaw), Math.cos(yaw)], camRight = [-Math.cos(yaw), Math.sin(yaw)];
    expect((right[0] * camRight[0]! + right[2] * camRight[1]!) / RAM.move.run).toBeCloseTo(1, 3);
    expect((away[0] * camForward[0]! + away[2] * camForward[1]!) / RAM.move.run).toBeCloseTo(1, 3);
  });

  it('a camera swinging round a held straight run does not bend it; a swing of the stick past 35° or an orbit re-reads it', () => {
    const swing = (t: number) => (t < 30 ? 0 : Math.min(deg(60), (t - 30) * deg(2)));
    const straight = play(120, { pad: () => forward, cameraYaw: swing });
    expect(Math.atan2(straight.at(-1)!.want[0], straight.at(-1)!.want[2])).toBeCloseTo(0, 6);

    const nudged = play(120, { pad: (t) => ({ stick: t < 90 ? [0, 1] : [Math.sin(deg(40)), Math.cos(deg(40))] }), cameraYaw: swing });
    expect(wrapAngle(Math.atan2(nudged.at(-1)!.want[0], nudged.at(-1)!.want[2]) - (deg(60) - deg(40)))).toBeCloseTo(0, 2);

    const orbit = play(120, { pad: (t) => ({ ...forward, held: t >= 30 ? ['r'] : [] }), cameraYaw: swing });
    expect(Math.atan2(orbit.at(-1)!.want[0], orbit.at(-1)!.want[2])).toBeCloseTo(deg(60), 2);
  });
});
