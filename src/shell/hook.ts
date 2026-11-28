import type { Action } from '../sim/hero';
import type { Game } from '../sim/game';
import type { SeamWarning } from '../sim/character';
import type { SimMetrics } from '../sim/probe';
import type { Renderer, RenderStats } from '../render/renderer';
import type { Layout } from './layout';

/** The shell's half of the measurements. */
export interface ShellMetrics {
  readonly frameMs: { readonly count: number; readonly median: number; readonly p95: number };
  readonly render: RenderStats & {
    /** Sum of transferSize over performance's resource entries: what the phone downloaded. */
    readonly downloadBytes: number;
  };
}

export type Metrics = SimMetrics & ShellMetrics;

/**
 * `window.__aranya`, present with `?probe`. The headless driver reads the control rects from `layout()`, presses
 * them with CDP touch events, and reads `metrics()`. Beyond `reset()` between segments it never calls into the game,
 * so what it measures is what a thumb gets.
 */
export interface AranyaHook {
  layout(): Layout;
  metrics(): Metrics;
  reset(): void;
  state(): { readonly tick: number; readonly action: Action['kind']; readonly speed: number; readonly warnings: readonly SeamWarning[] };
}

export function exposeHook(game: Game, renderer: Renderer, layout: () => Layout, frameTimes: () => readonly number[]): void {
  throw new Error('not implemented');
}
