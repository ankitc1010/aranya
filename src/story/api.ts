/**
 * The story language, moved into 3D. Chapter files in src/chapters/ import from here and only here.
 *
 * A chapter is `play({ title, world, marks, cast, beats })`: a 3D world (a `defineStage` the chapter's unit builds),
 * named marks in metres, and generator beats. A screen with no world (the title, the prologue film, the choose) is
 * `screen({ title, *run })`. Every beat is a checkpoint: Continue, chapter select and a restart after falling all
 * enter a beat fresh at its `start`. The verbs are the archived ones (`s.scene`, `s.say`, `s.camera.pan`,
 * `actor.walkTo`, `actor.act`, `s.spawn`, `x.defeated()`, `s.until`, `s.wait`, `s.all`, `s.music`, `s.film`,
 * `tutorial.teach`, `guide.lead`), with positions in metres and a director's camera for in-game cutscenes.
 *
 * Every step is `yield*`ed: `yield* s.wait(1)`, never `yield s.wait(1)` or a bare `s.wait(1)`. The scheduler runs on
 * the game's fixed tick, on world time, so slow motion slows a beat's waits and walks with the world.
 */
import type { Radians, Seconds, Vec2, Vec3 } from '../sim/math';
import type { LightKey, StageDef } from '../sim/stage';
import type { CategoryDef } from '../sim/combat/foe';
import type { WaveDef } from '../sim/combat/encounter';
import type { Role } from '../sim/combat/squad';
import type { WorldEvent } from '../sim/combat/world';
import type { CombatVerb } from '../sim/combat/controls';
import type { FilmId, MusicId, PortraitKey, ShotOf, SoundId, Speaker } from './assets';
import type { CastModel, ClipOf } from './cast';
import type { Script, Step, StepKit } from './script';

export type { Radians, Seconds, Vec2, Vec3 } from '../sim/math';
export type { LightKey } from '../sim/stage';
export type { FilmId, MusicId, PortraitKey, ShotOf, SoundId, Speaker } from './assets';
export type { CastModel, ClipOf } from './cast';
export type { Script, Step, StepKit, Task } from './script';
export { CAST_CLIPS } from './cast';

export type HeroId = 'rama' | 'laxman';

// ---------------------------------------------------------------- places

/**
 * Where something is or goes: a mark's name, a ground point `[x, z]` (the ground's height is added), a point in space
 * `[x, y, z]` (y above the ground under it), or an actor (where he stands now).
 */
export type Place<Mk extends string = string> = Mk | Vec2 | Vec3 | Actor<Mk, string>;

// ---------------------------------------------------------------- actors

export interface MoveOpts<Mk extends string> {
  /** Stop this short of the place, metres. Default 0.4. */
  readonly within?: number;
  /** Metres a second. Default: walk 1.4, run 4.5. */
  readonly speed?: number;
  readonly run?: boolean;
  /** Turn to face this on arrival. */
  readonly face?: Place<Mk>;
}

export interface ActOpts {
  /** Hold the clip's last frame until the next act or move. */
  readonly hold?: boolean;
  /** Loop the clip until the next act or move; the step resolves at once. */
  readonly loop?: boolean;
  readonly speed?: number;
  /** Seconds to blend in from the current pose. Default 0.2. */
  readonly blend?: Seconds;
}

/** Anyone the story directs: a cast member, or a hero during a cutscene. */
export interface Actor<Mk extends string = string, Clip extends string = string> {
  readonly name: string;
  /** The feet, metres. */
  pos(): Vec3;
  yaw(): Radians;
  /** The head bone's world position: where close-ups and look-ats aim. */
  head(): Vec3;
  near(at: Place<Mk>, within?: number): boolean;
  /** Stand here at once, facing `face`. */
  place(at: Place<Mk>, face?: Place<Mk>): void;
  /**
   * Walks there on the ground. The walk starts when this is called; `yield*` it to wait for the arrival, or leave it
   * running alongside the lines. `act`, `runTo`, `path` and `fly` start at the call the same way.
   */
  walkTo(at: Place<Mk>, o?: MoveOpts<Mk>): Step<void>;
  runTo(at: Place<Mk>, o?: MoveOpts<Mk>): Step<void>;
  /** Walks (or runs) each place in turn. */
  path(points: readonly Place<Mk>[], o?: MoveOpts<Mk>): Step<void>;
  /** Turns to face it, over a short turn. */
  face(at: Place<Mk>): void;
  /** The head turns to follow it; null looks ahead again. */
  lookAt(at: Place<Mk> | null): void;
  /** Plays one of the model's baked clips once and resolves when it ends (at once with `loop`). */
  act(clip: Clip, o?: ActOpts): Step<void>;
  show(visible: boolean): void;
  /**
   * Flies through the places in `seconds`, on a smooth curve. A Vec3's y is height above the ground. For Jatayu and
   * the Pushpaka; `clip` loops on the way (default the model's first clip).
   */
  fly(points: readonly Place<Mk>[], seconds: Seconds, o?: { readonly clip?: Clip; readonly bank?: boolean }): Step<void>;
}

/** A brother in play. Outside a scene the player drives the lead and the AI the other; inside one the story does. */
export interface Hero<Mk extends string = string> extends Actor<Mk, string> {
  readonly id: HeroId;
  /** Share of full health, 0..1. */
  health(): number;
}

/** A demon a beat spawned. It fights on the encounter and squad systems like any other. */
export interface Foe<Mk extends string = string> {
  readonly name: string;
  pos(): Vec3;
  near(at: Place<Mk>, within?: number): boolean;
  alive(): boolean;
  /** Share of full health, 0..1. */
  health(): number;
  defeated(): Step<void>;
}

export interface Group<Mk extends string = string> {
  readonly members: readonly Foe<Mk>[];
  alive(): number;
  defeated(): Step<void>;
}

export interface SpawnOpts<Mk extends string> {
  readonly face?: Place<Mk>;
  /** A role to start in; the director takes over at its first beat. */
  readonly role?: Role;
}

// ---------------------------------------------------------------- camera

/** A camera placement: where the eye is, what it looks at, and the vertical field of view in degrees (default 40). */
export interface Shot<Mk extends string = string> {
  readonly eye: Place<Mk>;
  readonly at: Place<Mk>;
  readonly fov?: number;
}

export type Ease = 'inOut' | 'in' | 'out' | 'linear';

export interface Framing {
  /** Glide from the current shot over this many seconds; absent cuts. */
  readonly seconds?: Seconds;
  readonly ease?: Ease;
  readonly fov?: number;
}

/**
 * The director's camera. It drives the view only inside `s.scene`; each order replaces the one before, and lines and
 * waits go on while it moves. A shot that names an actor keeps tracking him as he moves. The scene's end hands the
 * view back to the game's camera with a short glide.
 */
export interface CameraKit<Mk extends string> {
  cut(shot: Shot<Mk>): void;
  /** Glides from the current shot to this one over `seconds`, easing in and out. */
  dolly(shot: Shot<Mk>, seconds: Seconds, o?: { readonly ease?: Ease }): void;
  /**
   * The archived pan: glide the look point from one place to another, the eye keeping its offset (`distance` back
   * and `height` up, behind the line of the move), `zoom` a number or a [from, to] pair (1 is 40 degrees).
   */
  pan(from: Place<Mk>, to: Place<Mk>, seconds: Seconds, o?: { readonly zoom?: number | readonly [number, number]; readonly distance?: number; readonly height?: number }): void;
  /** Circles the place from `from` to `to` degrees (0 is looking north, +z), at `radius` and `height` metres. */
  orbit(around: Place<Mk>, o: { readonly radius: number; readonly height?: number; readonly from: number; readonly to: number; readonly seconds: Seconds; readonly fov?: number }): void;
  /** On the face: `side` is degrees off his facing (0 straight on, 35 the default three-quarter), `distance` metres. */
  closeUp(who: Actor<Mk, string>, o?: Framing & { readonly side?: number; readonly distance?: number }): void;
  /** Both in frame, side on to the line between them. `side` picks which side of the line (1 or -1). */
  twoShot(a: Actor<Mk, string>, b: Actor<Mk, string>, o?: Framing & { readonly side?: 1 | -1; readonly distance?: number; readonly height?: number }): void;
  /** Behind `over`'s shoulder, looking at `at`. `side` is which shoulder (1 right, -1 left). */
  overShoulder(over: Actor<Mk, string>, at: Place<Mk>, o?: Framing & { readonly side?: 1 | -1 }): void;
  /** A wide establishing shot from high above the place, looking down the given heading in degrees. */
  wide(at: Place<Mk>, o?: Framing & { readonly heading?: number; readonly distance?: number; readonly height?: number }): void;
  /** Keeps an actor in frame from a fixed offset (metres, in his own frame: x right, y up, z ahead). */
  track(who: Actor<Mk, string>, o?: Framing & { readonly offset?: Vec3 }): void;
  shake(amount: number, seconds: Seconds): void;
  /** Resolves when the current glide has ended. */
  settled(): Step<void>;
  /**
   * Coverage, on by default: a line said in a scene with no shot ordered since the line before gets one, cut as an
   * editor cuts dialogue (the speaker's close-up from the listener's side, the reverse over the listener's shoulder,
   * a two-shot now and then). Any shot the beat orders wins. Off leaves the camera where the beat put it.
   */
  coverage(on: boolean): void;
}

// ---------------------------------------------------------------- talking and showing

export interface FilmOpts<F extends FilmId> {
  readonly from?: ShotOf<F>;
  readonly to?: ShotOf<F>;
  /**
   * One caption shows from its shot's start. A list is shown in the order written, each after the one before has had
   * its reading time, the shot's spare time shared between them. A caption the shot has no time for is left out.
   */
  readonly captions?: { readonly [K in ShotOf<F>]?: string | readonly string[] };
}

export type Backdrop =
  | { readonly kind: 'black' }
  | { readonly kind: 'film'; readonly film: FilmId }
  | { readonly kind: 'portraits'; readonly ids: readonly PortraitKey[] }
  /** The live 3D scene behind the menu (a chapter's pause or end). */
  | { readonly kind: 'scene' };

export interface MenuItem<V> {
  readonly label: string;
  readonly value: V;
  readonly blurb?: string;
  readonly portrait?: PortraitKey;
  readonly enabled?: boolean;
}

export interface MenuSpec<V> {
  readonly title?: string;
  readonly subtitle?: string;
  readonly backdrop?: Backdrop;
  readonly items: readonly MenuItem<V>[];
}

export interface CardSpec {
  readonly title: string;
  readonly lines: readonly string[];
  readonly backdrop?: Backdrop;
}

/** Talking and showing: the same in a chapter and on a screen. */
export interface StoryKit extends StepKit {
  /**
   * One line in the dialogue box, with the speaker's portrait and mood (`sita.delight`). It shows the text word for
   * word and resolves on a tap, or on its own after its reading time (or `seconds`). `voice` names whose voice is
   * heard, for Maricha crying out in Ram's.
   */
  say(who: PortraitKey, text: string, o?: { readonly voice?: Speaker; readonly seconds?: Seconds }): Step<void>;
  /** A line over the action that does not stop play, for at least its reading time. */
  bark(who: PortraitKey, text: string, o?: { readonly seconds?: Seconds }): void;
  /** A line of narration at the foot of the screen, with no portrait: a place's name, the hour. */
  caption(text: string, o?: { readonly seconds?: Seconds }): Step<void>;
  /** Full screen, with its captions on the manifest's shot times. Resolves when it has played or is skipped. */
  film<F extends FilmId>(film: F, o?: FilmOpts<F>): Step<void>;
  menu<const V>(spec: MenuSpec<V>): Step<V>;
  card(card: CardSpec): Step<void>;
  /** A music bed, faded in over `fade` seconds; null fades it out. */
  music(bed: MusicId | null, o?: { readonly fade?: Seconds }): void;
  sound(id: SoundId, o?: { readonly volume?: number }): void;
}

// ---------------------------------------------------------------- tutorials and guides

/** What a lesson asks the player to do: move the stick, drag to look, or press a control. */
export type Lesson = 'move' | 'look' | CombatVerb;

export interface TutorialKit {
  /**
   * Shows the text, lights up the control (it pulses), unlocks it if the chapter locked it, and resolves once the
   * player has done it `times` times (default 1).
   */
  teach(lesson: Lesson, text: string, o?: { readonly times?: number }): Step<void>;
  /** Unlocks controls the chapter locked, without a lesson. */
  grant(lessons: readonly Lesson[], text?: string): void;
}

export interface GuideKit<Mk extends string> {
  /**
   * `who` leads the hero along the path: bounds ahead while followed, stops and looks back when not, with an
   * objective marker over him. Resolves when the hero reaches `stop`.
   */
  lead(who: Actor<Mk, string>, path: readonly Place<Mk>[], o: { readonly text: string; readonly stop: Place<Mk>; readonly run?: boolean; readonly gap?: number }): Step<void>;
}

export type Objective<Mk extends string> =
  | string
  | { readonly text: string; readonly at?: Place<Mk>; readonly targets?: Group<Mk> | readonly Foe<Mk>[] };

export type FxKind = 'dust' | 'sparks' | 'gold' | 'smoke' | 'flash' | 'embers' | 'feathers' | 'rekha';

// ---------------------------------------------------------------- chapters

export interface CastEntry<Mk extends string> {
  readonly model: CastModel;
  readonly at: Mk;
  readonly face?: Mk;
  readonly hidden?: boolean;
  readonly scale?: number;
}

export type CastSpec<Mk extends string = string> = { readonly [name: string]: CastEntry<Mk> };

export type CastHandles<Mk extends string, C extends CastSpec<Mk>> = { readonly [N in keyof C]: Actor<Mk, ClipOf<C[N]['model']>> };

/** What a beat's script is handed. */
export interface PlayCtx<Mk extends string, C extends CastSpec<Mk>> extends StoryKit {
  /** The brother the player chose. */
  readonly lead: HeroId;
  /** The player's hero. */
  readonly hero: Hero<Mk>;
  /** The other brother, when the chapter has both in play; null when it has only the lead. */
  readonly brother: Hero<Mk> | null;
  /** Turns the swap button on or off. On by default wherever both brothers are in play. */
  swap(on: boolean): void;
  readonly cast: CastHandles<Mk, C>;
  /** A mark's point, on the ground. */
  at(mark: Mk): Vec3;
  /**
   * An in-game cutscene: letterbox bars, the controls hidden and the hero's input off, a Skip button, and the
   * director's camera. Skip cancels the body (its finally blocks run) and the beat goes on after the scene as if it
   * had played: every actor jumps to the end of its last walk, the light to its last grade.
   */
  scene<T>(body: () => Script<T>): Step<T>;
  readonly camera: CameraKit<Mk>;
  /** The film's light for the beat, cross-faded over `seconds` (default 0, at once). */
  light(key: LightKey, seconds?: Seconds): void;
  spawn(category: CategoryDef<string>, at: Place<Mk>, o?: SpawnOpts<Mk>): Foe<Mk>;
  foes(list: readonly ({ readonly category: CategoryDef<string>; readonly at: Place<Mk> } & SpawnOpts<Mk>)[]): Group<Mk>;
  /** Runs an encounter's wave list from here, triggers as F1's encounter has them; resolves when the last is down. */
  waves(list: readonly [WaveDef, ...WaveDef[]]): Step<void>;
  objective(o: Objective<Mk> | null): void;
  /** Asks the player to a place and resolves when the hero is there. End a beat with it, at the next beat's start. */
  reach(at: Place<Mk>, text: string, o?: { readonly within?: number }): Step<void>;
  /** The next world event of this kind (a kill, a hit, a wave), from the tick after this call. */
  next<K extends WorldEvent['kind']>(kind: K, where?: (e: Extract<WorldEvent, { readonly kind: K }>) => boolean): Step<Extract<WorldEvent, { readonly kind: K }>>;
  fx(kind: FxKind, at: Place<Mk>, o?: { readonly size?: number; readonly seconds?: Seconds }): void;
  shake(amount: number, seconds: Seconds): void;
  /** Seconds of world time since the beat began. */
  time(): Seconds;
  /** Ends the attempt; the player rises at the start of this beat. */
  fail(reason: string): never;
  readonly tutorial: TutorialKit;
  readonly guide: GuideKit<Mk>;
}

export interface Start<Mk extends string, Cn extends string> {
  readonly hero: Mk;
  readonly face?: Mk;
  /** Where the other brother stands, when he is in play. Default: beside the hero. */
  readonly brother?: Mk;
  readonly cast?: { readonly [N in Cn]?: Mk | { readonly at: Mk; readonly face?: Mk; readonly hidden?: boolean } };
}

/** A checkpoint. Falling restarts the current beat from a freshly built world. */
export interface Beat<Mk extends string, C extends CastSpec<Mk>> {
  readonly name: string;
  /** Where everyone stands when this beat is entered fresh. Played on from the beat before, everyone keeps his place. */
  readonly start: Start<Mk, keyof C & string>;
  run(s: PlayCtx<Mk, C>, m: { readonly tutorial: TutorialKit; readonly guide: GuideKit<Mk> }): Script;
}

export interface ChapterSpec<Mk extends string, C extends CastSpec<Mk>> {
  readonly title: string;
  /** The chapter select's line for it. */
  readonly summary?: string;
  /** A path chapter: only this brother plays it, and the other's is skipped. Absent: both paths play it. */
  readonly for?: HeroId;
  /** Both brothers in play, the lead first and the swap on. Absent or false: only the lead. */
  readonly brothers?: boolean;
  /** The 3D world. Its `heroes` are replaced by the story's: [lead] or [lead, brother]. Its encounter is not run; beats spawn. */
  readonly world: StageDef;
  readonly marks: { readonly [K in Mk]: Vec2 | Vec3 };
  /** The film's light at the start; default the world's. */
  readonly light?: LightKey;
  readonly music?: MusicId;
  readonly cast?: C;
  /** Every demon category a beat may spawn, so its model is loaded before the chapter starts. */
  readonly roster?: readonly CategoryDef<string>[];
  /** Controls the player cannot use until a lesson teaches them. */
  readonly locked?: readonly Lesson[];
  readonly beats: readonly [Beat<NoInfer<Mk>, NoInfer<C>>, ...Beat<NoInfer<Mk>, NoInfer<C>>[]];
}

// ---------------------------------------------------------------- screens and the flow

export interface Save {
  readonly chapter: string;
  readonly beat: string;
  readonly lead: HeroId;
}

export interface RunView {
  /** The brother chosen for this run; null before the choose. */
  readonly lead: HeroId | null;
  /** The saved checkpoint, for Continue. */
  readonly saved: Save | null;
  /** Chapters the player has reached, in order, for chapter select. */
  readonly reached: readonly { readonly id: string; readonly title: string; readonly for: HeroId | null }[];
}

export type Exit =
  | { readonly kind: 'next'; readonly lead?: HeroId }
  | { readonly kind: 'newGame' }
  | { readonly kind: 'resume' }
  | { readonly kind: 'chapter'; readonly id: string; readonly lead: HeroId };

export const exit = {
  /** On to the next stage in the flow; `lead` sets the brother for the run. */
  next: (o?: { readonly lead?: HeroId }): Exit => (o?.lead === undefined ? { kind: 'next' } : { kind: 'next', lead: o.lead }),
  newGame: (): Exit => ({ kind: 'newGame' }),
  resume: (): Exit => ({ kind: 'resume' }),
  chapter: (id: string, lead: HeroId): Exit => ({ kind: 'chapter', id, lead }),
};

export interface ScreenCtx extends StoryKit {
  readonly run: RunView;
  /** Opens the game's settings panel and resolves when it closes. */
  settings(): Step<void>;
}

export interface ScreenSpec {
  readonly title: string;
  run(s: ScreenCtx): Script<Exit | void>;
}

declare const stageBrand: unique symbol;

export interface Chapter {
  readonly kind: 'play';
  readonly spec: ChapterSpec<string, CastSpec<string>>;
  readonly [stageBrand]: true;
}

export interface Screen {
  readonly kind: 'screen';
  readonly spec: ScreenSpec;
  readonly [stageBrand]: true;
}

export type StoryStage = Chapter | Screen;

const made = new WeakSet<object>();

export function play<const Mk extends string, const C extends CastSpec<Mk> = Record<never, CastEntry<Mk>>>(spec: ChapterSpec<Mk, C>): Chapter {
  const stage = { kind: 'play', spec: spec as unknown as Chapter['spec'] } as Chapter;
  made.add(stage);
  return stage;
}

export function screen(spec: ScreenSpec): Screen {
  const stage = { kind: 'screen', spec } as Screen;
  made.add(stage);
  return stage;
}

/** True only for values `play` or `screen` made, so the registry rejects a stray export. */
export function isStoryStage(x: unknown): x is StoryStage {
  return typeof x === 'object' && x !== null && made.has(x);
}
