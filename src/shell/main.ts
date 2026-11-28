import { parseCharacter, type SeamError } from '../sim/character';
import { createGame } from '../sim/game';
import { createLatch } from '../sim/input';
import type { Cue } from '../sim/mechanic';
import { createRenderer } from '../render/renderer';
import { attachKeys, attachTouch, createHaptics, pollPads } from './devices';
import { exposeHook } from './hook';
import { layout, type Layout } from './layout';
import { startLoop } from './loop';
import { pickStage } from './stages';

/**
 * Boot. The whole wiring of the game is this file; every call below is one module's public door.
 * A character that fails the seam stops here with a card naming the file and each error, and the game does not start.
 */
async function boot(): Promise<void> {
  const { stage } = pickStage(location.search);
  const file = stage.hero.file;
  const [glb, sidecar] = await Promise.all([bytes(`chars/${file}.glb`), json(`chars/${file}.json`)]);

  const parsed = await parseCharacter(glb, sidecar, stage.hero.clips);
  if (!parsed.ok) return showSeamCard(file, parsed.errors);

  const game = await createGame(stage, parsed.value, parsed.warnings);
  const canvas = must<HTMLCanvasElement>('#game');
  const renderer = await createRenderer(canvas, stage, game.world, { glb, character: parsed.value });

  const latch = createLatch();
  const haptics = createHaptics();
  let current: Layout = layout(viewport());
  const relayout = () => {
    current = layout(viewport());
    placeControls(current);
    if (current.kind === 'landscape') renderer.resize(current.game.w, current.game.h);
  };
  addEventListener('resize', relayout);
  relayout();
  attachTouch(must('#controls'), latch, () => current, haptics);
  attachKeys(window, latch);

  const cues: Cue[] = [];
  const frameTimes: number[] = [];
  startLoop({
    beforeTicks: () => pollPads(latch),
    tick: (n) => {
      game.tick(latch.frame(n));
      cues.push(...game.frames.cur.cues);
    },
    draw: (alpha) => {
      renderer.draw(game.frames, alpha, cues);
      for (const c of cues) if (c.kind === 'vibrate') haptics.pulse(c.ms);
      cues.length = 0;
    },
    frame: (ms) => frameTimes.push(ms),
    paused: () => current.kind === 'portrait' || document.hidden,
  });

  if (new URLSearchParams(location.search).has('probe')) exposeHook(game, renderer, () => current, () => frameTimes);
}

declare function bytes(url: string): Promise<ArrayBuffer>;
declare function json(url: string): Promise<unknown>;
declare function must<T extends HTMLElement = HTMLElement>(selector: string): T;
declare function viewport(): import('./layout').Viewport;
/** Positions the drawn controls from `l.controls`, or shows the turn-the-phone prompt. */
declare function placeControls(l: Layout): void;
declare function showSeamCard(file: string, errors: readonly SeamError[]): void;

void boot();
