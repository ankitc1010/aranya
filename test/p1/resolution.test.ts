import { describe, expect, it } from 'vitest';
import { SCALES, createScaleControl } from '../../src/render/resolution';

const ON_TIME = 1000 / 60;
const LATE = 2000 / 60;

/** Feeds `n` frames of `ms` each and returns the scale after each. */
function run(c: ReturnType<typeof createScaleControl>, ms: number, n: number): number[] {
  return Array.from({ length: n }, () => c.frame(ms));
}

describe('dynamic resolution', () => {
  it('stays sharp while every frame is on time, and ignores stalls', () => {
    const c = createScaleControl();
    run(c, ON_TIME, 600);
    run(c, 250, 20);
    expect(c.scale).toBe(1);
  });

  it('steps down one level at a time while frames run late, never below the last step', () => {
    const c = createScaleControl();
    const seen = run(c, LATE, 400);
    expect([...new Set(seen)]).toEqual([...SCALES]);
    expect(c.scale).toBe(SCALES[SCALES.length - 1]);
  });

  it('keeps a level that has occasional late frames, and climbs once frames have had room for two seconds', () => {
    const c = createScaleControl();
    run(c, LATE, 13);
    expect(c.scale).toBe(SCALES[1]);
    for (let i = 0; i < 20; i += 1) {
      run(c, ON_TIME, 14);
      run(c, LATE, 1);
    }
    expect(c.scale).toBe(SCALES[1]);
    run(c, ON_TIME, 140);
    expect(c.scale).toBe(1);
  });

  it('waits twice as long before the next climb when a climb has to be taken back', () => {
    const c = createScaleControl();
    run(c, LATE, 13);
    run(c, ON_TIME, 140);
    expect(c.scale).toBe(1);
    run(c, LATE, 13);
    expect(c.scale).toBe(SCALES[1]);
    run(c, ON_TIME, 140);
    expect(c.scale).toBe(SCALES[1]);
    run(c, ON_TIME, 120);
    expect(c.scale).toBe(1);
  });
});
