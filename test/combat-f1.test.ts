import { describe, it } from 'vitest';

/* The combat seam's promises (docs/DESIGN_COMBAT.md), F1's. Each todo becomes a test when that unit lands. */

describe('demons (F1)', () => {
  it.todo('F1: every file in src/foes passes checkCategory: five or more attacks, distinct telegraph, shape and counter');
  it.todo('F1: a headless run per category fires every attack at least once and logs its hit or miss');
  it.todo('F1: the director never grants more melee tokens than SQUAD.tokens.melee at once, and a dead holder frees its lease');
  it.todo('F1: a headless run shows a flank after the hero stays in cover for SQUAD.flankAfter');
});

describe('gates (F1)', () => {
  it.todo('F1: a headless run per category emits an `attack` event for every attack and a `hit` or `miss` for each instance');
  it.todo('F1: every `defineCategory` passes `checkCategory`');
});
