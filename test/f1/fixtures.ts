import type { Radians, Vec2, Vec3 } from '../../src/sim/math';
import type { ActorId, Body } from '../../src/sim/combat/actor';
import type { Box } from '../../src/sim/combat/arena';
import type { CoverId, CoverMap, CoverPoint } from '../../src/sim/combat/cover';
import type { CombatSpace } from '../../src/sim/combat/space';

export const id = (n: number) => n as ActorId;
export const cid = (n: number) => n as CoverId;

/** Where segment a→b enters a yawed box, as a share of the segment, or null: the slab test in the box's own frame. */
function enter(box: Box, a: Vec3, b: Vec3, pad = 0): number | null {
  const c = Math.cos(box.yaw), s = Math.sin(box.yaw);
  const local = (p: Vec3): Vec3 => {
    const dx = p[0] - box.at[0], dz = p[2] - box.at[2];
    return [dx * c - dz * s, p[1] - box.at[1], dx * s + dz * c];
  };
  const la = local(a), lb = local(b);
  const half = [box.size[0] / 2 + pad, box.size[1] / 2 + pad, box.size[2] / 2 + pad];
  let t0 = 0, t1 = 1;
  for (let k = 0; k < 3; k += 1) {
    const d = lb[k]! - la[k]!;
    const lo = -half[k]!, hi = half[k]!;
    if (Math.abs(d) < 1e-9) {
      if (la[k]! < lo || la[k]! > hi) return null;
      continue;
    }
    let ta = (lo - la[k]!) / d, tb = (hi - la[k]!) / d;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return null;
  }
  return t0;
}

/** A CombatSpace of boxes standing on y = 0 (a box's `at` is its centre). Actors are points that move freely. */
export function boxSpace(boxes: readonly Box[]): CombatSpace & { readonly rays: number } {
  const statics = [...boxes];
  const actors = new Map<ActorId, Vec3>();
  let rays = 0;
  const first = (a: Vec3, b: Vec3, pad: number) => {
    let best: number | null = null;
    for (const box of statics) {
      const t = enter(box, a, b, pad);
      if (t !== null && (best === null || t < best)) best = t;
    }
    return best;
  };
  return {
    get rays() { return rays; },
    addActor: (who, at) => { actors.set(who, at); },
    removeActor: (who) => { actors.delete(who); },
    moveActor: (who, delta) => {
      const p = actors.get(who) ?? [0, 0, 0];
      const next: Vec3 = [p[0] + delta[0], 0, p[2] + delta[2]];
      actors.set(who, next);
      return { pos: next, grounded: true, normal: [0, 1, 0] };
    },
    addStatic: (box) => { statics.push(box); },
    ray: (a, b) => { rays += 1; return first(a, b, 0); },
    sweep: (a, b, r) => first(a, b, r),
  };
}

export const wall = (at: Vec2, size: Vec3, yaw: Radians = 0): Box => ({ at: [at[0], size[1] / 2, at[1]], size, yaw, art: 'wall' });

/**
 * A CoverMap over the given points whose `protects` asks the space: a point protects against `from` when a static stands
 * between `from` and a crouched body at the point (0.9 m up for low cover, 1.4 m for high).
 */
export function coverMap(points: readonly CoverPoint[], space: CombatSpace): CoverMap {
  const byId = new Map(points.map((p) => [p.id, p]));
  const protects = (point: CoverId, from: Vec3) => {
    const p = byId.get(point);
    if (!p) return false;
    const body: Vec3 = [p.at[0], p.height === 'low' ? 0.9 : 1.4, p.at[2]];
    return space.ray(from, body) !== null;
  };
  return {
    points,
    protects,
    best: (from, radius, threat, occupied) => {
      let best: CoverPoint | null = null, bestD = Infinity;
      for (const p of points) {
        if (occupied.has(p.id)) continue;
        const d = Math.hypot(p.at[0] - from[0], p.at[2] - from[1]);
        if (d > radius) continue;
        if (threat && !protects(p.id, threat)) continue;
        if (d < bestD) { best = p; bestD = d; }
      }
      return best;
    },
  };
}

/** A cover point behind a wall: `out` points away from the obstacle, toward where the body stands. */
export function point(n: number, at: Vec2, out: Radians, height: 'low' | 'high' = 'low', links: readonly number[] = []): CoverPoint {
  return { id: cid(n), at: [at[0], 0, at[1]], out, height, edges: [], vaultable: height === 'low', links: links.map(cid) };
}

export const body = (at: Vec2, facing: Radians = 0, cover: CoverId | null = null): Body => ({ pos: [at[0], 0, at[1]], vel: [0, 0, 0], facing, facingVel: 0, grounded: true, cover });

/** Yaw that faces from `a` toward `b`: zero faces +z, positive turns toward +x. */
export const yawTo = (a: Vec2, b: Vec2): Radians => Math.atan2(b[0] - a[0], b[1] - a[1]);
