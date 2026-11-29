import { type Button, type ButtonSet, type InputFrame } from '../src/sim/input';
import { COMBAT_BUTTONS, type StickReading } from '../src/sim/combat/controls';
import type { Character, Clip, Joint, Leg, Rig } from '../src/sim/character';
import { createPose } from '../src/sim/pose';
import type { Vec2 } from '../src/sim/math';
import type ram from '../src/heroes/ram';

/* Shared by the hero, camera, probe and game tests: a character with C1's real clip timings, and input frames. */

const NAMES = Object.keys(COMBAT_BUTTONS) as Button[];

/** input.ts's documented contract: bit i of a ButtonSet is the i-th key of COMBAT_BUTTONS. */
export function bits(...bs: readonly Button[]): ButtonSet {
  return bs.reduce((m, b) => m | (1 << NAMES.indexOf(b)), 0) as ButtonSet;
}

export interface Pad {
  readonly stick?: Vec2;
  readonly sprint?: StickReading['sprint'];
  readonly held?: readonly Button[];
  readonly pressed?: readonly Button[];
  readonly released?: readonly Button[];
  /** The look drag this tick, CSS px over the viewport's height. */
  readonly drag?: Vec2;
  readonly rate?: Vec2;
}

/** One tick's input. A pressed button is also held, as the latch reports it. */
export function input(tick: number, p: Pad = {}): InputFrame {
  const pressed = p.pressed ?? [];
  return {
    tick,
    stick: p.stick ?? [0, 0],
    sprint: p.sprint ?? 'off',
    look: { drag: p.drag ?? [0, 0], rate: p.rate ?? [0, 0] },
    held: bits(...(p.held ?? []), ...pressed),
    pressed: bits(...pressed),
    released: bits(...(p.released ?? [])),
  };
}

const JOINTS = [
  'hips', 'spine', 'chest', 'neck', 'head', 'thigh_L', 'shin_L', 'foot_L', 'thigh_R', 'shin_R', 'foot_R',
  'upperarm_L', 'forearm_L', 'hand_L', 'upperarm_R', 'forearm_R', 'hand_R',
] as const;
const PARENT = [-1, 0, 1, 2, 3, 0, 5, 6, 0, 8, 9, 2, 11, 12, 2, 14, 15];
/** Each joint's rest offset from its parent: a 1.82 m man standing, +X his left. */
const OFFSET: readonly (readonly [number, number, number])[] = [
  [0, 1.0, 0], [0, 0.12, 0], [0, 0.2, 0], [0, 0.25, 0], [0, 0.1, 0],
  [0.1, -0.05, 0], [0, -0.45, 0], [0, -0.43, 0], [-0.1, -0.05, 0], [0, -0.45, 0], [0, -0.43, 0],
  [0.18, 0.18, 0], [0, -0.28, 0], [0, -0.26, 0], [-0.18, 0.18, 0], [0, -0.28, 0], [0, -0.26, 0],
];
const j = (name: (typeof JOINTS)[number]) => JOINTS.indexOf(name) as Joint;

/** C1's rama.json as of 2026-11-28: seconds, loop, events and the face per clip. */
const CLIPS: Readonly<Record<string, { seconds: number; loop: boolean; speed?: number; stride?: number; events?: Record<string, number>; face?: string }>> = {
  idle: { seconds: 3, loop: true },
  walk: { seconds: 1, loop: true, speed: 0.7677, stride: 0.7677 },
  run: { seconds: 0.6667, loop: true, speed: 3.059, stride: 2.0394 },
  sprint: { seconds: 0.6, loop: true, speed: 5.5198, stride: 3.3119 },
  dash: { seconds: 0.25, loop: false, speed: 3.208, face: 'set' },
  hurt: { seconds: 0.6, loop: false, face: 'hurt' },
  run_start: { seconds: 0.5, loop: false, speed: 2.0223 },
  run_stop: { seconds: 0.6, loop: false, speed: 1.0338 },
  turn_l: { seconds: 0.6, loop: false },
  turn_r: { seconds: 0.6, loop: false },
  bow_draw: { seconds: 0.3333, loop: false },
  bow_release: { seconds: 0.3333, loop: false, events: { release: 0 } },
};

function clip(name: string, over: Partial<(typeof CLIPS)[string]> = {}): Clip {
  const c = { ...CLIPS[name]!, ...over };
  const frames = c.loop ? Math.round(c.seconds * 60) : Math.round(c.seconds * 60) + 1;
  const rest = createPose(JOINTS.length);
  const rot = new Float32Array(frames * JOINTS.length * 4);
  const pos = new Float32Array(frames * JOINTS.length * 3);
  for (let f = 0; f < frames; f += 1) {
    rot.set(rest.rot, f * JOINTS.length * 4);
    OFFSET.forEach((o, i) => pos.set(o, (f * JOINTS.length + i) * 3));
  }
  return {
    name,
    frames,
    duration: c.loop ? frames / 60 : (frames - 1) / 60,
    loop: c.loop,
    rot,
    pos,
    scl: new Float32Array(frames * JOINTS.length * 3).fill(1),
    travel: new Float32Array(frames),
    turn: new Float32Array(frames),
    speed: c.speed ?? 0,
    stride: c.stride ?? null,
    maxStepDeg: 1,
    phase0: 0,
    contacts: { l: [], r: [] },
    locksFeet: true,
    face: c.face ?? 'neutral',
    events: c.events ?? {},
  };
}

function leg(side: 'L' | 'R'): Leg {
  return { thigh: j(`thigh_${side}`), shin: j(`shin_${side}`), foot: j(`foot_${side}`), toe: null, upper: 0.45, lower: 0.43, ankle: 0.08 };
}

export type RamCharacter = Character<(typeof ram)['clips']>;

/** Ram as C1 ships him, minus the mesh: 1.82 m, every core clip, and the bow. `events` overrides clip events. */
export function character(over: Readonly<Record<string, Partial<(typeof CLIPS)[string]>>> = {}): RamCharacter {
  const rest = createPose(JOINTS.length);
  OFFSET.forEach((o, i) => rest.pos.set(o, i * 3));
  const rig: Rig = {
    names: JOINTS,
    parent: Int16Array.from(PARENT),
    order: Uint16Array.from(JOINTS.map((_, i) => i)),
    rest,
    gear: new Uint16Array(0),
    body: Uint16Array.from(JOINTS, (_, i) => i),
    hips: j('hips'),
    spine: [j('spine'), j('chest')],
    neck: j('neck'),
    head: j('head'),
    legs: { l: leg('L'), r: leg('R') },
    roles: Object.fromEntries(JOINTS.map((n) => [n, j(n)])),
  };
  const clips = Object.fromEntries(Object.keys(CLIPS).map((n) => [n, clip(n, over[n])]));
  return {
    name: 'rama',
    height: 1.8225,
    rig,
    clips: clips as unknown as RamCharacter['clips'],
    look: { face: { texture: 'face', grid: [1, 1], cellPx: 1, cells: {}, clips: {}, mouth: {}, jawMorph: null, shadowTint: [1, 1, 1], flatAbove: 1, alphaRamp: null }, palette: {}, material: { emissiveScale: 1, cutout: false, burn: false, gild: false }, string: null, metresPerFilmUnit: null },
  };
}
