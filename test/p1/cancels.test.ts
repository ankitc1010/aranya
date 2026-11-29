import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import ram from '../../src/heroes/ram-combat';
import { checkKit, initAct, markTime, stepAct, type ActCtx, type ActState, type Running } from '../../src/sim/combat/moves';
import type { Intent, Vitals } from '../../src/sim/combat/actor';
import type { Vec3 } from '../../src/sim/math';

/**
 * Every cell of DESIGN_COMBAT.md's cancel table, read from the doc itself, run against Ram's kit through stepAct. A
 * cell is legal inside its window and buffered outside it; a blank cell never starts; "upper free" runs beside the
 * body move; "body" starts the body move and keeps the upper one only if that body move frees the upper track; the
 * free column ends the body move on a pushed stick.
 */
type Move = keyof typeof ram.moves;
const DT = 1 / 60;

function readTable(): { cols: string[]; rows: { from: string; cells: string[] }[] } {
  const doc = readFileSync(resolve(import.meta.dirname, '..', '..', 'docs', 'DESIGN_COMBAT.md'), 'utf8').split('\n');
  const head = doc.findIndex((l) => l.startsWith('| From \\ into'));
  const split = (l: string) => l.split('|').slice(1, -1).map((c) => c.trim());
  const cols = split(doc[head]!).slice(1);
  const rows: { from: string; cells: string[] }[] = [];
  for (let i = head + 2; doc[i]?.startsWith('|'); i += 1) {
    const [from, ...cells] = split(doc[i]!);
    rows.push({ from: from!, cells });
  }
  return { cols, rows };
}

/** The row's running move: the first word, so "knockdown, then getUp" is knockdown and "staff, then staff2" is staff. */
const rowMove = (from: string): Move | 'locomotion' => from.split(/[ ,(]/)[0] as Move | 'locomotion';
const colMove = (col: string): Move => (col === 'cover' ? 'coverEnter' : (col as Move));

const UP: Vitals = { health: 100, poise: 60, lastHit: -Infinity, state: { kind: 'up' } };
const vitalsFor = (row: Move | 'locomotion'): Vitals =>
  row === 'lastStand' ? { ...UP, health: 0, state: { kind: 'lastStand', by: 2 as never, until: 99 } } : row === 'death' ? { ...UP, health: 0, state: { kind: 'dead', at: 0 } } : UP;

const run = (move: Move, t: number): Running<Move> => ({ move, t: t - DT, instance: 7, dir: [0, 1], struck: [], speed: 0 });
const isUpper = (m: Move | 'locomotion') => m !== 'locomotion' && ram.moves[m].track === 'upper';

interface Setup {
  readonly row: Move | 'locomotion';
  /** The row move's time when the want is read. */
  readonly t: number;
  readonly want: Move | null;
  readonly sprint?: boolean;
  readonly pushed?: boolean;
}

function step(x: Setup) {
  const row = x.row;
  const holding = true;
  const drawn: Running<Move> = run('draw', 0.46 + DT);
  let s: ActState<Move> = initAct<Move>();
  if (row !== 'locomotion') s = isUpper(row) ? { ...s, upper: run(row, x.t) } : { ...s, body: run(row, x.t) };
  // A release needs a draw on the upper track; a body row that frees the upper track can carry one.
  if (x.want === 'release' && row !== 'locomotion' && !isUpper(row) && ram.moves[row].upper === 'free') s = { ...s, upper: drawn };
  const intent: Intent<Move> = {
    move: { dir: x.pushed ? [0, 1] : [0, 0], speed: x.pushed ? 5.6 : 0, stance: x.sprint === false ? 'stand' : 'sprint' },
    aim: null, want: x.want, holding, target: null,
  };
  const ctx: ActCtx<Move> = {
    kit: ram, intent, incoming: [], vitals: vitalsFor(row),
    body: { pos: [0, 0, 0], vel: [0, 0, 7.8] as Vec3, facing: 0, facingVel: 0, grounded: row !== 'jump', cover: null },
    dt: { body: DT, upper: DT }, time: 10, tick: 600, target: null, landed: [],
  };
  return { before: s, out: stepAct(s, ctx) };
}

const startedMove = (o: ReturnType<typeof step>, m: Move) => o.out.events.some((e) => e.kind === 'started' && e.ref.move === m);

/** Times inside and just outside a cell's window, in the row move's own time. */
function times(row: Move, cell: string): { inside: number[]; outside: number[] } {
  const phases = ram.moves[row].phases;
  const end = phases.reduce((n, p) => n + p.dur, 0);
  const m = /^(\w+) ([\d.]+)$/.exec(cell);
  if (m) {
    const at = markTime(phases, [m[1]!, Number(m[2])]);
    return { inside: [at + 0.004, Math.min(end, at + 0.03)], outside: at > 0.03 ? [at - 0.02] : [] };
  }
  return { inside: [0, end / 2], outside: [] };
}

const { cols, rows } = readTable();

describe('the cancel table, read from DESIGN_COMBAT.md', () => {
  it('has the rows and columns the kit names', () => {
    expect(cols).toEqual(['roll', 'dive', 'slide', 'vault', 'jump', 'cover', 'draw', 'release', 'quickDraw', 'staff', 'free']);
    for (const r of rows) {
      const m = rowMove(r.from);
      expect(m === 'locomotion' || m in ram.moves, r.from).toBe(true);
    }
    expect(rows.length).toBe(16);
  });

  it('the kit passes checkKit', () => {
    expect(checkKit(ram, 'ram-combat.ts')).toEqual([]);
  });

  for (const r of rows) {
    const row = rowMove(r.from);
    r.cells.forEach((cell, i) => {
      const col = cols[i]!;
      const label = `${r.from} -> ${col}: "${cell || 'never'}"`;

      if (col === 'free') {
        if (row === 'locomotion' || isUpper(row) || cell === '-') return;
        it(label, () => {
          if (cell === 'leave') {
            expect(ram.moves.cover.cancels.coverLeave).toBe('any');
            expect(startedMove(step({ row, t: 0, want: 'coverLeave' }), 'coverLeave')).toBe(true);
            return;
          }
          if (cell === 'forced by vitals') {
            const held = step({ row, t: 0.3, want: null, pushed: true });
            expect(held.out.state.body?.move).toBe('lastStand');
            return;
          }
          if (cell === '') {
            const phases = ram.moves[row].phases;
            const mid = phases.reduce((n, p) => n + p.dur, 0) / 2;
            expect(step({ row, t: mid, want: null, pushed: true }).out.state.body?.move).toBe(row);
            return;
          }
          const { inside, outside } = times(row, cell);
          for (const t of inside.slice(0, 1)) expect(step({ row, t, want: null, pushed: true }).out.state.body, `t ${t}`).toBeNull();
          for (const t of outside) expect(step({ row, t, want: null, pushed: true }).out.state.body?.move, `t ${t}`).toBe(row);
        });
        return;
      }

      const want: Move = row === 'staff' && col === 'staff' ? 'staff2' : colMove(col);
      it(label, () => {
        if (row === 'locomotion') {
          if (cell === '') return expect(startedMove(step({ row, t: 0, want }), want)).toBe(false);
          if (cell === 'sprint') {
            expect(startedMove(step({ row, t: 0, want, sprint: true }), want)).toBe(true);
            expect(startedMove(step({ row, t: 0, want, sprint: false }), want)).toBe(false);
            return;
          }
          return expect(startedMove(step({ row, t: 0, want }), want)).toBe(true);
        }
        if (cell === 'body') {
          const o = step({ row, t: 0.05, want });
          expect(startedMove(o, want)).toBe(true);
          expect(o.out.state.body?.move).toBe(want);
          const frees = ram.moves[want].upper === 'free';
          expect(o.out.state.upper?.move ?? null).toBe(frees ? row : null);
          return;
        }
        if (cell === 'upper free') {
          const o = step({ row, t: 0.05, want });
          expect(startedMove(o, want)).toBe(true);
          expect(o.out.state.body?.move).toBe(row);
          expect(o.out.state.upper?.move).toBe(want);
          return;
        }
        if (cell === '') {
          const end = ram.moves[row].phases.reduce((n, p) => n + p.dur, 0);
          for (const t of [0, end / 3, (2 * end) / 3]) {
            const o = step({ row, t, want });
            expect(startedMove(o, want), `t ${t}`).toBe(false);
            expect(o.out.events.some((e) => e.kind === 'buffered' && e.want === want), `buffered at t ${t}`).toBe(true);
          }
          return;
        }
        const key = cell.startsWith('staff2 at ') ? cell.slice('staff2 at '.length) : cell;
        const { inside, outside } = times(row as Move, key);
        for (const t of inside) expect(startedMove(step({ row, t, want }), want), `inside at t ${t}`).toBe(true);
        for (const t of outside) {
          const o = step({ row, t, want });
          expect(startedMove(o, want), `outside at t ${t}`).toBe(false);
          expect(o.out.events.some((e) => e.kind === 'buffered'), `buffered at t ${t}`).toBe(true);
        }
      });
    });
  }
});
