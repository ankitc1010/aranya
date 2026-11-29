import { createScheduler, type Script, type Step } from '../../src/story/script';
import type { Actor, Chapter, Foe, Group, Hero, HeroId, PlayCtx, Place, Vec2, Vec3 } from '../../src/story/api';

/**
 * A headless stand-in for S2's runtime, enough to drive a chapter's beats in Node: the real scheduler, actors that
 * arrive where they are sent, demons that fall after a second, and a player who runs to whatever the beat asks him to
 * reach, else south down the lane. It records every word the beats put on screen, in order.
 */
export interface Said {
  readonly beat: string;
  readonly kind: 'say' | 'bark' | 'caption' | 'task' | 'card' | 'film';
  readonly who: string;
  readonly text: string;
}

const RUN = 6;
const DT = 1 / 60;

export function runChapter(chapter: Chapter, lead: HeroId, o: { readonly from?: number; readonly maxTicks?: number } = {}) {
  const spec = chapter.spec;
  const marks = spec.marks as Readonly<Record<string, Vec2 | Vec3>>;
  let time = 0;
  const sched = createScheduler({ clock: () => time, dev: true });
  const k = sched.kit;
  const said: Said[] = [];
  let beat = '';
  let goal: Vec3 | null = null;
  let reaching = false;

  const point = (p: Place): Vec3 => {
    if (typeof p === 'string') {
      const m = marks[p];
      if (!m) throw new Error(`no mark ${p}`);
      return m.length === 2 ? [m[0], 0, m[1]] : [m[0], m[1], m[2]];
    }
    if (Array.isArray(p)) return p.length === 2 ? [p[0]!, 0, p[1]!] : [p[0]!, p[1]!, p[2]!];
    return (p as Actor).pos();
  };
  const flatDist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[2] - b[2]);

  const actor = (name: string, at: Vec3): Actor & { at: Vec3 } => {
    const self = {
      name, at,
      pos: () => self.at,
      yaw: () => 0,
      head: (): Vec3 => [self.at[0], self.at[1] + 1.6, self.at[2]],
      near: (p: Place, within = 1) => flatDist(self.at, point(p)) <= within,
      place(p: Place) { self.at = point(p); },
      walkTo: (p: Place) => sched.track(`${name}.walkTo`, function* () { yield* k.wait(0.3); self.at = point(p); }),
      runTo: (p: Place) => sched.track(`${name}.runTo`, function* () { yield* k.wait(0.2); self.at = point(p); }),
      path: (ps: readonly Place[]) => sched.track(`${name}.path`, function* () { for (const p of ps) { yield* k.wait(0.2); self.at = point(p); } }),
      face() {},
      lookAt() {},
      act: () => sched.track(`${name}.act`, function* () { yield* k.tick(); }),
      show() {},
      fly: (ps: readonly Place[], seconds: number) => sched.track(`${name}.fly`, function* () { yield* k.wait(Math.min(seconds, 1.5)); self.at = point(ps[ps.length - 1]!); }),
    };
    return self;
  };

  const ids: readonly HeroId[] = lead === 'rama' ? ['rama', 'laxman'] : ['laxman', 'rama'];
  const heroes = ids.map((id) => Object.assign(actor(id, [0, 0, 0]), { id, health: () => 1 })) as (Hero & { at: Vec3 })[];
  const [hero, brother] = [heroes[0]!, heroes[1]!];
  const cast = Object.fromEntries(Object.entries(spec.cast ?? {}).map(([n, c]) => [n, actor(n, point(c.at))]));

  const foe = (at: Vec3): Foe => {
    const born = time;
    return {
      name: 'foe', pos: () => at, near: () => false, alive: () => time - born < 1, health: () => (time - born < 1 ? 1 : 0),
      defeated: () => sched.track('foe.defeated', function* () { yield* k.until(() => time - born >= 1); }),
    };
  };
  const group = (list: readonly Foe[]): Group => ({
    members: list, alive: () => list.filter((f) => f.alive()).length,
    defeated: () => sched.track('group.defeated', function* () { yield* k.until(() => list.every((f) => !f.alive())); }),
  });
  const tell = (kind: Said['kind'], who: string, text: string) => said.push({ beat, kind, who, text });
  const read = (text: string) => k.wait(Math.min(0.5, 1 + text.split(' ').length * 0.25));
  const noop = () => undefined;

  const s = {
    ...k,
    lead,
    hero,
    brother: spec.brothers ? brother : null,
    swap: noop,
    cast,
    at: (m: string) => point(m),
    say: (who: string, text: string) => { tell('say', who, text); return read(text); },
    bark: (who: string, text: string) => tell('bark', who, text),
    caption: (text: string) => { tell('caption', '', text); return read(text); },
    film: (film: string, f?: { readonly captions?: Readonly<Record<string, string | readonly string[]>> }) => {
      for (const c of Object.values(f?.captions ?? {})) for (const t of typeof c === 'string' ? [c] : c) tell('film', film, t);
      return k.wait(1);
    },
    menu: () => { throw new Error('a chapter has no menu'); },
    card: (c: { readonly title: string; readonly lines: readonly string[] }) => { tell('card', '', c.title); for (const l of c.lines) tell('card', '', l); return k.wait(1); },
    music: noop,
    sound: noop,
    scene: <T>(body: () => Script<T>): Step<T> => sched.track('scene', body),
    camera: { cut: noop, dolly: noop, pan: noop, orbit: noop, closeUp: noop, twoShot: noop, overShoulder: noop, wide: noop, track: noop, shake: noop, settled: () => k.tick() },
    light: noop,
    spawn: (_c: unknown, at: Place) => foe(point(at)),
    foes: (list: readonly { readonly at: Place }[]) => group(list.map((f) => foe(point(f.at)))),
    waves: (list: readonly { readonly spawns: readonly unknown[] }[]) => sched.track('waves', function* () { for (const w of list) { void w; yield* k.wait(1.2); } }),
    objective: (ob: string | { readonly text: string; readonly at?: Place } | null) => {
      if (ob === null) { goal = null; return; }
      tell('task', '', typeof ob === 'string' ? ob : ob.text);
      goal = typeof ob !== 'string' && ob.at !== undefined ? point(ob.at) : null;
    },
    reach: (at: Place, text: string, r?: { readonly within?: number }) => {
      tell('task', '', text);
      const target = point(at);
      return sched.track('reach', function* () {
        goal = target;
        reaching = true;
        yield* k.until(() => flatDist(hero.at, target) <= (r?.within ?? 3));
        reaching = false;
        goal = null;
      });
    },
    next: () => k.wait(1),
    fx: noop,
    shake: noop,
    time: () => time,
    fail: (why: string) => { throw new Error(`fail: ${why}`); },
    tutorial: { teach: () => k.wait(0.5), grant: noop },
    guide: { lead: (_w: unknown, _p: unknown, g: { readonly stop: Place }) => sched.track('guide', function* () { hero.place(g.stop); yield* k.tick(); }) },
  } as unknown as PlayCtx<string, never>;

  const beats = spec.beats.slice(o.from ?? 0);
  const enter = (b: (typeof beats)[number]) => {
    hero.place(b.start.hero);
    brother.place(b.start.brother ?? b.start.hero);
    for (const [n, c] of Object.entries(b.start.cast ?? {})) if (c) cast[n]!.place(typeof c === 'string' ? c : c.at);
  };
  const done: string[] = [];
  const root = sched.start(sched.track('chapter', function* () {
    let first = true;
    for (const b of beats) {
      beat = b.name;
      if (first) enter(b);
      first = false;
      yield* sched.track(b.name, () => b.run(s, { tutorial: s.tutorial, guide: s.guide }));
      done.push(b.name);
    }
  }));
  const max = o.maxTicks ?? 60 * 60 * 10;
  let ticks = 0;
  for (; ticks < max && !root.done; ticks += 1) {
    time += DT;
    // The player: toward what the beat asks him to reach, else south.
    const to: Vec3 = goal ?? [hero.at[0], hero.at[1], hero.at[2] + 100];
    const d = flatDist(hero.at, to);
    // An objective's place is passed through, as a player cuts through the thorns and runs on.
    if (goal !== null && d < 0.5 && !reaching) goal = null;
    if (d > 0.05) {
      const step = Math.min(d, RUN * DT);
      hero.at = [hero.at[0] + ((to[0] - hero.at[0]) / d) * step, hero.at[1], hero.at[2] + ((to[2] - hero.at[2]) / d) * step];
    }
    sched.step();
  }
  return { said, done, ticks, finished: root.done };
}
