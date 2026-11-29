import { describe, expect, it } from 'vitest';
import { readFloatingStick, STICK_RING, type FloatingStick } from '../../src/sim/combat/controls';
import type { Vec2 } from '../../src/sim/math';

const R = 50;
const idle: FloatingStick = { origin: null, sprint: 'off' };
const at = (origin: Vec2, sprint: FloatingStick['sprint'] = 'off'): FloatingStick => ({ origin, sprint });
const polar = (len: number, fromUp: number): Vec2 => [len * Math.sin(fromUp), -len * Math.cos(fromUp)];
const offset = (o: Vec2, d: Vec2): Vec2 => [o[0] + d[0], o[1] + d[1]];

describe('floating stick', () => {
  it('takes the landing point as its origin and reads zero', () => {
    const r = readFloatingStick(idle, [300, 200], R);
    expect(r.state).toEqual({ origin: [300, 200], sprint: 'off' });
    expect(r.reading).toEqual({ stick: [0, 0], sprint: 'off' });
  });

  it('reads zero inside the deadzone and rises from it', () => {
    const o: Vec2 = [100, 100];
    const full = STICK_RING.full * R;
    expect(readFloatingStick(at(o), offset(o, [0, -0.1 * full]), R).reading.stick).toEqual([0, 0]);
    const mid = readFloatingStick(at(o), offset(o, [0, -0.575 * full]), R).reading.stick;
    expect(mid[0]).toBeCloseTo(0, 9);
    expect(mid[1]).toBeCloseTo((0.575 - 0.15) / 0.85, 9);
  });

  it('reads full at the ring, with screen up as forward', () => {
    const o: Vec2 = [100, 100];
    const full = STICK_RING.full * R;
    const up = readFloatingStick(at(o), offset(o, [0, -full]), R).reading;
    expect(up.stick[0]).toBeCloseTo(0, 9);
    expect(up.stick[1]).toBeCloseTo(1, 9);
    expect(up.sprint).toBe('off');
    const down = readFloatingStick(at(o), offset(o, [0, full]), R).reading.stick;
    expect(down[1]).toBeCloseTo(-1, 9);
    const right = readFloatingStick(at(o), offset(o, [full, 0]), R).reading.stick;
    expect(right[0]).toBeCloseTo(1, 9);
    expect(right[1]).toBeCloseTo(0, 9);
  });

  it('does not sprint short of the sprint ring', () => {
    const o: Vec2 = [100, 100];
    const r = readFloatingStick(at(o), offset(o, polar(STICK_RING.sprint * R - 1, 0)), R).reading;
    expect(r.sprint).toBe('off');
  });

  it('sprints past the ring inside the cone, reading full along the thumb', () => {
    const o: Vec2 = [100, 100];
    const a = 0.3;
    const r = readFloatingStick(at(o), offset(o, polar(STICK_RING.sprint * R + 5, a)), R);
    expect(r.reading.sprint).toBe('held');
    expect(r.state.sprint).toBe('held');
    expect(r.reading.stick[0]).toBeCloseTo(Math.sin(a), 9);
    expect(r.reading.stick[1]).toBeCloseTo(Math.cos(a), 9);
  });

  it('does not sprint past the ring outside the cone', () => {
    const o: Vec2 = [100, 100];
    const a = STICK_RING.lockCone + 0.1;
    const r = readFloatingStick(at(o), offset(o, polar(STICK_RING.sprint * R + 5, a)), R).reading;
    expect(r.sprint).toBe('off');
    expect(Math.hypot(r.stick[0], r.stick[1])).toBeCloseTo(1, 9);
  });

  it('does not sprint backwards past the ring', () => {
    const o: Vec2 = [100, 100];
    expect(readFloatingStick(at(o), offset(o, [0, 70]), R).reading.sprint).toBe('off');
  });

  it('stops sprinting when the thumb slides back inside the ring', () => {
    const o: Vec2 = [100, 100];
    expect(readFloatingStick(at(o, 'held'), offset(o, [0, -30]), R).reading.sprint).toBe('off');
  });

  it('locks when released past the ring and clears the origin', () => {
    const r = readFloatingStick(at([100, 100], 'held'), null, R);
    expect(r.state).toEqual({ origin: null, sprint: 'locked' });
    expect(r.reading).toEqual({ stick: [0, 1], sprint: 'locked' });
  });

  it('keeps the lock while no thumb is down', () => {
    const first = readFloatingStick({ origin: null, sprint: 'locked' }, null, R);
    const second = readFloatingStick(first.state, null, R);
    expect(second.reading).toEqual({ stick: [0, 1], sprint: 'locked' });
    expect(second.state.origin).toBeNull();
  });

  it('breaks the lock when the stick is touched again', () => {
    const r = readFloatingStick({ origin: null, sprint: 'locked' }, [400, 250], R);
    expect(r.state).toEqual({ origin: [400, 250], sprint: 'off' });
    expect(r.reading).toEqual({ stick: [0, 0], sprint: 'off' });
  });

  it('releases an unsprinted thumb to zero with no lock', () => {
    const r = readFloatingStick(at([100, 100]), null, R);
    expect(r.state).toEqual({ origin: null, sprint: 'off' });
    expect(r.reading).toEqual({ stick: [0, 0], sprint: 'off' });
  });
});
