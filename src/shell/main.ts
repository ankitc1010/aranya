import { createLatch, type InputFrame } from '../sim/input';
import type { SeamError } from '../sim/character';
import type { Cue } from '../sim/mechanic';
import type { CombatCue } from '../sim/combat/world';
import { attachKeys, attachTouch, createHaptics, pollPads, type Haptics } from './devices';
import { createFrameLog, exposeControlsHook, exposeHook } from './hook';
import { layout, type Layout } from './layout';
import { startLoop } from './loop';
import { createView, viewport, type View } from './view';

/**
 * Boot. The whole wiring of the game is this file; every call below is one module's public door.
 * `?controls` boots the page, layout and devices without the game and shows the live InputFrame, so the controls
 * can be proven alone. A character that fails the seam, or any other boot failure, stops with a card and the game
 * does not start.
 */
const view = createView();
const params = new URLSearchParams(location.search);

/** The page half of both modes: layout, the three device readers, and a handler for each new layout. */
function mountControls(onLayout: (l: Layout) => void) {
  const latch = createLatch();
  const haptics: Haptics = createHaptics();
  let current: Layout = layout(viewport());
  const relayout = () => {
    current = layout(viewport());
    view.place(current);
    onLayout(current);
  };
  addEventListener('resize', relayout);
  relayout();
  attachTouch(document.querySelector<HTMLElement>('#controls')!, latch, () => current, haptics);
  attachKeys(window, latch);
  return { latch, haptics, layout: () => current };
}

function bootControls(): void {
  const page = mountControls(() => undefined);
  const log = createFrameLog();
  let shown: InputFrame | null = null;
  startLoop({
    beforeTicks: () => pollPads(page.latch),
    tick: (n) => log.push(page.latch.frame(n)),
    draw: () => {
      const f = log.last();
      if (f === shown || f.tick < 0) return;
      shown = f;
      view.paint(f);
      view.readout(f);
    },
    frame: () => undefined,
    paused: () => page.layout().kind === 'portrait' || document.hidden,
  });
  exposeControlsHook(page.layout, log);
}

async function bootGame(): Promise<void> {
  // The controls come up before the downloads, so the page is never blank while the game loads.
  let onLayout: (l: Layout) => void = () => undefined;
  const page = mountControls((l) => onLayout(l));
  const [{ parseCharacter }, { createGame }, { createRenderer }, { pickStage }] = await Promise.all([
    import('../sim/character'),
    import('../sim/game'),
    import('../render/renderer'),
    import('./stages'),
  ]);
  const { stage } = pickStage(location.search);
  const file = stage.hero.file;
  const [glb, sidecar] = await Promise.all([bytes(`chars/${file}.glb`), json(`chars/${file}.json`)]);

  const parsed = await parseCharacter(glb, sidecar, stage.hero.clips);
  if (!parsed.ok) return showSeamCard(file, parsed.errors);

  const game = await createGame(stage, parsed.value, parsed.warnings);
  const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
  const renderer = await createRenderer(canvas, stage, game.world, { glb, character: parsed.value });

  onLayout = (l) => {
    if (l.kind === 'landscape') renderer.resize(l.game.w, l.game.h);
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
  startLoop({
    beforeTicks: () => {
      workFrom = performance.now();
      pollPads(page.latch);
    },
    tick: (n) => {
      input = page.latch.frame(n);
      if (keep) inputs.push(input);
      game.tick(input);
      cues.push(...game.frames.cur.cues);
    },
    draw: (alpha) => {
      renderer.draw(game.frames, alpha, cues);
      for (const c of cues) if (c.kind === 'vibrate') page.haptics.pulse(c.ms);
      cues.length = 0;
      if (input) view.paint(input);
      workTimes.push(performance.now() - workFrom);
    },
    frame: (ms) => frameTimes.push(ms),
    paused: () => page.layout().kind === 'portrait' || document.hidden,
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

if (params.has('controls')) {
  bootControls();
} else {
  bootGame().catch(fail);
}
