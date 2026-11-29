import { describe, it } from 'vitest';

/*
 * The design's promises still open. Done ones moved to their tests: every cancel cell (cancels.test.ts); the buffer at
 * any time scale, tracks claimed and freed, the roll's iframes on its first tick, slide distance (moves.test.ts); a
 * hit's reaction on the next tick in either actor order, a gym with no demon code (world.test.ts); assist (aim.test.ts);
 * the time scales (time.test.ts); the bow settling on a new aim in eight directions (aim-gate.test.ts); Divya Drishti's
 * clocks, input to motion in slow motion, the kill cam, the last stand, the HUD and determinism with slow motion on
 * (kit.test.ts).
 */
describe('combat world (P1)', () => {
  it.todo('P1: every system writes only its own table; a seeded write to another table fails tsc (world.ts order)');
});
