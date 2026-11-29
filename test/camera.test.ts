import { describe, expect, it } from 'vitest';


import { CAMERA, initCamera, shapeOf, stepCamera, viewOf, type CameraControl, type CameraRig, type CameraShape, type CameraSubject, type CameraView } from '../src/sim/camera';
import { LENS } from '../src/sim/combat/lens';
import { DT, wrapAngle, type Vec3 } from '../src/sim/math';
import type { Sweep } from '../src/sim/physics';

const HEIGHT = 1.8225;
const deg = (d: number) => (d * Math.PI) / 180;

/** An axis-aligned box. Analytic walls let the camera run without Rapier. */
interface Box {
  readonly min: Vec3;
  readonly max: Vec3;
}

/** Ray from→to against each box grown by r (slabs): the first fraction of the way that touches one. */
function boxes(walls: () => readonly Box[]): Sweep {
  return {
    sweep(from, to, r) {
      let best: number | null = null;
      for (const b of walls()) {
        let lo = 0, hi = 1;
        for (let i = 0; i < 3; i += 1) {
          const d = to[i]! - from[i]!, a = b.min[i]! - r, c = b.max[i]! + r;
          if (Math.abs(d) < 1e-12) {
            if (from[i]! < a || from[i]! > c) { lo = 2; break; }
            continue;
          }
          const t1 = (a - from[i]!) / d, t2 = (c - from[i]!) / d;
          lo = Math.max(lo, Math.min(t1, t2));
          hi = Math.min(hi, Math.max(t1, t2));
        }
        if (lo <= hi && lo <= 1 && (best === null || lo < best)) best = lo;
      }
      return best;
    },
  };
}
const open = boxes(() => []);

/** Whether the straight line from a to b passes through any of the boxes. */
function blocked(a: Vec3, b: Vec3, walls: readonly Box[]): boolean {
  return boxes(() => walls).sweep(a, b, 0) !== null;
}

interface Tick {
  readonly rig: CameraRig;
  readonly view: CameraView;
  readonly hero: CameraSubject;
}

/** What the player does to the view on a tick: turn it by this many radians a second (positive turns left), or nothing. */
type Turn = (t: number, rig: CameraRig) => CameraControl;
const still: Turn = () => ({ look: null });
const turning = (rate: number, until = Infinity): Turn => (t, rig) => (t < until ? { look: { yaw: rig.yaw + rate * DT, pitch: rig.pitch } } : { look: null });
/** The slice's orbit rate, 2.6 rad/s: the look drag of a quick thumb. */
const ORBIT = 2.6;

/** The camera following a hero that moves as `move` says, one 60 Hz tick at a time. */
function follow(ticks: number, move: (t: number) => { vel: Vec3; facing?: number }, turn: Turn = still, sweep: Sweep = open, start: Vec3 = [0, 0, 0], rig0Yaw = 0, shape: CameraShape = shapeOf(CAMERA)): Tick[] {
  let pos = start;
  let rig = initCamera({ pos, vel: [0, 0, 0], facing: rig0Yaw, height: HEIGHT }, CAMERA);
  const out: Tick[] = [];
  for (let t = 0; t < ticks; t += 1) {
    const m = move(t);
    pos = [pos[0] + m.vel[0] * DT, pos[1] + m.vel[1] * DT, pos[2] + m.vel[2] * DT];
    const hero: CameraSubject = { pos, vel: m.vel, facing: m.facing ?? Math.atan2(m.vel[0], m.vel[2]), height: HEIGHT };
    rig = stepCamera(rig, hero, turn(t, rig), sweep, CAMERA, shape, DT);
    out.push({ rig, view: viewOf(rig, CAMERA, shape), hero });
  }
  return out;
}

const shoulder = (h: CameraSubject): Vec3 => [h.pos[0], h.pos[1] + CAMERA.pivot * h.height, h.pos[2]];
const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const lookYaw = (v: CameraView) => Math.atan2(v.target[0] - v.eye[0], v.target[2] - v.eye[2]);

/** Where a world point lands down the view, 0 at the top edge and 1 at the bottom. */
function down(v: CameraView, p: Vec3): number {
  const f = norm(sub(v.target, v.eye));
  const r = norm(cross(f, [0, 1, 0]));
  const u = cross(r, f);
  const d = sub(p, v.eye);
  return (1 - dot(d, u) / (dot(d, f) * Math.tan(v.fovY / 2))) / 2;
}
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / l, a[1] / l, a[2] / l];
};

describe('the camera', () => {
  it('frames him as the owner’s clip does: feet 78% down, head 43%, a third of the view tall, horizon at 26%', () => {
    const v = follow(120, () => ({ vel: [0, 0, 0], facing: 0 })).at(-1)!.view;
    expect(down(v, [0, 0, 0])).toBeCloseTo(0.78, 2);
    expect(down(v, [0, HEIGHT, 0])).toBeCloseTo(0.43, 2);
    expect(down(v, [0, v.eye[1] - 0.001, 2000])).toBeCloseTo(0.265, 2);
    expect(v.eye[1] - HEIGHT).toBeGreaterThan(0.5);
    expect(v.eye[1] - HEIGHT).toBeLessThan(1);
  });

  it('pulls the arm in on the tick a wall appears behind him, and eases back out once it is gone', () => {
    let walls: Box[] = [];
    const sweep = boxes(() => walls);
    const ticks = follow(150, (t) => {
      walls = t >= 30 && t < 60 ? [{ min: [-3, 0, -3.2], max: [3, 4, -2.9] }] : [];
      return { vel: [0, 0, 0], facing: 0 };
    }, still, sweep);
    const arm = ticks.map((k) => dist(k.view.eye, shoulder(k.hero)));
    expect(arm[29]).toBeCloseTo(CAMERA.arm, 2);
    expect(arm[30]).toBeLessThan(2.9);
    expect(ticks[30]!.view.eye[2]).toBeGreaterThan(-2.9 + CAMERA.collide.radius);
    expect(arm[61]! - arm[59]!).toBeLessThan(0.25);
    const back = arm.findIndex((a, i) => i >= 60 && a > 0.95 * CAMERA.arm);
    expect((back - 60) * DT).toBeGreaterThan(0.3);
    expect((back - 60) * DT).toBeLessThan(1.2);
  });

  it('never has a wall between his shoulder and the lens while he runs past one and the player turns the view through it', () => {
    // A long wall on his left. He runs along it, then stops, while a look drag swings the arm round through it twice.
    const walls: Box[] = [{ min: [0.8, 0, -20], max: [1.3, 5, 40] }];
    const ticks = follow(300, (t) => ({ vel: t < 120 ? [0, 0, 4] : [0, 0, 0], facing: 0 }), (t, rig) => (t > 20 ? turning(-ORBIT)(t, rig) : { look: null }), boxes(() => walls), [0, 0, -2]);
    let pulled = 0;
    for (const k of ticks) {
      expect(blocked(shoulder(k.hero), k.view.eye, walls)).toBe(false);
      if (dist(k.view.eye, shoulder(k.hero)) < CAMERA.arm - 0.5) pulled += 1;
    }
    expect(pulled).toBeGreaterThan(20);
  });

  it('swings in behind a hero who runs straight for a second', () => {
    const ticks = follow(90, () => ({ vel: [5.6, 0, 0] }));
    const off = (k: Tick) => Math.abs(wrapAngle(lookYaw(k.view) - Math.PI / 2));
    expect(off(ticks[0]!)).toBeGreaterThan(deg(80));
    expect(off(ticks[59]!)).toBeLessThan(deg(10));
  });

  it('never swings round a hero who runs at it', () => {
    const ticks = follow(120, () => ({ vel: [0, 0, -5.6] }));
    expect(Math.abs(wrapAngle(lookYaw(ticks.at(-1)!.view)))).toBeLessThan(deg(1));
  });

  it('turns the view exactly as the player steers it, right and left, and a turn holds off the recentre for 0.8 s', () => {
    const r = follow(60, () => ({ vel: [0, 0, 0], facing: 0 }), turning(-ORBIT)).at(-1)!.view;
    const right = norm(cross([0, 0, 1], [0, 1, 0]));
    expect(dot(norm(sub(r.target, r.eye)), right)).toBeGreaterThan(0.5);
    expect(wrapAngle(lookYaw(r))).toBeCloseTo(wrapAngle(-ORBIT * 60 * DT), 6);
    const l = follow(60, () => ({ vel: [0, 0, 0], facing: 0 }), turning(ORBIT)).at(-1)!.view;
    expect(wrapAngle(lookYaw(l))).toBeCloseTo(-wrapAngle(lookYaw(r)), 6);

    // He runs to the camera's right; the player swings the view a little and lets go. The recentre waits 0.8 s.
    const held = follow(150, () => ({ vel: [-5.6, 0, 0] }), turning(ORBIT, 10));
    const yawAt = (t: number) => lookYaw(held[t]!.view);
    expect(Math.abs(wrapAngle(yawAt(56) - yawAt(40)))).toBeLessThan(deg(0.5));
    expect(Math.abs(wrapAngle(yawAt(80) - yawAt(60)))).toBeGreaterThan(deg(5));
    expect(Math.abs(wrapAngle(yawAt(149) + Math.PI / 2))).toBeLessThan(deg(15));
  });

  it('the shoulder lens sits the eye its LENS shoulder to the right on its arm, looking along the aim with no lag', () => {
    const s = LENS.modes.shoulder;
    const aim = { yaw: deg(30), pitch: deg(-5) };
    const k = follow(30, () => ({ vel: [0, 0, 0], facing: 0 }), () => ({ look: aim }), open, [0, 0, 0], 0, s).at(-1)!;
    const f = norm(sub(k.view.target, k.view.eye));
    expect(Math.atan2(f[0], f[2])).toBeCloseTo(aim.yaw, 6);
    expect(Math.asin(f[1])).toBeCloseTo(aim.pitch, 6);
    const right = norm(cross(f, [0, 1, 0]));
    const d = sub(shoulder(k.hero), k.view.eye);
    expect(-dot(d, right)).toBeCloseTo(s.shoulder, 2);
    expect(dot(d, f)).toBeCloseTo(s.arm, 1);
    expect(k.view.fovY).toBe(s.fovY);
  });

  it('leads him when he runs across the view: he sits back from the centre, on the side he comes from', () => {
    const k = follow(30, () => ({ vel: [-5.6, 0, 0] })).at(-1)!;
    const f = norm(sub(k.view.target, k.view.eye));
    const right = norm(cross(f, [0, 1, 0]));
    const d = sub(shoulder(k.hero), k.view.eye);
    expect(dot(d, right) / dot(d, f)).toBeLessThan(-0.08);
  });

  it.each([['follow', LENS.modes.follow], ['shoulder', LENS.modes.shoulder]] as const)('the %s lens puts his right shoulder left of the view’s centre line, clear of the crosshair', (_, shape) => {
    const k = follow(60, () => ({ vel: [0, 0, 0], facing: 0 }), () => ({ look: { yaw: 0, pitch: CAMERA.pitch } }), open, [0, 0, 0], 0, shape).at(-1)!;
    const f = norm(sub(k.view.target, k.view.eye));
    const right = norm(cross(f, [0, 1, 0]));
    const d = sub([0.25 * right[0] + k.hero.pos[0], k.hero.pos[1] + CAMERA.pivot * HEIGHT, 0.25 * right[2] + k.hero.pos[2]], k.view.eye);
    expect(dot(d, right) / dot(d, f)).toBeLessThan(-0.05);
  });
});
