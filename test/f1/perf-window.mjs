// The frame-rate gate's timing, read by both the browser run (perf.mjs) and its Node replay (perf-replay.test.ts), so
// the ticks the replay checks are the ticks the browser measured. The page runs 60 ticks a second from boot.
export const PERF = {
  /** Seconds after the page's hook appears before the throttle goes on. */
  settle: 1.5,
  /** Seconds the throttle settles before the probe resets. */
  throttleSettle: 0.5,
  /** Seconds measured. */
  measure: 8,
  /** The hero's health for the run: he stands through it, so it is eight demons fighting him, never a downed hero in slow motion. */
  heroHealth: 100000,
};

/** The ticks a run of `seconds` measures, from the game's first tick: [first, last]. */
export function measuredTicks(seconds = PERF.measure) {
  const from = Math.round((PERF.settle + PERF.throttleSettle) * 60);
  return [from, from + Math.round(seconds * 60)];
}
