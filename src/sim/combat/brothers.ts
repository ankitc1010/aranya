import type { Vec2, Vec3 } from '../math';
import { chance } from './foe-dodge';

/**
 * The weaker-AI scales, by character file: what the brother the player is not playing deals and takes, as shares of
 * the full amount. Resolve applies them to the brother who is not `controlled`.
 */
export const BROTHERS = {
  rama: { deals: 0.7, takes: 0.5 },
  laxman: { deals: 0.8, takes: 0.5 },
} as const satisfies Record<string, { readonly deals: number; readonly takes: number }>;

/** The brains choose their target and goal this often, world seconds; defence runs every tick. */
export const BEAT = 0.25;
/** After taking over from the player a brain asks for no new move for this long, real seconds. */
export const SETTLE = 0.3;
export const CHEST = 1.2;

/** A seeded chance in [0, 1): the same seed, actor, attack instance and salt always roll the same. */
export function roll(seed: number, actor: number, instance: number, salt: number): number {
  return chance((actor ^ Math.imul(seed | 0, 0x9e3779b1)) | 0, instance, salt);
}

export const flat = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** Unit ground direction from `a` to `b`, or zero when they coincide. */
export function dirTo(a: Vec3, b: Vec3): Vec2 {
  const dx = b[0] - a[0], dz = b[2] - a[2];
  const l = Math.hypot(dx, dz);
  return l < 1e-6 ? [0, 0] : [dx / l, dz / l];
}

export const chestOf = (p: Vec3): Vec3 => [p[0], p[1] + CHEST, p[2]];
