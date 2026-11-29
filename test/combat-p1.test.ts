import { describe, it } from 'vitest';

/* The combat seam's promises (docs/DESIGN_COMBAT.md), P1's. Each todo becomes a test when that unit lands. */

describe('combat world (P1)', () => {
  it.todo('P1: every system writes only its own table; a seeded write to another table fails tsc (world.ts order)');
  it.todo('P1: a hit landed on tick n plays its reaction on tick n+1, whatever the order of actors');
  it.todo('P1: a roll started on tick n is invulnerable on tick n');
  it.todo('P1: the same inputs from the same seed give the same frames, with slow motion on');
});

describe('moves and the cancel table (P1)', () => {
  it.todo('P1: every cell of the cancel table in DESIGN_COMBAT.md is a test: legal inside its window, buffered outside it');
  it.todo('P1: a press the current move cannot take fires on the first legal tick within 150 ms of real time, at any time scale');
  it.todo('P1: a body move that claims the upper track cuts a running draw; one that frees it lets the draw continue');
  it.todo('P1: slide distance grows with entry speed');
});

describe('time scale (P1)', () => {
  it.todo('P1: in Divya Drishti the world and the hero body advance 0.3 s a real second, the upper track 0.6 s, the camera 1 s');
  it.todo('P1: input to motion is zero ticks at every time scale');
  it.todo('P1: the kill cam starts when the finishing arrow is KILLCAM_LEAD out and ends after it lands');
});

describe('aim (P1)', () => {
  it.todo('P1: assistAim never moves the aim when the look delta and the hero are both still');
  it.todo('P1: friction slows the crosshair over a target and magnetism turns part of a drag toward it');
  it.todo('P1: with the legs running in any direction, the bow settles within 3 degrees of a new aim inside 150 ms');
});

describe('stages and the HUD (P1)', () => {
  it.todo('P1: a gym stage with an arena and no encounter runs no F1 code');
  it.todo('P1: `Hud.ready` and `Hud.label` follow the cancel table and cooldowns');
});
