import type { Vec2, Vec3 } from '../math';
import type { CombatSpace } from './space';

/** What a leap clears and where it needs room, in metres from the hero's capsule base. */
export const LEAP = {
  /** How far ahead an obstacle's face may be, from his centre, and still be leapt. */
  reach: 2.5,
  /** The tallest obstacle a leap clears: logs (0.7), rocks (1.1) and the ruins' low walls (1.1 to 1.2). Boulders (1.8) and tall walls do not. */
  top: 1.25,
  /** The shortest obstacle worth a leap; anything lower he steps or runs over. */
  low: 0.3,
  /** Radius of the probes: roughly his body's half width. */
  radius: 0.25,
  /** Height of the sweep that finds the obstacle's face: knee height, above a kerb and below the top of a log. */
  knee: 0.45,
  /** Ground beyond the face that must stay open, so he does not land in a wall behind the obstacle. */
  land: 2.5,
  /** How far the room sweep passes above the obstacle's top. */
  clear: 0.35,
} as const;

/** The obstacle a leap would take: `face` metres ahead of his centre, `top` metres above his feet. */
export interface Obstacle {
  readonly face: number;
  readonly top: number;
}

/** A point `along` ahead of his feet, `up` above them and `aside` to his right. */
const at = (feet: Vec3, dir: Vec2, along: number, up: number, aside = 0): Vec3 => [feet[0] + dir[0] * along - dir[1] * aside, feet[1] + up, feet[2] + dir[1] * along + dir[0] * aside];

/** What Jump would leap now toward `dir`, a unit ground direction, from `feet`, his capsule base; null when nothing is leapable. */
export function leapable(space: Pick<CombatSpace, 'ray' | 'sweep'>, feet: Vec3, dir: Vec2): Obstacle | null {
  const hit = space.sweep(at(feet, dir, 0, LEAP.knee), at(feet, dir, LEAP.reach, LEAP.knee), LEAP.radius);
  if (hit === null) return null;
  const face = hit * LEAP.reach;

  // Just inside the face, rays down from above the limit read the obstacle's top across the probe's width, so a log
  // the sweep met at its end, off his centre line, still reads as a log. A ray that starts inside something is taller.
  const inside = face + LEAP.radius + 0.05;
  const drop = LEAP.top + 0.6;
  let top = -Infinity;
  for (const aside of [0, LEAP.radius, -LEAP.radius]) {
    const down = space.ray(at(feet, dir, inside, drop, aside), at(feet, dir, inside, 0, aside));
    if (down === 0) return null;
    if (down !== null) top = Math.max(top, drop * (1 - down));
  }
  if (top > LEAP.top || top < LEAP.low) return null;

  const room = space.sweep(at(feet, dir, 0, top + LEAP.clear), at(feet, dir, face + LEAP.land, top + LEAP.clear), LEAP.radius);
  return room === null ? { face, top } : null;
}
