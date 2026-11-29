import { DT, wrapAngle, type Radians, type Vec2, type Vec3 } from '../math';
import { hasVerb } from '../input';
import { CENTRED, MOVE, speedFor } from '../move';
import type { ActorId, Body, Brain, FoeView, HeroBrainCtx, Intent } from './actor';
import { lookDelta } from './aim';
import type { HeroLook } from './hero-brain';
import { leapable } from './hero-leap';
import { phaseAt } from './moves';
import laxmanKit from '../../heroes/laxman-combat';

/**
 * Laxman's brain: the player, DESIGN_LAXMAN section 1's input table. It is Ram's brain in shape: the stick against
 * last tick's camera, the floating stick, the sprint lock and the look drag are Ram's. Its state is that stick basis,
 * the target it holds, and how long Fire has been held.
 *
 *   Fire     deflect: riposte   a finisher open: finisher   evade: evadeStrike   slide: slideSweep
 *            a strike running: the next of four   else strike1;   held 0.2 s through a strike: charge;
 *            up while charge runs: heavy, or heavyFull in `full`, asked every tick (a level, not an edge)
 *   Aim      pressed: guard, or block inside guard's cooldown   held with neither running: block
 *   Dodge    sprinting: slide   else evade toward the stick, or away from his target with the stick centred
 *   Jump     leap at an obstacle `leapable` finds along the stick, else jump
 *   Special  1: lunge   2: rekha
 */
export type LaxmanMove = keyof (typeof laxmanKit)['moves'];

export type LaxmanBrain = Extract<Brain<LaxmanMove>, { readonly kind: 'hero' }> & {
  readonly look: HeroLook;
  /** A swap hands this brain the player: forget the stick, the target and the press timers, and wait for Fire to be let go. */
  reset(): void;
};

const RELATCH: Radians = (35 * Math.PI) / 180;
const MELEE_RANGE = 6;
const LUNGE_NEAR = 4;
const LUNGE_FAR = 10.5;
const LUNGE_CONE: Radians = Math.PI / 6;
const FINISHER_RANGE = 2;
const FINISHER_CONE: Radians = Math.PI / 3;
/** His walk: the most the stick moves him while a guard or block runs. */
const GUARD_WALK = 1.8;
const CHARGE_TICKS = Math.round(0.2 / DT);
const CHEST = 1.2;

const STRIKES = ['strike1', 'strike2', 'strike3', 'strike4'] as const satisfies readonly LaxmanMove[];
const EPS = 1e-9;

const flat = (a: Vec3, b: Vec3): [dx: number, dz: number, dist: number] => {
  const dx = b[0] - a[0], dz = b[2] - a[2];
  return [dx, dz, Math.hypot(dx, dz)];
};

/** The angle between a ground offset and a unit ground direction. */
const angleOff = (dx: number, dz: number, dist: number, ref: Vec2): Radians => (dist < 1e-6 ? 0 : Math.acos(Math.max(-1, Math.min(1, (dx * ref[0] + dz * ref[1]) / dist))));

/** The stick if pushed, else the camera's forward. */
function reference(stick: Vec2, viewYaw: Radians): Vec2 {
  const l = Math.hypot(stick[0], stick[1]);
  return l > CENTRED ? [stick[0] / l, stick[1] / l] : [Math.sin(viewYaw), Math.cos(viewYaw)];
}

/**
 * The demon his strikes turn onto: up and within 6 m flat, scoring its distance plus 1.5 per radian off the reference,
 * 1.0 less if it is `current`, 1.5 less if it is about to strike `self`. `stick` is the world-space ground direction he
 * is pushed, zero when centred.
 */
export function meleeTarget(foes: readonly FoeView[], body: Body, stick: Vec2, viewYaw: Radians, current: ActorId | null, self?: ActorId): ActorId | null {
  const ref = reference(stick, viewYaw);
  let best: ActorId | null = null;
  let bestScore = Infinity;
  for (const f of foes) {
    const [dx, dz, dist] = flat(body.pos, f.pos);
    if (dist > MELEE_RANGE) continue;
    let score = dist + 1.5 * angleOff(dx, dz, dist, ref);
    if (f.id === current) score -= 1;
    if (self !== undefined && f.attack !== null && f.attack.target === self && f.attack.liveIn <= 0.6) score -= 1.5;
    if (score < bestScore) [best, bestScore] = [f.id, score];
  }
  return best;
}

/** The demon the lunge flies at: 4 to 10.5 m away within 30 degrees of the reference, a ranged one 3 m nearer; else `melee`. */
export function lungeTarget(foes: readonly FoeView[], body: Body, stick: Vec2, viewYaw: Radians, melee: ActorId | null): ActorId | null {
  const ref = reference(stick, viewYaw);
  let best: ActorId | null = null;
  let bestScore = Infinity;
  for (const f of foes) {
    const [dx, dz, dist] = flat(body.pos, f.pos);
    if (dist < LUNGE_NEAR || dist > LUNGE_FAR || angleOff(dx, dz, dist, ref) > LUNGE_CONE) continue;
    const score = dist - (f.ranged ? 3 : 0);
    if (score < bestScore) [best, bestScore] = [f.id, score];
  }
  return best ?? melee;
}

/** The broken demon a finisher takes: within 2.0 m flat and 60 degrees of his facing, the nearer of two. */
export function finisherOpen(foes: readonly FoeView[], body: Body): ActorId | null {
  const facing: Vec2 = [Math.sin(body.facing), Math.cos(body.facing)];
  let best: ActorId | null = null;
  let bestDist = Infinity;
  for (const f of foes) {
    if (!f.broken) continue;
    const [dx, dz, dist] = flat(body.pos, f.pos);
    if (dist > FINISHER_RANGE || angleOff(dx, dz, dist, facing) > FINISHER_CONE || dist >= bestDist) continue;
    [best, bestDist] = [f.id, dist];
  }
  return best;
}

const IDLE_LOOK: HeroLook = { view: null, aiming: false, label: { hero: 'laxman', fire: 'strike', dodge: 'evade', jump: 'jump', parry: true }, reticle: { aiming: false, target: null, zone: null } };

export function createLaxmanBrain(): LaxmanBrain {
  let basis: Radians | null = null;
  let latched: Radians | null = null;
  let target: ActorId | null = null;
  /** Ticks Fire has been held since its press; null while it is up or after a swap until it is let go. */
  let fireTicks: number | null = null;
  let needRelease = false;
  let look: HeroLook = IDLE_LOOK;

  const brain: LaxmanBrain = {
    kind: 'hero',
    get look() {
      return look;
    },
    reset() {
      basis = latched = target = null;
      fireTicks = null;
      needRelease = true;
    },
    decide(ctx: HeroBrainCtx): Intent<LaxmanMove> {
      const input = ctx.input;
      const body = ctx.body.pos;
      const bodyMove = ctx.act.body?.move ?? null;
      const guarding = bodyMove === 'guard' || bodyMove === 'block' || ctx.act.upper?.move === 'guard' || ctx.act.upper?.move === 'block';
      const aimHeld = hasVerb(input.held, 'aim');
      const firePressed = hasVerb(input.pressed, 'fire');
      const fireDown = hasVerb(input.held, 'fire');
      if (firePressed || !fireDown) needRelease = false;
      const fireHeld = fireDown && !needRelease;
      fireTicks = !fireHeld ? null : firePressed ? 0 : (fireTicks ?? 0) + 1;

      const turn = lookDelta(input.look, ctx.settings, false, DT);
      const steered = turn[0] !== 0 || turn[1] !== 0;
      const yaw = wrapAngle(ctx.view.yaw + turn[0]);
      const view: HeroLook['view'] = steered ? { yaw, pitch: ctx.view.pitch + turn[1] } : null;

      const push = Math.min(1, Math.hypot(input.stick[0], input.stick[1]));
      const angle = Math.atan2(input.stick[0], input.stick[1]);
      if (push <= CENTRED || basis === null) [basis, latched] = [yaw, push <= CENTRED ? null : angle];
      else if (steered || latched === null || Math.abs(wrapAngle(angle - latched)) > RELATCH) [basis, latched] = [yaw, angle];
      const heading = basis - angle;
      let dir: Vec2 = push > CENTRED ? [Math.sin(heading), Math.cos(heading)] : [0, 0];
      const sprinting = push > CENTRED && input.sprint !== 'off';
      let speed = speedFor(MOVE, push, sprinting);
      const over = push > CENTRED && ctx.body.grounded ? leapable(ctx.space, body, dir) : null;

      const melee = meleeTarget(ctx.foes, ctx.body, dir, yaw, target, ctx.self);
      target = melee;
      const finisher = finisherOpen(ctx.foes, ctx.body);
      const parryReady = (ctx.act.ready.guard ?? -Infinity) <= ctx.time + EPS;

      let want: LaxmanMove | null = null;
      let lunging = false;
      // Presses, by context. A press outranks a held verb; the act system buffers what cannot start yet.
      if (firePressed) {
        const strike = STRIKES.indexOf(bodyMove as (typeof STRIKES)[number]);
        want = bodyMove === 'deflect' ? 'riposte'
          : finisher !== null ? 'finisher'
          : bodyMove === 'evade' ? 'evadeStrike'
          : bodyMove === 'slide' ? 'slideSweep'
          : strike >= 0 ? STRIKES[(strike + 1) % STRIKES.length]!
          : 'strike1';
      } else if (hasVerb(input.pressed, 'aim')) want = parryReady ? 'guard' : 'block';
      else if (hasVerb(input.pressed, 'dodge')) {
        want = sprinting ? 'slide' : 'evade';
        const from = push <= CENTRED ? ctx.foes.find((f) => f.id === melee) : undefined;
        if (want === 'evade' && from !== undefined) {
          const [dx, dz, dist] = flat(body, from.pos);
          dir = dist < 1e-6 ? [-Math.sin(ctx.body.facing), -Math.cos(ctx.body.facing)] : [-dx / dist, -dz / dist];
          speed = 0;
        }
      } else if (hasVerb(input.pressed, 'jump')) want = over !== null ? 'leap' : 'jump';
      else if (hasVerb(input.pressed, 'special1')) [want, lunging] = ['lunge', true];
      else if (hasVerb(input.pressed, 'special2')) want = 'rekha';
      else if (bodyMove === 'charge' && !fireDown) {
        // phaseAt reads 'full' at the instant the build ends, and the hold keeps the clock there.
        want = phaseAt(laxmanKit.moves.charge.phases, ctx.act.body!.t)?.[0] === 'full' ? 'heavyFull' : 'heavy';
      } else if (fireTicks !== null && fireTicks >= CHARGE_TICKS && STRIKES.includes(bodyMove as (typeof STRIKES)[number])) {
        // A hold charges from any point in the combo: through a strike that cannot charge, it asks for the next one first.
        const strike = STRIKES.indexOf(bodyMove as (typeof STRIKES)[number]);
        want = 'charge' in laxmanKit.moves[bodyMove as (typeof STRIKES)[number]].cancels ? 'charge' : STRIKES[(strike + 1) % STRIKES.length]!;
      }
      else if (aimHeld && !guarding) want = 'block';

      const goes = lunging ? lungeTarget(ctx.foes, ctx.body, dir, yaw, melee) : null;
      const chosen = goes ?? (bodyMove === 'deflect' ? ctx.parried : null) ?? finisher ?? melee;
      const foe = ctx.foes.find((f) => f.id === chosen);
      if (guarding) speed = Math.min(speed, GUARD_WALK);

      look = {
        view,
        aiming: false,
        label: {
          hero: 'laxman',
          fire: bodyMove === 'deflect' ? 'counter' : finisher !== null ? 'finish' : 'strike',
          dodge: sprinting ? 'slide' : 'evade',
          jump: over !== null ? 'leap' : 'jump',
          parry: parryReady,
        },
        reticle: { aiming: false, target: melee, zone: null },
      };
      return {
        move: { dir, speed, stance: sprinting ? 'sprint' : 'stand' },
        aim: guarding && foe !== undefined ? [foe.pos[0], foe.pos[1] + CHEST, foe.pos[2]] : null,
        want,
        holding: aimHeld,
        target: chosen,
      };
    },
  };
  return brain;
}
