import RAPIER from '@dimforge/rapier3d-compat';
import { wrapAngle, type Radians, type Vec3 } from './math';
import { PROP_BODIES, type Heightfield, type Placement } from './stage';
import type { ActorId } from './combat/actor';
import type { CombatSpace } from './combat/space';

/**
 * The one file that imports Rapier (@dimforge/rapier3d-compat, Apache 2.0, WASM inlined so it also runs in Node).
 * Everything else asks it questions in domain terms: the world through CombatSpace, the feet through Ground, the
 * camera through Sweep. Their tests run against analytic ground and walls without Rapier.
 *
 * Colliders: the terrain heightfield, a cylinder per solid prop (stage.ts PROP_BODIES), a box per arena block, and a
 * capsule per actor. Foliage has none, so the camera and the feet ignore grass and bushes for free. Statics and
 * actors sit in separate collision groups: capsules collide with everything, and every query (sight, projectiles,
 * the camera, the feet) sees statics only.
 */
export interface Physics extends CombatSpace, Ground, Sweep {
  /** The first mechanic prop a sphere meets moving from `from` to `to`, if no other static is nearer, and where. */
  propHit(from: Vec3, to: Vec3, radius: number): { readonly placement: number; readonly at: Vec3 } | null;
  /** Every mechanic prop a horizontal arc reaches: `angle` is its full width, centred on `facing`. */
  propsInArc(centre: Vec3, facing: Radians, radius: number, angle: Radians): readonly { readonly placement: number; readonly at: Vec3 }[];
  /**
   * Once a tick, after every actor has moved: refreshes the broad phase, so the next tick's moves see where the
   * others went. Queries see statics only, so they never need it.
   */
  settle(): void;
  /**
   * `precise` false takes the cheap path where it can: a grounded capsule moving level casts once, lifted by the step
   * height, against statics and the other capsules; if nothing is in the way it moves there and snaps to the ground
   * under it, and if it stands still it costs nothing. Anything else (a hit, a drop past the snap, a jump, a steep
   * slope) falls back to the character controller, so blocks and other actors still stop it. The hero is precise.
   */
  moveActor(id: ActorId, delta: Vec3, precise?: boolean): { readonly pos: Vec3; readonly grounded: boolean; readonly normal: Vec3 };
}

/** The ground under a point: terrain and solid props, never an actor. Foot IK's port. */
export interface Ground {
  ground(x: number, z: number, fromY: number): { readonly y: number; readonly normal: Vec3 } | null;
}

/** First hit of a sphere moving from `from` to `to`, as a fraction of the way; never an actor. The camera's port. */
export interface Sweep {
  sweep(from: Vec3, to: Vec3, radius: number): number | null;
}

const STEP_UP = 0.3;
const MAX_SLOPE = (50 * Math.PI) / 180;
const SNAP_DOWN = 0.3;
/** Rapier keeps this gap between a capsule and the world; the reported base sits this far above the ground. */
const SKIN = 0.02;
/** Arena blocks reach this far below their base, so a block on a slope leaves no gap under its downhill side. */
const SINK = 0.3;
const UP = { x: 0, y: 1, z: 0 };
const NO_ROTATION = { x: 0, y: 0, z: 0, w: 1 };

const STATIC = 0x0001;
const ACTOR = 0x0002;
const groups = (member: number, filter: number) => (member << 16) | filter;
/** What a query sees: statics only. */
const STATICS_ONLY = groups(0xffff, STATIC);

let ready: Promise<void> | null = null;

interface Capsule {
  readonly collider: RAPIER.Collider;
  readonly shape: RAPIER.Capsule;
  readonly half: number;
  grounded: boolean;
  normal: Vec3;
}

export async function createPhysics(ground: Heightfield, placements: readonly Placement[]): Promise<Physics> {
  await (ready ??= RAPIER.init());
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });

  // Rapier's heightfield is column-major with x as the column: the transpose of our row-major-by-z grid.
  const { res, size } = ground;
  const cells = new Float32Array(res * res);
  for (let k = 0; k < res; k += 1) for (let i = 0; i < res; i += 1) cells[i * res + k] = ground.heights[k * res + i]!;
  // Rapier 0.21 loses a character move, and a vertical ray, that starts exactly on a heightfield vertex, and stage
  // points (the spawn at the origin among them) sit on whole metres, which are vertices. Shifting the field a fraction
  // of a millimetre off the grid keeps every such point inside a cell; heights move by well under 0.1 mm.
  world.createCollider(
    RAPIER.ColliderDesc.heightfield(res - 1, res - 1, cells, { x: size, y: 1, z: size }).setTranslation(3.1e-4, 0, 1.7e-4).setCollisionGroups(groups(STATIC, 0xffff)),
  );

  const owners = new Map<number, number>();
  placements.forEach((p, index) => {
    const body = PROP_BODIES[p.kind];
    if (body === null) return;
    const h = body.height * p.scale;
    const c = world.createCollider(
      RAPIER.ColliderDesc.cylinder(h / 2, body.radius * p.scale).setTranslation(p.at[0], p.at[1] + h / 2, p.at[2]).setCollisionGroups(groups(STATIC, 0xffff)),
    );
    if (p.owner !== null) owners.set(c.handle, index);
  });

  const kcc = world.createCharacterController(SKIN);
  kcc.setUp(UP);
  kcc.setSlideEnabled(true);
  kcc.enableAutostep(STEP_UP, 0.1, false);
  kcc.setMaxSlopeClimbAngle(MAX_SLOPE);
  kcc.setMinSlopeSlideAngle(MAX_SLOPE);
  kcc.enableSnapToGround(SNAP_DOWN);
  // Nothing is simulated: there are no rigid bodies, and contacts between bodiless colliders are off, so a step only
  // refreshes the broad phase. Moves and queries see a collider added or removed only after one, so the first of them
  // after such a change takes it. A capsule's own moves wait for settle(), at most a tick and 0.13 m behind.
  let stale = true;
  const fresh = () => {
    if (stale) world.step();
    stale = false;
  };

  const actors = new Map<ActorId, Capsule>();
  const minUp = Math.cos(MAX_SLOPE);

  const down = (x: number, z: number, fromY: number) => {
    fresh();
    return world.castRayAndGetNormal(new RAPIER.Ray({ x, y: fromY, z }, { x: 0, y: -1, z: 0 }), 1000, true, undefined, STATICS_ONLY);
  };
  const groundAt = (x: number, z: number, fromY: number) => {
    const hit = down(x, z, fromY);
    if (hit === null) return null;
    return { y: fromY - hit.timeOfImpact, normal: [hit.normal.x, hit.normal.y, hit.normal.z] as Vec3 };
  };
  const cast = (from: Vec3, to: Vec3, radius: number) => {
    const vel = { x: to[0] - from[0], y: to[1] - from[1], z: to[2] - from[2] };
    if (vel.x === 0 && vel.y === 0 && vel.z === 0) return null;
    fresh();
    return world.castShape({ x: from[0], y: from[1], z: from[2] }, NO_ROTATION, vel, new RAPIER.Ball(radius), 0, 1, true, undefined, STATICS_ONLY);
  };

  return {
    addActor(id, at, radius, height) {
      const half = height / 2;
      const collider = world.createCollider(
        RAPIER.ColliderDesc.capsule(half - radius, radius).setTranslation(at[0], at[1] + half + SKIN, at[2]).setCollisionGroups(groups(ACTOR, 0xffff)),
      );
      actors.set(id, { collider, shape: new RAPIER.Capsule(half - radius, radius), half, grounded: true, normal: [0, 1, 0] });
      stale = true;
    },

    removeActor(id) {
      const a = actors.get(id);
      if (a === undefined) return;
      world.removeCollider(a.collider, false);
      actors.delete(id);
      stale = true;
    },

    moveActor(id, delta, precise = true) {
      const a = actors.get(id)!;
      let [dx, dy, dz] = delta;
      if (!precise && a.grounded && dy <= 0) {
        const c = a.collider.translation();
        const base = c.y - a.half;
        if (dx === 0 && dz === 0) return { pos: [c.x, base, c.z], grounded: true, normal: a.normal };
        fresh();
        const blocked = world.castShape({ x: c.x, y: c.y + STEP_UP, z: c.z }, NO_ROTATION, { x: dx, y: 0, z: dz }, a.shape, 0, 1, true, undefined, groups(0xffff, STATIC | ACTOR), a.collider);
        if (blocked === null) {
          const nx = c.x + dx, nz = c.z + dz;
          const g = groundAt(nx, nz, base + STEP_UP);
          if (g !== null && base - SKIN - g.y <= SNAP_DOWN && g.normal[1] >= minUp) {
            a.collider.setTranslation({ x: nx, y: g.y + SKIN + a.half, z: nz });
            a.normal = g.normal;
            return { pos: [nx, g.y + SKIN, nz], grounded: true, normal: g.normal };
          }
        }
      }
      // Ride a walkable slope: Rapier projects a level move onto the slope and loses cos² of it, which the velocity
      // damper would then compound tick after tick. Moving along the plane keeps the ground speed.
      if (a.grounded && dy <= 0 && a.normal[1] >= minUp) dy = -(a.normal[0] * dx + a.normal[2] * dz) / a.normal[1];
      fresh();
      kcc.computeColliderMovement(a.collider, { x: dx, y: dy, z: dz });
      const m = kcc.computedMovement();
      const c = a.collider.translation();
      const at = { x: c.x + m.x, y: c.y + m.y, z: c.z + m.z };
      a.collider.setTranslation(at);
      a.grounded = kcc.computedGrounded();
      const base: Vec3 = [at.x, at.y - a.half, at.z];
      a.normal = (a.grounded && groundAt(base[0], base[2], base[1] + STEP_UP)?.normal) || [0, 1, 0];
      return { pos: base, grounded: a.grounded, normal: a.normal };
    },

    addStatic(box) {
      const [w, h, d] = box.size;
      const q = { x: 0, y: Math.sin(box.yaw / 2), z: 0, w: Math.cos(box.yaw / 2) };
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(w / 2, (h + SINK) / 2, d / 2)
          .setTranslation(box.at[0], box.at[1] + (h - SINK) / 2, box.at[2])
          .setRotation(q)
          .setCollisionGroups(groups(STATIC, 0xffff)),
      );
      stale = true;
    },

    ray(from, to) {
      const len = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
      if (len === 0) return null;
      const dir = { x: (to[0] - from[0]) / len, y: (to[1] - from[1]) / len, z: (to[2] - from[2]) / len };
      fresh();
      const hit = world.castRay(new RAPIER.Ray({ x: from[0], y: from[1], z: from[2] }, dir), len, true, undefined, STATICS_ONLY);
      return hit === null ? null : hit.timeOfImpact / len;
    },

    sweep(from, to, radius) {
      const hit = cast(from, to, radius);
      return hit === null ? null : hit.time_of_impact;
    },

    ground: groundAt,

    settle() {
      world.step();
      stale = false;
    },

    propHit(from, to, radius) {
      const hit = cast(from, to, radius);
      const index = hit === null ? undefined : owners.get(hit.collider.handle);
      if (hit === null || index === undefined) return null;
      const t = hit.time_of_impact;
      return { placement: index, at: [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t] };
    },

    propsInArc(centre, facing, radius, angle) {
      const out: { placement: number; at: Vec3 }[] = [];
      for (const index of owners.values()) {
        const p = placements[index]!;
        const r = PROP_BODIES[p.kind]!.radius * p.scale;
        const dx = p.at[0] - centre[0], dz = p.at[2] - centre[2];
        const d = Math.hypot(dx, dz);
        if (d - r > radius) continue;
        // A prop the actor stands against is always in the arc.
        if (d > r && Math.abs(wrapAngle(Math.atan2(dx, dz) - facing)) > angle / 2) continue;
        const k = d > 0 ? (d - r) / d : 0;
        out.push({ placement: index, at: [centre[0] + dx * k, centre[1], centre[2] + dz * k] });
      }
      return out;
    },
  };
}
