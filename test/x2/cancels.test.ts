import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import kit from '../../src/heroes/laxman-combat';
import { initAct, markTime, stepAct, type ActCtx, type ActState, type Mark, type Running } from '../../src/sim/combat/moves';
import type { Intent, Vitals } from '../../src/sim/combat/actor';

/**
 * Every cell of DESIGN_LAXMAN.md's cancel table, read from the page, run against Laxman's kit through stepAct. Each
 * listed move starts inside its window and is buffered just before it; every move the row does not list never cuts
 * the row's move; the Free column ends the body move on a pushed stick from its mark and not before.
 */
type Move = keyof typeof kit.moves;
const DT = 1 / 60;
const MOVES = Object.keys(kit.moves) as Move[];

interface Cell { readonly into: Move; readonly window: 'any' | 'sprinting' | { readonly from: Mark } }
interface Row { readonly from: Move | 'locomotion'; readonly cells: readonly Cell[]; readonly then: Move | null; readonly free: Mark | null }

function readTable(): Row[] {
  const doc = readFileSync(resolve(import.meta.dirname, '..', '..', 'docs', 'DESIGN_LAXMAN.md'), 'utf8').split('\n');
  const head = doc.findIndex((l) => l.startsWith('| From | Into, with the window | Free |'));
  const rows: Row[] = [];
  for (let i = head + 2; doc[i]?.startsWith('|'); i += 1) {
    const [from, into, free] = doc[i]!.split('|').slice(1, -1).map((c) => c.trim());
    const [list, then] = into!.split('; then ');
    const cells = list === 'none' ? [] : list!.split(', ').map((c): Cell => {
      const [m, ...w] = c.split(' ');
      const win = w.join(' ');
      if (win === 'any' || win === 'sprinting') return { into: m as Move, window: win };
      const [phase, u] = win.split(' to ')[0]!.split(' ');
      return { into: m as Move, window: { from: [phase!, Number(u)] } };
    });
    const f = free === '' || free === '-' ? null : (free!.split(' ') as [string, string]);
    rows.push({ from: from as Move | 'locomotion', cells, then: (then as Move | undefined) ?? null, free: f === null ? null : [f[0], Number(f[1])] });
  }
  return rows;
}

const UP: Vitals = { health: 130, poise: 100, lastHit: -Infinity, state: { kind: 'up' } };
const vitalsFor = (row: Move | 'locomotion'): Vitals =>
  row === 'lastStand' ? { ...UP, health: 0, state: { kind: 'lastStand', by: 2 as never, until: 99 } }
    : row === 'downed' ? { ...UP, health: 0, state: { kind: 'down', at: 0, revive: 0 } }
      : row === 'death' ? { ...UP, health: 0, state: { kind: 'dead', at: 0 } } : UP;

const running = (move: Move, t: number): Running<Move> => ({ move, t: t - DT, instance: 7, dir: [0, 1], struck: [], speed: 0 });
const isUpper = (m: Move | 'locomotion') => m !== 'locomotion' && kit.moves[m].track === 'upper';
const end = (m: Move) => kit.moves[m].phases.reduce((n, p) => n + p.dur, 0);

function step(row: Move | 'locomotion', t: number, want: Move | null, o: { sprint?: boolean; pushed?: boolean } = {}) {
  let s: ActState<Move> = initAct<Move>();
  if (row !== 'locomotion') s = isUpper(row) ? { ...s, upper: running(row, t) } : { ...s, body: running(row, t) };
  const intent: Intent<Move> = {
    move: { dir: o.pushed ? [0, 1] : [0, 0], speed: o.pushed ? 5.9 : 0, stance: o.sprint === false ? 'stand' : 'sprint' },
    aim: null, want, holding: true, target: null,
  };
  const ctx: ActCtx<Move> = {
    kit, intent, incoming: [], vitals: vitalsFor(row),
    body: { pos: [0, 0, 0], vel: [0, 0, 8.2], facing: 0, facingVel: 0, grounded: row !== 'jump' && row !== 'leap' },
    dt: { body: DT, upper: DT }, time: 10, tick: 600, target: null, landed: [],
  };
  return stepAct(s, ctx);
}
const started = (o: ReturnType<typeof step>, m: Move) => o.events.some((e) => e.kind === 'started' && e.ref.move === m);
const buffered = (o: ReturnType<typeof step>, m: Move) => o.events.some((e) => e.kind === 'buffered' && e.want === m);

const rows = readTable();

describe("Laxman's cancel table, read from DESIGN_LAXMAN.md", () => {
  it('has a row for locomotion and every move, each naming only moves he owns', () => {
    expect(rows.map((r) => r.from).sort()).toEqual(['locomotion', ...MOVES].sort());
    for (const r of rows) for (const c of r.cells) expect(MOVES, `${r.from} -> ${c.into}`).toContain(c.into);
  });

  it('is the kit: every row lists exactly its move\'s cancels and `then`', () => {
    for (const r of rows) {
      const listed = r.cells.map((c) => c.into).sort();
      const kitCancels = (r.from === 'locomotion' ? Object.keys(kit.fromLocomotion) : Object.keys(kit.moves[r.from].cancels)).sort();
      expect(listed, r.from).toEqual(kitCancels);
      if (r.from !== 'locomotion') expect(r.then, r.from).toBe(kit.moves[r.from].then ?? null);
    }
  });

  for (const r of rows) {
    const row = r.from;
    for (const c of r.cells) {
      it(`${row} -> ${c.into}: ${c.window === 'any' || c.window === 'sprinting' ? c.window : c.window.from.join(' ')}`, () => {
        if (row === 'locomotion') {
          if (c.window === 'sprinting') {
            expect(started(step(row, 0, c.into, { sprint: true }), c.into)).toBe(true);
            expect(started(step(row, 0, c.into, { sprint: false }), c.into)).toBe(false);
          } else expect(started(step(row, 0, c.into), c.into)).toBe(true);
          return;
        }
        if (c.window === 'any' || c.window === 'sprinting') {
          for (const t of [DT, end(row) / 2]) expect(started(step(row, t, c.into), c.into), `t ${t}`).toBe(true);
          return;
        }
        const at = markTime(kit.moves[row].phases, c.window.from);
        for (const t of [at + 0.004, Math.min(end(row), at + 0.03)]) expect(started(step(row, t, c.into), c.into), `inside at t ${t}`).toBe(true);
        if (at > 0.03) {
          const o = step(row, at - 0.02, c.into);
          expect(started(o, c.into), `before at t ${at - 0.02}`).toBe(false);
          expect(buffered(o, c.into), `buffered at t ${at - 0.02}`).toBe(true);
        }
      });
    }

    it(`${row}: no move it does not list cuts it`, () => {
      const listed = new Set(r.cells.map((c) => c.into));
      const times = row === 'locomotion' ? [0] : [DT, end(row) / 3, (2 * end(row)) / 3];
      // An upper move runs over locomotion, so a body move starts beside it from locomotion's row; only upper moves need its window.
      const candidates = MOVES.filter((m) => !listed.has(m) && (row === 'locomotion' || !isUpper(row) || isUpper(m)));
      for (const m of candidates) for (const t of times) expect(started(step(row, t, m), m), `${m} at t ${t}`).toBe(false);
    });

    if (row !== 'locomotion' && !isUpper(row)) {
      it(`${row}: a pushed stick frees it ${r.free === null ? 'never' : `from ${r.free.join(' ')}`}`, () => {
        if (r.free === null) {
          expect(step(row, end(row) / 2, null, { pushed: true }).state.body?.move).toBe(row);
          return;
        }
        const at = markTime(kit.moves[row].phases, r.free);
        expect(step(row, at + 0.004, null, { pushed: true }).state.body, 'after the mark').toBeNull();
        if (at > 0.03) expect(step(row, at - 0.02, null, { pushed: true }).state.body?.move, 'before the mark').toBe(row);
      });
    }
  }
});
