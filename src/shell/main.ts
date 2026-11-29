import { hasVerb, createLatch, type InputFrame } from '../sim/input';
import type { Character, SeamError } from '../sim/character';
import type { Cue } from '../sim/mechanic';
import type { CombatCue } from '../sim/combat/world';
import { attachKeys, attachMouse, attachTouch, createHaptics, pollPads, type Haptics } from './devices';
import { createFrameLog, exposeControlsHook, exposeHook } from './hook';
import { layout, type Layout } from './layout';
import { startLoop } from './loop';
import { loadSettings, saveSettings, type Settings } from './settings';
import { createView, viewport } from './view';

/**
 * Boot. The whole wiring of the game is this file; every call below is one module's public door.
 * `?controls` boots the page, layout and devices without the game and shows the live InputFrame, so the controls
 * can be proven alone. A character that fails the seam, or any other boot failure, stops with a card and the game
 * does not start.
 */
const view = createView();
const params = new URLSearchParams(location.search);
/** A locked sprint that has covered under 2 cm a tick for half a second means the hero ran into something: the lock lets go. */
const STOPPED_STEP = 0.02;
const LOCK_STILL_TICKS = 30;

/** The page half of both modes: settings, layout, the device readers, and a handler for each new layout and each settings change. */
function mountControls(onLayout: (l: Layout) => void, onSettings: (s: Settings) => void) {
  const latch = createLatch();
  const haptics: Haptics = createHaptics();
  let settings = loadSettings();
  view.opacity(settings.opacity);
  let current: Layout = layout(viewport(), { leftHanded: settings.leftHanded });
  const relayout = () => {
    current = layout(viewport(), { leftHanded: settings.leftHanded });
    view.place(current);
    onLayout(current);
  };
  addEventListener('resize', relayout);
  relayout();
  const root = document.querySelector<HTMLElement>('#controls')!;
  const touch = attachTouch(root, latch, () => current, haptics);
  attachMouse(root, latch, () => current);
  attachKeys(window, latch);

  // The key that closes the panel is also a pause press the latch still holds; the next tick must not reopen it.
  let skipPause = false;
  const apply = (s: Settings) => {
    settings = s;
    saveSettings(s);
    view.opacity(s.opacity);
    relayout();
    onSettings(s);
  };
  const close = () => {
    skipPause = true;
  };
  addEventListener('keydown', (e) => {
    if (view.settings.isOpen() && (e.code === 'Escape' || e.code === 'Enter')) view.settings.close();
  });
  return {
    latch,
    haptics,
    touch,
    layout: () => current,
    settings: () => settings,
    /** Opens the settings panel on a pause press, once per press. */
    watchPause(f: InputFrame) {
      const skip = skipPause;
      skipPause = false;
      if (!skip && hasVerb(f.pressed, 'pause')) view.settings.open(settings, apply, close);
    },
    paused: () => current.kind === 'portrait' || document.hidden || view.settings.isOpen(),
  };
}

function bootControls(): void {
  const page = mountControls(() => undefined, () => undefined);
  const log = createFrameLog();
  let shown: InputFrame | null = null;
  startLoop({
    beforeTicks: () => pollPads(page.latch),
    tick: (n) => {
      const f = page.latch.frame(n);
      page.watchPause(f);
      log.push(f);
    },
    draw: () => {
      const f = log.last();
      if (f === shown || f.tick < 0) return;
      shown = f;
      view.paint(f, page.touch.stick());
      view.readout(f);
    },
    frame: () => undefined,
    paused: page.paused,
  });
  exposeControlsHook(page.layout, log);
}

async function bootGame(): Promise<void> {
  // The controls come up before the downloads, so the page is never blank while the game loads.
  let onLayout: (l: Layout) => void = () => undefined;
  let onSettings: (s: Settings) => void = () => undefined;
  const page = mountControls((l) => onLayout(l), (s) => onSettings(s));
  const [{ parseCharacter }, { createGame, heroOf }, { createRenderer }, { pickStage }, { FOE_CLIPS }] = await Promise.all([
    import('../sim/character'),
    import('../sim/game'),
    import('../render/renderer'),
    import('./stages'),
    import('../sim/combat/foe'),
  ]);
  const { stage } = pickStage(location.search);
  const file = stage.heroes[0].file;
  const [glb, sidecar] = await Promise.all([bytes(`chars/${file}.glb`), json(`chars/${file}.json`)]);

  const parsed = await parseCharacter(glb, sidecar, stage.heroes[0].clips);
  if (!parsed.ok) return showSeamCard(file, parsed.errors);
  // His brother, parsed at the same door with his own clip needs.
  const brothers = new Map<string, { readonly glb: ArrayBuffer; readonly character: Character }>();
  for (const h of stage.heroes.slice(1)) {
    const [bin, car] = await Promise.all([bytes(`chars/${h.file}.glb`), json(`chars/${h.file}.json`)]);
    const p = await parseCharacter(bin, car, h.clips);
    if (!p.ok) return showSeamCard(h.file, p.errors);
    brothers.set(h.file, { glb: bin, character: p.value as unknown as Character });
  }

  // Every model the encounter names, parsed at the same door as the hero's, with the demons' clip needs.
  const models = [...new Set([
    ...(stage.encounter?.waves.flatMap((w) => w.spawns.map((s) => s.category.model)) ?? []),
    ...stage.mechanics.flatMap((m) => (m.actors ?? []).map((a) => a.file)),
  ])].filter((m) => m !== file && !brothers.has(m));
  const demons = new Map<string, { readonly glb: ArrayBuffer; readonly character: Character }>();
  for (const [model, bin, car] of await Promise.all(models.map(async (m) => [m, ...(await Promise.all([bytes(`chars/${m}.glb`), json(`chars/${m}.json`)]))] as const))) {
    const p = await parseCharacter(bin as ArrayBuffer, car, FOE_CLIPS);
    if (!p.ok) return showSeamCard(model, p.errors);
    demons.set(model, { glb: bin as ArrayBuffer, character: p.value as unknown as Character });
  }

  // `?probe&heroHealth=N` is a measurement's hero (test/f1/perf-window.mjs), never the game's.
  const heroHealth = params.has('probe') && params.has('heroHealth') ? Number(params.get('heroHealth')) : undefined;
  const game = await createGame(stage, parsed.value, parsed.warnings, new Map([...demons, ...brothers].map(([k, v]) => [k, v.character])), page.settings(), heroHealth === undefined || !Number.isFinite(heroHealth) ? {} : { heroHealth });
  onSettings = (s) => game.configure(s);
  const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
  const renderer = await createRenderer(canvas, stage, game.world, { glb, character: parsed.value }, demons, brothers);
  renderer.setDynamicResolution(page.settings().dynamicResolution);
  onSettings = (s) => {
    game.configure(s);
    renderer.setDynamicResolution(s.dynamicResolution);
  };

  onLayout = (l) => {
    if (l.kind === 'landscape') renderer.resize(l.screen.w, l.screen.h);
  };
  onLayout(page.layout());

  const cues: (Cue | CombatCue)[] = [];
  const frameTimes: number[] = [];
  const workTimes: number[] = [];
  let workFrom = 0;
  let input: InputFrame | null = null;
  // Every frame the game ticked on, kept with ?probe so a run can be replayed tick for tick in Node.
  const inputs: InputFrame[] = [];
  const keep = params.has('probe');
  const stopped = (f: typeof game.frames) => Math.hypot(heroOf(f.cur).pos[0] - heroOf(f.prev).pos[0], heroOf(f.cur).pos[2] - heroOf(f.prev).pos[2]) < STOPPED_STEP;
  let still = 0;
  startLoop({
    beforeTicks: () => {
      workFrom = performance.now();
      pollPads(page.latch);
    },
    tick: (n) => {
      input = page.latch.frame(n);
      page.watchPause(input);
      if (keep) inputs.push(input);
      game.tick(input);
      cues.push(...game.frames.cur.cues);
      still = input.sprint === 'locked' && stopped(game.frames) ? still + 1 : 0;
      if (still > LOCK_STILL_TICKS) page.touch.breakLock();
    },
    draw: (alpha) => {
      renderer.draw(game.frames, alpha, cues);
      for (const c of cues) if (c.kind === 'vibrate') page.haptics.pulse(c.ms);
      cues.length = 0;
      if (input) view.paint(input, page.touch.stick());
      view.hud(game.frames.cur.hud, game.frames.cur.focus.mode);
      workTimes.push(performance.now() - workFrom);
    },
    frame: (ms) => frameTimes.push(ms),
    paused: page.paused,
  });

  if (params.has('probe')) exposeHook(game, renderer, page.layout, () => frameTimes, () => workTimes, () => inputs);
}

async function bytes(url: string): Promise<ArrayBuffer> {
  return (await fetchOk(url)).arrayBuffer();
}

async function json(url: string): Promise<unknown> {
  return (await fetchOk(url)).json();
}

async function fetchOk(url: string): Promise<Response> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status} ${res.statusText}`);
  if (res.headers.get('content-type')?.includes('text/html')) throw new Error(`${url}: not found (the server sent the page instead)`);
  return res;
}

function showSeamCard(file: string, errors: readonly SeamError[]): void {
  view.card(`${file} does not load`, errors.map((e) => JSON.stringify(e)).join('\n'));
}

function fail(e: unknown): void {
  const err = e instanceof Error ? e : new Error(String(e));
  view.card('The game did not start', err.stack ?? err.message);
  console.error(err);
}

/** The story (S2's src/story/boot.ts): the title to the vow. `?stage=` and `?probe` boot one combat stage as before. */
async function bootStoryMode(): Promise<void> {
  const hooks = { layout: (_: Layout) => undefined as void, settings: (_: Settings) => undefined as void };
  const page = mountControls((l) => hooks.layout(l), (s) => hooks.settings(s));
  const { bootStory } = await import('../story/boot');
  await bootStory({ view, page, hooks });
}

if (params.has('controls')) {
  bootControls();
} else if (params.has('stage') || params.has('probe')) {
  bootGame().catch(fail);
} else {
  bootStoryMode().catch(fail);
}
