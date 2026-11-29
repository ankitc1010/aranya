import type { Character, Clip, Interval, Joint, Leg, Rig } from '../../src/sim/character';
import { createPose, maxJointAngle, mulQuat, rotateVec, type Pose } from '../../src/sim/pose';

/**
 * An in-memory Character with C1's bone layout (rama.json: 48 joints, Blender-style frames where each bone points
 * along its local +Y) and the legs of a 1.8 m man. Its clips are procedural: each frame is designed in character
 * space (feet, hips, spine) and the legs are solved by the analytic hinge solver below, which shares no code with
 * src/sim/anim. So a planted foot's path, the contact intervals, speed and stride are known by construction, and
 * `test/anim-fixture.test.ts` checks them again through `forward`.
 *
 * Gait figures follow C1's sidecar: walk 0.77 m/s over 1.0 s, run 3.06 m/s over 0.667 s (stride 2.04 m), sprint
 * 4.29 m/s over 0.6 s. Each gait's left foot lands at its own phase0, as C1's do.
 */

export const NAMES = [
  'root', 'hips', 'spine', 'chest', 'neck', 'head',
  'upperarm_L', 'forearm_L', 'hand_L', 'thumb1_L', 'thumb2_L', 'thumb3_L', 'index1_L', 'index2_L', 'index3_L',
  'middle1_L', 'middle2_L', 'middle3_L', 'ring1_L', 'ring2_L', 'ring3_L', 'little1_L', 'little2_L', 'little3_L',
  'thigh_L', 'shin_L', 'foot_L',
  'upperarm_R', 'forearm_R', 'hand_R', 'thumb1_R', 'thumb2_R', 'thumb3_R', 'index1_R', 'index2_R', 'index3_R',
  'middle1_R', 'middle2_R', 'middle3_R', 'ring1_R', 'ring2_R', 'ring3_R', 'little1_R', 'little2_R', 'little3_R',
  'thigh_R', 'shin_R', 'foot_R',
] as const;

const PARENTS = [-1, 0, 1, 2, 3, 4, 3, 6, 7, 8, 9, 10, 8, 12, 13, 8, 15, 16, 8, 18, 19, 8, 21, 22, 1, 24, 25, 3, 27, 28, 29, 30, 31, 29, 33, 34, 29, 36, 37, 29, 39, 40, 29, 42, 43, 1, 45, 46];

const J = NAMES.length;
const id = (n: (typeof NAMES)[number]): Joint => NAMES.indexOf(n) as Joint;
export const BONE = Object.fromEntries(NAMES.map((n, i) => [n, i as Joint])) as Record<(typeof NAMES)[number], Joint>;

export const HIPS_Y = 0.943;
const HIP_OFFSET: readonly [number, number, number] = [0.07, -0.034, 0];
export const UPPER = 0.4234;
export const LOWER = 0.4008;
export const ANKLE = HIPS_Y + HIP_OFFSET[1] - UPPER - LOWER;
const REACH = UPPER + LOWER;
const FPS = 60;

type Q = [number, number, number, number];
type V = [number, number, number];

const qx = (a: number): Q => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
const qy = (a: number): Q => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
const qz = (a: number): Q => [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
function qm(...qs: Q[]): Q {
  const out = new Float32Array(4);
  const acc = new Float32Array([0, 0, 0, 1]);
  for (const q of qs) {
    mulQuat(acc, 0, Float32Array.from(q), 0, out, 0);
    acc.set(out);
  }
  return [acc[0]!, acc[1]!, acc[2]!, acc[3]!];
}
const qinv = (q: Q): Q => [-q[0], -q[1], -q[2], q[3]];
function qv(q: Q, v: V): V {
  const out = new Float32Array(3);
  rotateVec(Float32Array.from(q), 0, v[0], v[1], v[2], out, 0);
  return [out[0]!, out[1]!, out[2]!];
}
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V): number => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V): V => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Rotation matrix with columns c0, c1, c2 to a quaternion. */
function fromColumns(c0: V, c1: V, c2: V): Q {
  const m00 = c0[0], m10 = c0[1], m20 = c0[2], m01 = c1[0], m11 = c1[1], m21 = c1[2], m02 = c2[0], m12 = c2[1], m22 = c2[2];
  const tr = m00 + m11 + m22;
  let q: Q;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4];
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s];
  }
  const l = Math.hypot(...q);
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

/* ---------------------------------------------------------------------------------------------------------------- */

const REST_POS: Record<string, V> = {
  hips: [0, HIPS_Y, 0], spine: [0, 0.142, 0], chest: [0, 0.068, 0], neck: [0, 0.285, -0.018], head: [0, 0.176, 0.016],
  upperarm_L: [0.17, 0.24, -0.02], forearm_L: [0, 0.28, 0], hand_L: [0, 0.26, 0],
  upperarm_R: [-0.17, 0.24, -0.02], forearm_R: [0, 0.28, 0], hand_R: [0, 0.26, 0],
  thigh_L: [HIP_OFFSET[0], HIP_OFFSET[1], 0], shin_L: [0, UPPER, 0], foot_L: [0, LOWER, 0],
  thigh_R: [-HIP_OFFSET[0], HIP_OFFSET[1], 0], shin_R: [0, UPPER, 0], foot_R: [0, LOWER, 0],
};
const FINGER: Record<string, V> = { thumb1: [0.02, 0.03, 0.02], index1: [0.01, 0.09, 0.02], middle1: [0, 0.095, 0], ring1: [-0.01, 0.09, -0.01], little1: [-0.02, 0.08, -0.02] };
const REST_ROT: Record<string, Q> = {
  upperarm_L: qz(Math.PI * 0.97), upperarm_R: qz(-Math.PI * 0.97),
  thigh_L: qx(Math.PI), thigh_R: qx(Math.PI), foot_L: qx(-Math.PI / 2), foot_R: qx(-Math.PI / 2),
};

function restPose(): Pose {
  const p = createPose(J);
  NAMES.forEach((n, j) => {
    const base = n.replace(/_[LR]$/, '');
    const side = n.endsWith('_R') ? -1 : 1;
    let pos = REST_POS[n];
    if (!pos && /1$/.test(base)) { const f = FINGER[base]!; pos = [f[0] * side, f[1], f[2]]; }
    if (!pos && /[23]$/.test(base)) pos = [0, 0.03, 0];
    p.pos.set(pos ?? [0, 0, 0], j * 3);
    p.rot.set(REST_ROT[n] ?? [0, 0, 0, 1], j * 4);
  });
  return p;
}

function order(): Uint16Array {
  const out: number[] = [];
  const done = new Set<number>();
  while (out.length < J) for (let j = 0; j < J; j += 1) if (!done.has(j) && (PARENTS[j]! < 0 || done.has(PARENTS[j]!))) { out.push(j); done.add(j); }
  return Uint16Array.from(out);
}

function leg(s: 'L' | 'R'): Leg {
  return { thigh: id(`thigh_${s}`), shin: id(`shin_${s}`), foot: id(`foot_${s}`), toe: null, upper: UPPER, lower: LOWER, ankle: ANKLE };
}

export function bipedRig(): Rig {
  return {
    names: NAMES, parent: Int16Array.from(PARENTS), order: order(), rest: restPose(), gear: new Uint16Array(0), body: Uint16Array.from(NAMES, (_, j) => j),
    hips: id('hips'), spine: [id('spine'), id('chest')], neck: id('neck'), head: id('head'),
    legs: { l: leg('L'), r: leg('R') },
    roles: Object.fromEntries(NAMES.map((n) => [n, id(n)])),
  };
}

/* ---------------------------------------------------------------------------------------------------------------- */

/** One frame, designed in character space: +Z forward, +Y up, the character's left at +X. */
interface FrameSpec {
  readonly hips: { readonly pos: V; readonly yaw: number; readonly roll: number; readonly pitch: number };
  /** Forward lean of the spine and chest, and their twist against the hips. */
  readonly lean: number;
  readonly twist: number;
  /** Head yaw against the chest (it leads a turn). */
  readonly look?: number;
  /** Forward swing of each upper arm, radians. */
  readonly arms: readonly [l: number, r: number];
  /** Ankle positions, foot yaws in character space, and toe-down pitch. */
  readonly feet: { readonly L: FootSpec; readonly R: FootSpec };
  /** Breath: a chest pitch on top of everything. */
  readonly breath?: number;
}

interface FootSpec {
  readonly at: V;
  readonly yaw: number;
  readonly pitch: number;
}

const REST = restPose();
const restRot = (n: string): Q => { const j = NAMES.indexOf(n as never); return [REST.rot[j * 4]!, REST.rot[j * 4 + 1]!, REST.rot[j * 4 + 2]!, REST.rot[j * 4 + 3]!]; };

/** Writes one frame's local rotations and translations. Legs are solved as a hinge at the knee; throws past 99.9% reach. */
function solveFrame(f: FrameSpec, rot: Float32Array, pos: Float32Array, at: number): void {
  rot.set(REST.rot, at * J * 4);
  pos.set(REST.pos, at * J * 3);
  const set = (n: string, q: Q) => rot.set(q, (at * J + NAMES.indexOf(n as never)) * 4);
  const H = qm(qy(f.hips.yaw), qz(f.hips.roll), qx(f.hips.pitch));
  set('hips', H);
  pos.set(f.hips.pos, (at * J + id('hips')) * 3);
  set('spine', qm(qy(f.twist * 0.5), qx(f.lean * 0.5)));
  set('chest', qm(qy(f.twist * 0.5), qx(f.lean * 0.5 + (f.breath ?? 0))));
  set('neck', qm(qy((f.look ?? 0) * 0.4), qx(-f.lean * 0.6)));
  set('head', qm(qy((f.look ?? 0) * 0.6), qx(-f.lean * 0.4)));
  set('upperarm_L', qm(qx(-f.arms[0]), restRot('upperarm_L')));
  set('upperarm_R', qm(qx(-f.arms[1]), restRot('upperarm_R')));
  set('forearm_L', qx(0.25 + 0.3 * Math.max(0, f.arms[0])));
  set('forearm_R', qx(0.25 + 0.3 * Math.max(0, f.arms[1])));
  for (const s of ['L', 'R'] as const) {
    const side = s === 'L' ? 1 : -1;
    const foot = f.feet[s];
    const hip = sub(qv(H, [HIP_OFFSET[0] * side, HIP_OFFSET[1], 0]), [-f.hips.pos[0], -f.hips.pos[1], -f.hips.pos[2]]);
    const d = sub(foot.at, hip);
    const D = len(d);
    if (D > REACH * 0.999) throw new Error(`fixture leg ${s} out of reach: ${D.toFixed(4)} of ${REACH.toFixed(4)}`);
    const cosK = (D * D - UPPER * UPPER - LOWER * LOWER) / (2 * UPPER * LOWER);
    const knee = Math.acos(Math.max(-1, Math.min(1, cosK)));
    const ankleLocal: V = [0, UPPER + LOWER * Math.cos(knee), LOWER * Math.sin(knee)];
    const e1 = norm(ankleLocal), e2: V = [1, 0, 0], e3 = cross(e1, e2);
    const f1 = norm(d);
    const hinge0 = qv(qy(foot.yaw), [1, 0, 0]);
    const f2 = norm(sub(hinge0, [f1[0] * dot(hinge0, f1), f1[1] * dot(hinge0, f1), f1[2] * dot(hinge0, f1)]));
    const f3 = cross(f1, f2);
    // G maps e_i to f_i: G = F Eᵀ, F and E built from columns.
    const Eq = fromColumns(e1, e2, e3), Fq = fromColumns(f1, f2, f3);
    const G = qm(Fq, qinv(Eq));
    set(`thigh_${s}`, qm(qinv(H), G));
    const shin = qx(knee);
    set(`shin_${s}`, shin);
    const footModel = qm(qy(foot.yaw), qx(Math.PI / 2 + foot.pitch));
    set(`foot_${s}`, qm(qinv(qm(G, shin)), footModel));
  }
}

/** The capsule-relative motion a clip carries, lifted out of the hips as C1's bake does. */
interface Root {
  /** Travel along the clip's forward, metres, as a function of clip time. */
  travel(t: number): number;
  /** Root yaw, radians. */
  yaw(t: number): number;
}

interface ClipDef {
  readonly name: string;
  readonly seconds: number;
  readonly loop: boolean;
  readonly frame: (t: number) => FrameSpec;
  readonly root: Root;
  readonly contacts: { readonly l: readonly Interval[]; readonly r: readonly Interval[] };
  readonly stride: number | null;
  readonly phase0: number;
}

function bake(def: ClipDef): Clip {
  const frames = def.loop ? Math.round(def.seconds * FPS) : Math.round(def.seconds * FPS) + 1;
  const duration = def.loop ? frames / FPS : (frames - 1) / FPS;
  const rot = new Float32Array(frames * J * 4), pos = new Float32Array(frames * J * 3);
  const travel = new Float32Array(frames), turn = new Float32Array(frames);
  for (let i = 0; i < frames; i += 1) {
    const t = i / FPS;
    solveFrame(def.frame(t), rot, pos, i);
    travel[i] = def.root.travel(t);
    turn[i] = def.root.yaw(t);
  }
  const a = createPose(J), b = createPose(J);
  let maxStepDeg = 0;
  const steps = def.loop ? frames : frames - 1;
  for (let i = 0; i < steps; i += 1) {
    const k = (i + 1) % frames;
    a.rot.set(rot.subarray(i * J * 4, (i + 1) * J * 4));
    b.rot.set(rot.subarray(k * J * 4, (k + 1) * J * 4));
    maxStepDeg = Math.max(maxStepDeg, maxJointAngle(a, b));
  }
  return {
    name: def.name, frames, duration, loop: def.loop, rot, pos, scl: new Float32Array(frames * J * 3).fill(1), travel, turn,
    speed: def.root.travel(duration) / duration, stride: def.stride, maxStepDeg, phase0: def.phase0,
    contacts: def.contacts, locksFeet: true, face: 'neutral', events: {},
  };
}

/* ---------------------------------------------------------------------------------------------------------------- */

const smooth = (s: number) => s * s * (3 - 2 * s);
const frac = (x: number) => x - Math.floor(x);
/** Cubic Hermite on [0, 1] from p0 to p1 with end slopes m0, m1 (per unit s). */
const hermite = (p0: number, p1: number, m0: number, m1: number, s: number) =>
  (2 * s ** 3 - 3 * s ** 2 + 1) * p0 + (s ** 3 - 2 * s ** 2 + s) * m0 + (-2 * s ** 3 + 3 * s ** 2) * p1 + (s ** 3 - s ** 2) * m1;

export interface GaitDef {
  readonly name: 'walk' | 'run' | 'sprint';
  readonly seconds: number;
  readonly stride: number;
  /** Share of the cycle each foot is down. */
  readonly duty: number;
  /** Where the left foot lands, as a fraction of the clip from its first frame. */
  readonly phase0: number;
  /** Share of the stance spent ahead of the hip. */
  readonly ahead: number;
  readonly width: number;
  readonly lift: number;
  /** How far the ankle rises over the second half of the stance: a heel-off, as C1's run has (about 4 cm). */
  readonly heel: number;
  readonly bob: number;
  readonly twist: number;
  readonly arms: number;
  readonly lean: number;
}

export const GAITS: readonly GaitDef[] = [
  { name: 'walk', seconds: 1.0, stride: 0.77, duty: 0.6, phase0: 0.95, ahead: 0.5, width: 0.09, lift: 0.09, heel: 0.015, bob: 0.012, twist: 0.08, arms: 0.3, lean: 0.03 },
  { name: 'run', seconds: 2 / 3, stride: 2.04, duty: 0.325, phase0: 0.1, ahead: 0.26, width: 0.065, lift: 0.24, heel: 0.04, bob: 0.03, twist: 0.12, arms: 0.7, lean: 0.12 },
  { name: 'sprint', seconds: 0.6, stride: 2.574, duty: 0.28, phase0: 0.11, ahead: 0.26, width: 0.06, lift: 0.32, heel: 0.05, bob: 0.035, twist: 0.14, arms: 0.9, lean: 0.2 },
];

/** Ankle path for one foot of a gait, as a function of u in [0, 1): u = 0 is this foot landing. */
function gaitFoot(g: GaitDef, u: number, side: number): FootSpec & { readonly down: boolean } {
  const land = g.ahead * g.duty * g.stride;
  const liftZ = land - g.duty * g.stride;
  const heel = (v: number) => g.heel * smooth(Math.max(0, Math.min(1, 2 * v / g.duty - 1)));
  if (u < g.duty) return { at: [g.width * side, ANKLE + heel(u), land - u * g.stride], yaw: 0, pitch: 0, down: true };
  const s = (u - g.duty) / (1 - g.duty);
  const slope = -0.35 * g.stride * (1 - g.duty);
  const z = hermite(liftZ, land, slope, slope, s);
  return { at: [g.width * side, ANKLE + g.heel * (1 - smooth(s)) + g.lift * Math.sin(Math.PI * s) ** 1.5, z], yaw: 0, pitch: 0.6 * Math.sin(Math.PI * s) * (1 - s), down: false };
}

function gaitFrame(g: GaitDef, hipsY: number): (t: number) => FrameSpec {
  return (t) => {
    const u = frac(t / g.seconds - g.phase0);
    const L = gaitFoot(g, u, 1), R = gaitFoot(g, frac(u - 0.5), -1);
    const c = Math.cos(2 * Math.PI * u);
    return {
      hips: { pos: [0.015 * Math.cos(2 * Math.PI * (u - g.duty / 2)), hipsY - g.bob * Math.cos(4 * Math.PI * (u - g.duty / 2)), 0], yaw: -g.twist * c, roll: 0.03 * Math.sin(2 * Math.PI * u), pitch: 0.02 },
      lean: g.lean, twist: g.twist * 0.8 * c, arms: [g.arms * -c, g.arms * c], feet: { L, R },
    };
  };
}

/** The highest hips height at which every frame of the gait keeps both legs within 98% of full reach (C1's run reaches 99.6%). */
function fitHips(g: GaitDef): number {
  let y = HIPS_Y - 0.01;
  for (let i = 0; i < 400; i += 1) {
    const f = gaitFrame(g, y);
    let ok = true;
    for (let k = 0; k < 120 && ok; k += 1) {
      const fr = f((k / 120) * g.seconds);
      const H = qm(qy(fr.hips.yaw), qz(fr.hips.roll), qx(fr.hips.pitch));
      for (const [s, side] of [['L', 1], ['R', -1]] as const) {
        const hip = sub(qv(H, [HIP_OFFSET[0] * side, HIP_OFFSET[1], 0]), [-fr.hips.pos[0], -fr.hips.pos[1], -fr.hips.pos[2]]);
        if (len(sub(fr.feet[s].at, hip)) > REACH * 0.98) ok = false;
      }
    }
    if (ok) return y;
    y -= 0.002;
  }
  throw new Error(`no hips height fits ${g.name}`);
}

/** Contact intervals of a gait in clip seconds: down at phase0, for `duty` of the cycle; wraps as (down > up). */
function gaitContacts(g: GaitDef): { l: Interval[]; r: Interval[] } {
  const at = (u0: number): Interval[] => {
    const down = frac(g.phase0 + u0) * g.seconds;
    const up = frac(g.phase0 + u0 + g.duty) * g.seconds;
    return [[down, up]];
  };
  return { l: at(0), r: at(0.5) };
}

function gaitClip(g: GaitDef): Clip {
  const hipsY = fitHips(g);
  const speed = g.stride / g.seconds;
  return bake({
    name: g.name, seconds: g.seconds, loop: true, frame: gaitFrame(g, hipsY),
    root: { travel: (t) => speed * t, yaw: () => 0 }, contacts: gaitContacts(g), stride: g.stride, phase0: g.phase0,
  });
}

/* ---------------------------------------------------------------------------------------------------------------- */

export const STANCE = { width: 0.1, z: 0.01, hipsY: 0.925 };

const standFeet = (): FrameSpec['feet'] => ({
  L: { at: [STANCE.width, ANKLE, STANCE.z], yaw: 0, pitch: 0 },
  R: { at: [-STANCE.width, ANKLE, STANCE.z], yaw: 0, pitch: 0 },
});

function idleClip(): Clip {
  const seconds = 3;
  return bake({
    name: 'idle', seconds, loop: true,
    frame: (t) => {
      const b = Math.sin((2 * Math.PI * t) / seconds);
      return { hips: { pos: [0, STANCE.hipsY + 0.004 * b, 0], yaw: 0, roll: 0, pitch: 0 }, lean: 0.02, twist: 0, arms: [0.05, 0.05], feet: standFeet(), breath: 0.02 * b };
    },
    root: { travel: () => 0, yaw: () => 0 }, contacts: { l: [[0, seconds]], r: [[0, seconds]] }, stride: null, phase0: 0,
  });
}

/** A foot's planted spans in a one-shot: landing time, lift time, and where it lands (character x, z at landing). */
interface Plant {
  readonly down: number;
  readonly up: number;
  readonly x: number;
  readonly z: number;
  /** Foot yaw in the clip's world frame (before the root yaw is lifted out). */
  readonly yaw?: number;
}

interface Stepped {
  readonly name: string;
  readonly seconds: number;
  readonly speed: (t: number) => number;
  readonly yaw?: (t: number) => number;
  readonly plants: { readonly L: readonly Plant[]; readonly R: readonly Plant[] };
  /** Where each foot is at t = 0 when it is not planted then, and its lift height while it swings. */
  readonly from: { readonly L: V; readonly R: V };
  readonly lift: number;
  readonly body: (t: number) => Omit<FrameSpec, 'feet'>;
}

function integrate(speed: (t: number) => number): (t: number) => number {
  const n = 2000;
  return (t) => {
    let s = 0;
    for (let i = 0; i < n; i += 1) s += speed(((i + 0.5) / n) * t);
    return (s / n) * t;
  };
}

/**
 * A one-shot built from footsteps. The clip's world frame travels by `speed` and turns by `yaw`; a planted foot is
 * fixed in that world, so in the lifted (character) frame it moves back by exactly the travel and turns against the
 * yaw. A swinging foot eases from its lift to its next landing.
 */
function stepped(def: Stepped): Clip {
  const travel = integrate(def.speed);
  const yaw = def.yaw ?? (() => 0);
  // Character space at time t from the clip-world point w, where the root sits at (0, travel) turned by yaw.
  const toChar = (w: V, t: number): V => qv(qy(-yaw(t)), [w[0], w[1], w[2] - travel(t)]);
  const footAt = (s: 'L' | 'R', t: number): FootSpec => {
    const ps = def.plants[s];
    const world = (p: Plant): V => qv(qy(yaw(p.down)), [p.x, ANKLE, p.z]).map((c, i) => (i === 2 ? c + travel(p.down) : c)) as V;
    for (const p of ps) if (t >= p.down && t <= p.up) return { at: toChar(world(p), t), yaw: (p.yaw ?? yaw(p.down)) - yaw(t), pitch: 0 };
    const next = ps.find((p) => p.down > t);
    const prev = [...ps].reverse().find((p) => p.up < t);
    const a = prev ? toChar(world(prev), t) : def.from[s];
    const aYaw = prev ? (prev.yaw ?? yaw(prev.down)) - yaw(t) : 0;
    if (!next) return { at: a, yaw: aYaw, pitch: 0 };
    const b = toChar(world(next), t);
    const bYaw = (next.yaw ?? yaw(next.down)) - yaw(t);
    const t0 = prev ? prev.up : 0;
    const u = (t - t0) / (next.down - t0);
    const e = smooth(u);
    const y = prev ? ANKLE + def.lift * Math.sin(Math.PI * u) : a[1] + (ANKLE - a[1]) * e;
    return { at: [a[0] + (b[0] - a[0]) * e, y, a[2] + (b[2] - a[2]) * e], yaw: aYaw + (bYaw - aYaw) * e, pitch: 0 };
  };
  // A plant that lands after the clip ends is only a swing target.
  const inside = (ps: readonly Plant[]) => ps.filter((p) => p.down <= def.seconds).map((p): Interval => [p.down, Math.min(p.up, def.seconds)]);
  const contacts = { l: inside(def.plants.L), r: inside(def.plants.R) };
  return bake({
    name: def.name, seconds: def.seconds, loop: false,
    frame: (t) => ({ ...def.body(t), feet: { L: footAt('L', t), R: footAt('R', t) } }),
    root: { travel, yaw }, contacts, stride: null, phase0: 0,
  });
}

function stopClip(): Clip {
  const seconds = 0.6, v0 = 3.06;
  const speed = (t: number) => v0 * (1 - t / seconds) ** 2;
  const travel = integrate(speed);
  const end = travel(seconds);
  const at = (t: number, zEnd: number) => zEnd + (end - travel(t));
  return stepped({
    name: 'run_stop', seconds, speed, lift: 0.12,
    plants: {
      L: [{ down: 0.067, up: 0.4, x: 0.075, z: 0.2 }, { down: 0.5, up: seconds, x: STANCE.width, z: at(0.5, STANCE.z) }],
      R: [{ down: 0.3, up: seconds, x: -STANCE.width, z: at(0.3, STANCE.z) }],
    },
    from: { L: [0.07, ANKLE + 0.05, 0.3], R: [-0.07, ANKLE + 0.2, -0.25] },
    body: (t) => {
      const e = smooth(t / seconds);
      const brake = Math.sin(Math.PI * Math.min(1, t / (seconds * 0.8)));
      return { hips: { pos: [0, 0.85 + (STANCE.hipsY - 0.85) * e, 0], yaw: 0, roll: 0, pitch: -0.12 * brake }, lean: 0.12 * (1 - e) - 0.1 * brake, twist: 0, arms: [0.4 * (1 - e), -0.3 * (1 - e)] };
    },
  });
}

function startClip(): Clip {
  const seconds = 0.5, v1 = 3.06;
  const speed = (t: number) => v1 * (1 - (1 - Math.min(1, t / seconds)) ** 2);
  return stepped({
    name: 'run_start', seconds, speed, lift: 0.2,
    plants: {
      L: [{ down: 0, up: 0.15, x: STANCE.width, z: STANCE.z }, { down: 0.47, up: 0.6, x: 0.07, z: 0.22 }],
      R: [{ down: 0, up: 0.04, x: -STANCE.width, z: STANCE.z }, { down: 0.27, up: 0.42, x: -0.07, z: 0.2 }, { down: 0.75, up: 0.9, x: -0.07, z: 0.25 }],
    },
    from: { L: [STANCE.width, ANKLE, STANCE.z], R: [-STANCE.width, ANKLE, STANCE.z] },
    body: (t) => {
      const e = smooth(t / seconds);
      return { hips: { pos: [0, STANCE.hipsY + (0.86 - STANCE.hipsY) * e - 0.03 * Math.sin(Math.PI * Math.min(1, t / 0.2)), 0], yaw: 0, roll: 0, pitch: 0.05 * e }, lean: 0.25 * Math.sin(Math.PI * Math.min(1, t / 0.4)) + 0.1 * e, twist: 0, arms: [-0.5 * e, 0.5 * e] };
    },
  });
}

/** A quarter turn on the spot, toward +yaw for `turn_l` (his left, +X) and -yaw for `turn_r`, the root carrying the yaw. */
function turnClip(dir: 1 | -1): Clip {
  const seconds = 0.6, total = (Math.PI / 2) * dir;
  const yaw = (t: number) => total * smooth(Math.min(1, t / 0.5));
  // The outside foot steps first, then the inside one settles, as in C1's turn clips.
  const out = dir === 1 ? 'R' : 'L', inside = dir === 1 ? 'L' : 'R';
  const x = (s: 'L' | 'R') => (s === 'L' ? STANCE.width : -STANCE.width);
  const plants = {
    [out]: [{ down: 0, up: 0.1, x: x(out), z: STANCE.z }, { down: 0.32, up: seconds, x: x(out), z: STANCE.z, yaw: total }],
    [inside]: [{ down: 0, up: 0.32, x: x(inside), z: STANCE.z }, { down: 0.47, up: seconds, x: x(inside), z: STANCE.z, yaw: total }],
  } as unknown as Stepped['plants'];
  // A later plant lands where the stance sits once the turn is done: its clip-world position is the turned stance.
  const turned = (p: Plant): Plant => {
    if (!p.yaw) return p;
    const w = qv(qy(total), [p.x, 0, p.z]);
    const back = qv(qy(-yaw(p.down)), w);
    return { ...p, x: back[0], z: back[2] };
  };
  return stepped({
    name: dir === 1 ? 'turn_l' : 'turn_r', seconds, speed: () => 0, yaw, lift: 0.08,
    plants: { L: plants.L.map(turned), R: plants.R.map(turned) },
    from: { L: [STANCE.width, ANKLE, STANCE.z], R: [-STANCE.width, ANKLE, STANCE.z] },
    body: (t) => {
      const lead = Math.sin(Math.PI * Math.min(1, t / 0.45)) * 0.35 * dir;
      return { hips: { pos: [0, STANCE.hipsY - 0.02 * Math.sin(Math.PI * Math.min(1, t / 0.5)), 0], yaw: -lead * 0.3, roll: 0, pitch: 0 }, lean: 0.03, twist: lead * 0.6, look: lead, arms: [0.1, 0.1] };
    },
  });
}

function dashClip(): Clip {
  const seconds = 0.25, v = 3.2;
  return stepped({
    name: 'dash', seconds, speed: () => v, lift: 0.18,
    plants: {
      L: [{ down: 0, up: 0.035, x: 0.07, z: 0.05 }, { down: 0.23, up: seconds, x: 0.07, z: 0.15 }],
      R: [{ down: 0.165, up: seconds, x: -0.07, z: 0.14 }],
    },
    from: { L: [0.07, ANKLE, 0.05], R: [-0.07, ANKLE + 0.15, -0.2] },
    body: (t) => {
      const k = Math.sin(Math.PI * (t / seconds));
      return { hips: { pos: [0, 0.86 - 0.08 * k, 0], yaw: 0, roll: 0, pitch: 0.1 * k }, lean: 0.45 * k, twist: 0, arms: [-0.9 * k, -0.9 * k] };
    },
  });
}

/* ---------------------------------------------------------------------------------------------------------------- */

export interface Biped extends Character {
  readonly hipsY: Readonly<Record<GaitDef['name'], number>>;
}

/** The fixture character. Built once per test file; clips are dense Float32Arrays like the seam's. */
export function biped(): Biped {
  const rig = bipedRig();
  const [walk, run, sprint] = GAITS.map(gaitClip) as [Clip, Clip, Clip];
  return {
    name: 'biped', height: 1.8, rig,
    clips: {
      // C1's final Ram marks idle and the turns `planted: false`: their feet move in place on their own.
      idle: { ...idleClip(), locksFeet: false }, walk, run, sprint, run_start: startClip(), run_stop: stopClip(),
      turn_l: { ...turnClip(1), locksFeet: false }, turn_r: { ...turnClip(-1), locksFeet: false },
      dash: dashClip(), hurt: null,
    },
    look: { face: { texture: 'face', grid: [1, 1], cellPx: 1, cells: {}, clips: {}, mouth: {}, jawMorph: null, shadowTint: [1, 1, 1], flatAbove: 1, alphaRamp: null }, palette: {}, material: { emissiveScale: 1, cutout: false, burn: false, gild: false }, string: null, metresPerFilmUnit: null },
    hipsY: { walk: fitHips(GAITS[0]!), run: fitHips(GAITS[1]!), sprint: fitHips(GAITS[2]!) },
  };
}

/** The same rule as `planted()` in sim/character.ts: inside any [down, up] interval, wrapping on loops and when down > up. */
export function plantedRule(clip: Clip, foot: 'l' | 'r', t: number): boolean {
  const d = clip.duration;
  const x = clip.loop ? ((t % d) + d) % d : Math.max(0, Math.min(d, t));
  for (const [down, up] of clip.contacts[foot]) {
    if (down <= up ? x >= down && x <= up : x >= down || x <= up) return true;
  }
  return false;
}
