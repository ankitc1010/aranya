import type { Game } from '../sim/game';
import type { WorldFrame } from '../sim/combat/world';
import type { SeamWarning } from '../sim/character';
import type { SimMetrics } from '../sim/probe';
import type { Renderer, RenderStats } from '../render/renderer';
import { COMBAT_BUTTONS, type CombatButton } from '../sim/combat/controls';
import { NO_LOOK, has, type Button, type InputFrame } from '../sim/input';
import type { Layout } from './layout';

/** The shell's half of the measurements. */
export interface ShellMetrics {
  readonly frameMs: { readonly count: number; readonly median: number; readonly p95: number };
  /**
   * Main-thread time a display frame spends in our code: pad polling, the ticks it owes and the draw. The frame
   * interval is capped by the display (16.7 ms at 60 Hz), so this is the number that shows the headroom.
   */
  readonly workMs: { readonly count: number; readonly median: number; readonly p95: number };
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
  /**
   * Every InputFrame the game has ticked on, and the indices where reset() started a segment: a replay in Node
   * (test/p1/replay.test.ts) feeds the same frames to the same world and reads the same numbers, tick by tick.
   */
  inputs(): { readonly frames: readonly InputFrame[]; readonly resets: readonly number[]; readonly reads: readonly number[] };
  /**
   * The hero as the last tick left him, for a driver to steer a script by: what he does on both tracks, where he is and
   * faces, his ground speed, the time scale and its mode, the HUD's numbers, and the other actors' places and moves.
   */
  state(): {
    readonly tick: number;
    readonly action: string;
    readonly upper: string | null | undefined;
    readonly speed: number;
    readonly pos: readonly [number, number, number];
    readonly yaw: number;
    readonly focus: { readonly mode: string; readonly scale: number };
    readonly hud: { readonly health: number; readonly meter: number; readonly lastStand: number | null; readonly label: Record<string, string | boolean>; readonly reticle: { readonly aiming: boolean; readonly target: number | null; readonly zone: string | null } };
    /** Where the camera looks, yaw with the hero's sense (toward +x positive): what the crosshair and hip fire follow. */
    readonly view: { readonly yaw: number };
    readonly others: readonly { readonly id: number; readonly pos: readonly [number, number, number]; readonly move: string; readonly upper: string | null; readonly health: number; readonly faction: string; readonly target: number | null; readonly attack: { readonly liveIn: number; readonly guard: string; readonly target: number | null } | null }[];
    readonly hero: number;
    readonly wards: readonly { readonly at: readonly [number, number, number]; readonly radius: number; readonly left: number }[];
    readonly warnings: readonly SeamWarning[];
  };
}

declare global {
  interface Window {
    __aranya?: AranyaHook | ControlsHook;
  }
}

const DT = 1 / 60;
const heroOf = (f: WorldFrame) => f.actors.find((a) => a.id === f.hero)!;

export function exposeHook(game: Game, renderer: Renderer, layout: () => Layout, frameTimes: () => readonly number[], workTimes: () => readonly number[], inputs: () => readonly InputFrame[]): void {
  let from = 0;
  const resets: number[] = [], reads: number[] = [];
  let workFrom = 0;
  const stats = (all: readonly number[]) => {
    const ms = [...all].sort((a, b) => a - b);
    const at = (q: number) => ms[Math.min(ms.length - 1, Math.floor(q * ms.length))] ?? 0;
    return { count: ms.length, median: at(0.5), p95: at(0.95) };
  };
  const hook: AranyaHook = {
    layout,
    metrics() {
      reads.push(inputs().length);
      const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      return {
        ...game.probe.read(),
        frameMs: stats(frameTimes().slice(from)),
        workMs: stats(workTimes().slice(workFrom)),
        render: { ...renderer.stats(), downloadBytes: entries.reduce((n, e) => n + e.transferSize, 0) },
      };
    },
    inputs: () => ({ frames: inputs(), resets, reads }),
    reset() {
      resets.push(inputs().length);
      from = frameTimes().length;
      workFrom = workTimes().length;
      game.probe.reset();
    },
    state() {
      const cur = heroOf(game.frames.cur), prev = heroOf(game.frames.prev);
      const dx = cur.pos[0] - prev.pos[0];
      const dz = cur.pos[2] - prev.pos[2];
      const f = game.frames.cur;
      return {
        tick: f.tick, action: cur.move, upper: cur.upper, speed: Math.hypot(dx, dz) / DT, pos: cur.pos, yaw: cur.yaw,
        focus: { mode: f.focus.mode, scale: f.focus.scale },
        hud: { health: f.hud.health, meter: f.hud.meter, lastStand: f.hud.lastStand, label: { ...f.hud.label }, reticle: { ...f.hud.reticle } },
        view: { yaw: Math.atan2(f.camera.target[0] - f.camera.eye[0], f.camera.target[2] - f.camera.eye[2]) },
        others: f.actors.filter((a) => a.id !== f.hero).map((a) => ({ id: a.id, pos: a.pos, move: a.move, upper: a.upper ?? null, health: a.health, faction: a.faction, target: a.target ?? null, attack: a.attack ?? null })),
        hero: f.hero,
        wards: f.wards.map((w) => ({ at: w.at, radius: w.radius, left: w.left })),
        warnings: game.warnings,
      };
    },
  };
  window.__aranya = hook;
}

/** An InputFrame with its bitmasks spelled as button names, so a driver needs no knowledge of the bit order. */
export interface FrameView {
  readonly tick: number;
  readonly stick: readonly [number, number];
  readonly sprint: InputFrame['sprint'];
  readonly look: InputFrame['look'];
  readonly held: readonly Button[];
  readonly pressed: readonly Button[];
  readonly released: readonly Button[];
}

/**
 * `window.__aranya` in `?controls` mode, where there is no game. `log` holds every frame that carried news since
 * `clear()`: a changed stick, sprint, look or held set, or any press or release edge. The controls proof reads it, so it
 * sees a tap that began and ended inside one tick.
 */
export interface ControlsHook {
  layout(): Layout;
  frame(): FrameView;
  log(): readonly FrameView[];
  clear(): void;
}

export interface FrameLog {
  push(f: InputFrame): void;
  last(): InputFrame;
  all(): readonly InputFrame[];
  clear(): void;
}

export function createFrameLog(): FrameLog {
  const rows: InputFrame[] = [];
  let last: InputFrame = { tick: -1, stick: [0, 0], sprint: 'off', look: NO_LOOK, held: 0 as InputFrame['held'], pressed: 0 as InputFrame['pressed'], released: 0 as InputFrame['released'] };
  let kept = last;
  return {
    push(f) {
      last = f;
      const moved = f.look.drag[0] !== 0 || f.look.drag[1] !== 0 || f.look.rate[0] !== kept.look.rate[0] || f.look.rate[1] !== kept.look.rate[1];
      const news = f.pressed !== 0 || f.released !== 0 || f.held !== kept.held || f.sprint !== kept.sprint || moved || f.stick[0] !== kept.stick[0] || f.stick[1] !== kept.stick[1];
      if (!news) return;
      kept = f;
      rows.push(f);
      if (rows.length > 4000) rows.shift();
    },
    last: () => last,
    all: () => rows,
    clear() {
      rows.length = 0;
    },
  };
}

const NAMES = Object.keys(COMBAT_BUTTONS) as readonly CombatButton[];

function view(f: InputFrame): FrameView {
  const names = (set: InputFrame['held']) => NAMES.filter((b) => has(set, b));
  return { tick: f.tick, stick: f.stick, sprint: f.sprint, look: f.look, held: names(f.held), pressed: names(f.pressed), released: names(f.released) };
}

export function exposeControlsHook(layout: () => Layout, log: FrameLog): void {
  window.__aranya = { layout, frame: () => view(log.last()), log: () => log.all().map(view), clear: log.clear };
}
