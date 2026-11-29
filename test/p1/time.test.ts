import { describe, expect, it } from 'vitest';
import { FOCUS, initFocus, stepFocus, type FocusEvent, type FocusState } from '../../src/sim/combat/time';
import { OWNER_CALLS } from '../../src/sim/combat/hero-calls';
import type { ActorId } from '../../src/sim/combat/actor';

const DT = 1 / 60;
function run(s: FocusState, seconds: number, events: (k: number) => readonly FocusEvent[] = () => []) {
  for (let k = 0; k < Math.round(seconds / DT); k += 1) s = stepFocus(s, events(k), DT);
  return s;
}

describe('time scale (P1)', () => {
  it('the owner calls stand at their defaults', () => {
    expect(OWNER_CALLS).toEqual({ focus: 'toggle', upperFast: true, dive: 'free', cover: 'push', assistDrop: false, lastStand: { every: true, minMeter: 0 } });
  });

  it('in Divya Drishti the world and the hero body run 0.3 s a real second and the upper track 0.6 s, eased in over 0.12 s', () => {
    let s = stepFocus(initFocus(), [{ kind: 'toggle' }], DT);
    expect(s.mode.kind).toBe('focus');
    s = run(s, 0.12);
    expect(s.scales).toEqual({ world: 0.3, heroBody: 0.3, heroUpper: 0.6 });
  });

  it('a second tap ends it, and so does an empty meter, which drains on real time', () => {
    const on = stepFocus(initFocus(), [{ kind: 'toggle' }], DT);
    expect(stepFocus(on, [{ kind: 'toggle' }], DT).mode.kind).toBe('real');
    const half = run(on, 1);
    expect(half.meter).toBeCloseTo(0.5 - FOCUS.drain * (1 + DT), 2);
    expect(run(on, 0.5 / FOCUS.drain + 0.1).mode.kind).toBe('real');
    expect(stepFocus({ ...initFocus(), meter: 0 }, [{ kind: 'toggle' }], DT).mode.kind).toBe('real');
  });

  it('hits, headshots, perfect dodges and kills fill the meter, capped at 1', () => {
    const s = stepFocus({ ...initFocus(), meter: 0 }, [{ kind: 'hit', headshot: false }, { kind: 'hit', headshot: true }, { kind: 'perfectDodge' }, { kind: 'kill' }], DT);
    expect(s.meter).toBeCloseTo(0.04 + 0.1 + 0.15 + 0.08);
    expect(stepFocus({ ...initFocus(), meter: 0.95 }, [{ kind: 'kill' }], DT).meter).toBe(1);
  });

  it('the shoot-dodge brings 0.7 s of its own slow motion and costs no meter', () => {
    const s = stepFocus(initFocus(), [{ kind: 'dive' }], DT);
    expect(s.mode.kind).toBe('dive');
    expect(s.meter).toBe(0.5);
    expect(run(s, 0.3).scales.world).toBe(0.45);
    expect(run(s, 0.72).mode.kind).toBe('real');
  });

  it('the kill cam wins over focus and a last stand, and ends `after` the followed arrow lands', () => {
    const victim = 9 as ActorId;
    let s = stepFocus(initFocus(), [{ kind: 'toggle' }, { kind: 'finishing', projectile: 4, victim }], DT);
    expect(s.mode.kind).toBe('killcam');
    s = stepFocus(s, [{ kind: 'heroDown', by: victim }], DT);
    expect(s.mode.kind).toBe('killcam');
    s = run(s, 0.2);
    expect(s.scales.world).toBe(0.12);
    s = stepFocus(s, [{ kind: 'landed', projectile: 4 }], DT);
    expect(run(s, 0.55).mode.kind).toBe('killcam');
    expect(run(s, 0.62).mode.kind).toBe('real');
  });

  it('a last stand runs its 3.5 s window at a quarter speed, and recovering spends the meter', () => {
    const s = stepFocus(initFocus(), [{ kind: 'heroDown', by: 3 as ActorId }], DT);
    expect(s.mode.kind).toBe('lastStand');
    expect(run(s, 0.5).scales).toEqual({ world: 0.25, heroBody: 0.25, heroUpper: 0.6 });
    expect(run(s, 3.55).mode.kind).toBe('real');
    const saved = stepFocus(s, [{ kind: 'recovered' }], DT);
    expect([saved.mode.kind, saved.meter]).toEqual(['real', 0]);
  });
});
