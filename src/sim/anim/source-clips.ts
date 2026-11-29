import { spring, wrapAngle, type Radians, type Seconds } from '../math';
import { planted, type Character, type Clip, type Joint, type Rig } from '../character';
import { copyPose, createPose, forward as fk, maxJointAngle, nlerpAt, sampleClip, type Pose } from '../pose';
import type { AnimDrive, BodyFacts, BodySource } from './animator';
import { BLEND_HALFLIFE, NATURAL_FLOOR_DEG } from './inertialize';
import { LOCO, createMix, evalLoco, gaits, landFrom, nextLoco, type Gait, type Loco, type Play } from './locomotion';
import type { MotionNeed, MotionRequest, MotionSourceFactory, Stance } from './motion';
import { fromTo, subtree, turnJoint } from './quat';

/**
 * Layers 1 and 2 from Ram's baked clips. The capsule has moved; the source picks the frames that match it.
 *
 *   loco   a blend space per stance over the capsule's velocity against his facing: the two spokes nearest its
 *          angle, and on each the two speed tiers either side of its speed (idle at 0). Every gait clip is sampled
 *          at one phase advanced by distance, phase += v·dt / Σ w·stride, offset by its own first left landing, so a
 *          planted foot runs back under him as fast as the capsule moves whichever clips are mixed. Standing, the
 *          forward spoke is the film's walk, run and sprint at the slice's anchors and the slice's start, stop and
 *          turn play through locomotion.ts; they enter only on forward motion. Crouched, crouch_<d>; in cover,
 *          crouch_l and crouch_r along the wall. A reversal crouched or in cover is a planted pivot: when the motion
 *          turns past a right angle, the phase jumps to where the new way's clips plant the foot he stands on where
 *          the old way's had it, so the clips never slide that foot while they call it planted.
 *   move   `<who>.<move>` plays the clip named <move> in snake case, or the `<move>_<d>` whose travel direction is
 *          nearest the move's (a hit travelling backward plays hurt_f, the flinch from the front). Each phase spans
 *          its clip span between events: t = event(phase) + u · (event(next) − event(phase)). A phase the clip does
 *          not name plays at the move's own clock.
 *   upper  the upper clip's local rotations over the arms, hands, fingers and gear, and a share of the spine and
 *          chest, by weight. A held draw shows the aim sweep at the aim pitch, which follows the asked pitch on a
 *          critically damped spring so a step in aim never leaps. The legs' share of the spine and chest would bend
 *          the aim, so while it is held the joint both arms hang from turns by the least rotation that lays the
 *          line from the string hand to the bow hand where the sweep alone puts it.
 *   feet   a world lock may hold a foot of a clip that pins feet, and of the stance's idle while he moves or the
 *          stick asks him to: the foot he stands on as he sets off or turns back stays where it stood.
 *
 * A new key on every discontinuity (a loco state, a stance, a move or upper instance, or a tick on which the pose moves
 * further than the clips' own motion allows) hands the inertializer the change. The clips' motion, the yardstick the
 * body judges jumps by, is each playing clip's largest step at its rate, and a clip whose weight is moving at its own
 * speed.
 */

export interface ClipTuning {
  /** Within this of forward the stand space shows the film's forward clips alone, so a facing that lags a curve keeps the film's run. */
  readonly forwardCatch: Radians;
  /** Start, stop and turn clips enter only when the motion is within this of his facing. */
  readonly forwardCone: Radians;
  /** The aim pitch follows the asked pitch with this halflife. */
  readonly pitchHalflife: Seconds;
  /** The upper clip's share of the spine and the chest. */
  readonly spine: number;
  readonly chest: number;
  /** A move's feet may lock only while its clip's ground speed is within this of the capsule's, m/s. */
  readonly lockGap: number;
  /** Below this ground speed, m/s, a stand-crouch change plays its transition clip; faster, the blend spaces carry it. */
  readonly shiftBelow: number;
  /**
   * Crouched or in cover, motion that turns more than a right angle from the way he last moved faster than
   * `pivotAbove` m/s, within `pivotWithin` of slowing below it, is a reversal: the gait phase jumps to keep the
   * planted foot where it is.
   */
  readonly pivotAbove: number;
  readonly pivotWithin: Seconds;
}

export const CLIPS: ClipTuning = { forwardCatch: 0.21, forwardCone: 0.79, pitchHalflife: 0.035, spine: 0.5, chest: 0.8, lockGap: 1, shiftBelow: 0.3, pivotAbove: 0.3, pivotWithin: 0.3 };

type Dir = 'f' | 'fl' | 'l' | 'bl' | 'b' | 'br' | 'r' | 'fr';
const DIRS: Readonly<Record<Dir, number>> = { f: 0, fl: 45, l: 90, bl: 135, b: 180, br: -135, r: -90, fr: -45 };

/** One direction of a space: its angle off his facing toward his left, and its gait clips by rising anchor. */
interface Spoke {
  readonly angle: Radians;
  readonly tiers: readonly { readonly clip: Clip; readonly anchor: number }[];
}

/** A stance's locomotion. `lateral`: the capsule's velocity is read along his left-right axis alone (cover). */
interface Space {
  readonly idle: Clip;
  readonly spokes: readonly Spoke[];
  readonly lateral: boolean;
}

/** The film's names for the upper moves the upper agent has not baked yet: they stand in until `draw`, `release` and `aim` land. */
const STAND_INS: Readonly<Record<string, string>> = { draw: 'bow_draw', release: 'bow_release', aim: 'bow_aim' };
/** Moves that are locomotion in a stance rather than a clip. */
const MOVE_STANCES: Readonly<Record<string, Stance>> = { cover: 'cover' };
/** The phase of each upper move that holds the aim sweep. */
const AIM_HOLDS: Readonly<Record<string, string>> = { draw: 'full' };

const snake = (tag: string) => tag.slice(tag.indexOf('.') + 1).replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

export const clipSource = ((ch: Character, needs: readonly MotionNeed[]): BodySource => {
  const rig = ch.rig, J = rig.names.length, t = CLIPS;
  const named = (n: string) => ch.clips[n] ?? null;
  const film = gaits(ch.clips, rig, LOCO);
  const spaces = buildSpaces(ch, film.clips, film.anchors);

  /** The clips a move tag plays: its directional variants, else its own clip, else a stand-in. */
  const movesOf = new Map<string, readonly Clip[]>();
  const clipsFor = (tag: string): readonly Clip[] => {
    let v = movesOf.get(tag);
    if (!v) {
      const name = snake(tag);
      const dirs = (Object.keys(DIRS) as Dir[]).flatMap((d) => named(`${name}_${d}`) ?? []);
      const one = named(name) ?? named(STAND_INS[name] ?? '');
      v = dirs.length > 0 ? dirs : one ? [one] : [];
      movesOf.set(tag, v);
    }
    return v;
  };
  const playable = (tag: string) => clipsFor(tag).length > 0 || Object.hasOwn(MOVE_STANCES, snake(tag));
  const fallbackOf = (need: MotionNeed) => (need.fallback === 'procedural' ? null : need.fallback.includes('.') ? need.fallback : `${need.tag.slice(0, need.tag.indexOf('.'))}.${need.fallback}`);
  const tagFor = new Map<string, string>();
  for (const need of needs) {
    const fb = fallbackOf(need);
    if (!playable(need.tag) && fb && playable(fb)) tagFor.set(need.tag, fb);
  }

  const mask = upperWeights(rig, t);
  const ids = new Map<Clip, number>();
  for (const s of Object.values(spaces)) for (const c of [s.idle, ...s.spokes.flatMap((k) => k.tiers.map((x) => x.clip))]) if (!ids.has(c)) ids.set(c, ids.size);
  for (const c of [film.start, film.stop?.clip, film.stop?.mirror, film.turnL, film.turnR]) if (c && !ids.has(c)) ids.set(c, ids.size);
  const clipOf = [...ids.keys()];
  let weights = new Float32Array(ids.size), lastWeights = new Float32Array(ids.size);

  const plays: Play[] = Array.from({ length: 5 }, () => ({ clip: film.run, t: 0, w: 0, rate: 0 }));
  let n = 0;
  const gait: Gait = { phase: 0, weights: new Float32Array(film.clips.length), idleT: 0 };
  const mix = createMix(ch.clips.idle);
  let loco: Loco = { kind: 'cycle' };
  let stance: Stance | null = null;
  /** A stance change he makes standing still plays its baked transition (crouch_in, crouch_out) before the new stance's space. */
  let shift: { clip: Clip; at: Seconds } | null = null;
  const shifts: Readonly<Record<string, Clip | null>> = { 'stand>crouch': ch.clips['crouch_in'] ?? null, 'crouch>stand': ch.clips['crouch_out'] ?? null };
  let lastSpeed = 0;
  let landing: Clip | null = null;
  /**
   * Crouched or in cover: the way he last moved faster than CLIPS.pivotAbove, and how long he has been slower since.
   * A body move or a stance's transition clip clears it, since neither ages it: the cycle a roll or a stand-up hands
   * back to is not taken for a reversal.
   */
  let heading: { readonly angle: Radians; slow: Seconds } | null = null;
  /** The gait clips and their weights, idle aside, on the last tick he moved at all. */
  let moved: [Clip, number][] = [];
  /** The running move or upper move: its instance, its clip (null when it plays a stance or nothing), and the clip time shown last tick (-1 before its first). */
  let move: { instance: number; clip: Clip | null; at: Seconds } | null = null;
  let upper: { instance: number; hold: boolean; clip: Clip | null; age: Seconds; at: Seconds; rate: number } | null = null;
  let pitch = 0, pitchVel = 0;
  let bodyN = 0, upperN = 0;
  let halflife: Seconds = Infinity;
  let lastDt: Seconds = 1 / 60;
  const lastOut = createPose(J);
  let shownOnce = false;
  const scratch = createPose(J), up = createPose(J), shownModel = createPose(J), aimModel = createPose(J), turn = new Float32Array(4);
  const idles = new Set(Object.values(spaces).map((s) => s.idle));
  /** The crouch and cover gait clips' ankles frame by frame, in the clip's frame: x and z of the left, then of the right. */
  const tracks = new Map<Clip, Float32Array>();
  for (const space of [spaces.crouch, spaces.cover]) {
    if (space === spaces.stand) continue;
    for (const { clip } of space.spokes.flatMap((k) => k.tiers)) {
      if (tracks.has(clip)) continue;
      const tr = new Float32Array(clip.frames * 4), { l, r } = rig.legs;
      for (let f = 0; f < clip.frames; f += 1) {
        sampleClip(clip, f / 60, scratch);
        fk(rig, scratch, shownModel);
        tr[f * 4] = shownModel.pos[l.foot * 3]!; tr[f * 4 + 1] = shownModel.pos[l.foot * 3 + 2]!;
        tr[f * 4 + 2] = shownModel.pos[r.foot * 3]!; tr[f * 4 + 3] = shownModel.pos[r.foot * 3 + 2]!;
      }
      tracks.set(clip, tr);
    }
  }
  const { hand_R: string, hand_L: bow, upperarm_L: arm } = rig.roles;
  const aim = string !== undefined && bow !== undefined && arm !== undefined ? { string, bow, root: rig.parent[arm] as Joint } : null;

  const add = (clip: Clip, time: Seconds, w: number, rate: number) => {
    if (w <= 1e-4) return;
    const p = plays[n++]!;
    p.clip = clip; p.t = time; p.w = w; p.rate = rate;
    const id = ids.get(clip);
    if (id !== undefined) weights[id]! += w;
  };

  /** The 2D blend: the capsule's velocity in his frame, the two spokes around its angle, two tiers on each. */
  const cycle = (space: Space, req: MotionRequest, dt: Seconds) => {
    const c = Math.cos(req.root.facing), s = Math.sin(req.root.facing);
    let x = req.root.vel[0] * c - req.root.vel[2] * s, z = req.root.vel[0] * s + req.root.vel[2] * c;
    if (space.lateral) z = 0;
    const v = Math.hypot(x, z);
    let a = v > 0.05 ? Math.atan2(x, z) : 0;
    if (Math.abs(a) < Math.PI / 4) a = Math.sign(a) * Math.max(0, Math.abs(a) - t.forwardCatch) * (Math.PI / 4) / (Math.PI / 4 - t.forwardCatch);
    const k = space.spokes, m = k.length;
    let i = m - 1;
    for (let j = 0; j < m; j += 1) if (k[j]!.angle <= a) i = j;
    const next = (i + 1) % m;
    const span = m === 1 ? 1 : wrapAngle(k[next]!.angle - k[i]!.angle) || 2 * Math.PI;
    const f = m === 1 ? 0 : Math.min(1, Math.max(0, wrapAngle(a - k[i]!.angle) / span));
    let stride = 0, gw = 0, idle = 0;
    const tiers: [Clip, number][] = [];
    for (const [spoke, sw] of [[k[i]!, 1 - f], [k[next]!, f]] as const) {
      if (sw <= 1e-4) continue;
      const tr = spoke.tiers;
      let lo = -1;
      while (lo + 1 < tr.length && v >= tr[lo + 1]!.anchor) lo += 1;
      if (lo === tr.length - 1) { tiers.push([tr[lo]!.clip, sw]); continue; }
      const a0 = lo < 0 ? 0 : tr[lo]!.anchor, u = (v - a0) / (tr[lo + 1]!.anchor - a0);
      if (lo < 0) idle += sw * (1 - u); else tiers.push([tr[lo]!.clip, sw * (1 - u)]);
      tiers.push([tr[lo + 1]!.clip, sw * u]);
    }
    if (space === spaces.stand) heading = null;
    else {
      // A planted pivot: the clips of the new way plant the foot he stands on where the old way's had it.
      if (v > 0.05 && heading && Math.abs(wrapAngle(a - heading.angle)) > Math.PI / 2) {
        gait.phase = matchPhase(moved, tiers, gait.phase);
        bump('cycle');
        heading = null;
      }
      if (v > t.pivotAbove) heading = { angle: a, slow: 0 };
      else if (heading && (heading.slow += dt) > t.pivotWithin) heading = null;
      if (v > 0.05) moved = tiers;
    }
    for (const [clip, w] of tiers) { stride += w * clip.stride!; gw += w; }
    const L = gw > 1e-6 ? stride / gw : k[i]!.tiers[0]!.clip.stride!;
    const dphase = (v * dt) / L;
    gait.phase = (gait.phase + dphase) % 1;
    gait.idleT += dt;
    add(space.idle, gait.idleT, idle, 1);
    for (const [clip, w] of tiers) {
      const u = gait.phase + clip.phase0;
      add(clip, (u - Math.floor(u)) * clip.duration, w, (dphase * clip.duration) / dt);
    }
  };

  /** The weighted ankles of gait clips at a phase into `out`, and the weight that plants each foot. */
  const feetAt = (mix: readonly [Clip, number][], u: number, out: Float64Array): void => {
    out.fill(0);
    let total = 0;
    for (const [clip, w] of mix) {
      const at = u + clip.phase0, ct = (at - Math.floor(at)) * clip.duration, tr = tracks.get(clip)!;
      const fr = Math.min(clip.frames - 1, Math.round(ct * 60)) * 4;
      for (let c = 0; c < 4; c += 1) out[c]! += w * tr[fr + c]!;
      if (planted(clip, 'l', ct)) out[4]! += w;
      if (planted(clip, 'r', ct)) out[5]! += w;
      total += w;
    }
    if (total > 1e-6) for (let c = 0; c < 6; c += 1) out[c]! /= total;
  };
  /**
   * The phase at which `to` plants the feet `from` plants at phase `u`, as near as it can to where `from` has them;
   * `u` itself when `from` plants neither or `to` plants them nowhere.
   */
  const matchPhase = (from: readonly [Clip, number][], to: readonly [Clip, number][], u: number): number => {
    feetAt(from, u, held);
    const l = held[4]! > 0.5, r = held[5]! > 0.5;
    if (!l && !r) return u;
    let best = u, cost = Infinity;
    for (let n = 0; n < PHASE_STEPS; n += 1) {
      const q = n / PHASE_STEPS;
      feetAt(to, q, seen);
      if ((l && seen[4]! <= 0.5) || (r && seen[5]! <= 0.5)) continue;
      const e = (l ? (seen[0]! - held[0]!) ** 2 + (seen[1]! - held[1]!) ** 2 : 0) + (r ? (seen[2]! - held[2]!) ** 2 + (seen[3]! - held[3]!) ** 2 : 0);
      if (e < cost) { cost = e; best = q; }
    }
    return best;
  };
  const held = new Float64Array(6), seen = new Float64Array(6);

  /** The slice's start, stop and turn see the capsule as the slice's AnimDrive did; they never see a push, so a bump is left to the weight rule. */
  const driveOf = (req: MotionRequest, intent: { readonly dir: readonly [number, number]; readonly speed: number }, stopDistance: number): AnimDrive => ({
    root: { ...req.root, push: [req.root.vel[0], req.root.vel[2]] }, intent: { dir: [intent.dir[0], intent.dir[1]], speed: intent.speed }, act: null, look: null, stopDistance,
  });
  const forward = (next: Loco, d: AnimDrive) => {
    const off = (x: number, z: number) => Math.abs(wrapAngle(Math.atan2(x, z) - d.root.facing));
    if (next.kind === 'stop') return off(d.root.vel[0], d.root.vel[2]) < t.forwardCone;
    // A start or a turn on the spot shows him turning his body: he must be turning toward the stick, or facing it already.
    const toward = wrapAngle(Math.atan2(d.intent.dir[0], d.intent.dir[1]) - d.root.facing);
    return Math.abs(toward) < t.forwardCone || d.root.facingVel * toward > 0.5;
  };

  const locoTick = (req: MotionRequest, body: Extract<MotionRequest['body'], { kind: 'loco' }> | null, space: Space, dt: Seconds): string => {
    let next: Loco = loco.kind === 'cycle' ? loco : { kind: 'cycle' };
    if (space === spaces.stand && body) {
      const d = driveOf(req, body.intent, body.stopDistance);
      if (landing) landFrom(gait, landing, film);
      const asked = nextLoco(loco, gait, d, film, lastSpeed, dt, LOCO);
      next = loco.kind === 'cycle' && asked.kind !== 'cycle' && !forward(asked, d) ? loco : asked;
      if (next.kind !== 'cycle') {
        if (next !== loco) bump(next.kind);
        loco = next;
        evalLoco(loco, gait, d, film, mix, dt, LOCO);
        add(mix.plays[0].clip, mix.plays[0].t, 1, mix.plays[0].rate);
        return loco.kind === 'start' ? 'start' : loco.clip.name;
      }
    }
    if (next !== loco) bump('cycle');
    loco = next;
    cycle(space, req, dt);
    return 'cycle';
  };

  const bump = (kind: keyof typeof BLEND_HALFLIFE) => {
    bodyN += 1;
    halflife = Math.min(halflife, BLEND_HALFLIFE[kind]);
  };

  /** Clip time for a phase and its share: the phase spans its event to the next event, or the clip's end. */
  const phaseTime = (clip: Clip, phase: string, u: number, clock: Seconds): Seconds => {
    const at = clip.events[phase];
    if (at === undefined) return Math.min(clock, clip.duration);
    let end = clip.duration;
    for (const e of Object.values(clip.events)) if (e > at + 1e-6 && e < end) end = e;
    return at + u * (end - at);
  };

  const pick = (clips: readonly Clip[], req: MotionRequest, dir: readonly [number, number]): Clip | null => {
    if (clips.length <= 1) return clips[0] ?? null;
    const want = Math.hypot(dir[0], dir[1]) > 1e-6 ? wrapAngle(Math.atan2(dir[0], dir[1]) - req.root.facing) : 0;
    let best = clips[0]!, gap = Infinity;
    for (const c of clips) {
      const g = Math.abs(wrapAngle((c.dir ?? 0) - want));
      if (g < gap) { gap = g; best = c; }
    }
    return best;
  };


  const body = (req: MotionRequest, dt: Seconds): string => {
    const b = req.body;
    if (b.kind === 'loco') {
      if (move) { move = null; shift = null; bump('cycle'); }
      const speed = Math.hypot(req.root.vel[0], req.root.vel[2]);
      if (b.stance !== stance) {
        const via = stance !== null && speed < t.shiftBelow ? shifts[`${stance}>${b.stance}`] : null;
        if (stance !== null) bump('cycle');
        shift = via ? { clip: via, at: 0 } : null;
        if (shift) heading = null;
        stance = b.stance;
      }
      if (shift && (shift.at > shift.clip.duration || speed >= t.shiftBelow)) { shift = null; bump('cycle'); }
      if (shift) {
        add(shift.clip, Math.min(shift.at, shift.clip.duration), 1, 1);
        shift.at += dt;
        landing = null;
        return shift.clip.name;
      }
      const name = locoTick(req, b, spaces[b.stance], dt);
      landing = null;
      return name;
    }
    const tag = tagFor.get(b.tag) ?? b.tag;
    if (!move || move.instance !== b.instance) {
      bump('act');
      loco = { kind: 'cycle' };
      stance = null;
      heading = null;
      move = { instance: b.instance, clip: pick(clipsFor(tag), req, b.dir), at: -1 };
    }
    if (!move.clip) return `${locoTick(req, null, spaces[MOVE_STANCES[snake(tag)] ?? 'stand'], dt)}:${snake(tag)}`;
    const clip = move.clip;
    const time = phaseTime(clip, b.phase, b.u, b.t);
    add(clip, time, 1, move.at < 0 ? 1 : Math.max(0, (time - move.at) / dt));
    move.at = time;
    landing = b.flight === null ? null : clip;
    return clip.name;
  };

  /** The upper clip and its time this tick; a held draw sweeps the aim clip by the followed pitch. */
  const upperTick = (req: MotionRequest, dt: Seconds): string => {
    const u = req.upper;
    if (!u) {
      if (upper) { upper = null; upperN += 1; halflife = Math.min(halflife, BLEND_HALFLIFE.act); }
      return 'none';
    }
    const hold = AIM_HOLDS[snake(u.tag)] === u.phase;
    if (!upper || upper.instance !== u.instance || upper.hold !== hold) {
      const clip = hold ? named('aim') ?? named(STAND_INS.aim!) : clipsFor(tagFor.get(u.tag) ?? u.tag)[0] ?? null;
      upper = { instance: u.instance, hold, clip, age: 0, at: -1, rate: 1 };
      upperN += 1;
      halflife = Math.min(halflife, BLEND_HALFLIFE.act);
      if (hold) { pitch = u.pitch; pitchVel = 0; }
    }
    upper.age += dt;
    [pitch, pitchVel] = spring(pitch, pitchVel, u.pitch, t.pitchHalflife, dt);
    const clip = upper.clip;
    if (!clip) return 'none';
    const sweep = clip.aimPitch;
    const time = hold && sweep ? Math.max(0, Math.min(1, (pitch - sweep[0]) / (sweep[1] - sweep[0]))) * clip.duration : hold ? upper.age : phaseTime(clip, u.phase, u.u, upper.age);
    upper.rate = upper.at < 0 ? (hold && sweep ? 0 : 1) : Math.abs(time - upper.at) / dt;
    upper.at = time;
    return `${clip.name}#${upperN}`;
  };

  return {
    supports(need) {
      if (playable(need.tag)) return 'yes';
      const fb = fallbackOf(need);
      return fb === null || playable(fb) ? 'fallback' : 'no';
    },
    upperMask: () => mask.joints,
    sample(req, out) {
      const dt = req.dt;
      [weights, lastWeights] = [lastWeights, weights];
      weights.fill(0);
      n = 0;
      const name = body(req, dt);
      const upperKey = upperTick(req, dt);
      // A clip whose weight moves counts at its own speed: the body moves between the clips' poses as they do, not
      // at the slowed clock that stride matching gives a clip near a standstill.
      let sweep = 0;
      for (let i = 0; i < weights.length; i += 1) if (Math.abs(weights[i]! - lastWeights[i]!) > 1e-4) sweep = Math.max(sweep, clipOf[i]!.maxStepDeg);
      pose(out, 0, dt);
      const speed = Math.hypot(req.root.vel[0], req.root.vel[2]);
      lastSpeed = speed;
      const moving = req.body.kind === 'loco' && (speed > 0.05 || req.body.intent.speed > 0);
      let l = 0, r = 0, locks = 0, w = 0, best = plays[0]!, natural = sweep;
      for (let i = 0; i < n; i += 1) {
        const p = plays[i]!;
        if (planted(p.clip, 'l', p.t)) l += p.w;
        if (planted(p.clip, 'r', p.t)) r += p.w;
        if ((p.clip.locksFeet || (moving && idles.has(p.clip))) && (req.body.kind === 'loco' || Math.abs(groundSpeed(p) - speed) < t.lockGap)) locks += p.w;
        w += p.w;
        if (p.w > best.w) best = p;
        if (p.w >= 0.05) natural = Math.max(natural, p.clip.maxStepDeg * p.rate);
      }
      const upperWeight = upper?.clip ? 1 : 0;
      if (upper?.clip) natural = Math.max(natural, upper.clip.maxStepDeg * upper.rate);
      // The source pops where it moves further than its clips do: that change goes to the inertializer.
      if (shownOnce && maxJointAngle(out, lastOut, rig.body) > Math.max(natural, NATURAL_FLOOR_DEG)) bump(req.body.kind === 'loco' ? loco.kind : 'act');
      copyPose(out, lastOut);
      shownOnce = true;
      const contacts = { l: l / w, r: r / w, locks: locks / w }, face = best.clip.face;
      const facts: BodyFacts = { key: `${name}#${bodyN}|${upperKey}`, contacts, naturalDeg: natural, face, upperWeight, halflife: Number.isFinite(halflife) ? halflife : BLEND_HALFLIFE.cycle };
      halflife = Infinity;
      return facts;
    },
    previous(out) {
      pose(out, 1, lastDt);
    },
  };

  /** This tick's plays and upper clip into `out`, `back` ticks earlier along each clip's rate. */
  function pose(out: Pose, back: number, dt: Seconds) {
    lastDt = dt;
    let total = 0;
    for (let i = 0; i < n; i += 1) {
      const p = plays[i]!;
      sampleClip(p.clip, p.t - back * p.rate * dt, i === 0 ? out : scratch);
      total += p.w;
      if (i > 0) blendTo(out, scratch, p.w / total, out);
    }
    const u = upper;
    if (!u?.clip) return;
    sampleClip(u.clip, u.at - back * u.rate * dt, up);
    const m = mask.weight;
    for (let k = 0; k < mask.joints.length; k += 1) {
      const j = mask.joints[k]!, wj = m[j]!;
      nlerpAt(out.rot, j * 4, up.rot, j * 4, wj, out.rot, j * 4);
      if (wj >= 1) for (let c = 0; c < 3; c += 1) out.pos[j * 3 + c] = up.pos[j * 3 + c]!;
      if (mask.gear[j]) for (let c = 0; c < 3; c += 1) out.scl[j * 3 + c] = up.scl[j * 3 + c]!;
    }
    if (u.hold && u.clip.aimPitch && aim) aimTrue(out, aim);
  }

  /** Turns the arms' root so the string hand to bow hand line in `out` points where the aim sweep (in `up`) puts it. */
  function aimTrue(out: Pose, a: { readonly string: Joint; readonly bow: Joint; readonly root: Joint }) {
    fk(rig, out, shownModel);
    fk(rig, up, aimModel);
    const line = (m: Pose, k: number) => m.pos[a.bow * 3 + k]! - m.pos[a.string * 3 + k]!;
    fromTo(line(shownModel, 0), line(shownModel, 1), line(shownModel, 2), line(aimModel, 0), line(aimModel, 1), line(aimModel, 2), turn, 0);
    turnJoint(rig, a.root, turn, 0, out, shownModel);
  }
}) satisfies MotionSourceFactory;

/** out = a toward b by w, rotations by nlerp and offsets and scales by lerp. */
function blendTo(a: Pose, b: Pose, w: number, out: Pose): void {
  const J = a.rot.length / 4;
  for (let j = 0; j < J; j += 1) nlerpAt(a.rot, j * 4, b.rot, j * 4, w, out.rot, j * 4);
  for (let k = 0; k < a.pos.length; k += 1) {
    out.pos[k] = a.pos[k]! + (b.pos[k]! - a.pos[k]!) * w;
    out.scl[k] = a.scl[k]! + (b.scl[k]! - a.scl[k]!) * w;
  }
}

/** A play's own ground speed at its time, m/s: how fast its planted foot runs back under it. */
function groundSpeed(p: Play): number {
  const c = p.clip, f = Math.max(0, Math.min(c.frames - 2, Math.floor(p.t * 60)));
  return (c.travel[f + 1]! - c.travel[f]!) * 60 * p.rate;
}

/** How finely a planted pivot searches the gait cycle for its match. */
const PHASE_STEPS = 120;

function buildSpaces(ch: Character, gaitClips: readonly Clip[], anchors: Float32Array): Readonly<Record<Stance, Space>> {
  const named = (n: string) => ch.clips[n] ?? null;
  const spoke = (d: Dir, clips: readonly (Clip | null)[]): Spoke | null => {
    const tiers = clips.flatMap((c) => (c && c.stride ? [{ clip: c, anchor: c.speed }] : []));
    return tiers.length > 0 ? { angle: (DIRS[d] * Math.PI) / 180, tiers } : null;
  };
  const ring = (fwd: Spoke, others: (d: Dir) => Spoke | null): Spoke[] =>
    [fwd, ...(Object.keys(DIRS) as Dir[]).filter((d) => d !== 'f').flatMap((d) => others(d) ?? [])].sort((a, b) => a.angle - b.angle);
  const film: Spoke = { angle: 0, tiers: gaitClips.slice(1).map((clip, i) => ({ clip, anchor: anchors[i + 1]! })) };
  const stand: Space = { idle: ch.clips.idle, spokes: ring(film, (d) => spoke(d, [named(`strafe_walk_${d}`), named(`strafe_run_${d}`)])), lateral: false };
  const crouchIdle = named('crouch_idle');
  const crouchF = spoke('f', [named('crouch_f')]);
  const crouch: Space = crouchIdle && crouchF ? { idle: crouchIdle, spokes: ring(crouchF, (d) => spoke(d, [named(`crouch_${d}`)])), lateral: false } : stand;
  const sides = (['l', 'r'] as const).flatMap((d) => spoke(d, [named(`crouch_${d}`)]) ?? []);
  const cover: Space = crouchIdle && sides.length === 2 ? { idle: crouchIdle, spokes: sides.sort((a, b) => a.angle - b.angle), lateral: true } : crouch;
  return { stand, sprint: stand, crouch, cover };
}

/** The upper layer's joints and the weight each takes the upper clip by: arms and gear whole, a share of the spine and chest. */
function upperWeights(rig: Rig, t: ClipTuning): { readonly joints: readonly Joint[]; readonly weight: Float32Array; readonly gear: Uint8Array } {
  const weight = new Float32Array(rig.names.length), gear = new Uint8Array(rig.names.length);
  for (const side of ['L', 'R']) {
    const arm = rig.roles[`upperarm_${side}`];
    if (arm !== undefined) for (const j of subtree(rig, arm)) weight[j] = 1;
  }
  for (const j of rig.gear) { weight[j] = 1; gear[j] = 1; }
  weight[rig.spine[0]!] = t.spine;
  weight[rig.spine[1]!] = t.chest;
  const joints = Array.from(weight.keys()).filter((j) => weight[j]! > 0) as Joint[];
  return { joints, weight, gear };
}
