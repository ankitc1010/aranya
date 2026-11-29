import type { Vec3 } from '../math';
import type { ActorId } from './actor';
import type { Box } from './encounter';

/**
 * The physics port the combat world needs beyond the slice's one hero capsule: a capsule per actor, static boxes
 * for walls and cover, and the rays perception and aim cast. sim/physics.ts implements it and stays the only Rapier
 * importer; P1 owns that file. F1 never edits physics: it declares geometry in the encounter (boxes, cover,
 * vaultables) and asks questions through this port. F1's tests use an analytic fake of it.
 */
export interface CombatSpace {
  addActor(id: ActorId, at: Vec3, radius: number, height: number): void;
  removeActor(id: ActorId): void;
  /** Moves one actor's capsule by `delta`; slides, steps and snaps as the slice's hero does. */
  moveActor(id: ActorId, delta: Vec3): { readonly pos: Vec3; readonly grounded: boolean; readonly normal: Vec3 };
  addStatic(box: Box): void;
  /** First static hit along a segment, as a share of it, or null. Actors are not obstacles to sight. */
  ray(from: Vec3, to: Vec3): number | null;
  /** A sphere swept along a segment against statics, as a share of it, or null: projectiles against walls. */
  sweep(from: Vec3, to: Vec3, radius: number): number | null;
}
