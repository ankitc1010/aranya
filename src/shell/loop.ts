/**
 * The fixed tick under requestAnimationFrame. Each display frame: poll pads, run as many 60 Hz ticks as the wall
 * clock owes (at most 4, so a stall cannot spiral), then draw with the leftover as `alpha`. Input taken in a frame
 * is in the next tick, so input reaches the simulation within one tick.
 */
export interface LoopHooks {
  beforeTicks(): void;
  tick(n: number): void;
  draw(alpha: number): void;
  /** The interval since the previous display frame, for the frame-time percentiles. */
  frame(ms: number): void;
  /** While true (portrait, a hidden tab) no ticks run and the clock does not owe any. */
  paused(): boolean;
}

export const DT_MS = 1000 / 60;
export const MAX_STEPS = 4;
const MAX_FRAME_MS = 250;

export function startLoop(h: LoopHooks): () => void {
  let acc = 0;
  let last: number | null = null;
  let n = 0;
  let id = 0;
  const frame = (now: number) => {
    id = requestAnimationFrame(frame);
    const first = last === null;
    const dt = first ? 0 : now - (last as number);
    last = now;
    if (h.paused()) {
      acc = 0;
      return;
    }
    if (!first) h.frame(dt);
    acc += Math.min(dt, MAX_FRAME_MS);
    h.beforeTicks();
    let ran = 0;
    while (acc >= DT_MS && ran < MAX_STEPS) {
      h.tick(n++);
      acc -= DT_MS;
      ran += 1;
    }
    if (ran === MAX_STEPS) acc = 0;
    h.draw(acc / DT_MS);
  };
  id = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(id);
}
