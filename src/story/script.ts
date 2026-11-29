/**
 * Coroutine scripts, stepped synchronously inside the fixed tick.
 *
 * A script is a generator. It never awaits promises: it delegates to Steps with `yield*`, and the
 * scheduler resumes it at a defined point of a defined tick. So a restart, a 144 Hz monitor and the
 * headless test all see the same order of events, and cancelling is `generator.return()`, which no
 * `catch` in a script can swallow.
 */

declare const waitBrand: unique symbol;

/** What a coroutine hands the scheduler. Opaque: only this module makes one, so a bare `yield 3` fails tsc. */
export interface Wait {
  readonly [waitBrand]: true;
}

/** Something to `yield*`. Its value is what `yield*` evaluates to. */
export interface Step<T> {
  [Symbol.iterator](): Iterator<Wait, T, unknown>;
}

export type Script<T = void> = Generator<Wait, T, unknown>;
export type StepValue<S> = S extends Step<infer T> ? T : never;

export type Raced<R extends Readonly<Record<string, Step<unknown>>>> = {
  [K in keyof R]: { readonly winner: K; readonly value: StepValue<R[K]> };
}[keyof R];

/** A forked coroutine. It is cancelled when the section that forked it ends. */
export interface Task {
  readonly done: boolean;
  cancel(): void;
  join(): Step<void>;
}

/** The waiting vocabulary shared by stage scripts, screens and mechanics. */
export interface StepKit {
  /** Stage-clock seconds; the clock stops while the Esc menu is open. */
  wait(seconds: number): Step<void>;
  /** The next tick. A mechanic's loop ends each turn with `yield* ctx.tick()`. */
  tick(): Step<void>;
  /** Resolves on the first tick after this one on which `test` is true. */
  until(test: () => boolean): Step<void>;
  /** Resolves with the first defined value `probe` returns, from the next tick on. */
  when<T>(probe: () => T | undefined): Step<T>;
  /** Runs all; the first to finish wins and the others are cancelled. */
  race<R extends Readonly<Record<string, Step<unknown>>>>(steps: R): Step<Raced<R>>;
  all<const R extends readonly Step<unknown>[]>(steps: R): Step<{ -readonly [K in keyof R]: StepValue<R[K]> }>;
  /** Runs `body` alongside until it returns or its section ends. */
  fork(body: () => Script<unknown>): Task;
}

/** Thrown at the line that misused a step, with the fix in the message. */
export class ScriptMisuse extends Error {}

export interface Started<T> extends Task {
  /** What the root returned, once `done`. */
  readonly value: T | undefined;
}

/** One per attempt. The runtime owns it; nothing else may resume a task. */
export interface Scheduler {
  readonly kit: StepKit;
  start<T>(root: Step<T>): Started<T>;
  /**
   * Phase 2 of a tick. For every waiting task, test its wait against the world as the last sim step
   * left it (events included), and resume the satisfied ones to their next yield. A wait is never
   * tested in the slice that created it, so an edge event is seen exactly once and never before the
   * wait existed.
   */
  step(): void;
  /** Return every task, children first, so finally blocks run. Used when the attempt ends. */
  cancelAll(): void;
  /** A Step that waits until `poll` gives a value. Every kernel wait is one of these. */
  prim<T>(label: string, poll: () => { readonly value: T } | null): Step<T>;
  /** Wrap a generator as a Step the misuse check can see: called without `yield*`, it throws at the end of the slice. */
  track<T>(label: string, make: () => Iterator<Wait, T, unknown>): Step<T>;
}

interface Pending {
  readonly poll: () => { readonly value: unknown } | null;
}

interface Running {
  readonly gen: Iterator<Wait, unknown, unknown>;
  wait: Pending | null;
  /** The slice in which `wait` was yielded. It is first tested in a later slice. */
  born: number;
  done: boolean;
  value: unknown;
}

const NOTHING = { value: undefined };

export function createScheduler(o: { readonly clock: () => number; readonly dev: boolean }): Scheduler {
  const waits = new WeakSet<object>();
  const fresh = new Map<object, string>();
  let tasks: Running[] = [];
  let slice = 0;

  function resume(task: Running, input: unknown): void {
    let r: IteratorResult<Wait, unknown>;
    try {
      r = task.gen.next(input);
    } catch (e) {
      task.done = true;
      task.wait = null;
      throw e;
    }
    if (r.done) {
      task.done = true;
      task.value = r.value;
      task.wait = null;
      return;
    }
    if (typeof r.value !== 'object' || r.value === null || !waits.has(r.value)) {
      task.done = true;
      throw new ScriptMisuse('a script yielded a value that is not a wait: use yield*, not yield (write "yield* s.wait(1)")');
    }
    task.wait = r.value as unknown as Pending;
    task.born = slice;
  }

  function pump(task: Running): void {
    if (task.done || !task.wait || task.born >= slice) return;
    const got = task.wait.poll();
    if (got) resume(task, got.value);
  }

  function launch(step: Step<unknown>): Running {
    const task: Running = { gen: step[Symbol.iterator](), wait: null, born: slice, done: false, value: undefined };
    resume(task, undefined);
    return task;
  }

  function cancel(task: Running): void {
    if (task.done) return;
    task.done = true;
    task.wait = null;
    const r = task.gen.return?.(undefined);
    if (r && !r.done) throw new ScriptMisuse('a script yielded inside finally while it was being cancelled: cleanup in finally must not wait');
  }

  function track<T>(label: string, make: () => Iterator<Wait, T, unknown>): Step<T> {
    const step: Step<T> = {
      [Symbol.iterator]() {
        fresh.delete(step);
        return make();
      },
    };
    if (o.dev) fresh.set(step, `${label} was called without yield*: write "yield* ${label}"${new Error().stack?.split('\n').slice(3, 6).join('\n') ?? ''}`);
    return step;
  }

  function prim<T>(label: string, poll: () => { readonly value: T } | null): Step<T> {
    return track(label, function* () {
      const pending: Pending = { poll };
      waits.add(pending);
      return (yield pending as unknown as Wait) as T;
    });
  }

  function checkFresh(): void {
    for (const [, message] of fresh) {
      fresh.clear();
      throw new ScriptMisuse(message);
    }
  }

  function handle(task: Running): Started<unknown> {
    return {
      get done() {
        return task.done;
      },
      get value() {
        return task.value;
      },
      cancel: () => cancel(task),
      join: () => prim('task.join()', () => (task.done ? NOTHING : null)),
    };
  }

  const kit: StepKit = {
    wait(seconds) {
      const until = o.clock() + seconds - 1e-9;
      return prim('wait(seconds)', () => (o.clock() >= until ? NOTHING : null));
    },
    tick: () => prim('tick()', () => NOTHING),
    until: (test) => prim('until(test)', () => (test() ? NOTHING : null)),
    when: (probe) =>
      prim('when(probe)', () => {
        const v = probe();
        return v === undefined ? null : { value: v };
      }),
    race(steps) {
      return track('race({...})', function* () {
        const kids: (readonly [string, Running])[] = [];
        try {
          for (const [name, step] of Object.entries(steps)) kids.push([name, launch(step)]);
          for (;;) {
            const won = kids.find(([, t]) => t.done);
            if (won) return { winner: won[0], value: won[1].value } as never;
            yield* prim('race', () => {
              for (const [, t] of kids) pump(t);
              return kids.some(([, t]) => t.done) ? NOTHING : null;
            });
          }
        } finally {
          for (let i = kids.length - 1; i >= 0; i -= 1) cancel((kids[i] as (typeof kids)[number])[1]);
        }
      });
    },
    all(steps) {
      return track('all([...])', function* () {
        const kids: Running[] = [];
        try {
          for (const step of steps) kids.push(launch(step));
          while (!kids.every((t) => t.done)) {
            yield* prim('all', () => {
              for (const t of kids) pump(t);
              return kids.every((t) => t.done) ? NOTHING : null;
            });
          }
          return kids.map((t) => t.value) as never;
        } finally {
          for (let i = kids.length - 1; i >= 0; i -= 1) cancel(kids[i] as Running);
        }
      });
    },
    fork(body) {
      const task = launch(track('fork(body)', body));
      tasks.push(task);
      return handle(task);
    },
  };

  return {
    kit,
    prim,
    track,
    start<T>(root: Step<T>) {
      const task = launch(root);
      tasks.push(task);
      return handle(task) as Started<T>;
    },
    step() {
      slice += 1;
      for (let i = 0; i < tasks.length; i += 1) pump(tasks[i] as Running);
      tasks = tasks.filter((t) => !t.done);
      if (o.dev) checkFresh();
    },
    cancelAll() {
      const all = tasks;
      tasks = [];
      fresh.clear();
      for (let i = all.length - 1; i >= 0; i -= 1) cancel(all[i] as Running);
    },
  };
}
