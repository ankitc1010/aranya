/**
 * Dynamic resolution: the drawing buffer's scale, stepped down while frames run late and back up once they have had
 * room for a while. It reads only the interval between drawn frames, because the cost the scale moves (the GPU's fill,
 * and in a headless browser the canvas's readback) never shows in the JS that times our own work.
 */

/** The scale steps, sharpest first. 1 is the canvas's full pixel ratio; the last is half of it. */
export const SCALES = [1, 0.85, 0.7, 0.6, 0.5] as const;

/** A frame later than this is late: a quarter past the 60 fps frame, so vsync jitter never counts. */
const LATE_MS = (1000 / 60) * 1.25;
/** Longer than this is a stall (a hidden tab, a load), not something the scale can fix: it is not counted. */
const STALL_MS = 100;
/** Frames judged together; a window with this many late frames steps down. */
const WINDOW = 30;
const LATE_IN_WINDOW = 3;
/** Frames after a step that are not judged: the resize itself and the frame or two it takes to show. */
const SETTLE = 10;
/** Clean frames in a row before one step up, at first; doubled each time a step up has to be taken back. */
const CLIMB_AFTER = 120;
const CLIMB_MAX = 1800;

export interface ScaleControl {
  /** Feeds one frame's interval in ms; returns the scale to draw at from now on. */
  frame(intervalMs: number): number;
  readonly scale: number;
}

export function createScaleControl(): ScaleControl {
  let level = 0;
  let seen = 0;
  let late = 0;
  let clean = 0;
  let climbAfter = CLIMB_AFTER;
  let settle = 0;
  /** Frames since the last step up, while it is still on trial. */
  let trial = -1;
  const step = (to: number) => {
    level = to;
    seen = late = clean = 0;
    settle = SETTLE;
  };
  return {
    get scale() {
      return SCALES[level]!;
    },
    frame(ms) {
      if (ms > STALL_MS) return SCALES[level]!;
      if (trial >= 0) trial += 1;
      if (settle > 0) {
        settle -= 1;
        return SCALES[level]!;
      }
      seen += 1;
      if (ms > LATE_MS) {
        late += 1;
        clean = 0;
      } else clean += 1;
      if (late >= LATE_IN_WINDOW) {
        if (trial >= 0 && trial <= WINDOW * 2) climbAfter = Math.min(climbAfter * 2, CLIMB_MAX);
        trial = -1;
        step(Math.min(level + 1, SCALES.length - 1));
      } else if (seen >= WINDOW) {
        seen = late = 0;
        if (trial > WINDOW * 2) trial = -1;
      }
      if (level > 0 && clean >= climbAfter) {
        trial = 0;
        step(level - 1);
      }
      return SCALES[level]!;
    },
  };
}
