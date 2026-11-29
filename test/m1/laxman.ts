import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCharacter, type Character } from '../../src/sim/character';
import type { Window } from '../../src/sim/combat/moves';
import { MOVE } from '../../src/sim/move';
import type { SlideGroup } from '../../src/sim/probe';
import kit from '../../src/heroes/laxman-combat';
import { dirAt, rad, seq, type Cue, type Hero } from './harness';

/** Laxman's shipped file, assets/chars/laxman.*, parsed as the game parses it, and its sidecar as read (for the clips' own numbers). */
export async function loadLaxman(): Promise<{ ch: Character; sidecar: { clips: Record<string, { planted: boolean | null; maxPlantedSlideCm?: number }> } }> {
  const dir = join(import.meta.dirname, '..', '..', 'assets', 'chars');
  const b = readFileSync(join(dir, 'laxman.glb'));
  const sidecar = JSON.parse(readFileSync(join(dir, 'laxman.json'), 'utf8'));
  const r = await parseCharacter(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), sidecar, {});
  if (!r.ok) throw new Error(`laxman does not load: ${JSON.stringify(r.errors)}`);
  return { ch: r.value, sidecar };
}

type MoveId = keyof typeof kit.moves;
type Def = (typeof kit.moves)[MoveId];
const moves: Readonly<Record<string, Def>> = kit.moves;
const ids = Object.keys(moves);

/** His kit's moves and his `kit.locomotion` merged over P1's tuning. A move that hits counts as an attack for the probe, a reaction as a hurt. */
export const hero: Hero = {
  moves,
  tuning: { ...MOVE, ...kit.locomotion },
  group: (id): SlideGroup => (forced.has(id) ? 'hurt' : (moves[id]?.hits?.length ?? 0) > 0 ? 'attack' : 'dash'),
};

/** The moves nothing in his own hands starts: what vitals and incoming hits force. */
const forced: ReadonlySet<string> = new Set([...Object.values(kit.reactions), kit.death, kit.lastStand, ...Object.values(kit.guarded), kit.down]);

export const DIR_DEG = { f: 0, l: 90, b: 180, r: -90 } as const;
const HOLD = 0.5;
const LEAD = 0.8;

const snake = (tag: string) => tag.slice(tag.indexOf('.') + 1).replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const length = (id: string) => moves[id]!.phases.reduce((s, p) => s + p.dur, 0);
const isBody = (id: string) => moves[id]!.track === 'body';
/** Every body move in the kit. */
export const bodyIds: readonly string[] = ids.filter(isBody);

/** The time into a move at which a window opens. */
function opensAt(id: string, w: Window): number {
  if (w === 'any') return 0;
  let at = 0;
  for (const p of moves[id]!.phases) {
    if (p.name === w[0][0]) return at + w[0][1] * p.dur;
    at += p.dur;
  }
  throw new Error(`${id} has no phase ${w[0][0]}`);
}

/** The body moves that cut `id`, or follow it on their own, in the order the kit lists them. */
const successors = (id: string): { to: string; auto: boolean }[] => [
  ...Object.keys(moves[id]!.cancels).filter(isBody).map((to) => ({ to, auto: false })),
  ...(moves[id]!.then ? [{ to: moves[id]!.then!, auto: true }] : []),
];

/** Where each body move can be reached from: a starter, or the shortest chain of cancels and follow-ons from one. */
function routes(): ReadonlyMap<string, readonly { id: string; auto: boolean }[]> {
  const found = new Map<string, readonly { id: string; auto: boolean }[]>();
  const queue: string[] = [];
  for (const id of ids.filter((i) => isBody(i) && (Object.hasOwn(kit.fromLocomotion, i) || forced.has(i)))) {
    found.set(id, [{ id, auto: false }]);
    queue.push(id);
  }
  while (queue.length > 0) {
    const from = queue.shift()!;
    for (const { to, auto } of successors(from)) {
      if (found.has(to)) continue;
      found.set(to, [...found.get(from)!, { id: to, auto }]);
      queue.push(to);
    }
  }
  for (const id of ids.filter(isBody)) if (!found.has(id)) found.set(id, [{ id, auto: false }]);
  return found;
}

/** Seconds from a move's start to the end of everything it runs on its own: follow-ons, but not a hold, which waits for a cut. */
function chainLength(id: string): number {
  const d = moves[id]!;
  if (d.then && moves[d.then]!.holds) throw new Error(`${id} is followed by the holding move ${d.then}: the registry does not play that`);
  return length(id) + (d.then && !d.holds ? chainLength(d.then) : 0);
}

/** What takes a holding move on: its follow-on, else the first body move that can cut it; none ends the run (death). */
const exitOf = (id: string): string | undefined => moves[id]!.then ?? Object.keys(moves[id]!.cancels).find(isBody);

export interface Entry {
  readonly name: string;
  readonly script: ReturnType<typeof seq>['script'];
  readonly seconds: number;
}

/** Whether the file has a clip of the move's own, plain or directional. */
export function hasClip(ch: Character, id: string): boolean {
  const n = snake(moves[id]!.motion.tag);
  return [n, ...['f', 'fl', 'l', 'bl', 'b', 'br', 'r', 'fr'].map((d) => `${n}_${d}`)].some((c) => ch.clips[c] != null);
}

export interface Registry {
  readonly entries: readonly Entry[];
  /** Body move ids with a scenario, and each one's note when skipped. */
  readonly covered: ReadonlySet<string>;
  readonly skipped: ReadonlyMap<string, string>;
  /** Moves a scenario plays through a route of others, by move: the path it plays. */
  readonly routes: ReadonlyMap<string, string>;
}

/**
 * One entry-and-exit scenario for every body move in the kit, and for each direction its clips are baked in: a run, the
 * chain of cancels that reaches the move (strike1, strike2, strike3, strike4 for the fourth strike), the move run
 * out, and the run again. Directional moves go toward each of their variants with the stick held that way, and a
 * reaction is hit from the side its variant names. `strafeRun` and `sprint` are the loops' and the kit's speeds.
 */
export function registry(ch: Character, speeds: { strafeRun: number }, opts: { runProcedural?: boolean } = {}): Registry {
  const route = routes();
  const entries: Entry[] = [];
  const covered = new Set<string>(), skipped = new Map<string, string>(), via = new Map<string, string>();
  const seen = new Set<string>();
  for (const id of ids.filter(isBody)) {
    const m = moves[id]!;
    if (!hasClip(ch, id) && m.motion.fallback === 'procedural' && !opts.runProcedural) {
      skipped.set(id, `no clip ${snake(m.motion.tag)} and the fallback is procedural`);
      continue;
    }
    const path = route.get(id)!;
    const started = path.filter((p) => !p.auto).map((p) => p.id);
    if (path.length > 1) via.set(id, path.map((p) => (p.auto ? `(${p.id})` : p.id)).join(' > '));
    covered.add(id);
    const sprinting = Object.hasOwn(kit.fromLocomotion, started[0]!) && kit.fromLocomotion[started[0]! as MoveId] === 'sprinting';
    const dirs = (m.motion.variants ?? ['f']) as readonly (keyof typeof DIR_DEG)[];
    const modes = sprinting ? (['sprint'] as const) : (['strafe', 'run'] as const);
    for (const mode of modes) {
      for (const v of mode === 'run' ? dirs.slice(0, 1) : dirs) {
        const key = `${started.join('>')}|${mode}|${v}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const react = forced.has(started[0]!);
        const speed = mode === 'sprint' ? hero.tuning.sprint : mode === 'run' ? hero.tuning.run : speeds.strafeRun;
        const aim = mode === 'strafe' ? { aim: 0 } : {};
        const base: Cue = { stick: dirAt(0), speed, ...aim, ...(mode === 'sprint' ? { stance: 'sprint' as const } : {}) };
        const toward = dirAt(rad(DIR_DEG[v] + (react ? 180 : 0)));
        const cueFor = (move: string): Cue => (react ? { stick: dirAt(0), speed: 0, ...aim, start: move, toward } : { stick: dirAt(rad(DIR_DEG[v])), speed: mode === 'strafe' ? hero.tuning.run : speed, ...aim, ...(mode === 'sprint' ? { stance: 'sprint' as const } : {}), start: move, toward });
        const lead = mode === 'strafe' ? LEAD : 1.5;
        const segs: (readonly [number, Cue])[] = [[lead, base]];
        started.forEach((s, k) => {
          const next = started[k + 1];
          if (next) segs.push([opensAt(s, (moves[s]!.cancels as Readonly<Record<string, Window>>)[next]!), cueFor(s)]);
        });
        let tail = true;
        let cur = started[started.length - 1]!;
        let cue = cueFor(cur);
        for (;;) {
          if (!moves[cur]!.holds) {
            segs.push([chainLength(cur), cue]);
            break;
          }
          segs.push([length(cur) + HOLD, cue]);
          const ex = exitOf(cur);
          if (!ex) { tail = false; break; }
          cur = ex;
          cue = cueFor(cur);
        }
        if (tail) segs.push([LEAD, base]);
        const s = seq(...segs);
        const way = started.length > 1 ? ` via ${started.slice(0, -1).join(' > ')}` : '';
        entries.push({ name: `${id}${way} ${mode} ${react ? 'hit from' : 'toward'} ${v}`, script: s.script, seconds: s.seconds });
      }
    }
  }
  return { entries, covered, skipped, routes: via };
}

/** Each upper move held over a strafe to his left and over a run, then let go. A held phase waits HOLD seconds. */
export function upperEntries(ch: Character, speeds: { strafeRun: number }, opts: { runProcedural?: boolean } = {}): { entries: Entry[]; skipped: Map<string, string> } {
  const entries: Entry[] = [], skipped = new Map<string, string>();
  for (const id of ids.filter((i) => !isBody(i))) {
    if (!hasClip(ch, id) && moves[id]!.motion.fallback === 'procedural' && !opts.runProcedural) {
      skipped.set(id, `no clip ${snake(moves[id]!.motion.tag)} and the fallback is procedural`);
      continue;
    }
    const long = length(id) + (moves[id]!.holds ? HOLD : 0);
    for (const [what, over, lead] of [['a strafe to his left', { stick: dirAt(rad(90)), speed: speeds.strafeRun, aim: 0 }, 0.5], ['a run', { stick: dirAt(0), speed: hero.tuning.run }, 1.5]] as const) {
      const s = seq([lead, over], [long, { ...over, upper: id }], [0.5, { ...over, upper: null }], [0.5, over]);
      entries.push({ name: `${id} over ${what}`, script: s.script, seconds: s.seconds });
    }
  }
  return { entries, skipped };
}
