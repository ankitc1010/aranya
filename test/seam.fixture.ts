import { GlbWriter } from './glb.fixture';

/**
 * A twelve-joint character with C1's bone names and sidecar shape, keyed from known numbers:
 *   idle      1 s loop, the rest pose
 *   run       0.5 s loop at 2 m/s, stride 1 m. Each foot joint is keyed straight (no sole mesh), planted 0.2 s while it
 *             runs 0.4 m back under the hips, then lifted 15 cm on the way forward. L lands at 0.1 s; R lands at
 *             0.35 s, so its contact crosses the loop's seam and the sidecar splits it in two, as C1's does.
 *   turn_l    0.5 s one-shot, the root turning 90 degrees left at an even rate, with rootYawDeg. The feet are keyed
 *             against the turn, so they stay where they stand on the ground.
 *   run_stop  0.5 s one-shot in place with a rootSpeedCurve falling from 2 to 0.5 m/s, both feet held 20 cm up
 *   bow_draw  1/3 s: chest rotation STEP at 0.2 s, head translation CUBICSPLINE with flat tangents; the gear bone
 *             `bow` (with its child `bow_tip`) turns 180 degrees in one frame and scales from 1 to 0
 *   bow_release 1/3 s: event `release` at 0.05 s; with `headScale`, the head (a body joint) scales to 0.5
 */
export const BONES = ['root', 'hips', 'spine', 'chest', 'neck', 'head', 'thigh_L', 'shin_L', 'foot_L', 'thigh_R', 'shin_R', 'foot_R', 'bow', 'bow_tip'] as const;
const PARENTS = [-1, 0, 1, 2, 3, 4, 1, 6, 7, 1, 9, 10, 3, 12];
const REST: readonly (readonly [number, number, number])[] = [
  [0, 0, 0], [0, 0.9, 0], [0, 0.15, 0], [0, 0.15, 0], [0, 0.2, 0], [0, 0.1, 0],
  [0.1, 0, 0], [0, -0.42, 0], [0, -0.4, 0], [-0.1, 0, 0], [0, -0.42, 0], [0, -0.4, 0], [0.2, 0, 0.2], [0, 0.5, 0],
];
const J = (name: (typeof BONES)[number]) => BONES.indexOf(name);
const FPS = 60;

/** Where the run keys a foot joint (shin space) at cycle time t, for a foot that lands at `land`. */
export function runFoot(t: number, land: number): [number, number, number] {
  const u = (((t - land) % 0.5) + 0.5) % 0.5;
  if (u <= 0.2) return [0, -0.4, 0.2 - 2 * u];
  const s = (u - 0.2) / 0.3;
  return [0, -0.4 + 0.15 * Math.sin(Math.PI * s), -0.2 + 0.4 * s];
}

type Sidecar = Record<string, unknown> & { clips: Record<string, Record<string, unknown>>; skeleton: { bones: string[]; parents: number[]; roles: Record<string, string> } };

export function synthetic(drop: readonly string[] = [], o: { readonly headScale?: boolean } = {}): { glb: ArrayBuffer; sidecar: Sidecar } {
  const w = new GlbWriter();
  BONES.forEach((name, i) => {
    const children = PARENTS.flatMap((p, k) => (p === i ? [k] : []));
    w.doc.nodes.push({ name, translation: [...REST[i]!], ...(children.length ? { children } : {}) });
  });
  w.doc.skins.push({ joints: BONES.map((_, i) => i) });
  w.doc.images.push({ name: 'base' }, { name: 'face' });

  const frames = (seconds: number) => Array.from({ length: Math.round(seconds * FPS) + 1 }, (_, f) => f / FPS);
  const still = (seconds: number) => ({ node: J('hips'), path: 'translation', times: [0, seconds], output: w.floats([0, 0.9, 0, 0, 0.9, 0], 'VEC3') });
  const clips: Record<string, Record<string, unknown>> = {};
  const add = (name: string, tracks: Parameters<GlbWriter['animation']>[1], meta: Record<string, unknown>) => {
    if (drop.includes(name)) return;
    w.animation(name, tracks);
    clips[name] = { fps: 60, face: 'neutral', events: {}, translatedBones: [], maxPlantedSlideCm: 0, ...meta };
  };

  add('idle', [still(1)], { seconds: 1, loop: true, frames: 61, rootSpeed: 0, stride: 0, feet: { L: { intervals: [[0, 1]] }, R: { intervals: [[0, 1]] } } });

  const rt = frames(0.5);
  add('run', [
    { node: J('foot_L'), path: 'translation', times: rt, output: w.floats(rt.flatMap((t) => runFoot(t, 0.1)), 'VEC3') },
    { node: J('foot_R'), path: 'translation', times: rt, output: w.floats(rt.flatMap((t) => runFoot(t, 0.35)), 'VEC3') },
  ], { seconds: 0.5, loop: true, frames: 31, rootSpeed: 2, stride: 1, feet: { L: { intervals: [[0.1, 0.3]] }, R: { intervals: [[0, 0.05], [0.35, 0.5]] } } });

  const s = Math.SQRT1_2;
  const yaw = (t: number) => (Math.PI / 2) * (t / 0.5);
  const planted = (x: number) => (t: number) => [x * Math.cos(yaw(t)) - x, -0.4, x * Math.sin(yaw(t))];
  add('turn_l', [
    { node: J('root'), path: 'rotation', times: [0, 0.5], output: w.floats([0, 0, 0, 1, 0, s, 0, s], 'VEC4') },
    { node: J('foot_L'), path: 'translation', times: rt, output: w.floats(rt.flatMap(planted(0.1)), 'VEC3') },
    { node: J('foot_R'), path: 'translation', times: rt, output: w.floats(rt.flatMap(planted(-0.1)), 'VEC3') },
  ], {
    seconds: 0.5, loop: false, frames: 31, rootSpeed: 0, stride: null, feet: { L: { intervals: [[0, 0.5]] }, R: { intervals: [[0, 0.5]] } },
    rootYawDeg: rt.map((t) => (90 * t) / 0.5),
  });

  const curve = rt.map((t) => 2 - 1.5 * (t / 0.5));
  const lifted = (foot: number) => ({ node: foot, path: 'translation', times: [0, 0.5], output: w.floats([0, -0.2, 0, 0, -0.2, 0], 'VEC3') });
  add('run_stop', [still(0.5), lifted(J('foot_L')), lifted(J('foot_R'))], {
    seconds: 0.5, loop: false, frames: 31, rootSpeed: 1.25, stride: null, rootSpeedCurve: curve, feet: { L: { intervals: [] }, R: { intervals: [] } },
  });

  add('bow_draw', [
    { node: J('chest'), path: 'rotation', times: [0, 0.2], output: w.floats([0, 0, 0, 1, 0, s, 0, s], 'VEC4'), interpolation: 'STEP' },
    { node: J('head'), path: 'translation', times: [0, 1 / 3], output: w.floats([0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0, 0, 0, 0, 0.3, 0, 0, 0, 0], 'VEC3'), interpolation: 'CUBICSPLINE' },
    { node: J('bow'), path: 'rotation', times: [0, 0.1, 0.1 + 1 / FPS], output: w.floats([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0], 'VEC4') },
    { node: J('bow'), path: 'scale', times: [0, 1 / 3], output: w.floats([1, 1, 1, 0, 0, 0], 'VEC3') },
  ], { seconds: 1 / 3, loop: false, frames: 21, rootSpeed: 0, stride: null, face: 'fierce', feet: { L: { intervals: [[0, 1 / 3]] }, R: { intervals: [[0, 1 / 3]] } } });

  const headScale = { node: J('head'), path: 'scale', times: [0, 1 / 3], output: w.floats([1, 1, 1, 0.5, 0.5, 0.5], 'VEC3') };
  add('bow_release', o.headScale ? [still(1 / 3), headScale] : [still(1 / 3)], {
    seconds: 1 / 3, loop: false, frames: 21, rootSpeed: 0, stride: null, events: { release: 0.05 }, feet: { L: { intervals: [[0, 1 / 3]] }, R: { intervals: [[0, 1 / 3]] } },
  });

  const sidecar: Sidecar = {
    id: 'mannequin',
    heightM: 1.6,
    floorM: 0,
    skeleton: { bones: [...BONES], parents: PARENTS, roles: Object.fromEntries(BONES.map((b) => [b, b])) },
    clips,
    material: {},
    face: { texture: 'face', grid: [4, 4], cellPx: 16, cells: { neutral: 0, fierce: 3 }, shadowTint: [0.5, 0.45, 0.62], flatAbove: 0.93 },
    palette: { '1': { base: '#4f7fb0', shadow: '#27406f', cls: 1 } },
    gear: { bones: ['bow'], note: "C1 names the prop bones here; a bone scaled to 0 is hidden" },
  };
  return { glb: w.glb(), sidecar };
}
