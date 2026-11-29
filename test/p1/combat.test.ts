import { describe, it } from 'vitest';

/*
 * The design's promises still open. Done ones moved to their tests: every cancel cell (cancels.test.ts), the buffer at
 * any time scale, tracks claimed and freed, the roll's iframes on its first tick and slide distance (moves.test.ts), a
 * hit's reaction on the next tick in either actor order and a gym with no demon code (world.test.ts), assist's still
 * thumb and its friction and magnetism (aim.test.ts), the time scales (time.test.ts).
 */
describe('combat world (P1)', () => {
  it.todo('P1: every system writes only its own table; a seeded write to another table fails tsc (world.ts order)');
  it.todo('P1: the same inputs from the same seed give the same frames, with slow motion on');
});

describe('time scale (P1)', () => {
  it.todo('P1: in Divya Drishti the world and the hero body advance 0.3 s a real second, the upper track 0.6 s, the camera 1 s');
  it.todo('P1: input to motion is zero ticks at every time scale');
  it.todo('P1: the kill cam starts when the finishing arrow is KILLCAM_LEAD out and ends after it lands');
});

describe('aim (P1)', () => {
  it.todo('P1: with the legs running in any direction, the bow settles within 3 degrees of a new aim inside 150 ms');
});

describe('the HUD (P1)', () => {
  it.todo('P1: `Hud.ready` and `Hud.label` follow the cancel table and cooldowns');
});
