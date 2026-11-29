import { GRAVITY, type Radians, type Seconds, type Vec2, type Vec3 } from '../math';
import type { Character, Clip, Joint, Rig } from '../character';
import type { Ground } from '../physics';
import { copyPose, createPose, forward, maxJointAngle, type Pose } from '../pose';
import { FEET, applyFeet, createFeet, feetJoints, type FeetOut, type FeetSample, type FeetTuning, type Hold } from './feet';
import { BLEND_HALFLIFE, NATURAL_FLOOR_DEG, createInertializer } from './inertialize';
import { LEAN, applyLean, createLean, leanJoints, type LeanSample, type LeanTuning } from './lean';
import { LOOK, applyLook, createLook, lookJoints, type LookTuning } from './look';
import { LOCO, contactOf, createMix, dominantOf, evalLoco, gaits, landFrom, naturalOf, nextLoco, playOne, sampleMix, type Contact, type Gait, type Loco, type LocoTuning } from './locomotion';
import type { MotionFacts, MotionRequest, MotionSource, PoseDrive } from './motion';
import { subtree } from './quat';

/** Ram's baked clips behind the motion seam: `createAnimator(ch, clipSource(ch, needs))`. */
export { clipSource } from './source-clips';

/**
 * The body. The game hands it what the capsule did and what the action machine is playing; it returns the pose.
 * It runs in the fixed tick, owns every piece of animation state, and is the only module outside anim/ may import
 * (the layering test enforces it).
 *
 * The pipeline, once per tick. Each layer edits the result of the ones before and writes only its own joints:
 *
 *   layer         joints it writes                                              measured here
 *   1 source      every rotation; hips translation (travel lifted out)
 *                 an act clip at the action's own clock, else locomotion
 *                 (cycle with stride matching, start, stop, turn)
 *   2 inertialize every joint: the new source plus a decaying offset            in-a-blend flag
 *   3 lean        hips rotation and translation (pivot at the feet); every      applied roll vs atan(a_lat / g)
 *                 spine joint but the last
 *   4 look        last spine joint, neck, head
 *   5 feet        hips height (pelvis drop); thigh, shin, foot of both legs     foot world positions and contacts
 *   6 measure     -                                                             largest joint change since last tick
 *
 * Each of layers 3 to 5 declares the joints whose rotation it writes, as data next to its code, and createAnimator
 * throws if two declarations share a joint, so "one writer per joint" is checked, not promised. The hips' translation
 * is the one shared channel: lean moves it about the feet, then feet adds the pelvis drop, in that order.
 *
 * The source key is the act's id, or the locomotion source (a new Loco object). A new key calls the inertializer's
 * `transition` with the last two stage-2 outputs and the new source at now and one tick earlier, with the halflife
 * for the kind entered (BLEND_HALFLIFE).
 */

export interface AnimDrive {
  /**
   * The capsule as physics left it this tick, and `push`: the ground velocity the hero's own feet asked for this tick,
   * before anything stopped him. Lean answers the push, so a bump into a tree is not read as a lean.
   */
  readonly root: { readonly pos: Vec3; readonly vel: Vec3; readonly push: Vec2; readonly facing: Radians; readonly facingVel: number; readonly grounded: boolean };
  /** The stick in world space and the speed it asks for: what starts, stops and turns anticipate. */
  readonly intent: { readonly dir: Vec2; readonly speed: number };
  /** The action machine's one-shot, or null for locomotion. */
  readonly act: ActClip | null;
  readonly look: Vec3 | null;
  /** The aim point while the bow is up, or null. */
  readonly aim?: Vec3 | null;
  /** How far the capsule will coast before it halts if the stick stays centred, by the hero's braking law: a stop clip is matched to it. */
  readonly stopDistance: number;
}

/** A one-shot at the action machine's clock. The action owns the time, so gameplay windows and frames cannot drift. */
export interface ActClip {
  readonly clip: Clip;
  readonly t: Seconds;
  /** A fresh id per action instance, so a second shot of the same clip is still a new source. */
  readonly id: number;
  /**
   * Seconds the act spends in the air, from its first tick (a dash's lunge), or absent on the ground. The body rises
   * and falls on a ballistic arc over that time and plants no foot.
   */
  readonly flight?: Seconds;
}

export interface AnimSample {
  readonly blending: boolean;
  /** The largest rotation any body joint made since last tick, degrees, and that joint's name. */
  readonly jumpDeg: number;
  readonly jumpJoint: string;
  /**
   * The playing clips' own largest per-tick body-joint change (Clip.maxStepDeg times the playback rate and the stride
   * warp; behind the seam, the source's naturalDeg): what a jump is judged against. While a blend still shows more
   * than CARRIED_DEG of the source it left, still moves the body by more than NATURAL_FLOOR_DEG a tick, or the hips
   * still rise back from a pelvis drop, that source's own motion counts too, since the screen is still finishing it.
   * Only the one source left counts, never an older one a chain of changes carried. While a foot steps back under its
   * clip (FootSample.stepping) and settles into its plant after, the leg moves as in a walking step, so the walk clip's
   * own motion counts. Never below NATURAL_FLOOR_DEG.
   */
  readonly naturalDeg: number;
  /**
   * The source playing now and the one the last change left: an act's clip name, or `cycle`, `start`, a stop clip
   * (`run_stop`, its mirror `run_stop~mirror`) or a turn clip. Names the transition a jump happened in.
   */
  readonly source: string;
  readonly from: string;
  /** The expression the clip carrying the most weight plays with (Clip.face): what the face shows this tick. */
  readonly face: string;
  readonly feet: FeetSample;
  readonly lean: LeanSample;
}

export interface Animator {
  step(d: AnimDrive, ground: Ground, dt: Seconds): void;
  /** This tick's final local pose. Reused in place every tick; the game copies it into the frame. */
  readonly pose: Pose;
  readonly sample: AnimSample;
}

/** The body fed by a motion source: the pose step hands it a PoseDrive each tick. */
export interface PoseAnimator {
  step(d: PoseDrive, ground: Ground, dt: Seconds): void;
  readonly pose: Pose;
  readonly sample: AnimSample;
}

/** This tick's facts, and the halflife the blend should use if the key changed: shorter into a move than into the cycle. */
export interface BodyFacts extends MotionFacts {
  readonly halflife: Seconds;
}

/**
 * A motion source the body can blend from. On a new key the inertializer needs the new motion one tick back, to carry
 * the velocity difference as well as the offset, and MotionSource has no way to say it; `previous` does.
 */
export interface BodySource extends MotionSource {
  sample(req: MotionRequest, out: Pose): BodyFacts;
  /** The motion of the last `sample`, one tick earlier along its own clocks, into `out`. */
  previous(out: Pose): void;
}

/** Thrown by createAnimator when two layers would write one joint's rotation. */
export class JointOverlap extends Error {
  constructor(readonly joint: string, readonly layers: readonly [string, string]) {
    super(`anim layers ${layers[0]} and ${layers[1]} both write ${joint}`);
  }
}

const OWNERS: readonly (readonly [string, (rig: Rig) => readonly Joint[]])[] = [['lean', leanJoints], ['look', lookJoints], ['feet', feetJoints]];

function checkOwnership(rig: Rig): void {
  const owner = new Map<number, string>();
  for (const [layer, joints] of OWNERS) {
    for (const j of joints(rig)) {
      const first = owner.get(j);
      if (first !== undefined) throw new JointOverlap(rig.names[j] ?? String(j), [first, layer]);
      owner.set(j, layer);
    }
  }
}

const CYCLE: Loco = { kind: 'cycle' };

/**
 * The shortest halflife that blends away an offset of `offsetDeg` without a leap: a critically damped offset's speed
 * changes by y² · x · dt² on its first tick, and that is held to SETTLE_SHARE of the motion the clips allow
 * (`naturalDeg` a tick). A small offset blends at the kind's own halflife; a large one into a slow clip takes longer.
 */
function settleHalflife(offsetDeg: number, naturalDeg: number, dt: Seconds): Seconds {
  if (offsetDeg <= 0) return 0;
  const y = Math.sqrt((SETTLE_SHARE * Math.max(naturalDeg, NATURAL_FLOOR_DEG)) / (offsetDeg * dt * dt));
  return (2 * Math.LN2) / y;
}

const SETTLE_SHARE = 0.4;

/** A flight's body is in the air once the arc has lifted it this far, metres. */
const AIR_LIFT = 0.03;
/** A blend whose largest body-joint offset is under this no longer shows the source it left. */
const CARRIED_DEG = 1;
/** Metres a tick below which the feet layer's pelvis drop counts as settled. */
const PELVIS_STILL = 0.001;

/** Every tuning table the body reads. A hero may pass its own; the defaults are each layer's. */
export interface AnimTuning {
  readonly loco: LocoTuning;
  readonly feet: FeetTuning;
  readonly lean: LeanTuning;
  readonly look: LookTuning;
}

export const ANIM: AnimTuning = { loco: LOCO, feet: FEET, lean: LEAN, look: LOOK };

/**
 * The slice's body, fed an AnimDrive by game.ts, or, given a source, the body behind the motion seam: layers 1 and 2
 * come from the source and the rest of the stack runs as for the slice. A PoseDrive has no push of the hero's own
 * feet, so lean reads the capsule's velocity change; it carries no start, stop or turn intent beyond the request's.
 */
export function createAnimator(ch: Character, tuning?: AnimTuning): Animator;
export function createAnimator(ch: Character, source: BodySource, tuning?: AnimTuning): PoseAnimator;
export function createAnimator(ch: Character, a?: AnimTuning | BodySource, b?: AnimTuning): Animator & PoseAnimator {
  const source = a && 'sample' in a ? a : null;
  const tuning = (source ? b : (a as AnimTuning | undefined)) ?? ANIM;
  const rig = ch.rig;
  checkOwnership(rig);
  const joints = rig.names.length;
  const table = gaits(ch.clips, rig, tuning.loco);
  const gait: Gait = { phase: 0, weights: new Float32Array(table.clips.length), idleT: 0 };
  const mix = createMix(ch.clips.idle);
  const contact: Contact = { l: 1, r: 1, locks: 1 };
  const src = createPose(joints), srcPrev = createPose(joints), scratch = createPose(joints);
  let shown = createPose(joints), shownPrev = createPose(joints);
  const pose = createPose(joints), last = createPose(joints);
  const pre = createPose(joints), model = createPose(joints);
  const below = subtree(rig, rig.hips);
  const inert = createInertializer(joints, rig.body);
  const lean = createLean(), look = createLook(rig), feet = createFeet(rig);
  const foot = () => ({ at: [0, 0, 0] as [number, number, number], source: [0, 0, 0] as [number, number, number], planted: true, locked: false, stepping: false });
  const feetOut: FeetOut = { l: foot(), r: foot() };
  const leanOut = { appliedDeg: 0, physicalDeg: 0, targetDeg: 0, limitDeg: 0, airborne: false };
  const sample = { blending: false, jumpDeg: 0, jumpJoint: '', naturalDeg: 0, source: 'cycle', from: 'cycle', face: ch.clips.idle.face, feet: feetOut as FeetSample, lean: leanOut as LeanSample };
  const worst = { joint: -1 };
  let loco: Loco = CYCLE;
  let actId: number | null = null;
  let actT = 0;
  // Real seconds since the act began: a flight's arc is timed by it.
  let actAge = 0;
  // The clip of the act last played, if it was a flight: the cycle lands from it.
  let landing: Clip | null = null;
  let lastSpeed = 0;
  let first = true;
  // The natural motion of last tick's clips, and of the source a blend is carrying out.
  let playing = 0, carried = 0, lastOffset = 0;
  let key = '';

  /** Layers 1 and 2 by the slice's rules: an act clip at the action's clock, else locomotion. */
  const sliceSource = (d: AnimDrive, dt: Seconds) => {
    let changed: boolean, halflife: Seconds;
    if (d.act) {
      changed = d.act.id !== actId;
      actAge = changed ? 0 : actAge + dt;
      playOne(mix, d.act.clip, d.act.t, changed ? 1 : Math.max(0, (d.act.t - actT) / dt), 1);
      actId = d.act.id;
      actT = d.act.t;
      landing = d.act.flight === undefined ? null : d.act.clip;
      loco = CYCLE;
      halflife = BLEND_HALFLIFE.act;
    } else {
      if (landing !== null) landFrom(gait, landing, table);
      landing = null;
      const next = nextLoco(loco, gait, d, table, lastSpeed, dt, tuning.loco);
      changed = actId !== null || next !== loco;
      actId = null;
      loco = next;
      evalLoco(loco, gait, d, table, mix, dt, tuning.loco);
      halflife = BLEND_HALFLIFE[loco.kind];
    }
    sampleMix(mix, 0, dt, src, scratch);
    contactOf(mix, contact);
    const speed = Math.hypot(d.root.vel[0], d.root.vel[2]);
    // An act whose clip runs slower over the ground than the capsule (a knockback) carries its feet rather than pin them.
    const hold: Hold = !d.act || Math.abs(speed - d.act.clip.speed * mix.plays[0].rate) < tuning.feet.lockGap ? 'lock' : 'carry';
    return {
      changed, halflife, natural: naturalOf(mix), warp: mix.warp, hold, flight: d.act?.flight, age: actAge,
      name: d.act ? d.act.clip.name : loco.kind === 'stop' || loco.kind === 'turn' ? loco.clip.name : loco.kind,
      face: dominantOf(mix).face, back: () => sampleMix(mix, 1, dt, srcPrev, scratch),
    };
  };

  /** Layers 1 and 2 from the source. It plants by its own contacts and judges its own lock gap, at no stride warp. */
  const seamSource = (s: BodySource, req: MotionRequest) => {
    const f = s.sample(req, src);
    const changed = f.key !== key;
    key = f.key;
    contact.l = f.contacts.l; contact.r = f.contacts.r; contact.locks = f.contacts.locks;
    const b = req.body;
    return {
      changed, halflife: f.halflife, natural: f.naturalDeg, warp: 1, hold: 'lock' as Hold, flight: b.kind === 'move' && b.flight !== null ? b.flight : undefined,
      age: b.kind === 'move' ? b.t : 0, name: f.key, face: f.face, back: () => s.previous(srcPrev),
    };
  };

  const run = (d: AnimDrive, req: MotionRequest | null, ground: Ground, dt: Seconds) => {
    const layer = req && source ? seamSource(source, req) : sliceSource(d, dt);
    const { changed, halflife } = layer;
    if (changed) sample.from = sample.source;
    sample.source = layer.name;
    sample.face = layer.face;
    if (first) {
      copyPose(src, shown);
    } else if (changed) {
      layer.back();
      inert.transition(shown, shownPrev, src, srcPrev, Math.max(halflife, settleHalflife(maxJointAngle(shown, src, rig.body), Math.max(layer.natural, playing), dt)), dt);
      carried = playing;
    }
    const t = shownPrev;
    shownPrev = shown;
    shown = t;
    sample.blending = inert.apply(src, shown, dt);

    copyPose(shown, pose);
    const flight = layer.flight;
    let touchdown = false;
    if (flight !== undefined) {
      // A body thrown into the air rises and falls under gravity alone: g/2 · τ · (T − τ).
      const tau = Math.min(layer.age + dt, flight);
      const lift = (GRAVITY / 2) * tau * (flight - tau);
      pose.pos[rig.hips * 3 + 1]! += lift;
      touchdown = tau > flight / 2 && lift <= AIR_LIFT;
    }
    forward(rig, pose, pre);
    model.rot.set(pre.rot);
    model.pos.set(pre.pos);
    applyLean(lean, rig, d, model, pose, tuning.lean, dt, leanOut);
    forward(rig, pose, model);
    applyLook(look, rig, d, model, pose, tuning.look, dt);
    forward(rig, pose, model);
    // While a transition still shows the source it left, a foot already pinned stays pinned rather than let the
    // blend drag it, even into a clip whose feet move on their own; it joins that clip, by a step, once it is alone.
    const keep = inert.offsetDeg >= CARRIED_DEG;
    const speed = Math.hypot(d.root.vel[0], d.root.vel[2]);
    // A flight's last tick is on the ground: the landing foot is pinned as it arrives, not dragged at the dash's
    // speed. Its push-off is not: no foot holds while the body leaves it at a dash's speed, so the feet go with it.
    const hold: Hold = flight !== undefined ? (touchdown ? 'lock' : 'air') : layer.hold;
    applyFeet(feet, rig, d, contact, keep, layer.warp, hold, ground, pre, pose, model, below, tuning.feet, dt, feetOut);

    sample.jumpDeg = first ? 0 : maxJointAngle(pose, last, rig.body, worst);
    sample.jumpJoint = first || worst.joint < 0 ? '' : rig.names[worst.joint]!;
    // The screen finishes the source it left while the blend still shows it, still moves the body visibly a tick, or the
    // hips still rise back from the drop its pinned feet asked for (the feet layer's pelvis spring settles slowly).
    const settling = Math.abs(feet.pelvisVel) * dt > PELVIS_STILL;
    if (inert.offsetDeg < CARRIED_DEG && lastOffset - inert.offsetDeg < NATURAL_FLOOR_DEG && !settling) carried = 0;
    lastOffset = inert.offsetDeg;
    playing = layer.natural;
    const step = feet.l.stepping || feet.r.stepping || feet.l.plant < 1 || feet.r.plant < 1 ? ch.clips.walk.maxStepDeg : 0;
    sample.naturalDeg = Math.max(playing, carried, step, NATURAL_FLOOR_DEG);
    copyPose(pose, last);
    lastSpeed = speed;
    first = false;
  };

  return {
    pose,
    sample,
    step(d: AnimDrive | PoseDrive, ground: Ground, dt: Seconds) {
      if (!('motion' in d)) return run(d, null, ground, dt);
      const m = d.motion, b = m.body;
      const loco = b.kind === 'loco';
      run({
        root: { ...m.root, push: [m.root.vel[0], m.root.vel[2]] }, intent: loco ? b.intent : { dir: [0, 0], speed: 0 }, act: null, look: d.look, aim: d.aim,
        stopDistance: loco ? b.stopDistance : 0,
      }, m, ground, dt);
    },
  };
}
