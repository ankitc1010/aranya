import type { Vec2 } from '../../src/sim/math';
import type { ActorFrame, WorldFrame } from '../../src/sim/combat/world';
import type { Latch } from '../../src/sim/input';

/**
 * Drives the real world's hero the way a thumb does, through the input latch. The stick is read against the camera, whose
 * screen right is world -x at yaw 0, so a world heading becomes a stick turned by the camera's yaw. Shared by the Node
 * gates and the stills page.
 */

const flat = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const groundOf = (a: ActorFrame): Vec2 => [a.pos[0], a.pos[2]];
export const heroOf = (f: WorldFrame) => f.actors.find((a) => a.id === f.hero)!;
/** The demons standing: every rakshasa actor alive, so a hero's brother is never counted as one. */
export const demonsOf = (f: WorldFrame) => f.actors.filter((a) => a.faction === 'rakshasa' && a.health > 0);

/** A thumb on the swap button: a press held four ticks, as a tap is. */
export function createSwapThumb(latch: Latch): (tick: number, press: boolean) => void {
  let until = -1;
  return (tick, press) => {
    if (press && tick > until) {
      latch.press('pad', 'swap');
      until = tick + 4;
    }
    if (tick === until) latch.release('pad', 'swap');
  };
}

/** The hero brain's stick latch (hero-brain.ts): a heading holds its camera basis until the stick swings past this. */
const RELATCH = (35 * Math.PI) / 180;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * A thumb that pushes the stick toward a world point, full or `push` of the way, and centres it within `stop` of it or for
 * `null`. The brain reads the stick against the camera yaw it latched when the push began, and keeps it until the stick
 * swings past RELATCH, so the thumb keeps the same latch, judged as the brain judges it, on the angle actually sent. The
 * frame camera's eye-to-target direction is the rig yaw the brain reads (camera.ts viewOf).
 */
export function createThumb(latch: Latch): (f: WorldFrame, to: Vec2 | null, stop?: number, push?: number, sprint?: 'off' | 'held') => void {
  let basis: number | null = null, latched: number | null = null;
  return (f, to, stop = 0.2, push = 1, sprint = 'off') => {
    const at = groundOf(heroOf(f));
    const view = Math.atan2(f.camera.target[0] - f.camera.eye[0], f.camera.target[2] - f.camera.eye[2]);
    if (to === null || flat(at, to) <= stop) {
      latch.stick('pad', [0, 0]);
      [basis, latched] = [view, null];
      return;
    }
    const heading = Math.atan2(to[0] - at[0], to[1] - at[1]);
    const swings = (a: number) => latched === null || Math.abs(wrap(a - latched)) > RELATCH;
    let angle = wrap((basis ?? view) - heading);
    if (basis === null || swings(angle)) {
      const fresh = wrap(view - heading);
      if (swings(fresh)) angle = fresh;
      [basis, latched] = [view, angle];
    }
    latch.stick('pad', [Math.sin(angle) * push, Math.cos(angle) * push], sprint);
  };
}

/** Keeps a goal inside the arena, so a hero running from a demon turns along the forest's edge instead of leaving it. */
const inside = (p: Vec2, centre: Vec2, r: number): Vec2 => {
  const d = flat(p, centre);
  return d <= r ? p : [centre[0] + ((p[0] - centre[0]) * r) / d, centre[1] + ((p[1] - centre[1]) * r) / d];
};

/**
 * A hero who never strikes back, so the demons live to use every attack: on a 24 s loop he stands at `open`, runs at the
 * nearest demon, runs from it, then walks to `rest` and stands there, all within `arena` of the clearing.
 */
export function busyHero(latch: Latch, open: Vec2, rest: Vec2, centre: Vec2 = [0, 8], arena = 22): (f: WorldFrame, t: number) => void {
  const thumb = createThumb(latch);
  return (f, t) => {
    const phase = t % 24;
    const me = groundOf(heroOf(f));
    const near = demonsOf(f).map(groundOf).sort((a, b) => flat(a, me) - flat(b, me))[0] ?? null;
    if (phase < 6 || near === null) thumb(f, open);
    else if (phase < 10) thumb(f, near, 0.9);
    else if (phase < 14) thumb(f, inside([me[0] * 2 - near[0], me[1] * 2 - near[1]], centre, arena));
    else thumb(f, rest, 0.1, 0.6);
  };
}
