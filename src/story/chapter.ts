import type { InputFrame, ButtonSet } from '../sim/input';
import { NO_LOOK } from '../sim/input';
import { COMBAT_BUTTONS, type CombatButton } from '../sim/combat/controls';
import type { ActorId } from '../sim/combat/actor';
import type { EncounterDef, WaveDef } from '../sim/combat/encounter';
import { FIRST_FOE_ID } from '../sim/combat/encounter';
import type { CategoryDef } from '../sim/combat/foe';
import type { WorldFrame, ActorFrame, CombatCue } from '../sim/combat/world';
import type { Cue } from '../sim/mechanic';
import type { Game } from '../sim/game';
import { heightAt, type LightKey, type StageDef } from '../sim/stage';
import type { HeroDef } from '../sim/hero';
import type { Vec2, Vec3 } from '../sim/math';
import type {
  Actor, Beat, CameraKit, CastSpec, Chapter, Foe, GuideKit, Group, Hero, HeroId, Lesson, MoveOpts, Objective, Place, PlayCtx, Shot, TutorialKit,
} from './api';
import { createActor, finish, poseOf, startAct, startFly, startMove, stepActor, taskDone, yawTo, RUN, WALK, type ClipTable, type StoryActor } from './actors';
import { closeUp, createDirector, DEFAULT_FOV, orbit, overShoulder, panEye, track, twoShot, wide, ease, type Director, type View } from './director';
import { storyKit, NAMES, lineSeconds } from './kit';
import { ADJUSTS, adjust, blocked, clear, inside, NO_ADJUST, occludersOf, segmentHits, standClear, unblock, type Adjust, type Occluder } from './occlusion';
import { createScheduler, type Script, type Step } from './script';
import type { StoryAudio, StoryUi } from './ui';
import type { CastPose, FxBurst } from '../render/story-cast';

const DT = 1 / 60;
const BUTTONS = Object.keys(COMBAT_BUTTONS) as CombatButton[];
const BIT = (b: CombatButton) => 1 << BUTTONS.indexOf(b);
const LESSON_BUTTON: Partial<Record<Lesson, CombatButton>> = Object.fromEntries(BUTTONS.map((b) => [COMBAT_BUTTONS[b].verb, b]));

/** What the session needs from the page: the world, its renderer, and the story's furniture. Built by boot.ts. */
export interface Stagehand {
  readonly ui: StoryUi;
  readonly audio: StoryAudio;
  /** Builds the chapter's world with the story's heroes, spawn and encounter. */
  buildGame(stage: StageDef): Promise<Game>;
  /** (Re)builds the renderer and the cast view for this world and light; resolves when it can draw. */
  buildView(stage: StageDef, game: Game, light: LightKey, cast: readonly { readonly name: string; readonly base: string }[]): Promise<void>;
  draw(frames: { readonly prev: WorldFrame; readonly cur: WorldFrame }, alpha: number, cues: readonly (Cue | CombatCue)[], poses: readonly CastPose[], fx: readonly FxBurst[], marker: Vec3 | null, shadowAt: Vec3 | null): void;
  /** The head of a drawn story actor, for close-ups; null when it is not drawn. */
  head(name: string): Vec3 | null;
  clips(base: string): ClipTable;
  heroFile(id: HeroId): string;
  readonly heroDefs: Readonly<Record<HeroId, HeroDef<string>>>;
  /** A checkpoint reached. */
  save(beat: string): void;
  log(kind: string, detail: string): void;
}

export type SessionState = 'loading' | 'running' | 'fallen' | 'done';

export interface Session {
  readonly state: SessionState;
  readonly beat: string;
  readonly inScene: boolean;
  /** Every story actor's place and head, and the camera, for the headless run. */
  debug(): unknown;
  /** The headless run's levers: fall as if the brothers were beaten, or change the light. */
  poke(cmd: 'fall' | LightKey): void;
  tick(input: InputFrame): void;
  draw(alpha: number): void;
  /** Ends the session: cancels every script. */
  stop(): void;
}

const other = (h: HeroId): HeroId => (h === 'rama' ? 'laxman' : 'rama');

function neutral(tick: number): InputFrame {
  return { tick, stick: [0, 0], sprint: 'off', look: NO_LOOK, held: 0 as ButtonSet, pressed: 0 as ButtonSet, released: 0 as ButtonSet };
}

/**
 * One chapter, played from a beat. The world is the chapter's `defineStage` with the story's heroes, a spawn at the
 * beat's start and an encounter whose waves the beats append: a demon a beat spawns runs on F1's encounter, squad and
 * corpse systems like any other. A fall rebuilds the world at the beat's start; the renderer is kept unless the light
 * changes.
 */
export function startChapter(chapter: Chapter, lead: HeroId, fromBeat: number, hand: Stagehand): Session {
  const spec = chapter.spec;
  const both = spec.brothers === true;
  const heroIds: HeroId[] = both ? [lead, other(lead)] : [lead];
  const beats = spec.beats as readonly Beat<string, CastSpec>[];
  let state: SessionState = 'loading';
  let beatIndex = Math.max(0, Math.min(beats.length - 1, fromBeat));
  let game: Game | null = null;
  let light: LightKey = spec.light ?? spec.world.light;
  let clock = 0;
  let inScene = false;
  let director: Director | null = null;
  let lastView: View | null = null;
  let swapOn = both;
  const locked = new Set<Lesson>(spec.locked ?? []);
  let drive: { at: Vec3; within: number; run: boolean; done: boolean } | null = null;
  const fx: FxBurst[] = [];
  let encounter: { waves: WaveDef[]; checkpoints: [] } = { waves: [], checkpoints: [] };
  let nextFoe = FIRST_FOE_ID;
  const dead = new Set<number>();
  let fellAt = 0;
  let stopped = false;
  const lessons = new Map<Lesson, number>();
  let objectiveText: string | null = null;

  const sched = createScheduler({ clock: () => clock, dev: import.meta.env?.DEV ?? false });
  const kit = storyKit({ sched, ui: hand.ui, audio: hand.audio, clock: () => clock, said: (who, text) => hand.log('said', `${who}: ${text}`) });

  // ---------------------------------------------------------------- the cast and the puppets

  const marks = spec.marks as Readonly<Record<string, Vec2 | Vec3>>;
  const castSpec = (spec.cast ?? {}) as CastSpec;
  const ground = (x: number, z: number) => (game ? heightAt(game.world.ground, x, z) : 0);
  const actors = new Map<string, StoryActor>();
  const castNames = [
    ...Object.entries(castSpec).map(([name, c]) => ({ name, base: baseOf(c.model) })),
    ...heroIds.map((id) => ({ name: `hero:${id}`, base: `chars/${hand.heroFile(id)}` })),
  ];

  function baseOf(model: string): string {
    return model === 'sita' || model === 'deer' || model === 'jatayu' || model === 'pushpaka' ? `assets/cast/${model}` : `chars/${model}`;
  }

  const markAt = (m: string): Vec3 => {
    const p = marks[m];
    if (p === undefined) throw new Error(`${spec.title}: no mark "${m}"`);
    return p.length === 3 ? [p[0], ground(p[0], p[2]) + p[1], p[2]] : [p[0], ground(p[0], p[1]), p[1]];
  };

  const heroFrame = (id: HeroId): ActorFrame | undefined => {
    const file = hand.heroFile(id);
    return game?.frames.cur.actors.find((a) => a.file === file && a.faction === 'ayodhya');
  };

  type AnyActor = Actor<string, string>;
  const handleOf = new WeakMap<object, { pos(): Vec3; head(): Vec3; yaw(): number }>();

  function where(p: Place): Vec3 {
    if (typeof p === 'string') return markAt(p);
    if (Array.isArray(p)) {
      if (p.length === 2) return [p[0]!, ground(p[0]!, p[1]!), p[1]!];
      return [p[0]!, ground(p[0]!, p[2]!) + p[1]!, p[2]!];
    }
    const h = handleOf.get(p as object);
    if (h) return h.pos();
    throw new Error('a place must be a mark, a point or an actor');
  }
  const headOf = (p: Place): Vec3 => {
    const h = typeof p === 'object' && !Array.isArray(p) ? handleOf.get(p as object) : undefined;
    if (h) return h.head();
    const w = where(p);
    return [w[0], w[1] + 1.5, w[2]];
  };

  function actorHandle(a: StoryActor, height: number): AnyActor {
    const h: AnyActor = {
      name: a.name,
      pos: () => a.pos,
      yaw: () => a.yaw,
      head: () => hand.head(a.name) ?? [a.pos[0], a.pos[1] + height * 0.93, a.pos[2]],
      near: (at, within = 1.5) => {
        const p = where(at);
        return Math.hypot(p[0] - a.pos[0], p[2] - a.pos[2]) <= within;
      },
      place(at, face) {
        const p = Array.isArray(at) && at.length === 3 ? where(at) : standable(where(at));
        a.pos = p;
        a.task = null;
        a.airborne = false;
        if (face !== undefined) a.yaw = a.goalYaw = yawTo(p, where(face));
      },
      walkTo: (at, o) => moveStep(a, [at], o, false),
      runTo: (at, o) => moveStep(a, [at], o, true),
      path: (points, o) => moveStep(a, points, o, o?.run ?? false),
      face(at) {
        a.goalYaw = yawTo(a.pos, where(at));
      },
      lookAt(at) {
        lookTargets.set(a, at);
      },
      act(clip, o) {
        startAct(a, clip, { hold: o?.hold ?? false, loop: o?.loop ?? false, speed: o?.speed ?? 1, blend: o?.blend ?? 0.2 });
        const task = a.task;
        return started(() => a.task !== task || taskDone(a));
      },
      show(visible) {
        a.visible = visible;
      },
      fly(points, seconds, o) {
        startFly(a, points.map((p) => (Array.isArray(p) && p.length === 3 ? [p[0]!, ground(p[0]!, p[2]!) + p[1]!, p[2]!] : where(p))), seconds, o?.clip ?? null, o?.bank ?? true);
        const task = a.task;
        return started(() => a.task !== task || taskDone(a));
      },
    };
    handleOf.set(h, { pos: h.pos, head: h.head, yaw: h.yaw });
    return h;
  }
  const lookTargets = new Map<StoryActor, Place | null>();

  /** A place a figure is sent to, moved out of any trunk, hut or boulder it falls in. */
  const standable = (p: Vec3): Vec3 => {
    const [x, z] = standClear(occ, p[0], p[2]);
    return x === p[0] && z === p[2] ? p : [x, ground(x, z), z];
  };

  function moveStep(a: StoryActor, points: readonly Place[], o: MoveOpts<string> | undefined, run: boolean): Step<void> {
    const go = run || o?.run === true;
    startMove(a, points.map((p) => standable(where(p))), { speed: o?.speed ?? (go ? RUN : WALK), within: o?.within ?? 0.4, run: go, face: o?.face !== undefined ? where(o.face) : null });
    const task = a.task;
    return started(() => a.task !== task || taskDone(a));
  }

  /**
   * An actor's walk, act or flight starts when it is called; the step it returns waits for it to end. So a walk
   * written without `yield*` runs alongside the lines, as a director would mean it, instead of being a misuse.
   */
  function started(done: () => boolean): Step<void> {
    return { [Symbol.iterator]: () => kit.until(done)[Symbol.iterator]() };
  }

  const cast: Record<string, AnyActor> = {};
  for (const [name, c] of Object.entries(castSpec)) {
    const a = createActor({ name, base: baseOf(c.model), clips: hand.clips(baseOf(c.model)), at: [0, 0, 0], yaw: 0, scale: c.scale ?? 1, visible: !(c.hidden ?? false) });
    actors.set(name, a);
    cast[name] = actorHandle(a, c.model === 'deer' ? 1.3 : c.model === 'pushpaka' ? 3 : 1.7);
  }
  const puppets = new Map<HeroId, StoryActor>();
  for (const id of heroIds) {
    const a = createActor({ name: `hero:${id}`, base: `chars/${hand.heroFile(id)}`, clips: hand.clips(`chars/${hand.heroFile(id)}`), at: [0, 0, 0], yaw: 0, visible: false });
    actors.set(a.name, a);
    puppets.set(id, a);
  }

  function heroHandle(id: HeroId): Hero<string> {
    const puppet = puppets.get(id)!;
    const ph = actorHandle(puppet, 1.75);
    const worldPos = (): Vec3 => heroFrame(id)?.pos ?? puppet.pos;
    const h: Hero<string> = {
      ...ph,
      name: NAMES[id],
      id,
      pos: () => (inScene ? puppet.pos : worldPos()),
      yaw: () => (inScene ? puppet.yaw : heroFrame(id)?.yaw ?? puppet.yaw),
      head: () => (inScene ? ph.head() : ((p) => [p[0], p[1] + 1.62, p[2]] as Vec3)(worldPos())),
      near: (at, within = 1.5) => {
        const p = where(at), q = h.pos();
        return Math.hypot(p[0] - q[0], p[2] - q[2]) <= within;
      },
      health: () => {
        const f = heroFrame(id);
        const hud = game?.frames.cur.hud;
        if (!f || !hud) return 1;
        return hud.maxHealth > 0 ? f.health / hud.maxHealth : 1;
      },
      place(at, face) {
        const p = where(at);
        const yaw = face !== undefined ? yawTo(p, where(face)) : h.yaw();
        ph.place(at, face);
        if (!inScene) placeWorld([{ id, at: [p[0], p[2]], yaw }]);
      },
      walkTo: (at, o) => (inScene ? ph.walkTo(at, o) : driveStep(at, o, false)),
      runTo: (at, o) => (inScene ? ph.runTo(at, o) : driveStep(at, o, true)),
      face: (at) => (inScene ? ph.face(at) : undefined),
    };
    handleOf.set(h, { pos: h.pos, head: h.head, yaw: h.yaw });
    return h;
  }

  /** Outside a scene a hero walks by the story pushing his stick, so his own locomotion carries him. */
  function driveStep(at: Place, o: MoveOpts<string> | undefined, run: boolean): Step<void> {
    return sched.track('hero.walkTo(...)', function* () {
      const d = { at: where(at), within: o?.within ?? 0.8, run: run || o?.run === true, done: false };
      drive = d;
      try {
        yield* kit.until(() => d.done);
      } finally {
        if (drive === d) drive = null;
      }
    });
  }

  const idOf = (h: HeroId): ActorId => (heroIds.indexOf(h) + 1) as ActorId;
  function placeWorld(at: { id: HeroId; at: Vec2; yaw: number }[]): void {
    game?.place(at.map((p) => ({ id: idOf(p.id), at: p.at, yaw: p.yaw })));
  }

  const hero = heroHandle(lead);
  const brother = both ? heroHandle(other(lead)) : null;

  // ---------------------------------------------------------------- foes

  function foeHandle(id: number, name: string): Foe<string> {
    const frame = () => game?.frames.cur.actors.find((a) => a.id === id);
    let seen = false;
    let full = 0;
    const f: Foe<string> = {
      name,
      pos: () => frame()?.pos ?? [0, 0, 0],
      near: (at, within = 1.5) => {
        const p = where(at), q = f.pos();
        return Math.hypot(p[0] - q[0], p[2] - q[2]) <= within;
      },
      alive: () => {
        if (dead.has(id)) return false;
        if (frame()) seen = true;
        else if (seen) return false;
        return true;
      },
      health: () => {
        const a = frame();
        if (!a) return dead.has(id) ? 0 : 1;
        full = Math.max(full, a.health);
        return full > 0 ? Math.max(0, a.health) / full : 0;
      },
      defeated: () => sched.track(`${name}.defeated()`, function* () {
        yield* kit.until(() => !f.alive());
      }),
    };
    return f;
  }

  function pushWave(list: readonly { readonly category: CategoryDef<string>; readonly at: Place; readonly face?: Place; readonly role?: import('../sim/combat/squad').Role }[]): Foe<string>[] {
    const spawns = list.map((s) => {
      const p = where(s.at);
      const face = s.face !== undefined ? where(s.face) : null;
      return { category: s.category, at: [p[0], p[2]] as Vec2, ...(face ? { yaw: yawTo(p, face) } : {}), ...(s.role ? { role: s.role } : {}) };
    });
    encounter.waves.push({ name: `story:${encounter.waves.length}`, trigger: { kind: 'start' }, spawns });
    return list.map((s) => {
      const id = nextFoe;
      nextFoe += 1;
      return foeHandle(id, s.category.id);
    });
  }

  const group = (members: readonly Foe<string>[]): Group<string> => ({
    members,
    alive: () => members.filter((m) => m.alive()).length,
    defeated: () => sched.track('group.defeated()', function* () {
      yield* kit.until(() => members.every((m) => !m.alive()));
    }),
  });

  // ---------------------------------------------------------------- camera

  const heading = (): Vec3 => {
    const v = lastView ?? lensView();
    return [v.at[0] - v.eye[0], 0, v.at[2] - v.eye[2]];
  };
  function lensView(): View {
    const c = game?.frames.cur.camera;
    if (!c) return { eye: [0, 2, -5], at: [0, 1, 0], fov: DEFAULT_FOV };
    return { eye: c.eye, at: c.target, fov: (c.fovY * 180) / Math.PI };
  }
  /**
   * Every shot, the beat's own and the director's, is taken through here: before it is taken, the eye is tested
   * against the world's trunks, crowns, huts and blocks, and a shot that would put scenery in front of its subjects
   * (or the camera inside a prop) is swung round, raised or brought in until they are in plain sight. A moving shot is
   * tested again twice a second.
   */
  let occ: Occluder[] = [];
  let current: { framer: (t: number) => View; subjects: () => readonly Vec3[]; adj: Adjust; t: number; checked: number } | null = null;
  function solve(v: View, subjects: readonly Vec3[]): Adjust {
    return unblock(occ, v, subjects, ground);
  }
  function take(framer: (t: number) => View, seconds: number, e: import('./api').Ease | undefined, subjects?: () => readonly Vec3[]): void {
    if (!director) return;
    const subj = subjects ?? (() => [framer(0).at]);
    const shot = { framer, subjects: subj, adj: NO_ADJUST, t: 0, checked: 0 };
    shot.adj = solve(framer(seconds), subj());
    current = shot;
    director.order((t) => {
      shot.t = t;
      return adjust(framer(t), shot.adj);
    }, seconds, e);
  }
  /** Twice a second the shot in use is tested again, for a subject who walked behind a tree. */
  function recheck(): void {
    const c = current;
    if (!c || !director || c.t - c.checked < 0.5) return;
    c.checked = c.t;
    const v = adjust(c.framer(c.t), c.adj);
    if (!clear(occ, v.eye, c.subjects())) c.adj = solve(c.framer(c.t), c.subjects());
  }
  const order = (framer: (t: number) => View, seconds: number | undefined, e?: import('./api').Ease, subjects?: () => readonly Vec3[]) => {
    if (!director) return;
    directed = true;
    take(framer, seconds ?? 0, e, subjects);
  };
  const chestOf = (h: Vec3): Vec3 => [h[0], h[1] - 0.45, h[2]];
  const seen = (p: Place): (() => readonly Vec3[]) => () => {
    const h = headOrPoint(p);
    return typeof p === 'object' && !Array.isArray(p) ? [h, chestOf(h)] : [h];
  };
  /** True once the beat has ordered a shot since the last line began: coverage then leaves the camera alone. */
  let directed = false;
  /** A scene whose first tick ordered no shot opens on an establishing one. */
  let establishPending = false;

  /** High and back on the hero's side, taking in everyone near him, pushing in slowly as a film opens a scene. */
  function establish(): void {
    if (!director) return;
    const lead = puppets.get(heroIds[0]!)!;
    const near = [...actors.values()].filter((a) => a.visible && Math.hypot(a.pos[0] - lead.pos[0], a.pos[2] - lead.pos[2]) < 16 && !a.base.endsWith('pushpaka'));
    const c: Vec3 = near.reduce<Vec3>((m, a) => [m[0] + a.pos[0] / near.length, m[1] + a.pos[1] / near.length, m[2] + a.pos[2] / near.length], [0, 0, 0]);
    const spread = Math.max(2, ...near.map((a) => Math.hypot(a.pos[0] - c[0], a.pos[2] - c[2])));
    const heading = lead.yaw + 0.5;
    take((t) => {
      const v = wide(c, (heading * 180) / Math.PI, spread * 1.6 + 6 - 1.2 * ease('inOut', t / 7), spread * 0.45 + 2.6);
      return { ...v, fov: DEFAULT_FOV };
    }, 0, undefined, () => near.map((a) => hand.head(a.name) ?? [a.pos[0], a.pos[1] + 1.5, a.pos[2]]));
  }
  const actorOf = (a: AnyActor) => handleOf.get(a)!;
  const camera: CameraKit<string> = {
    cut: (s: Shot<string>) => order(() => ({ eye: where(s.eye), at: headOrPoint(s.at), fov: s.fov ?? DEFAULT_FOV }), 0, undefined, seen(s.at)),
    dolly: (s, seconds, o) => order(() => ({ eye: where(s.eye), at: headOrPoint(s.at), fov: s.fov ?? DEFAULT_FOV }), seconds, o?.ease, seen(s.at)),
    pan(from, to, seconds, o) {
      const dir = heading();
      const z = o?.zoom;
      const [z0, z1] = z === undefined ? [1, 1] : typeof z === 'number' ? [z, z] : [z[0], z[1]];
      const dist = o?.distance ?? 7, height = o?.height ?? 3;
      order((t) => {
        const k = ease('inOut', seconds > 0 ? t / seconds : 1);
        const a = where(from), b = where(to);
        const look: Vec3 = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k + 1.1, a[2] + (b[2] - a[2]) * k];
        return { eye: panEye(look, dir, dist, height), at: look, fov: DEFAULT_FOV / (z0 + (z1 - z0) * k) };
      }, lastView ? 0.4 : 0);
    },
    orbit(around, o) {
      order((t) => {
        const k = ease('inOut', o.seconds > 0 ? t / o.seconds : 1);
        const v = orbit(where(around), o.from + (o.to - o.from) * k, o.radius, o.height ?? 2);
        return { ...v, fov: o.fov ?? DEFAULT_FOV };
      }, 0);
    },
    closeUp(who, o) {
      order(() => ({ ...closeUp(actorOf(who).head(), actorOf(who).yaw(), o?.side ?? 35, o?.distance ?? 1.35), fov: o?.fov ?? 34 }), o?.seconds, o?.ease, () => [actorOf(who).head()]);
    },
    twoShot(a, b, o) {
      const fov = o?.fov ?? DEFAULT_FOV;
      order(() => ({ ...twoShot(actorOf(a).head(), actorOf(b).head(), o?.side ?? 1, o?.distance, o?.height ?? 0.25, fov), fov }), o?.seconds, o?.ease, () => [actorOf(a).head(), actorOf(b).head(), chestOf(actorOf(a).head()), chestOf(actorOf(b).head())]);
    },
    overShoulder(over, at, o) {
      order(() => ({ ...overShoulder(actorOf(over).head(), headOrPoint(at), o?.side ?? 1), fov: o?.fov ?? 38 }), o?.seconds, o?.ease, () => [headOrPoint(at)]);
    },
    wide(at, o) {
      order(() => ({ ...wide(where(at), o?.heading ?? 0, o?.distance ?? 16, o?.height ?? 7), fov: o?.fov ?? 45 }), o?.seconds, o?.ease);
    },
    track(who, o) {
      const off = o?.offset ?? [1.2, 1.7, 3.2];
      order(() => ({ ...track(actorOf(who).pos(), actorOf(who).yaw(), actorOf(who).head(), off), fov: o?.fov ?? DEFAULT_FOV }), o?.seconds, o?.ease, () => [actorOf(who).head(), chestOf(actorOf(who).head())]);
    },
    shake(amount, seconds) {
      shakes.push({ kind: 'shake', amp: amount, ms: seconds * 1000 });
    },
    settled: () => sched.track('camera.settled()', function* () {
      yield* kit.until(() => director?.settled() ?? true);
    }),
    coverage(on) {
      coverage = on;
    },
  };
  const shakes: { kind: 'shake'; amp: number; ms: number }[] = [];
  const cues: (Cue | CombatCue)[] = [];
  function headOrPoint(p: Place): Vec3 {
    if (typeof p === 'object' && !Array.isArray(p)) return headOf(p);
    const w = where(p);
    return Array.isArray(p) && p.length === 3 ? w : [w[0], w[1] + 1.2, w[2]];
  }

  // ---------------------------------------------------------------- scenes

  /** A cut through black: dark at once, then the picture fades up, a frame later so the browser paints the black. */
  function dip(up: number): void {
    hand.ui.fade(1, 0);
    setTimeout(() => {
      if (!stopped) hand.ui.fade(0, up);
    }, 60);
  }

  function enterScene(): void {
    inScene = true;
    establishPending = true;
    dip(0.45);
    hand.audio.duck(0.7);
    hand.ui.letterbox(true);
    hand.ui.skip.show(true);
    hand.ui.skip.taken();
    hand.ui.objective(null);
    hand.ui.prompt(null, null);
    director = createDirector(lastView ?? lensView());
    directed = false;
    coverIndex = 0;
    lastSpeaker = null;
    for (const [id, p] of puppets) {
      const f = heroFrame(id);
      if (f) {
        p.pos = f.pos;
        p.yaw = p.goalYaw = f.yaw;
      }
      p.task = null;
      p.visible = true;
      p.clip = 'idle';
      p.from = null;
    }
  }

  function exitScene(): void {
    if (!inScene) return;
    inScene = false;
    dip(0.5);
    hand.audio.duck(1);
    hand.ui.letterbox(false);
    hand.ui.skip.show(false);
    hand.ui.line(null);
    hand.ui.caption(null);
    hand.ui.objective(objectiveText);
    placeWorld([...puppets].map(([id, p]) => ({ id, at: [p.pos[0], p.pos[2]], yaw: p.yaw })));
    for (const p of puppets.values()) p.visible = false;
    lastView = null;
    director = null;
    current = null;
  }

  function scene<T>(body: () => Script<T>): Step<T> {
    return sched.track('scene(...)', function* () {
      enterScene();
      hand.log('scene', `${spec.title} / ${beats[beatIndex]!.name}`);
      try {
        const r = yield* kit.race({ body: sched.track('scene body', body), skip: kit.until(() => hand.ui.skip.taken()) });
        if (r.winner === 'skip') {
          hand.log('skip', beats[beatIndex]!.name);
          for (const a of actors.values()) finish(a, ground);
        } else {
          // A scene that played to its end fades out on its last shot before play resumes.
          hand.ui.fade(1, 0.3);
          yield* kit.wait(0.32);
        }
        return r.winner === 'body' ? (r.value as T) : (undefined as T);
      } finally {
        exitScene();
      }
    });
  }

  // ---------------------------------------------------------------- tutorials and the guide

  const tutorial: TutorialKit = {
    teach(lesson, text, o) {
      return sched.track(`tutorial.teach('${lesson}')`, function* () {
        locked.delete(lesson);
        const need = o?.times ?? 1;
        lessons.set(lesson, 0);
        hand.ui.prompt(text, lesson === 'move' ? 'stick' : lesson === 'look' ? null : LESSON_BUTTON[lesson] ?? null);
        try {
          yield* kit.until(() => (lessons.get(lesson) ?? 0) >= need);
          yield* kit.wait(0.4);
        } finally {
          lessons.delete(lesson);
          hand.ui.prompt(null, null);
        }
      });
    },
    grant(list, text) {
      for (const l of list) locked.delete(l);
      if (text) kit.bark(`${lead}.calm` as never, text);
    },
  };

  const guide: GuideKit<string> = {
    lead(who, path, o) {
      return sched.track('guide.lead(...)', function* () {
        const a = [...actors.values()].find((x) => cast[x.name] === who);
        const stops = path.map(where);
        const stop = where(o.stop);
        setObjective({ text: o.text, at: who });
        try {
          let i = 0;
          while (!hero.near(o.stop, 2.5)) {
            if (a && i < stops.length) {
              const target = stops[i]!;
              const gap = o.gap ?? 9;
              const followed = Math.hypot(hero.pos()[0] - a.pos[0], hero.pos()[2] - a.pos[2]) < gap;
              const arrived = Math.hypot(target[0] - a.pos[0], target[2] - a.pos[2]) < 0.8;
              if (arrived) {
                i += 1;
                a.task = null;
              } else if (followed && taskDone(a)) {
                startMove(a, [target], { speed: o.run ? RUN : WALK * 1.6, within: 0.5, run: o.run ?? true, face: null });
              } else if (!followed && a.task?.kind === 'move' && !a.task.done) {
                a.task.done = true;
                a.goalYaw = yawTo(a.pos, hero.pos());
              }
            }
            yield* kit.tick();
          }
          void stop;
        } finally {
          setObjective(null);
        }
      });
    },
  };

  function setObjective(o: Objective<string> | null): void {
    objectiveText = o === null ? null : typeof o === 'string' ? o : o.text;
    markerAt = o !== null && typeof o === 'object' && o.at !== undefined ? o.at : null;
    if (!inScene) hand.ui.objective(objectiveText);
  }
  /** Where the gold marker floats: over the guide, or over the place an objective names. */
  let markerAt: Place | null = null;
  const marker = (): Vec3 | null => {
    if (inScene || markerAt === null) return null;
    const p = typeof markerAt === 'object' && !Array.isArray(markerAt) ? headOf(markerAt) : where(markerAt);
    return [p[0], p[1] + (typeof markerAt === 'object' && !Array.isArray(markerAt) ? 0.7 : 2.2), p[2]];
  };

  // ---------------------------------------------------------------- acting the lines

  /** The face each mood paints, best first: a model without the first shows the next, then neutral. */
  const MOOD_FACE: Readonly<Record<string, string>> = {
    calm: 'gentle|neutral', delight: 'delight|smile', plea: 'sad', fear: 'afraid|surprise', concern: 'sad', resolve: 'determined|set',
    grief: 'grief|sad', alert: 'determined', anger: 'fierce', speak: 'weary', dying: 'pained', cry: 'neutral',
  };
  let talking: { readonly actor: StoryActor | null; readonly face: string } | null = null;
  /** The director's coverage of lines the beat gave no shot for: on unless a beat turns it off. */
  let coverage = true;
  const blinkAt = new Map<StoryActor, number>();

  /** The actor who says a speaker's lines: the brother's puppet, or the cast member on that speaker's model. */
  function speakerActor(speaker: string): StoryActor | null {
    const p = puppets.get(speaker as HeroId);
    if (p && p.visible) return p;
    for (const [name, c] of Object.entries(castSpec)) if (c.model === speaker && actors.get(name)?.visible) return actors.get(name)!;
    return null;
  }

  // ---------------------------------------------------------------- coverage

  /**
   * In a scene, a line the beat gave no shot for gets one: the director's coverage, as a film editor cuts a dialogue.
   * The speaker's close-up from the listener's side of the line between them, slowly pushing in; the reverse over the
   * listener's shoulder; and a two-shot every fourth line. A shot the beat orders itself always wins.
   */
  let coverIndex = 0;
  let lastSpeaker: StoryActor | null = null;
  const wrapAngle = (d: number) => Math.atan2(Math.sin(d), Math.cos(d));

  function listenerOf(speaker: StoryActor): StoryActor | null {
    if (lastSpeaker && lastSpeaker !== speaker && lastSpeaker.visible) return lastSpeaker;
    let best: StoryActor | null = null;
    let near = 12;
    for (const a of actors.values()) {
      if (a === speaker || !a.visible || a.base.endsWith('pushpaka')) continue;
      const d = Math.hypot(a.pos[0] - speaker.pos[0], a.pos[2] - speaker.pos[2]);
      if (d < near) [best, near] = [a, d];
    }
    return best;
  }

  function cover(speaker: StoryActor): void {
    if (!director) return;
    const listener = listenerOf(speaker);
    const head = (a: StoryActor): Vec3 => hand.head(a.name) ?? [a.pos[0], a.pos[1] + 1.6, a.pos[2]];
    const i = coverIndex++;
    // A reverse only works when the speaker faces his listener; side by side, his close-up from the front reads better.
    const faces = listener !== null && Math.abs(wrapAngle(yawTo(speaker.pos, listener.pos) - speaker.yaw)) < Math.PI / 3;
    if (listener && i % 4 === 3) {
      // The two-shot stands on the side of the line the speaker faces.
      const f = [Math.sin(speaker.yaw), Math.cos(speaker.yaw)] as const;
      const probe = twoShot(head(speaker), head(listener), 1, undefined, 0.25, DEFAULT_FOV).eye;
      const side: 1 | -1 = (probe[0] - speaker.pos[0]) * f[0] + (probe[2] - speaker.pos[2]) * f[1] >= 0 ? 1 : -1;
      take(() => ({ ...twoShot(head(speaker), head(listener), side, undefined, 0.25, DEFAULT_FOV), fov: DEFAULT_FOV }), 0, undefined, () => [head(speaker), head(listener)]);
    } else if (listener && faces && i % 2 === 1) {
      take(() => ({ ...overShoulder(head(listener), head(speaker), i % 4 === 1 ? 1 : -1), fov: 36 }), 0, undefined, () => [head(speaker)]);
    } else {
      const side = (): number => {
        if (!listener) return i % 4 === 0 ? 28 : -28;
        const off = wrapAngle(yawTo(speaker.pos, listener.pos) - speaker.yaw);
        return Math.max(-45, Math.min(45, (off * 180) / Math.PI));
      };
      const s0 = side();
      take((t) => ({ ...closeUp(head(speaker), speaker.yaw, s0, 1.7 - 0.35 * ease('inOut', t / 5)), fov: 32 }), 0, undefined, () => [head(speaker)]);
    }
    lastSpeaker = speaker;
  }

  /** Inside a long line the director cuts away to the listener taking it in, then back to the speaker. */
  function reaction(speaker: StoryActor, listener: StoryActor, seconds: number): Step<void> {
    return sched.track('reaction', function* () {
      yield* kit.wait(seconds * 0.5);
      const head = (a: StoryActor): Vec3 => hand.head(a.name) ?? [a.pos[0], a.pos[1] + 1.6, a.pos[2]];
      const side = Math.max(-40, Math.min(40, (wrapAngle(yawTo(listener.pos, speaker.pos) - listener.yaw) * 180) / Math.PI));
      take(() => ({ ...closeUp(head(listener), listener.yaw, side, 1.5), fov: 32 }), 0, undefined, () => [head(listener)]);
      yield* kit.wait(1.5);
      cover(speaker);
      yield* kit.until(() => false);
    });
  }

  const say: PlayCtx<string, CastSpec>['say'] = (who, text, o) =>
    sched.track(`say('${who}', ...)`, function* () {
      const [speaker = '', mood = 'calm'] = who.split('.');
      const actor = speakerActor(speaker);
      const covered = inScene && actor !== null && !directed && coverage;
      if (covered) cover(actor);
      directed = false;
      talking = { actor, face: MOOD_FACE[mood] ?? 'neutral' };
      // A frightened Sita shrinks back as she speaks, when she is standing free.
      if (inScene && actor && mood === 'fear' && actor.clips.has('afraid') && (actor.task === null || actor.task.done) && actor.clip === 'idle') startAct(actor, 'afraid', { hold: false, loop: false, speed: 1, blend: 0.25 });
      try {
        const listener = covered && actor ? listenerOf(actor) : null;
        if (listener && actor && lineSeconds(text) > 4.5) yield* kit.race({ line: kit.say(who, text, o), react: reaction(actor, listener, lineSeconds(text)) });
        else yield* kit.say(who, text, o);
      } finally {
        talking = null;
      }
    });

  /** Variations an idle actor plays now and then in a scene, so no one stands like a post. */
  const FIDGETS: Readonly<Record<string, readonly string[]>> = { deer: ['graze', 'look_l', 'look_r'], sita: ['lookup'] };
  const idleSince = new Map<StoryActor, number>();
  function fidget(a: StoryActor): void {
    const model = a.base.slice(a.base.lastIndexOf('/') + 1);
    const options = FIDGETS[model];
    const idle = (a.task === null || (a.task.done && !(a.task.kind === 'act' && a.task.hold))) && a.clip === 'idle';
    if (!inScene || !options || !idle) {
      idleSince.delete(a);
      return;
    }
    const since = idleSince.get(a) ?? clock;
    idleSince.set(a, since);
    if (clock - since > 5 + (a.name.length % 3)) {
      idleSince.delete(a);
      startAct(a, options[Math.floor(Math.random() * options.length)]!, { hold: false, loop: false, speed: 1, blend: 0.35 });
    }
  }

  /** Faces and eyes each tick: the speaker wears his mood, listeners in a scene turn their heads to him, and all blink. */
  function act(): void {
    const speaking = talking?.actor ?? null;
    const speakerHead = speaking ? hand.head(speaking.name) ?? [speaking.pos[0], speaking.pos[1] + 1.6, speaking.pos[2]] as Vec3 : null;
    for (const a of actors.values()) {
      if (!a.visible) continue;
      const target = lookTargets.get(a);
      if (target !== undefined) a.look = target === null ? null : headOrPoint(target);
      else if (inScene && speaking && a === speaking) {
        const l = listenerOf(speaking);
        a.look = l ? hand.head(l.name) ?? [l.pos[0], l.pos[1] + 1.6, l.pos[2]] : null;
      } else if (inScene && speakerHead && a !== speaking && Math.hypot(a.pos[0] - speakerHead[0], a.pos[2] - speakerHead[2]) < 14) a.look = speakerHead;
      else if (inScene) a.look = null;
      fidget(a);
      const next = blinkAt.get(a) ?? clock + 1 + Math.random() * 3;
      blinkAt.set(a, next);
      a.talking = a === speaking;
      const face = a === speaking ? talking!.face : 'neutral';
      a.face = clock >= next && clock < next + 0.13 ? 'blink' : face;
      if (clock >= next + 0.13) blinkAt.set(a, clock + 2.2 + Math.random() * 2.8);
    }
  }

  // ---------------------------------------------------------------- the context

  const s: PlayCtx<string, CastSpec> = {
    ...kit,
    say,
    lead,
    hero,
    brother,
    swap(on) {
      swapOn = on && both;
    },
    cast: cast as PlayCtx<string, CastSpec>['cast'],
    at: markAt,
    scene,
    camera,
    light(key) {
      if (key === light) return;
      light = key;
      const g = game;
      if (!g) return;
      hand.ui.fade(1, 0.35);
      void (async () => {
        await new Promise((r) => setTimeout(r, 380));
        await hand.buildView(stageFor(beatIndex), g, light, castNames);
        hand.ui.fade(0, 0.6);
      })();
    },
    spawn: (category, at, o) => pushWave([{ category, at, ...(o?.face !== undefined ? { face: o.face } : {}), ...(o?.role ? { role: o.role } : {}) }])[0]!,
    foes: (list) => group(pushWave(list)),
    waves(list) {
      return sched.track('waves([...])', function* () {
        let prev: Group<string> | null = null;
        let since = clock;
        const all: Foe<string>[] = [];
        for (const w of list) {
          const t = w.trigger;
          if (t.kind === 'cleared' && prev) {
            const p = prev;
            yield* kit.until(() => p.alive() <= t.left);
          } else if (t.kind === 'enter') {
            yield* kit.until(() => hero.near([t.at[0], t.at[1]], t.radius));
          } else if (t.kind === 'after') {
            const from = since;
            yield* kit.until(() => clock - from >= t.seconds);
          }
          prev = group(pushWave(w.spawns.map((sp) => ({ category: sp.category, at: sp.at as Vec2, ...(sp.role ? { role: sp.role } : {}) }))));
          all.push(...prev.members);
          since = clock;
        }
        yield* group(all).defeated();
      });
    },
    objective: setObjective,
    reach(at, text, o) {
      return sched.track('reach(...)', function* () {
        setObjective({ text, at });
        try {
          yield* kit.until(() => hero.near(at, o?.within ?? 2.5));
        } finally {
          setObjective(null);
        }
      });
    },
    next(kind, whereFn) {
      return sched.prim(`next('${kind}')`, () => {
        for (const e of game?.frames.cur.events ?? []) if (e.kind === kind && (!whereFn || whereFn(e as never))) return { value: e as never };
        return null;
      });
    },
    fx(kind, at, o) {
      fx.push({ kind, at: where(at), size: o?.size ?? 1, seconds: o?.seconds ?? 6 });
    },
    shake: (amount, seconds) => camera.shake(amount, seconds),
    time: () => clock - beatStarted,
    fail(reason) {
      throw new BeatFailed(reason);
    },
    tutorial,
    guide,
  };
  let beatStarted = 0;

  // ---------------------------------------------------------------- the world and the beat loop

  function stageFor(index: number): StageDef {
    const b = beats[index]!;
    const at = markAt(b.start.hero);
    const face = b.start.face !== undefined ? markAt(b.start.face) : null;
    return {
      ...spec.world,
      light,
      heroes: heroIds.map((id) => hand.heroDefs[id]) as unknown as StageDef['heroes'],
      spawn: { at: [at[0], at[2]], yaw: face ? yawTo(at, face) : spec.world.spawn.yaw },
      encounter: encounter as unknown as EncounterDef,
    };
  }

  function placeCast(index: number): void {
    const b = beats[index]!;
    for (const [name, c] of Object.entries(castSpec)) {
      const a = actors.get(name)!;
      const st = b.start.cast?.[name];
      const atMark = typeof st === 'string' ? st : st?.at ?? c.at;
      const faceMark = typeof st === 'object' ? st.face ?? c.face : c.face;
      a.pos = markAt(atMark);
      a.task = null;
      a.airborne = false;
      if (faceMark !== undefined) a.yaw = a.goalYaw = yawTo(a.pos, markAt(faceMark));
      a.visible = typeof st === 'object' && st.hidden !== undefined ? !st.hidden : !(c.hidden ?? false);
    }
  }

  /** The light a beat began under: a fall restores it, so the beat plays again as it did. */
  let beatLight: LightKey = light;

  async function enterFresh(index: number, fresh: boolean): Promise<void> {
    const viewToo = fresh || light !== beatLight;
    light = beatLight;
    state = 'loading';
    sched.cancelAll();
    encounter = { waves: [{ name: 'story:open', trigger: { kind: 'start' }, spawns: [] }], checkpoints: [] };
    nextFoe = FIRST_FOE_ID;
    dead.clear();
    drive = null;
    inScene = false;
    director = null;
    lastView = null;
    const stage = stageFor(index);
    game = await hand.buildGame(stage);
    // `?noocclusion` takes shots as written, for a before-and-after of the director's occlusion test.
    occ = new URLSearchParams(globalThis.location?.search ?? '').has('noocclusion') ? [] : occludersOf(game.world.placements, spec.world.arena?.blocks ?? [], ground);
    if (stopped) return;
    if (viewToo) await hand.buildView(stage, game, light, castNames);
    if (stopped) return;
    placeCast(index);
    const b = beats[index]!;
    if (brother && b.start.brother !== undefined) {
      const p = markAt(b.start.brother);
      placeWorld([{ id: brother.id, at: [p[0], p[2]], yaw: spec.world.spawn.yaw }]);
    }
    for (const p of puppets.values()) p.visible = false;
    hand.ui.fade(0, 0.5);
    hand.ui.fallen(null);
    runFrom(index);
  }

  function runFrom(index: number): void {
    beatIndex = index;
    state = 'running';
    sched.start(sched.track('chapter', function* () {
      if (spec.music) kit.music(spec.music);
      for (let i = index; i < beats.length; i += 1) {
        beatIndex = i;
        beatStarted = clock;
        beatLight = light;
        hand.save(beats[i]!.name);
        hand.log('beat', `${spec.title} / ${beats[i]!.name}`);
        yield* sched.track(`beat ${beats[i]!.name}`, () => beats[i]!.run(s, { tutorial, guide }));
        exitScene();
      }
      state = 'done';
    }));
  }

  function fall(reason: string): void {
    if (state !== 'running') return;
    hand.log('fell', reason);
    state = 'fallen';
    fellAt = clock;
    sched.cancelAll();
    exitScene();
    hand.ui.objective(null);
    hand.ui.prompt(null, null);
    hand.ui.fallen(`You fell. Rising at ${beats[beatIndex]!.name}.`); // new line
  }

  void enterFresh(beatIndex, true).catch((e: unknown) => {
    console.error(e);
    hand.log('error', String(e));
  });

  // ---------------------------------------------------------------- tick and draw

  const mask = (f: InputFrame): InputFrame => {
    let off = 0;
    for (const l of locked) {
      const b = LESSON_BUTTON[l];
      if (b) off |= BIT(b);
    }
    if (!swapOn) off |= BIT('swap' as CombatButton);
    const keep = ~off;
    const moveLocked = locked.has('move');
    return { ...f, stick: moveLocked ? [0, 0] : f.stick, held: (f.held & keep) as ButtonSet, pressed: (f.pressed & keep) as ButtonSet, released: (f.released & keep) as ButtonSet };
  };

  function driven(f: InputFrame): InputFrame {
    const d = drive;
    const g = game;
    const me = heroFrame(lead);
    if (!d || !g || !me) return f;
    const dx = d.at[0] - me.pos[0], dz = d.at[2] - me.pos[2];
    const dist = Math.hypot(dx, dz);
    if (dist <= d.within) {
      d.done = true;
      return { ...f, stick: [0, 0] };
    }
    // The hero brain walks `camera yaw - atan2(stick)`; this is that, solved for the stick.
    const c = g.frames.cur.camera;
    const angle = Math.atan2(c.target[0] - c.eye[0], c.target[2] - c.eye[2]) - Math.atan2(dx, dz);
    const mag = d.run ? 1 : 0.55;
    return { ...f, stick: [Math.sin(angle) * mag, Math.cos(angle) * mag] };
  }

  function countLessons(f: InputFrame): void {
    for (const [l, n] of lessons) {
      const hit = l === 'move' ? Math.hypot(f.stick[0], f.stick[1]) > 0.3 : l === 'look' ? Math.hypot(f.look.drag[0], f.look.drag[1]) > 0.5 : (() => {
        const b = LESSON_BUTTON[l];
        return b !== undefined && (f.pressed & BIT(b)) !== 0;
      })();
      if (hit) lessons.set(l, n + (l === 'move' || l === 'look' ? 1 / 30 : 1));
    }
  }

  return {
    get state() {
      return state;
    },
    get beat() {
      return beats[beatIndex]?.name ?? '';
    },
    get inScene() {
      return inScene;
    },
    poke(cmd) {
      if (cmd === 'fall') fall('poked');
      else s.light(cmd);
    },
    debug: () => ({
      shot: current && lastView ? {
        adj: current.adj, subjects: current.subjects().map((v) => v.map((x) => +x.toFixed(2))), blocked: blocked(occ, lastView.eye, current.subjects()), inside: inside(occ, lastView.eye), occluders: occ.length,
        clearAlternatives: ADJUSTS.filter((a) => blocked(occ, adjust(current!.framer(current!.t), a).eye, current!.subjects()) === 0 && !inside(occ, adjust(current!.framer(current!.t), a).eye)).length,
        hits: (() => {
          const out: string[] = [];
          for (const p of current.subjects()) for (const o of occ) if (segmentHits(o, lastView!.eye, p)) out.push(JSON.stringify(o).slice(0, 90));
          return out.slice(0, 4);
        })(),
      } : null,
      beat: beats[beatIndex]?.name,
      state,
      inScene,
      foes: game?.frames.cur.actors.filter((a) => a.faction !== 'ayodhya').map((a) => ({ id: a.id, file: a.file, health: a.health, pos: a.pos.map((x) => +x.toFixed(1)) })) ?? [],
      hero: heroFrame(lead)?.pos.map((x) => +x.toFixed(2)) ?? null,
      view: lastView,
      actors: [...actors.values()].map((a) => ({ name: a.name, pos: a.pos.map((x) => +x.toFixed(2)), yaw: +a.yaw.toFixed(2), clip: a.clip, visible: a.visible, head: hand.head(a.name)?.map((x) => +x.toFixed(2)) ?? null })),
    }),
    tick(input) {
      const g = game;
      if (state === 'loading' || !g) return;
      if (state === 'fallen') {
        clock += DT;
        if (clock - fellAt > 2.2) void enterFresh(beatIndex, false);
        return;
      }
      if (state === 'done') return;
      const f = inScene ? neutral(input.tick) : driven(mask(input));
      if (!inScene) {
        countLessons(f);
        g.tick(f);
        cues.push(...g.frames.cur.cues);
        for (const e of g.frames.cur.events) {
          if (e.kind !== 'kill') continue;
          if (e.victim <= heroIds.length) fall('the brothers fell');
          else dead.add(e.victim);
        }
      }
      const dt = inScene ? DT : DT * g.frames.cur.focus.scale;
      clock += dt;
      act();
      for (const a of actors.values()) {
        stepActor(a, dt, ground);
        if (a.airborne || a.task?.kind === 'fly') continue;
        const [x, z] = a.visible && a.task?.kind === 'move' && !a.task.done ? standClear(occ, a.pos[0], a.pos[2], 0.3) : [a.pos[0], a.pos[2]];
        a.pos = [x, ground(x, z), z];
      }
      if (director) {
        recheck();
        lastView = director.step(DT);
      }
      try {
        sched.step();
        if (establishPending) {
          establishPending = false;
          if (inScene && !directed) establish();
        }
      } catch (e) {
        if (e instanceof BeatFailed) fall(e.message);
        else throw e;
      }
    },
    draw(alpha) {
      const g = game;
      if (!g || state === 'loading') return;
      let frames = g.frames;
      const view = lastView;
      if (view !== null || inScene) {
        const v = view ?? lensView();
        const cam = { eye: v.eye, target: v.at, fovY: (v.fov * Math.PI) / 180 };
        const hide = inScene ? new Set(heroIds.map((id) => hand.heroFile(id))) : new Set<string>();
        const strip = (fr: WorldFrame): WorldFrame => ({ ...fr, camera: cam, actors: hide.size ? fr.actors.filter((a) => !(a.faction === 'ayodhya' && hide.has(a.file))) : fr.actors });
        frames = { prev: strip(g.frames.prev), cur: strip(g.frames.cur) };
      }
      // In a scene the shadows follow the shot, not the hidden hero; the ground under the look point, less a little.
      const look = inScene && view ? ([view.at[0], ground(view.at[0], view.at[2]), view.at[2]] as Vec3) : null;
      hand.draw(frames, alpha, [...cues.splice(0), ...shakes.splice(0)], [...actors.values()].map(poseOf), fx.splice(0), marker(), look);
    },
    stop() {
      stopped = true;
      sched.cancelAll();
      exitScene();
    },
  };
}

export class BeatFailed extends Error {}
