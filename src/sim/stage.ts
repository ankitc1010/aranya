import type { Radians, Vec2, Vec3 } from './math';
import type { HeroDef } from './hero';
import type { MechanicSpec } from './mechanic';
import type { ArenaDef } from './combat/arena';
import type { EncounterDef } from './combat/encounter';
import { STORY_BODIES, type StoryPropKind } from '../world/chase/art';

/**
 * A stage is one file in src/stages/ that default-exports `defineStage({...})`. The shell's glob finds it; its
 * numeric prefix orders it and the rest of its name is its id, so adding a stage edits no other file. A stage names
 * its heroes and its mechanics by importing them: the imports are the list of what it uses. The first hero is the
 * one the player starts as; a second is his brother, whom the swap button plays.
 */
export interface StageDef<C extends string = string> {
  readonly heroes: readonly [HeroDef<C>, ...HeroDef<string>[]];
  /** A key of src/look/lights.json, the film's lights copied from the archive's bake. */
  readonly light: LightKey;
  readonly seed: number;
  readonly ground: GroundSpec;
  /** The path's centre line. The ground flattens under it and the renderer paints it. */
  readonly path: readonly Vec2[];
  readonly spawn: { readonly at: Vec2; readonly yaw: Radians };
  readonly scatter: readonly Scatter[];
  readonly mechanics: readonly MechanicSpec[];
  readonly arena?: ArenaDef;
  /** A stage without one has no demons. */
  readonly encounter?: EncounterDef;
}

export type LightKey = keyof typeof import('../look/lights.json');

export interface GroundSpec {
  /** Side of the square world, metres, centred on the origin. */
  readonly size: number;
  readonly height: (x: number, z: number) => number;
  /** Half-width over which the ground eases flat under the path. */
  readonly pathWidth: number;
}

export interface Scatter {
  readonly kind: PropKind;
  readonly count: number;
  /** Distance from the spawn, inner to outer. */
  readonly ring: readonly [inner: number, outer: number];
  /** Keep this far from the path's centre line. */
  readonly avoidPath?: number;
  /** Keep this far from any other prop of this scatter. */
  readonly gap?: number;
  readonly scale?: readonly [min: number, max: number];
  /** Ground circles this scatter leaves bare: a hut's yard, a glade, a brook's banks. */
  readonly avoid?: readonly (readonly [x: number, z: number, radius: number])[];
}

/** The prop kinds. render/renderer.ts gives each its art with `satisfies Record<PropKind, …>`, so a new kind fails the build until it has some. */
export type PropKind = 'tree' | 'rock' | 'bush' | 'grass' | 'post' | PanchavatiKind | StoryPropKind;

/** Chapter 1's own kinds, art in src/world/panchavati/art.ts. */
export type PanchavatiKind = 'hut' | 'ashoka' | 'bamboo' | 'brook' | 'reed' | 'river' | 'plantain' | 'moss' | 'stone' | 'bound';

/** The collider each kind gets at scale 1, or null for foliage, which nothing collides with. */
export const PROP_BODIES = {
  tree: { radius: 0.32, height: 5 },
  rock: { radius: 0.9, height: 1.1 },
  post: { radius: 0.16, height: 1.8 },
  bush: null,
  grass: null,
  ...STORY_BODIES,
  hut: { radius: 2.5, height: 3.4 },
  ashoka: { radius: 0.3, height: 5 },
  bamboo: { radius: 0.6, height: 7 },
  // Rising from the brook's bed to knee height over its banks, unseen: too high to wade, low enough to leap.
  brook: { radius: 0.55, height: 1.1 },
  reed: null,
  // The Godavari's bank: taller than any leap.
  river: { radius: 4, height: 2.5 },
  plantain: { radius: 0.2, height: 2.4 },
  moss: null,
  stone: { radius: 0.55, height: 2.6 },
  // Unseen, at the world's edge, so no one runs off the ground.
  bound: { radius: 2.6, height: 6 },
} as const satisfies Record<PropKind, { readonly radius: number; readonly height: number } | null>;

/** Heights on a square grid centred on the origin: `res` samples a side, row-major by z then x, `size` metres a side. */
export interface Heightfield {
  readonly size: number;
  readonly res: number;
  readonly heights: Float32Array;
}

/** Metres between heightfield samples. Fine enough for a foot on a 1.8 m hill, coarse enough for a phone's mesh. */
export const GROUND_STEP = 0.5;

/** Every prop in the stage, scattered and placed by mechanics alike. Physics and render read the same list. */
export interface Placement {
  readonly kind: PropKind;
  readonly at: Vec3;
  readonly yaw: Radians;
  readonly scale: number;
  /** Index into `stage.mechanics` of the mechanic that placed it, or null for scatter. */
  readonly owner: number | null;
}

export function defineStage<C extends string>(def: StageDef<C>): StageDef<C> {
  return def;
}

/** The one terrain helper: a few octaves of seeded value noise. */
export function hills(o: { readonly amp: number; readonly scale: number; readonly seed: number }): (x: number, z: number) => number {
  const lattice = (ix: number, iz: number, octave: number): number => {
    let h = (ix * 374761393 + iz * 668265263 + (o.seed + octave * 1013) * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const noise = (x: number, z: number, octave: number): number => {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = smooth(x - ix), fz = smooth(z - iz);
    const a = lattice(ix, iz, octave), b = lattice(ix + 1, iz, octave);
    const c = lattice(ix, iz + 1, octave), d = lattice(ix + 1, iz + 1, octave);
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  };
  return (x, z) => {
    let h = 0, amp = 1, freq = 1 / o.scale, total = 0;
    for (let octave = 0; octave < 3; octave += 1) {
      h += (noise(x * freq, z * freq, octave) * 2 - 1) * amp;
      total += amp;
      amp *= 0.45;
      freq *= 2.1;
    }
    return (o.amp * h) / total;
  };
}

/** Distance in the ground plane from (x, z) to the polyline, and the nearest point on it. */
export function nearestOnPath(path: readonly Vec2[], x: number, z: number): { readonly dist: number; readonly at: Vec2 } {
  let best = Infinity, bx = x, bz = z;
  for (let i = 0; i + 1 < path.length; i += 1) {
    const [ax, az] = path[i]!, [cx, cz] = path[i + 1]!;
    const dx = cx - ax, dz = cz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const px = ax + dx * t, pz = az + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) { best = d; bx = px; bz = pz; }
  }
  return { dist: best, at: [bx, bz] };
}

/** Bilinear height at a world point, clamped to the field's edge. Placement, render and tests read the ground through this. */
export function heightAt(f: Heightfield, x: number, z: number): number {
  const step = f.size / (f.res - 1);
  const gx = Math.max(0, Math.min(f.res - 1.000001, (x + f.size / 2) / step));
  const gz = Math.max(0, Math.min(f.res - 1.000001, (z + f.size / 2) / step));
  const ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
  const at = (i: number, k: number) => f.heights[k * f.res + i]!;
  const top = at(ix, iz) + (at(ix + 1, iz) - at(ix, iz)) * fx;
  const bottom = at(ix, iz + 1) + (at(ix + 1, iz + 1) - at(ix, iz + 1)) * fx;
  return top + (bottom - top) * fz;
}

/** Samples `ground.height`, eased flat under the path. Physics' heightfield and the render mesh are both this. */
export function sampleGround(stage: StageDef): Heightfield {
  const { size, height, pathWidth } = stage.ground;
  const res = Math.round(size / GROUND_STEP) + 1;
  const heights = new Float32Array(res * res);
  const step = size / (res - 1);
  for (let k = 0; k < res; k += 1) {
    for (let i = 0; i < res; i += 1) {
      const x = -size / 2 + i * step, z = -size / 2 + k * step;
      const near = nearestOnPath(stage.path, x, z);
      // Across the path the ground takes the centre line's height, so the path is level side to side.
      const w = 1 - smoothstep(pathWidth, pathWidth * 2.5, near.dist);
      heights[k * res + i] = height(x, z) + (height(near.at[0], near.at[1]) - height(x, z)) * w;
    }
  }
  return { size, res, heights };
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** mulberry32: small, fast, seeded. Every random choice in a stage comes from one of these. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BLOCK_CLEARANCE = 1.2;

function onBlock(b: ArenaDef['blocks'][number], x: number, z: number, pad: number): boolean {
  const dx = x - b.at[0], dz = z - b.at[2];
  const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
  return Math.abs(dx * c - dz * s) <= b.size[0] / 2 + pad && Math.abs(dx * s + dz * c) <= b.size[2] / 2 + pad;
}

/** Seeded and deterministic: scatter first, then each mechanic's props in stage order. */
export function placeProps(stage: StageDef, ground: Heightfield): readonly Placement[] {
  const out: Placement[] = [];
  const rng = seeded(stage.seed);
  const [sx, sz] = stage.spawn.at;
  const half = ground.size / 2 - 1;
  const blocks = stage.arena?.blocks ?? [];
  for (const sc of stage.scatter) {
    const mine: Vec2[] = [];
    // Rejection sampling with a bounded number of tries, so a crowded ring places fewer props instead of hanging.
    for (let tries = 0; mine.length < sc.count && tries < sc.count * 30; tries += 1) {
      const r = Math.sqrt(sc.ring[0] ** 2 + rng() * (sc.ring[1] ** 2 - sc.ring[0] ** 2));
      const a = rng() * Math.PI * 2;
      const x = sx + Math.sin(a) * r, z = sz + Math.cos(a) * r;
      const yaw = rng() * Math.PI * 2;
      const scale = sc.scale ? sc.scale[0] + rng() * (sc.scale[1] - sc.scale[0]) : 1;
      if (Math.abs(x) > half || Math.abs(z) > half) continue;
      if (sc.avoidPath !== undefined && nearestOnPath(stage.path, x, z).dist < sc.avoidPath) continue;
      if (sc.gap !== undefined && mine.some(([mx, mz]) => Math.hypot(mx - x, mz - z) < sc.gap!)) continue;
      if (blocks.some((b) => onBlock(b, x, z, BLOCK_CLEARANCE))) continue;
      if (sc.avoid?.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r)) continue;
      mine.push([x, z]);
      out.push({ kind: sc.kind, at: [x, heightAt(ground, x, z), z], yaw, scale, owner: null });
    }
  }
  stage.mechanics.forEach((m, owner) => {
    for (const p of m.props) {
      out.push({ kind: p.kind, at: [p.at[0], heightAt(ground, p.at[0], p.at[1]), p.at[1]], yaw: p.yaw ?? 0, scale: p.scale ?? 1, owner });
    }
  });
  return out;
}
