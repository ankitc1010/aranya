import { describe, it } from 'vitest';

/* The combat seam's promises (docs/DESIGN_COMBAT.md). Each todo names its owner; it becomes a test when that unit lands. */

describe('combat world (P1, F1)', () => {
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

describe('demons (F1)', () => {
  it.todo('F1: every file in src/foes passes checkCategory: five or more attacks, distinct telegraph, shape and counter');
  it.todo('F1: a headless run per category fires every attack at least once and logs its hit or miss');
  it.todo('F1: the director never grants more melee tokens than SQUAD.tokens.melee at once, and a dead holder frees its lease');
  it.todo('F1: a headless run shows a flank after the hero stays in cover for SQUAD.flankAfter');
});

describe('motion seam (M1)', () => {
  it.todo('M1: every MotionNeed in ram-combat.ts and src/foes is supported or falls back with a SeamWarning');
  it.todo('M1: a move phase boundary lands on the motion source phase boundary at any phase length');
});
