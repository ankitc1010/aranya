import type { Radians, Vec3 } from './math';
import type { InputFrame } from './input';
import type { Character, SeamWarning } from './character';
import type { Heightfield, Placement, StageDef } from './stage';
import type { Cue, PropPose } from './mechanic';
import type { CameraView } from './camera';
import type { Pose } from './anim/pose';
import type { Probe } from './probe';

/**
 * One running stage, and the only owner of the hero, the camera rig, the animator, the mechanics and the physics
 * world. The shell calls `tick` at 60 Hz and reads `frames`. Nothing else writes any of this state.
 *
 * Tick order. Each step reads only what earlier steps of this tick, or last tick, wrote:
 *   1 hero       stepHero(state, input, { cameraYaw and strikes from last tick, look target, ... })
 *                → wanted velocity, act clip, active hit. Velocity answers input on this tick.
 *   2 physics    moveHero(want · dt) → pos, grounded, normal; vel = actual displacement / dt
 *   3 hits       physics.hitTest(hero hit) → each mechanic's `struck`
 *   4 mechanics  tick each in stage order → strikes (for next tick's step 1), look offers, prop poses, cues
 *   5 look       the nearest offer within its radius and within 100° of his facing, else none
 *   6 camera     stepCamera(rig, hero, input, physics)
 *   7 body       animator.step(drive, physics)
 *   8 probe      probe.record(...)
 *   9 frames     swap prev and cur; write cur
 * Strikes from step 4 reach the hero at the next step 1, so no mechanic writes hero state and the order of
 * mechanics never matters to him.
 */
export interface Game {
  tick(input: InputFrame): void;
  /** The last two ticks. The renderer interpolates between them; both are rewritten in place each tick. */
  readonly frames: { readonly prev: Frame; readonly cur: Frame };
  readonly probe: Probe;
  /** The ground and every prop, built once here. The renderer draws this same list, so what you see is what collides. */
  readonly world: { readonly ground: Heightfield; readonly placements: readonly Placement[] };
  /** Load-time warnings: a missing optional clip, a sidecar figure the gait audit disputes. Shown in the dev overlay. */
  readonly warnings: readonly SeamWarning[];
}

export interface Frame {
  readonly tick: number;
  readonly hero: { readonly pos: Vec3; readonly yaw: Radians; readonly pose: Pose; readonly invulnerable: boolean };
  readonly camera: CameraView;
  /** Mechanics' prop poses, by placement index. */
  readonly props: ReadonlyMap<number, PropPose>;
  /** This tick's one-shots. The shell collects them across the ticks of one display frame. */
  readonly cues: readonly Cue[];
}

/** Builds the heightfield, places props, starts Rapier, resolves the hero, starts each mechanic. */
export async function createGame<C extends string>(stage: StageDef<C>, character: Character<StageDef<C>['hero']['clips']>, warnings: readonly SeamWarning[]): Promise<Game> {
  throw new Error('not implemented');
}
