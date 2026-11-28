import type * as Input from '../src/sim/input';

/**
 * input.ts with `has` and `hasVerb` read from the button table by its documented contract (bit i is the i-th key of
 * BUTTONS), for `vi.mock` until the shell's latch lands on this branch. It imports input.ts only as a type, so a
 * mock factory can load it without a cycle.
 */
export function byTable(real: typeof Input): typeof Input {
  const names = Object.keys(real.BUTTONS) as Input.Button[];
  const bit = (b: Input.Button) => 1 << names.indexOf(b);
  return {
    ...real,
    has: (set, b) => (set & bit(b)) !== 0,
    hasVerb: (set, verb) => names.some((b) => real.BUTTONS[b].verb === verb && (set & bit(b)) !== 0),
  };
}
