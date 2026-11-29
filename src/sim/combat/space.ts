import type { Vec3 } from '../math';
import type { ActorId } from './actor';
import type { Box } from './arena';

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
