import type { Vec3 } from '../sim/math';
import { PROP_BODIES, type Placement } from '../sim/stage';
import type { View } from './director';

/**
 * What stands between a cutscene camera and its subjects: every prop's body (a trunk, a hut, a boulder), the
 * canopies of the trees, and the arena's blocks. Pure, so the director can test a shot before it takes it and a test
 * can put a tree between a camera and a speaker.
 */
export type Occluder =
  | { readonly kind: 'cylinder'; readonly x: number; readonly z: number; readonly y0: number; readonly y1: number; readonly r: number }
  | { readonly kind: 'sphere'; readonly c: Vec3; readonly r: number }
  | { readonly kind: 'box'; readonly c: Vec3; readonly half: Vec3; readonly yaw: number };

/** The leaf masses over a trunk, at scale 1, from render/props.ts's tree. Kinds drawn as a tree share them. */
const TREE_CROWN: readonly { readonly at: Vec3; readonly r: number }[] = [
  { at: [0, 3.5, 0], r: 1.4 },
  { at: [0.8, 2.85, 0.35], r: 1.0 },
  { at: [-0.7, 3.0, -0.45], r: 1.05 },
  { at: [0.1, 4.35, -0.1], r: 0.85 },
];
const CROWNS: Readonly<Record<string, readonly { readonly at: Vec3; readonly r: number }[]>> = {
  tree: TREE_CROWN,
  ashoka: TREE_CROWN,
  burning: TREE_CROWN,
  // Broad leaves over a short stem, and a bush's mass: only a low camera meets the bush.
  plantain: [{ at: [0, 2.1, 0], r: 1.1 }],
  bush: [{ at: [0, 0.4, 0], r: 0.6 }],
};

export interface BlockLike {
  readonly at: Vec3;
  readonly size: Vec3;
  readonly yaw: number;
}

export function occludersOf(placements: readonly Placement[], blocks: readonly BlockLike[], ground: (x: number, z: number) => number): Occluder[] {
  const out: Occluder[] = [];
  for (const p of placements) {
    const body = (PROP_BODIES as Readonly<Record<string, { readonly radius: number; readonly height: number } | null>>)[p.kind] ?? null;
    if (body) out.push({ kind: 'cylinder', x: p.at[0], z: p.at[2], y0: p.at[1] - 0.2, y1: p.at[1] + body.height * p.scale, r: body.radius * p.scale });
    for (const c of CROWNS[p.kind] ?? []) {
      const cs = Math.cos(p.yaw), sn = Math.sin(p.yaw);
      const x = c.at[0] * cs + c.at[2] * sn, z = -c.at[0] * sn + c.at[2] * cs;
      // A crown is drawn a little smaller than its blob's radius once the blob's noise is in; 0.85 keeps a grazing ray clear.
      out.push({ kind: 'sphere', c: [p.at[0] + x * p.scale, p.at[1] + c.at[1] * p.scale, p.at[2] + z * p.scale], r: c.r * p.scale * 0.85 });
    }
  }
  for (const b of blocks) out.push({ kind: 'box', c: [b.at[0], ground(b.at[0], b.at[2]) + b.at[1], b.at[2]], half: [b.size[0] / 2, b.size[1] / 2, b.size[2] / 2], yaw: b.yaw });
  return out;
}

/** Whether the segment a→b passes through the occluder (a start inside it counts). */
export function segmentHits(o: Occluder, a: Vec3, b: Vec3): boolean {
  const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  if (o.kind === 'sphere') {
    const f: Vec3 = [a[0] - o.c[0], a[1] - o.c[1], a[2] - o.c[2]];
    const A = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
    const B = 2 * (f[0] * d[0] + f[1] * d[1] + f[2] * d[2]);
    const C = f[0] * f[0] + f[1] * f[1] + f[2] * f[2] - o.r * o.r;
    if (C <= 0) return true;
    const disc = B * B - 4 * A * C;
    if (disc < 0 || A === 0) return false;
    const s = Math.sqrt(disc);
    const t0 = (-B - s) / (2 * A), t1 = (-B + s) / (2 * A);
    return t1 >= 0 && t0 <= 1;
  }
  if (o.kind === 'cylinder') {
    const fx = a[0] - o.x, fz = a[2] - o.z;
    const A = d[0] * d[0] + d[2] * d[2];
    const B = 2 * (fx * d[0] + fz * d[2]);
    const C = fx * fx + fz * fz - o.r * o.r;
    let t0: number, t1: number;
    if (A < 1e-12) {
      if (C > 0) return false;
      [t0, t1] = [0, 1];
    } else {
      const disc = B * B - 4 * A * C;
      if (disc < 0) return false;
      const s = Math.sqrt(disc);
      [t0, t1] = [(-B - s) / (2 * A), (-B + s) / (2 * A)];
    }
    t0 = Math.max(0, t0);
    t1 = Math.min(1, t1);
    if (t0 > t1) return false;
    // Inside the circle for t in [t0, t1]: the height there must meet [y0, y1].
    const y0 = a[1] + d[1] * t0, y1 = a[1] + d[1] * t1;
    return Math.max(y0, y1) >= o.y0 && Math.min(y0, y1) <= o.y1;
  }
  const cs = Math.cos(o.yaw), sn = Math.sin(o.yaw);
  const local = (p: Vec3): Vec3 => {
    const x = p[0] - o.c[0], z = p[2] - o.c[2];
    return [x * cs - z * sn, p[1] - o.c[1], x * sn + z * cs];
  };
  const la = local(a), lb = local(b);
  let t0 = 0, t1 = 1;
  for (let k = 0; k < 3; k += 1) {
    const dk = lb[k]! - la[k]!;
    const h = o.half[k]!;
    if (Math.abs(dk) < 1e-12) {
      if (la[k]! < -h || la[k]! > h) return false;
      continue;
    }
    let u0 = (-h - la[k]!) / dk, u1 = (h - la[k]!) / dk;
    if (u0 > u1) [u0, u1] = [u1, u0];
    t0 = Math.max(t0, u0);
    t1 = Math.min(t1, u1);
    if (t0 > t1) return false;
  }
  return true;
}

/** True when nothing stands between the eye and any of the points. The last 0.3 m before a point is never tested. */
export function clear(occ: readonly Occluder[], eye: Vec3, points: readonly Vec3[]): boolean {
  for (const p of points) {
    const d = Math.hypot(p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]);
    if (d < 1e-3) continue;
    const k = Math.max(0, (d - 0.3) / d);
    const end: Vec3 = [eye[0] + (p[0] - eye[0]) * k, eye[1] + (p[1] - eye[1]) * k, eye[2] + (p[2] - eye[2]) * k];
    const minX = Math.min(eye[0], end[0]), maxX = Math.max(eye[0], end[0]), minZ = Math.min(eye[2], end[2]), maxZ = Math.max(eye[2], end[2]);
    for (const o of occ) {
      const [ox, oz, r] = o.kind === 'cylinder' ? [o.x, o.z, o.r] : o.kind === 'sphere' ? [o.c[0], o.c[2], o.r] : [o.c[0], o.c[2], Math.hypot(o.half[0], o.half[2])];
      if (ox + r < minX || ox - r > maxX || oz + r < minZ || oz - r > maxZ) continue;
      if (segmentHits(o, eye, end)) return false;
    }
  }
  return true;
}

/** One way to move a blocked shot: swing the eye round the look point, raise it, and bring it in. */
export interface Adjust {
  readonly swing: number;
  readonly rise: number;
  readonly pull: number;
}

export const NO_ADJUST: Adjust = { swing: 0, rise: 0, pull: 1 };

/** In the order the director tries them: the smallest change that clears the shot wins. */
export const ADJUSTS: readonly Adjust[] = [
  NO_ADJUST,
  { swing: 30, rise: 0, pull: 1 },
  { swing: -30, rise: 0, pull: 1 },
  { swing: 60, rise: 0, pull: 1 },
  { swing: -60, rise: 0, pull: 1 },
  { swing: 0, rise: 1.2, pull: 1 },
  { swing: 0, rise: 0, pull: 0.6 },
  { swing: 30, rise: 0, pull: 0.6 },
  { swing: -30, rise: 0, pull: 0.6 },
  { swing: 0, rise: 2.5, pull: 0.8 },
  { swing: 90, rise: 0.6, pull: 0.8 },
  { swing: -90, rise: 0.6, pull: 0.8 },
  { swing: 180, rise: 0.4, pull: 0.8 },
  { swing: 0, rise: 0.8, pull: 0.4 },
];

export function adjust(v: View, a: Adjust): View {
  if (a === NO_ADJUST) return v;
  const th = (a.swing * Math.PI) / 180, cs = Math.cos(th), sn = Math.sin(th);
  const ox = v.eye[0] - v.at[0], oz = v.eye[2] - v.at[2];
  const x = (ox * cs + oz * sn) * a.pull, z = (-ox * sn + oz * cs) * a.pull;
  return { eye: [v.at[0] + x, v.at[1] + (v.eye[1] - v.at[1]) * a.pull + a.rise, v.at[2] + z], at: v.at, fov: v.fov };
}

/** The first adjustment, in order, that leaves every subject in plain sight; null when none does. */
export function unblock(occ: readonly Occluder[], v: View, subjects: readonly Vec3[]): Adjust | null {
  for (const a of ADJUSTS) if (clear(occ, adjust(v, a).eye, subjects)) return a;
  return null;
}
