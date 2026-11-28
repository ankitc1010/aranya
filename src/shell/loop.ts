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

export function startLoop(h: LoopHooks): () => void {
  // acc += min(now - last, 250 ms); beforeTicks(); while (acc >= DT && ran < 4) { tick(n++); acc -= DT }
  // if (ran === 4) acc = 0; draw(acc / DT)
  throw new Error('not implemented');
}
