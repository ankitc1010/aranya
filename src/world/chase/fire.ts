import type { Vec2 } from '../../sim/math';
import { defineMechanic, type HeroView, type MechanicCtx } from '../../sim/mechanic';
import { BLAZE_DEPTH, EMBER_DEPTH } from './art';

/** Moves that carry a brother over fire or through it: a leap, a jump, a roll, a dive, an evade, a slide. */
const CLEARS = new Set(['jump', 'leap', 'roll', 'dive', 'evade', 'slide', 'evadeStrike', 'slideSweep']);
export const clears = (h: HeroView): boolean => h.invulnerable || CLEARS.has(h.action);

const flat = (a: readonly number[], b: Vec2) => Math.hypot(a[0]! - b[0], a[2]! - b[1]);

/**
 * Throws him away from `from`: a strike sphere set just behind him on that line, so it always reaches his capsule
 * and the world's knock-back points away from the hazard. Exactly on it, he is thrown back the way he faces from.
 */
export function shove(ctx: MechanicCtx, from: Vec2, power: number): void {
  const h = ctx.hero;
  let dx = h.pos[0] - from[0], dz = h.pos[2] - from[1];
  const l = Math.hypot(dx, dz);
  if (l < 1e-3) [dx, dz] = [-Math.sin(h.facing), -Math.cos(h.facing)];
  else [dx, dz] = [dx / l, dz / l];
  ctx.strike({ at: [h.pos[0] - dx * 0.35, h.pos[1] + 0.9, h.pos[2] - dz * 0.35], radius: 0.5, power });
}

/** A burning tree at the lane's edge that crashes across it when a brother comes within `trigger` metres of `base`. */
export interface Felling {
  readonly base: Vec2;
  /** +1 falls toward +x (east), -1 toward -x. */
  readonly toward: 1 | -1;
  readonly trigger?: number;
  /** A tall tree, so that lying it spans the lane. */
  readonly scale?: number;
}

const FALL = 1.35;
const TRUNK = 6.4;
const FALLEN = Math.PI / 2 - 0.07;

/**
 * Burning trees that fall across the lane ahead of the hero. Lying, a trunk burns whoever stands against it: he must
 * leap it, jump it or roll through. The fall itself strikes hard where it lands. A tree he is already past when the
 * beat begins is down from the first tick.
 */
export const fellings = defineMechanic((trees: readonly Felling[]) => ({
  props: trees.map((t) => ({ kind: 'burning' as const, at: t.base, yaw: t.toward * 0.4, scale: t.scale ?? 1 })),
  start() {
    const since = trees.map(() => -1);
    let first = true;
    let burnt = -Infinity;
    return {
      tick(ctx: MechanicCtx) {
        const h = ctx.hero;
        trees.forEach((t, i) => {
          if (first && h.pos[2] > t.base[1] + 4) since[i] = FALL + 10;
          if (since[i]! < 0 && h.pos[2] > t.base[1] - (t.trigger ?? 14) && h.pos[2] < t.base[1]) {
            since[i] = 0;
            ctx.cue({ kind: 'vibrate', ms: 30 });
          }
          if (since[i]! < 0) return;
          const was = since[i]!;
          since[i] = was + ctx.dt;
          const k = Math.min(1, (since[i]! / FALL) ** 2);
          const settle = since[i]! > FALL ? Math.exp(-(since[i]! - FALL) * 7) * Math.sin((since[i]! - FALL) * 26) * 0.05 : 0;
          ctx.pose(i, { tilt: [0, -t.toward * (FALLEN * k - settle)], lift: 0 });
          const tip: Vec2 = [t.base[0] + t.toward * TRUNK * (t.scale ?? 1), t.base[1]];
          const mid: [number, number, number] = [(t.base[0] + tip[0]) / 2, h.pos[1] + 0.6, t.base[1]];
          if (was < FALL && since[i]! >= FALL) {
            ctx.cue({ kind: 'shake', amp: 0.28, ms: 380 });
            ctx.cue({ kind: 'vibrate', ms: 90 });
            ctx.cue({ kind: 'flash', at: mid });
          }
          if (since[i]! < FALL - 0.15) return;
          // Against the trunk, he is pushed off it: back the way he came, or on if he is mostly over.
          const along = Math.max(Math.min(t.base[0], tip[0]), Math.min(Math.max(t.base[0], tip[0]), h.pos[0]));
          const off = Math.hypot(h.pos[0] - along, h.pos[2] - t.base[1]);
          const landing = since[i]! < FALL + 0.2;
          if (off < (landing ? 1.3 : 0.85) && (landing || !clears(h)) && ctx.time - burnt > 0.5) {
            burnt = ctx.time;
            shove(ctx, [along, t.base[1]], landing ? 2.2 : 1.1);
          }
        });
        first = false;
      },
    };
  },
}));

export interface FireZone {
  readonly from: number;
  readonly to: number;
  /** Seconds between bolts, as the archive's `pursuit.fire`. */
  readonly every: number;
}

const DROP = 0.6;
const BURN = 3.2;
const SINK = 0.7;
const SKY = 30;

/**
 * Fire falling from the Pushpaka: a bolt drops on a spot just ahead of the hero every few seconds while he is in a
 * zone, flares where it lands, burns, and dies down. The spots are fixed props (a mechanic's props cannot move), so a
 * bolt takes the free spot nearest the point it aims at.
 */
export const shipFire = defineMechanic((o: { readonly spots: readonly Vec2[]; readonly zones: readonly FireZone[] }) => ({
  props: o.spots.map((at, i) => ({ kind: 'blaze' as const, at, yaw: i * 1.7 })),
  start() {
    const since = o.spots.map(() => -1);
    let next = 1.5;
    let burnt = -Infinity;
    return {
      tick(ctx: MechanicCtx) {
        const h = ctx.hero;
        const zone = o.zones.find((z) => h.pos[2] >= z.from && h.pos[2] <= z.to);
        next -= ctx.dt;
        if (zone && next <= 0) {
          next = zone.every * (0.8 + ctx.rng() * 0.4);
          // Ahead and mostly to one side of his line, so a bolt is fire to run around or leap, not a wall.
          const side = ctx.rng() < 0.3 ? 0 : (ctx.rng() < 0.5 ? -1 : 1) * (1.6 + ctx.rng() * 2.4);
          const aim: Vec2 = [h.pos[0] + h.vel[0] + side, h.pos[2] + Math.max(8, h.vel[2] * 1.6 + 6)];
          let best = -1, bestD = 6;
          o.spots.forEach((s, i) => {
            const d = Math.hypot(s[0] - aim[0], s[1] - aim[1]);
            if (since[i]! < 0 && d < bestD) [best, bestD] = [i, d];
          });
          if (best >= 0) since[best] = 0;
        }
        o.spots.forEach((s, i) => {
          if (since[i]! < 0) return;
          const was = since[i]!;
          const t = (since[i] = was + ctx.dt);
          const ground = h.pos[1];
          if (t < DROP) {
            ctx.pose(i, { tilt: [0, 0], lift: BLAZE_DEPTH + SKY * (1 - t / DROP) });
            return;
          }
          if (was < DROP) {
            ctx.cue({ kind: 'flash', at: [s[0], ground + 0.8, s[1]] });
            ctx.cue({ kind: 'shake', amp: 0.12, ms: 200 });
            if (flat(h.pos, s) < 2.2) shove(ctx, s, 1.6);
          }
          const burning = t - DROP;
          if (burning < BURN) {
            const flicker = Math.sin(t * 19 + i) * 0.05;
            ctx.pose(i, { tilt: [flicker, Math.sin(t * 13 + i * 2) * 0.05], lift: BLAZE_DEPTH + flicker });
            if (flat(h.pos, s) < 1.05 && !clears(h) && ctx.time - burnt > 0.6) {
              burnt = ctx.time;
              shove(ctx, s, 0.9);
            }
            return;
          }
          const sunk = (burning - BURN) / SINK;
          if (sunk < 1) ctx.pose(i, { tilt: [0, 0], lift: BLAZE_DEPTH * (1 - sunk) });
          else since[i] = -1;
        });
      },
    };
  },
}));

/** Embers rising from the burning forest: fixed spots, each lifted on its own cycle while the hero is near. */
export const embers = defineMechanic((spots: readonly Vec2[]) => ({
  props: spots.map((at) => ({ kind: 'ember' as const, at })),
  start() {
    return {
      tick(ctx: MechanicCtx) {
        spots.forEach((s, i) => {
          if (flat(ctx.hero.pos, s) > 45) return;
          const rise = 5 + (i % 5);
          const k = ((ctx.time * (0.7 + (i % 7) * 0.09) + i * 0.37) % 1 + 1) % 1;
          ctx.pose(i, { tilt: [Math.sin(ctx.time * 1.3 + i) * 0.04 * k, Math.cos(ctx.time * 1.1 + i) * 0.05 * k], lift: EMBER_DEPTH + k * rise });
        });
      },
    };
  },
}));

/** One of Sita's ornaments: it falls from the ship as he nears, lies shining on the lane, and is his once he reaches it. */
export interface Ornament {
  readonly at: Vec2;
  /** Falls when he is this far short of it. */
  readonly fall?: number;
}

/** Hidden: below the ground, unseen until it falls. */
const UNDER = -2;

export const ornaments = defineMechanic((list: readonly Ornament[]) => ({
  props: list.map((o) => ({ kind: 'jewel' as const, at: o.at })),
  start() {
    const since = list.map(() => -1);
    const found = list.map(() => false);
    let first = true;
    return {
      tick(ctx: MechanicCtx) {
        const h = ctx.hero;
        list.forEach((o, i) => {
          if (first && h.pos[2] > o.at[1] + 2) found[i] = true;
          if (found[i]) {
            ctx.pose(i, { tilt: [0, 0], lift: UNDER });
            return;
          }
          if (since[i]! < 0 && h.pos[2] > o.at[1] - (o.fall ?? 16)) since[i] = 0;
          if (since[i]! < 0) {
            ctx.pose(i, { tilt: [0, 0], lift: UNDER });
            return;
          }
          const t = (since[i] = since[i]! + ctx.dt);
          const k = Math.min(1, t / 1.1);
          ctx.pose(i, { tilt: [Math.sin(t * 2.2) * 0.25, Math.cos(t * 1.7) * 0.25], lift: 14 * (1 - k * k) + Math.sin(t * 3) * 0.04 });
          if (k >= 1 && t - ctx.dt < 1.1) ctx.cue({ kind: 'flash', at: [o.at[0], h.pos[1] + 0.3, o.at[1]] });
          if (k >= 1 && Math.sin(t * 2.1) > 0.995) ctx.cue({ kind: 'flash', at: [o.at[0], h.pos[1] + 0.3, o.at[1]] });
          if (k >= 1 && flat(h.pos, o.at) < 1.8) {
            found[i] = true;
            ctx.cue({ kind: 'flash', at: [o.at[0], h.pos[1] + 1, o.at[1]] });
            ctx.cue({ kind: 'vibrate', ms: 50 });
          }
          ctx.offerLook([o.at[0], h.pos[1], o.at[1]], 9);
        });
        first = false;
      },
    };
  },
}));
