import RAPIER from '@dimforge/rapier3d-compat';
import { wrapAngle, type Vec3 } from './math';
import type { HeroHit } from './hero';
import { PROP_BODIES, type Heightfield, type Placement } from './stage';

/**
 * The one file that imports Rapier (@dimforge/rapier3d-compat, Apache 2.0, WASM inlined so it also runs in Node).
 * Everything else asks it questions in domain terms. The animator and the camera take only the narrow ports below,
 * so their tests run against analytic ground and walls without Rapier.
 *
 * Colliders: the terrain heightfield, and a cylinder per solid prop (stage.ts PROP_BODIES). Foliage has none, so the
 * camera and the feet ignore grass and bushes for free.
 */
export interface Physics extends Ground, Sweep {
  /** Moves the hero's capsule by `delta`: slides along walls, steps up 0.3 m, refuses slopes over 50°, snaps down. */
  moveHero(delta: Vec3): HeroContact;
  /** The hero's hit against props that belong to mechanics. */
  hitTest(hit: HeroHit): readonly { readonly placement: number; readonly at: Vec3 }[];
}

export interface HeroContact {
  readonly pos: Vec3;
  readonly grounded: boolean;
  readonly normal: Vec3;
}

/** The ground under a point: terrain and solid props, never the hero. Foot IK's port. */
export interface Ground {
  ground(x: number, z: number, fromY: number): { readonly y: number; readonly normal: Vec3 } | null;
}

/** First hit of a sphere moving from `from` to `to`, as a fraction of the way; never the hero. The camera's port. */
export interface Sweep {
  sweep(from: Vec3, to: Vec3, radius: number): number | null;
}

const STEP_UP = 0.3;
const MAX_SLOPE = (50 * Math.PI) / 180;
const SNAP_DOWN = 0.3;
/** Rapier keeps this gap between the capsule and the world; the reported base sits this far above the ground. */
const SKIN = 0.02;
const UP = { x: 0, y: 1, z: 0 };
const NO_ROTATION = { x: 0, y: 0, z: 0, w: 1 };

let ready: Promise<void> | null = null;

export async function createPhysics(
  ground: Heightfield,
  placements: readonly Placement[],
  hero: { readonly at: Vec3; readonly radius: number; readonly height: number },
): Promise<Physics> {
  await (ready ??= RAPIER.init());
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });

  // Rapier's heightfield is column-major with x as the column: the transpose of our row-major-by-z grid.
  const { res, size } = ground;
  const cells = new Float32Array(res * res);
  for (let k = 0; k < res; k += 1) for (let i = 0; i < res; i += 1) cells[i * res + k] = ground.heights[k * res + i]!;
  // Rapier 0.21 loses a character move, and a vertical ray, that starts exactly on a heightfield vertex, and stage
  // points (the spawn at the origin among them) sit on whole metres, which are vertices. Shifting the field a fraction
  // of a millimetre off the grid keeps every such point inside a cell; heights move by well under 0.1 mm.
  world.createCollider(RAPIER.ColliderDesc.heightfield(res - 1, res - 1, cells, { x: size, y: 1, z: size }).setTranslation(3.1e-4, 0, 1.7e-4));

  const owners = new Map<number, number>();
  placements.forEach((p, index) => {
    const body = PROP_BODIES[p.kind];
    if (body === null) return;
    const h = body.height * p.scale;
    const c = world.createCollider(RAPIER.ColliderDesc.cylinder(h / 2, body.radius * p.scale).setTranslation(p.at[0], p.at[1] + h / 2, p.at[2]));
    if (p.owner !== null) owners.set(c.handle, index);
  });

  const half = hero.height / 2;
  const capsule = world.createCollider(
    RAPIER.ColliderDesc.capsule(half - hero.radius, hero.radius).setTranslation(hero.at[0], hero.at[1] + half + SKIN, hero.at[2]),
  );
  const kcc = world.createCharacterController(SKIN);
  kcc.setUp(UP);
  kcc.setSlideEnabled(true);
  kcc.enableAutostep(STEP_UP, 0.1, false);
  kcc.setMaxSlopeClimbAngle(MAX_SLOPE);
  kcc.setMinSlopeSlideAngle(MAX_SLOPE);
  kcc.enableSnapToGround(SNAP_DOWN);
  // Builds the broad phase once. Nothing is simulated after this: only the capsule moves, and every query skips it.
  world.step();

  const down = (x: number, z: number, fromY: number) =>
    world.castRayAndGetNormal(new RAPIER.Ray({ x, y: fromY, z }, { x: 0, y: -1, z: 0 }), 1000, true, undefined, undefined, capsule);
  const groundAt = (x: number, z: number, fromY: number) => {
    const hit = down(x, z, fromY);
    if (hit === null) return null;
    return { y: fromY - hit.timeOfImpact, normal: [hit.normal.x, hit.normal.y, hit.normal.z] as Vec3 };
  };

  let grounded = false;
  let normal: Vec3 = [0, 1, 0];
  const minUp = Math.cos(MAX_SLOPE);

  return {
    moveHero(delta) {
      let [dx, dy, dz] = delta;
      // Ride a walkable slope: Rapier projects a level move onto the slope and loses cos² of it, which the
      // hero's velocity damper would then compound tick after tick. Moving along the plane keeps the ground speed.
      if (grounded && dy <= 0 && normal[1] >= minUp) dy = -(normal[0] * dx + normal[2] * dz) / normal[1];
      kcc.computeColliderMovement(capsule, { x: dx, y: dy, z: dz });
      const m = kcc.computedMovement();
      const c = capsule.translation();
      const at = { x: c.x + m.x, y: c.y + m.y, z: c.z + m.z };
      capsule.setTranslation(at);
      grounded = kcc.computedGrounded();
      const base: Vec3 = [at.x, at.y - half, at.z];
      normal = (grounded && groundAt(base[0], base[2], base[1] + STEP_UP)?.normal) || [0, 1, 0];
      return { pos: base, grounded, normal };
    },

    ground: groundAt,

    sweep(from, to, radius) {
      const vel = { x: to[0] - from[0], y: to[1] - from[1], z: to[2] - from[2] };
      if (vel.x === 0 && vel.y === 0 && vel.z === 0) return null;
      const hit = world.castShape({ x: from[0], y: from[1], z: from[2] }, NO_ROTATION, vel, new RAPIER.Ball(radius), 0, 1, true, undefined, undefined, capsule);
      return hit === null ? null : hit.time_of_impact;
    },

    hitTest(hit) {
      if (hit.kind === 'ray') {
        const len = Math.hypot(hit.dir[0], hit.dir[1], hit.dir[2]) || 1;
        const dir = { x: hit.dir[0] / len, y: hit.dir[1] / len, z: hit.dir[2] / len };
        const first = world.castRay(new RAPIER.Ray({ x: hit.from[0], y: hit.from[1], z: hit.from[2] }, dir), hit.range, true, undefined, undefined, capsule);
        // An arrow stops at the first solid thing, so a tree between the hero and a post shields the post.
        const index = first === null ? undefined : owners.get(first.collider.handle);
        if (first === null || index === undefined) return [];
        const t = first.timeOfImpact;
        return [{ placement: index, at: [hit.from[0] + dir.x * t, hit.from[1] + dir.y * t, hit.from[2] + dir.z * t] }];
      }
      const out: { placement: number; at: Vec3 }[] = [];
      for (const index of owners.values()) {
        const p = placements[index]!;
        const r = PROP_BODIES[p.kind]!.radius * p.scale;
        const dx = p.at[0] - hit.centre[0], dz = p.at[2] - hit.centre[2];
        const d = Math.hypot(dx, dz);
        if (d - r > hit.radius) continue;
        // `angle` is the arc's full width, centred on the facing. A prop the hero stands against is always in it.
        if (d > r && Math.abs(wrapAngle(Math.atan2(dx, dz) - hit.facing)) > hit.angle / 2) continue;
        const k = d > 0 ? (d - r) / d : 0;
        out.push({ placement: index, at: [hit.centre[0] + dx * k, hit.centre[1], hit.centre[2] + dz * k] });
      }
      return out;
    },
  };
}
