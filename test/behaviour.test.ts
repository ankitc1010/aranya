import { describe, it } from 'vitest';

/** The behaviour this design promises, as the tests that will hold it. All run in Node: no browser, no three. */

describe('seam', () => {
  it.todo('every public/chars/<name>.glb with its .json parses, and each warning names the file and clip');
  it.todo('a missing required clip fails with the file and clip named; a missing optional clip warns and loads');
  it.todo('auditGait agrees with each sidecar on speed, stride and contacts within tolerance');
  it.todo('the renderer-facing joint order equals the skin order the sim indexes');
});

describe('input', () => {
  it.todo('every button has at least one key and one pad index, and no key or index is bound twice');
  it.todo('a tap that goes down and up inside one tick still arrives as pressed');
  it.todo('a key let go does not release the same button held by touch');
  it.todo('stickOfThumb: inside the deadzone is zero, at thumbFull is length 1, beyond stays 1');
});

describe('layout', () => {
  it.todo('at 844x390, 932x430 and 667x375 the game is the centre 60% and every hit rect is 44 px or more, inside its column, overlapping none');
  it.todo('390x844 is portrait');
});

describe('hero', () => {
  it.todo('velocity moves on the tick the stick does: input-to-motion is 0 ticks for stick, A and B');
  it.todo('from rest, full stick reaches 90% of run speed within 0.25 s; releasing at run stops within 0.8 m');
  it.todo('a strike inside the dash iframes is dodged; the same strike a tick after them lands');
  it.todo('B inside an attack step dashCancel window dashes on that tick; outside it is buffered and fires when legal');
  it.todo('holding a straight run while the camera recentres keeps the run straight');
});

describe('animation', () => {
  it.todo('foot slide while planted stays under 2 cm across walk, run, sprint and the ramps between, on flat and 15° ground');
  it.todo('the largest per-tick joint change during any blend stays within 1.5x the clips own');
  it.todo('applied lean tracks atan(lateral accel / g) within 3° RMS at a lag of 6 ticks or less');
});

describe('camera', () => {
  it.todo('a wall placed between the pivot and the eye shortens the arm on that same tick');
  it.todo('running away from the camera recentres it behind; running toward it never swings it round');
});

describe('layering', () => {
  it.todo('no file under src/sim, src/stages, src/mechanics or src/heroes imports three, src/render or src/shell');
  it.todo('outside src/sim/anim only animator.ts is imported; only character.ts imports glb.ts; only physics.ts imports Rapier');
  it.todo('tsconfig.sim.json, with no DOM lib, compiles src/sim and the content folders');
});
