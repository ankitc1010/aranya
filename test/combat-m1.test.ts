import { describe, it } from 'vitest';

/* The combat seam's promises (docs/DESIGN_COMBAT.md), M1's. Each todo becomes a test when that unit lands. */

describe('motion seam (M1)', () => {
  it.todo('M1: every MotionNeed in ram-combat.ts and src/foes is supported or falls back with a SeamWarning');
  it.todo('M1: a move phase boundary lands on the motion source phase boundary at any phase length');
});

describe('slice gates (M1)', () => {
  it.todo("M1: the slice's gates hold with the clips behind `clipSource`");
});
