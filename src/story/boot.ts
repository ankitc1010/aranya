import { parseCharacter, type Character } from '../sim/character';
import { createGame, type Game } from '../sim/game';
import { FOE_CLIPS } from '../sim/combat/foe';
import { COMBAT_BUTTONS, type CombatButton } from '../sim/combat/controls';
import type { ButtonSet, InputFrame, Latch } from '../sim/input';
import { NO_LOOK } from '../sim/input';
import { heightAt, type LightKey, type StageDef } from '../sim/stage';
import type { HeroDef } from '../sim/hero';
import ram from '../heroes/ram';
import laxman from '../heroes/laxman';
import { createRenderer, type Renderer } from '../render/renderer';
import { createStoryCastView, type CastModelFiles, type StoryCastView } from '../render/story-cast';
import { createStoryAir, type StoryAir } from '../render/story-air';
import { pollPads, type Touch } from '../shell/devices';
import { startLoop } from '../shell/loop';
import type { Layout } from '../shell/layout';
import type { Settings } from '../shell/settings';
import type { View } from '../shell/view';
import type { Chapter, Exit, HeroId, RunView, Screen, ScreenCtx } from './api';
import { clipTable, type ClipTable } from './actors';
import { startChapter, type Session, type Stagehand } from './chapter';
import { filmPlan, storyKit } from './kit';
import { beatIndexOf, forOf, localStore, NEW_GAME_AT, nextIndex, order, reach, titleOf, type FlowEntry, type Stored } from './flow';
import { createScheduler } from './script';
import { createStoryAudio, createStoryUi, type StoryAudio, type StoryUi } from './ui';
import { filmUrl } from './assets';

/**
 * The story's boot: the title to the vow in one loop. The shell's page (settings, layout, devices) is mounted by
 * main.ts and handed in; this owns the flow, the chapter sessions, and the one canvas each chapter's renderer draws on.
 */
export interface StoryPage {
  readonly latch: Latch;
  readonly touch: Touch;
  layout(): Layout;
  settings(): Settings;
  watchPause(f: InputFrame): void;
  paused(): boolean;
}

export interface StoryBoot {
  readonly view: View;
  readonly page: StoryPage;
  /** main.ts forwards each new layout and settings change here. */
  readonly hooks: { layout: (l: Layout) => void; settings: (s: Settings) => void };
}

const HEROES: Readonly<Record<HeroId, HeroDef<string>>> = { rama: ram as unknown as HeroDef<string>, laxman: laxman as unknown as HeroDef<string> };
const FLOW: readonly FlowEntry[] = order(import.meta.glob<{ default: unknown }>('../chapters/*.ts', { eager: true }));
const DT = 1 / 60;
const params = new URLSearchParams(location.search);

/** Every line, caption and screen the run shows, and every beat and scene, for the headless run and the console. */
const journal: { readonly t: number; readonly kind: string; readonly detail: string }[] = [];

interface Runner {
  tick(input: InputFrame): void;
  draw(alpha: number): void;
}

export async function bootStory(d: StoryBoot): Promise<void> {
  const app = document.querySelector<HTMLElement>('#app')!;
  const ui = createStoryUi(app);
  const audio = createStoryAudio();
  const store = localStore();
  let stored: Stored = store.load();
  const log = (kind: string, detail: string) => {
    journal.push({ t: performance.now() / 1000, kind, detail });
    if (params.has('storylog')) console.log(`[story] ${kind}: ${detail}`);
  };

  const files = new Map<string, Promise<ArrayBuffer>>();
  const jsons = new Map<string, Promise<unknown>>();
  const bytes = (url: string) => {
    let p = files.get(url);
    if (!p) files.set(url, (p = fetchOk(url).then((r) => r.arrayBuffer())));
    return p;
  };
  const json = (url: string) => {
    let p = jsons.get(url);
    if (!p) jsons.set(url, (p = fetchOk(url).then((r) => r.json() as Promise<unknown>)));
    return p;
  };
  const characters = new Map<string, Promise<Character>>();
  const character = (file: string, needs: Parameters<typeof parseCharacter>[2]) => {
    let p = characters.get(file);
    if (!p) {
      p = (async () => {
        const r = await parseCharacter(await bytes(`chars/${file}.glb`), await json(`chars/${file}.json`), needs);
        if (!r.ok) throw new Error(`${file} does not load: ${JSON.stringify(r.errors)}`);
        return r.value as unknown as Character;
      })();
      characters.set(file, p);
    }
    return p;
  };
  const clipTables = new Map<string, ClipTable>();

  let current: Runner | null = null;
  let titleCards = 0;
  let lastInput: InputFrame | null = null;
  let renderer: Renderer | null = null;
  let castView: StoryCastView | null = null;
  let air: StoryAir | null = null;
  let canvas = document.querySelector<HTMLCanvasElement>('#game')!;
  const layoutNow = () => d.page.layout();
  d.hooks.layout = (l) => {
    if (l.kind === 'landscape') renderer?.resize(l.screen.w, l.screen.h);
  };
  d.hooks.settings = (s) => {
    renderer?.setDynamicResolution(s.dynamicResolution);
  };

  /** A chapter's renderer draws on a fresh canvas, and the last one's GL context is let go, so its memory is freed. */
  const freshCanvas = (): HTMLCanvasElement => {
    const next = document.createElement('canvas');
    next.id = 'game';
    const old = canvas;
    next.style.cssText = old.style.cssText;
    next.hidden = old.hidden;
    old.replaceWith(next);
    try {
      (old.getContext('webgl2') as WebGL2RenderingContext | null)?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      // A canvas that never had a context has nothing to free.
    }
    canvas = next;
    return next;
  };

  const releaseView = () => {
    castView?.dispose();
    castView = null;
    air?.dispose();
    air = null;
    renderer = null;
  };

  // ---------------------------------------------------------------- screens

  const runView = (lead: HeroId | null): RunView => ({
    lead,
    saved: stored.save,
    reached: stored.reached.flatMap((id) => {
      const e = FLOW.find((f) => f.id === id);
      return e && e.stage.kind === 'play' ? [{ id, title: titleOf(e), for: forOf(e) }] : [];
    }),
  });

  const pauseFrame = (): InputFrame => {
    const bit = 1 << (Object.keys(COMBAT_BUTTONS) as CombatButton[]).indexOf('pause');
    return { tick: -1, stick: [0, 0], sprint: 'off', look: NO_LOOK, held: bit as ButtonSet, pressed: bit as ButtonSet, released: 0 as ButtonSet };
  };

  function runScreen(screen: Screen, lead: HeroId | null): Promise<Exit | void> {
    return new Promise((resolve, reject) => {
      let clock = 0;
      const sched = createScheduler({ clock: () => clock, dev: import.meta.env.DEV });
      const kit = storyKit({ sched, ui, audio, clock: () => clock, said: (who, text) => log('said', `${who}: ${text}`) });
      const ctx: ScreenCtx = {
        ...kit,
        run: runView(lead),
        settings: () => sched.track('settings()', function* () {
          d.page.watchPause(pauseFrame());
          yield* kit.tick();
          yield* kit.until(() => !d.view.settings.isOpen());
        }),
      };
      log('screen', screen.spec.title);
      app.classList.add('story-screen');
      const root = sched.start(sched.track(`screen ${screen.spec.title}`, () => screen.spec.run(ctx)));
      current = {
        tick() {
          clock += DT;
          try {
            sched.step();
          } catch (e) {
            sched.cancelAll();
            reject(e);
            return;
          }
          if (root.done) {
            current = null;
            resolve(root.value as Exit | void);
          }
        },
        draw() {},
      };
      if (root.done) {
        current = null;
        resolve(root.value as Exit | void);
      }
    });
  }

  /** A film between chapters, by itself, with Skip. */
  function runFilm(film: 'passed'): Promise<void> {
    const spec = { title: film, *run(s: ScreenCtx) { yield* s.film(film); } };
    return runScreen({ kind: 'screen', spec } as unknown as Screen, null).then(() => undefined);
  }

  // ---------------------------------------------------------------- chapters

  async function runChapter(entry: FlowEntry, lead: HeroId, beat: number): Promise<void> {
    const chapter = entry.stage as Chapter;
    const spec = chapter.spec;
    ui.fade(1, 0.25);
    const card = ++titleCards;
    ui.loading(spec.title);
    app.classList.add('story-screen');
    const both = spec.brothers === true;
    const ids: HeroId[] = both ? [lead, lead === 'rama' ? 'laxman' : 'rama'] : [lead];
    const heroChars = await Promise.all(ids.map((id) => character(HEROES[id].file, HEROES[id].clips)));
    const demonModels = [...new Set((spec.roster ?? []).map((c) => c.model))];
    const demonChars = await Promise.all(demonModels.map((m) => character(m, FOE_CLIPS)));
    const demons = new Map(await Promise.all(demonModels.map(async (m, i) => [m, { glb: await bytes(`chars/${m}.glb`), character: demonChars[i]! }] as const)));
    const brothers = new Map(await Promise.all(ids.slice(1).map(async (id, i) => [HEROES[id].file, { glb: await bytes(`chars/${HEROES[id].file}.glb`), character: heroChars[i + 1]! }] as const)));
    const heroGlb = await bytes(`chars/${HEROES[lead].file}.glb`);
    const castBases = [
      ...Object.values(spec.cast ?? {}).map((c) => (c.model === 'sita' || c.model === 'deer' || c.model === 'jatayu' || c.model === 'pushpaka' ? `assets/cast/${c.model}` : `chars/${c.model}`)),
      ...ids.map((id) => `chars/${HEROES[id].file}`),
    ];
    const castFiles = new Map<string, CastModelFiles>();
    await Promise.all([...new Set(castBases)].map(async (base) => {
      const [glb, sidecar] = await Promise.all([bytes(`${base}.glb`), json(`${base}.json`)]);
      castFiles.set(base, { glb, sidecar });
      clipTables.set(base, clipTable(sidecar));
    }));
    const others = new Map<string, Character>([...demons].map(([k, v]) => [k, v.character]));
    for (const [file, b] of brothers) others.set(file, b.character);

    const hand: Stagehand = {
      ui,
      audio,
      heroDefs: HEROES,
      heroFile: (id) => HEROES[id].file,
      clips: (base) => clipTables.get(base) ?? new Map(),
      async buildGame(stage: StageDef): Promise<Game> {
        return createGame(stage, heroChars[0]!, [], others, d.page.settings());
      },
      async buildView(stage: StageDef, game: Game, light: LightKey, names) {
        const next = await createRenderer(freshCanvas(), { ...stage, light }, game.world, { glb: heroGlb, character: heroChars[0]! }, demons, brothers);
        releaseView();
        renderer = next;
        next.setDynamicResolution(d.page.settings().dynamicResolution);
        const l = layoutNow();
        if (l.kind === 'landscape') next.resize(l.screen.w, l.screen.h);
        castView = await createStoryCastView(next.scene, light, castFiles, names, (x, z) => heightAt(game.world.ground, x, z));
        air = createStoryAir(next.scene, light);
      },
      draw(frames, alpha, cues, poses, fx, marker, shadowAt) {
        if (!renderer || !castView) return;
        const now = performance.now() / 1000;
        for (const b of fx) castView.fx(b, now);
        castView.draw(poses, now, marker, shadowAt ? frames.cur.camera.eye : null);
        air?.update(frames.cur.camera.eye, now);
        renderer.draw(frames, alpha, cues, shadowAt ?? undefined);
        d.view.hud(frames.cur.hud, frames.cur.focus.mode);
      },
      head: (name) => castView?.head(name) ?? null,
      save(beatName) {
        stored = reach(stored, entry.id, beatName, lead);
        store.write(stored);
      },
      log,
    };

    let session: Session | null = null;
    await new Promise<void>((resolve, reject) => {
      try {
        session = startChapter(chapter, lead, beat, hand);
      } catch (e) {
        reject(e);
        return;
      }
      const s = session;
      (globalThis as unknown as { __story: { session?: Session } }).__story.session = s;
      let shown = false;
      current = {
        tick(input) {
          try {
            s.tick(input);
          } catch (e) {
            reject(e);
            return;
          }
          if (s.state !== 'loading' && !shown) {
            shown = true;
            // The title holds over the chapter's first frames, then goes.
            setTimeout(() => {
              if (card === titleCards) ui.loading(null);
            }, 1800);
            app.classList.remove('story-screen');
          }
          if (s.state === 'done') resolve();
        },
        draw(alpha) {
          s.draw(alpha);
        },
      };
    });
    (session as Session | null)?.stop();
    current = null;
  }

  // ---------------------------------------------------------------- the flow

  async function flow(): Promise<void> {
    let pos = 0;
    let lead: HeroId | null = null;
    let beat = 0;
    if (params.has('chapter')) {
      const id = params.get('chapter');
      const at = FLOW.findIndex((f) => f.id === id);
      if (at >= 0) {
        pos = at;
        lead = (params.get('lead') as HeroId | null) ?? forOf(FLOW[at]!) ?? 'rama';
        beat = Number(params.get('beat') ?? 0) || 0;
      }
    }
    if (params.has('example')) {
      const example = (await import('./example')).default;
      await runChapter({ id: 'example', prefix: 99, stage: example }, (params.get('lead') as HeroId | null) ?? 'rama', Number(params.get('beat') ?? 0) || 0);
    }
    for (;;) {
      const entry = FLOW[pos];
      if (entry === undefined) {
        pos = 0;
        continue;
      }
      if (entry.stage.kind === 'screen') {
        const exit = await runScreen(entry.stage, lead);
        const e = exit ?? { kind: 'next' as const };
        if (e.kind === 'newGame') {
          lead = null;
          beat = 0;
          pos = NEW_GAME_AT;
        } else if (e.kind === 'resume' && stored.save) {
          const s = stored.save;
          const at = FLOW.findIndex((f) => f.id === s.chapter);
          lead = s.lead;
          pos = at < 0 ? NEW_GAME_AT : at;
          beat = at < 0 ? 0 : beatIndexOf(FLOW[at]!, s.beat);
        } else if (e.kind === 'chapter') {
          const at = FLOW.findIndex((f) => f.id === e.id);
          lead = e.lead;
          pos = at < 0 ? NEW_GAME_AT : at;
          beat = 0;
        } else {
          if (e.kind === 'next' && e.lead) lead = e.lead;
          pos = nextIndex(FLOW, pos, lead);
        }
        continue;
      }
      const runLead = lead ?? 'rama';
      if (entry.id === 'vow' && beat === 0) await runFilm('passed');
      await runChapter(entry, runLead, beat);
      beat = 0;
      lead = runLead;
      pos = nextIndex(FLOW, pos, lead);
    }
  }

  // ---------------------------------------------------------------- the loop

  startLoop({
    beforeTicks: () => pollPads(d.page.latch),
    tick: (n) => {
      const input = d.page.latch.frame(n);
      lastInput = input;
      d.page.watchPause(input);
      current?.tick(input);
    },
    draw: (alpha) => {
      current?.draw(alpha);
      if (lastInput) d.view.paint(lastInput, d.page.touch.stick());
    },
    frame: () => undefined,
    paused: () => d.page.paused(),
  });

  exposeStoryHook(ui);
  await ui.splash('Aranya');
  log('splash', 'tapped');
  // The lamp film is fetched while the title loads, so it opens without a stall.
  void fetch(filmUrl('lamp')).catch(() => undefined);
  void filmPlan;
  await flow();
}

/** `window.__story` for the headless run: the journal, and the furniture's state. */
function exposeStoryHook(ui: StoryUi): void {
  (globalThis as unknown as { __story: unknown }).__story = { journal, ui };
}

async function fetchOk(url: string): Promise<Response> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status} ${res.statusText}`);
  if (res.headers.get('content-type')?.includes('text/html')) throw new Error(`${url}: not found (the server sent the page instead)`);
  return res;
}

export type { StoryAudio, StoryUi };
