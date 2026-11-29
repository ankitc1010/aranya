import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Vec2, Vec3 } from '../../src/sim/math';
import { parseCharacter, type Character } from '../../src/sim/character';
import { createGame } from '../../src/sim/game';
import { createLatch, type Latch } from '../../src/sim/input';
import type { WorldFrame } from '../../src/sim/combat/world';
import type { Button } from '../../src/sim/input';
import { FOE_CLIPS } from '../../src/sim/combat/foe';
import { startChapter, type Session, type Stagehand } from '../../src/story/chapter';
import { clipTable } from '../../src/story/actors';
import { play, type Chapter, type HeroId, type PlayCtx } from '../../src/story/api';
import ram from '../../src/heroes/ram';
import laxman from '../../src/heroes/laxman';
import { MARKS, TRAIL } from '../../src/world/panchavati/layout';
import { HUNT_LOGS } from '../../src/world/panchavati/world';
import { createThumb, groundOf, heroOf } from '../f1/driver';

/**
 * Plays a chapter headless in Node, the way a player would but never tired: every scene skipped, every line tapped
 * past, every lesson's control pressed, the hero run to wherever the beat asks him along the trail, and every demon in
 * reach fought. The hero's health is raised so the run proves the beats, not the bot's skill. What the beat asks for is
 * read by wrapping the chapter's own `reach`, `guide.lead` and `objective`, so nothing in the chapter changes for the test.
 */
const PUBLIC = resolve(import.meta.dirname, '..', '..', 'public');
const HEROES = { rama: ram, laxman } as const;

async function character(file: string, clips: Parameters<typeof parseCharacter>[2]): Promise<Character> {
  const b = readFileSync(resolve(PUBLIC, 'chars', `${file}.glb`));
  const r = await parseCharacter(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), JSON.parse(readFileSync(resolve(PUBLIC, 'chars', `${file}.json`), 'utf8')), clips);
  if (!r.ok) throw new Error(`${file}: ${JSON.stringify(r.errors)}`);
  return r.value as unknown as Character;
}

export interface Played {
  readonly state: Session['state'];
  readonly beats: readonly string[];
  readonly falls: readonly string[];
  readonly log: readonly string[];
  readonly seconds: number;
  /** Where it stopped: the hero, the goal and the lesson it was on. */
  readonly last: string;
}

type Goal = Vec3 | (() => Vec3);

/** `watch` plays every scene through (lines tapped past) instead of skipping it, so the scenes' own code runs. */
export async function playChapter(chapter: Chapter, lead: HeroId, o: { readonly fromBeat?: number; readonly seconds: number; readonly watch?: boolean }): Promise<Played> {
  const others = new Map<string, Character>();
  for (const f of ['rama', 'laxman']) others.set(f, await character(f, HEROES[f as HeroId].clips));
  for (const f of ['rk_sword', 'rk_spear', 'rk_archer', 'rk_brute', 'shade', 'maricha']) others.set(f, await character(f, FOE_CLIPS));
  const hero = others.get(HEROES[lead].file)!;

  let goal: Goal | null = null;
  let frame: WorldFrame | null = null;
  let prompt: string | null = null;
  let inScene = false;
  const log: string[] = [], beats: string[] = [], falls: string[] = [];
  const wrapped = wrap(chapter, (g) => {
    goal = g;
  });

  const hand: Stagehand = {
    ui: {
      letterbox: (on) => {
        inScene = on;
      },
      skip: { show: () => undefined, taken: () => inScene && o.watch !== true },
      line: () => undefined,
      tapped: () => true,
      caption: () => undefined,
      bark: () => undefined,
      objective: () => undefined,
      prompt: (_text, control) => {
        prompt = control;
      },
      film: { play: () => undefined, done: () => true, stop: () => undefined },
      menu: { open: () => undefined, picked: () => 0, close: () => undefined },
      card: { open: () => undefined, done: () => true },
      fade: () => undefined,
      loading: () => undefined,
      fallen: () => undefined,
      splash: async () => undefined,
    } as Stagehand['ui'],
    audio: { music: () => undefined, sound: () => undefined, duck: () => undefined },
    buildGame: (stage) => createGame(stage as never, hero as never, [], others, undefined, { heroHealth: 1e6 }),
    buildView: async () => undefined,
    draw: (frames) => {
      frame = frames.cur;
    },
    head: () => null,
    clips: (base) => clipTable(JSON.parse(readFileSync(resolve(PUBLIC, `${base}.json`), 'utf8'))),
    heroFile: (id) => HEROES[id].file,
    heroDefs: HEROES as unknown as Stagehand['heroDefs'],
    save: (beat) => {
      beats.push(beat);
    },
    log: (kind, detail) => {
      log.push(`${kind}: ${detail}`);
      if (kind === 'fell') falls.push(detail);
      if (kind === 'error') throw new Error(detail);
    },
  };

  const session = startChapter(wrapped, lead, o.fromBeat ?? 0, hand);
  const latch = createLatch();
  const bot = createBot(latch, lead);
  let tick = 0;
  for (; tick < o.seconds * 60 && session.state !== 'done'; tick += 1) {
    if (session.state === 'loading') {
      await new Promise((r) => setTimeout(r, 0));
      continue;
    }
    // Set from the chapter's closures, which the compiler does not follow.
    const want = goal as Goal | null, seen = frame as WorldFrame | null;
    const g = want === null ? null : typeof want === 'function' ? want() : want;
    if (seen !== null && session.state === 'running' && !session.inScene) bot(seen, g, prompt);
    session.tick(latch.frame(tick));
    session.draw(1);
  }
  session.stop();
  const seen = frame as WorldFrame | null, want = goal as Goal | null;
  const g = want === null ? null : typeof want === 'function' ? want() : want;
  const fix = (v: readonly number[] | null | undefined) => (v ? v.map((x) => x.toFixed(1)).join(',') : 'none');
  const last = `hero ${fix(seen ? heroOf(seen).pos : null)} goal ${fix(g)} prompt ${prompt} beat ${session.beat} foes ${seen ? seen.actors.filter((a) => a.id !== seen.hero && a.health > 0).map((a) => `${a.file}@${fix(a.pos)}`).join(' ') : ''}`;
  return { state: session.state, beats, falls, log, seconds: tick / 60, last };
}

/** The chapter with its `reach`, `guide.lead` and `objective` reporting where the beat wants the hero. */
function wrap(chapter: Chapter, onGoal: (g: Goal | null) => void): Chapter {
  const spec = chapter.spec;
  const placeOf = (s: PlayCtx<string, never>, p: unknown): Goal => {
    if (typeof p === 'string') return s.at(p);
    if (Array.isArray(p)) return p.length === 3 ? (p as unknown as Vec3) : [p[0] as number, 0, p[1] as number];
    const actor = p as { pos(): Vec3 };
    return () => actor.pos();
  };
  return play({
    ...spec,
    beats: spec.beats.map((b) => ({
      ...b,
      *run(s: PlayCtx<string, never>, m: Parameters<typeof b.run>[1]) {
        const ws: PlayCtx<string, never> = {
          ...s,
          reach: (at, text, ro) => {
            onGoal(placeOf(s, at));
            return s.reach(at, text, ro);
          },
          objective: (ob) => {
            if (ob !== null && typeof ob === 'object' && ob.at !== undefined) onGoal(placeOf(s, ob.at));
            s.objective(ob);
          },
        };
        const guide = { lead: (who: never, path: never, go: { stop: unknown }) => (onGoal(placeOf(s, go.stop)), m.guide.lead(who, path, go as never)) };
        yield* b.run(ws as never, { ...m, guide: guide as never });
      },
    })) as never,
  } as never);
}

const flat = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** What a player leaps on the trail: a tap of Jump as he comes within a stride of each. */
const OBSTACLES: readonly Vec2[] = [...HUNT_LOGS.map((b) => [b.at[0], b.at[2]] as Vec2), MARKS.brook];

/** The bot's thumb and buttons. Fights the nearest living demon in reach, else runs for the goal along the trail. */
function createBot(latch: Latch, lead: HeroId): (f: WorldFrame, goal: Vec3 | null, prompt: string | null) => void {
  const thumb = createThumb(latch);
  let t = 0;
  const trail: Vec2[] = [];
  let stuck = 0;
  const tap = (b: Button) => latch.press('pad', b);
  let stickTo: Vec2 | null = null;
  return (f, goal, prompt) => {
    t += 1;
    // The stick holds its camera basis while pushed; a scene's camera gliding home turns that basis stale, so let go
    // for a tick now and then and push again against the camera as it is.
    if (t % 30 === 0) {
      thumb(f, null);
      return;
    }
    for (const b of ['fire', 'aim', 'dodge', 'jump', 'special1', 'special2', 'focus'] as const) latch.release('pad', b);
    const me = heroOf(f);
    const at = groundOf(me);
    // Under 0.8 m in the last half second, while trying to go somewhere: blocked.
    trail.push(at);
    if (trail.length > 30) trail.shift();
    stuck = trail.length === 30 && flat(trail[0]!, at) < 0.8 ? stuck + 1 : 0;
    if (prompt !== null && prompt !== 'stick' && t % 20 === 0) tap(prompt as Button);
    const foes = f.actors.filter((a) => a.faction !== me.faction && a.health > 0 && a.id !== f.hero);
    const near = foes.map((a) => ({ a, d: flat(groundOf(a), at) })).sort((x, y) => x.d - y.d)[0];
    const reach = lead === 'rama' ? 9 : 1.6;
    if (near && near.d < 30) {
      if (near.d > reach) thumb(f, groundOf(near.a), reach);
      else if (t % 30 < 4) thumb(f, groundOf(near.a), 0.1, 0.3);
      else thumb(f, null);
      if (near.d < reach + 2 && t % 12 === 0) tap('fire');
      if (stuck > 0 && t % 40 === 0) tap('jump');
      return;
    }
    if (goal === null) {
      if (prompt !== 'stick') stickTo = null;
      else stickTo ??= [at[0] + 4, at[1] + 4];
      thumb(f, stickTo);
      return;
    }
    const target: Vec2 = [goal[0], goal[2]];
    thumb(f, waypoint(at, target), 0.3);
    const before = trail[trail.length - 8] ?? at;
    const coming = OBSTACLES.some((o) => flat(at, o) < 2.8 && flat(at, o) > 1.6 && flat(before, o) > flat(at, o));
    if ((coming || stuck > 0) && t % 15 === 0) tap('jump');
  };
}

/** Distance along the trail of the point on it nearest `p`, and how far `p` is from the trail. */
function onTrail(p: Vec2): { readonly s: number; readonly off: number } {
  let best = { s: 0, off: Infinity }, run = 0;
  for (let i = 0; i + 1 < TRAIL.length; i += 1) {
    const a = TRAIL[i]!, b = TRAIL[i + 1]!;
    const len = flat(a, b);
    const u = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (len * len)));
    const off = flat(p, [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]);
    if (off < best.off) best = { s: run + u * len, off };
    run += len;
  }
  return best;
}

/** The trail's point `s` metres along it. */
function trailAt(s: number): Vec2 {
  let run = 0;
  for (let i = 0; i + 1 < TRAIL.length; i += 1) {
    const a = TRAIL[i]!, b = TRAIL[i + 1]!;
    const len = flat(a, b);
    if (s <= run + len) return [a[0] + ((b[0] - a[0]) * (s - run)) / len, a[1] + ((b[1] - a[1]) * (s - run)) / len];
    run += len;
  }
  return TRAIL[TRAIL.length - 1]!;
}

/** A carrot three metres along the trail toward `to`, while both he and `to` are near the trail; else straight at it. */
function waypoint(from: Vec2, to: Vec2): Vec2 {
  const a = onTrail(from), b = onTrail(to);
  if (a.off > 8 || b.off > 8 || Math.abs(b.s - a.s) < 4) return to;
  return trailAt(a.s + Math.sign(b.s - a.s) * 3);
}
