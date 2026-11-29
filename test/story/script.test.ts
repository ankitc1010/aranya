import { describe, expect, it } from 'vitest';
import { createScheduler, ScriptMisuse, type Script } from '../../src/story/script';

describe('the beat runner', () => {
  it('runs waits on the clock it is given, one resume per tick', () => {
    let time = 0;
    const sched = createScheduler({ clock: () => time, dev: true });
    const log: string[] = [];
    const k = sched.kit;
    const root = sched.start({
      *[Symbol.iterator]() {
        log.push('a');
        yield* k.wait(0.5);
        log.push('b');
        const r = yield* k.race({ slow: k.wait(2), fast: k.wait(0.1) });
        log.push(`won ${String(r.winner)}`);
        yield* k.all([k.wait(0.2), k.wait(0.3)]);
        log.push('c');
      },
    } as Iterable<never> as never);
    for (let i = 0; i < 120 && !root.done; i += 1) {
      time += 1 / 60;
      sched.step();
    }
    expect(log).toEqual(['a', 'b', 'won fast', 'c']);
  });

  it('a slowed clock slows the wait', () => {
    let time = 0;
    const sched = createScheduler({ clock: () => time, dev: true });
    const root = sched.start(sched.track('w', function* (): Script {
      yield* sched.kit.wait(1);
    }));
    let ticks = 0;
    while (!root.done) {
      time += (1 / 60) * 0.25;
      sched.step();
      ticks += 1;
    }
    expect(ticks).toBeGreaterThanOrEqual(239);
    expect(ticks).toBeLessThanOrEqual(241);
  });

  it('cancelling runs finally blocks', () => {
    const sched = createScheduler({ clock: () => 0, dev: true });
    let cleaned = false;
    sched.start(sched.track('t', function* (): Script {
      try {
        yield* sched.kit.until(() => false);
      } finally {
        cleaned = true;
      }
    }));
    sched.step();
    sched.cancelAll();
    expect(cleaned).toBe(true);
  });

  it('a bare yield is caught with the fix in the message', () => {
    const sched = createScheduler({ clock: () => 0, dev: true });
    expect(() => sched.start(sched.track('bad', function* (): Script {
      yield 3 as never;
    }))).toThrow(ScriptMisuse);
  });
});
