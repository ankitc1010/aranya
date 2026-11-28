import { DT, wrapAngle, type Radians, type Vec3 } from './math';
import type { InputFrame } from './input';
import type { Character, SeamWarning } from './character';
import { heightAt, placeProps, sampleGround, seeded, type Heightfield, type Placement, type StageDef } from './stage';
import type { Cue, HeroView, MechanicRun, PropPose } from './mechanic';
import { CAMERA, initCamera, stepCamera, viewOf, type CameraView } from './camera';
import { copyPose, createPose, type Pose } from './pose';
import { createProbe, type Probe } from './probe';
import { coastDistance, initHero, resolveHero, stepHero, type Action, type HeroEvent, type Strike } from './hero';
import { createPhysics } from './physics';
import { createAnimator } from './anim/animator';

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
  readonly hero: {
    readonly pos: Vec3;
    readonly yaw: Radians;
    readonly pose: Pose;
    readonly invulnerable: boolean;
    /** What he is doing and how fast he moves, for the page hook and the dev overlay. */
    readonly action: Action['kind'];
    readonly vel: Vec3;
    /** The expression the body's dominant clip names (`Look.face.cells` key); the renderer swaps the face and sets the jaw from it. */
    readonly face: string;
  };
  readonly camera: CameraView;
  /** Mechanics' prop poses, by placement index. */
  readonly props: ReadonlyMap<number, PropPose>;
  /** This tick's one-shots. The shell collects them across the ticks of one display frame. */
  readonly cues: readonly Cue[];
}

/** His head turns to an offer only inside this angle of his facing. */
const LOOK_CONE: Radians = (100 * Math.PI) / 180;

/** The cue each hero event makes, beside whatever the mechanics cue. */
const HERO_CUES: { readonly [E in HeroEvent]: readonly Cue[] } = {
  dash: [{ kind: 'vibrate', ms: 12 }],
  attack: [],
  hurt: [{ kind: 'vibrate', ms: 40 }, { kind: 'shake', amp: 0.12, ms: 220 }],
  dodged: [{ kind: 'vibrate', ms: 8 }],
  buffered: [],
};

interface Running {
  readonly run: MechanicRun;
  readonly rng: () => number;
  /** Index of this mechanic's first prop in `placements`; its props follow in its own order. */
  readonly first: number;
}

/** Frame's fields, writable here only: the game rewrites its two frames in place. */
interface FrameBuffer {
  tick: number;
  hero: { pos: Vec3; yaw: Radians; pose: Pose; invulnerable: boolean; action: Action['kind']; vel: Vec3; face: string };
  camera: CameraView;
  props: Map<number, PropPose>;
  cues: Cue[];
}

/** Builds the heightfield, places props, starts Rapier, resolves the hero, starts each mechanic. */
export async function createGame<C extends string>(stage: StageDef<C>, character: Character<StageDef<C>['hero']['clips']>, warnings: readonly SeamWarning[]): Promise<Game> {
  const ground = sampleGround(stage);
  const placements = placeProps(stage, ground);
  const def = resolveHero(stage.hero, character);
  const [sx, sz] = stage.spawn.at;
  let pos: Vec3 = [sx, heightAt(ground, sx, sz), sz];
  const physics = await createPhysics(ground, placements, { at: pos, radius: def.radius, height: def.height });
  const animator = createAnimator(character);
  const probe = createProbe();

  let hero = initHero(stage.spawn.yaw, stage.spawn.yaw);
  let grounded = true;
  let rig = initCamera({ pos, vel: hero.vel, facing: hero.facing, height: def.height }, CAMERA);
  let strikes: readonly Strike[] = [];
  let look: Vec3 | null = null;
  let n = 0;

  const running: Running[] = stage.mechanics.map((m, i) => ({
    run: m.start(),
    rng: seeded(stage.seed * 7919 + i + 1),
    first: placements.findIndex((p) => p.owner === i),
  }));
  const poses = new Map<number, PropPose>();

  const frame = (): FrameBuffer => {
    const pose = createPose(character.rig.names.length);
    copyPose(character.rig.rest, pose);
    return {
      tick: -1,
      hero: { pos, yaw: hero.facing, pose, invulnerable: false, action: hero.action.kind, vel: hero.vel, face: 'neutral' },
      camera: viewOf(rig, CAMERA),
      props: new Map(),
      cues: [],
    };
  };
  const frames = { prev: frame(), cur: frame() };

  return {
    frames,
    probe,
    world: { ground, placements },
    warnings,

    tick(input) {
      const tick = n++;

      const step = stepHero(hero, input, { tick, def, cameraYaw: rig.yaw, pos, grounded, strikes, look });

      const contact = physics.moveHero([step.want[0] * DT, step.want[1] * DT, step.want[2] * DT]);
      const vel: Vec3 = [(contact.pos[0] - pos[0]) / DT, (contact.pos[1] - pos[1]) / DT, (contact.pos[2] - pos[2]) / DT];
      const lastVel = hero.vel;
      pos = contact.pos;
      grounded = contact.grounded;
      hero = { ...step.state, vel };

      const hits = step.hit === null ? [] : physics.hitTest(step.hit);

      const cues: Cue[] = step.events.flatMap((e) => HERO_CUES[e]);
      const aimed: Strike[] = [];
      const offers: { at: Vec3; radius: number }[] = [];
      const view: HeroView = { pos, vel, facing: hero.facing, action: hero.action.kind, invulnerable: step.invulnerable };
      running.forEach((m, i) => {
        const struck = hits.filter((h) => placements[h.placement]!.owner === i).map((h) => ({ prop: h.placement - m.first, at: h.at }));
        m.run.tick({
          time: tick * DT,
          dt: DT,
          hero: view,
          rng: m.rng,
          struck,
          strike: (s) => aimed.push(s),
          offerLook: (at, radius) => offers.push({ at, radius }),
          pose: (prop, p) => poses.set(m.first + prop, p),
          cue: (c) => cues.push(c),
        });
      });
      strikes = aimed;

      look = null;
      let nearest = Infinity;
      for (const o of offers) {
        const dx = o.at[0] - pos[0], dz = o.at[2] - pos[2];
        const d = Math.hypot(dx, dz);
        if (d <= o.radius && d < nearest && Math.abs(wrapAngle(Math.atan2(dx, dz) - hero.facing)) <= LOOK_CONE) {
          nearest = d;
          look = o.at;
        }
      }

      rig = stepCamera(rig, { pos, vel, facing: hero.facing, height: def.height }, input, physics, CAMERA, DT);

      animator.step(
        { root: { pos, vel, push: [step.want[0], step.want[2]], facing: hero.facing, facingVel: hero.facingVel, grounded }, intent: step.intent, act: step.act, look, stopDistance: coastDistance(def.move, Math.hypot(vel[0], vel[2])) },
        physics,
        DT,
      );

      probe.record({ input, wish: step.intent.dir, hero: step, vel, lastVel, anim: animator.sample });

      const out = frames.prev;
      frames.prev = frames.cur;
      frames.cur = out;
      out.tick = tick;
      out.hero.pos = pos;
      out.hero.yaw = hero.facing;
      copyPose(animator.pose, out.hero.pose);
      out.hero.invulnerable = step.invulnerable;
      out.hero.action = hero.action.kind;
      out.hero.vel = vel;
      out.hero.face = animator.sample.face;
      out.camera = viewOf(rig, CAMERA);
      out.props.clear();
      for (const [k, p] of poses) out.props.set(k, p);
      out.cues = cues;
    },
  };
}
