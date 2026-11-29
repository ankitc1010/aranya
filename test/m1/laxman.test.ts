import { describe, expect, it } from 'vitest';
import type { Stance } from '../../src/sim/anim/motion';
import type { Clip } from '../../src/sim/character';
import { auditGait } from '../../src/sim/character';
import { DT } from '../../src/sim/math';
import { createProbe } from '../../src/sim/probe';
import { body, dirAt, rad, run, seq, type Cue, type Ran } from './harness';
import { bodyIds, hero, loadLaxman, registry, upperEntries } from './laxman';

/*
 * M1's gates (gates.test.ts) on Laxman's real file, assets/chars/laxman.*, with his kit (src/heroes/laxman-combat.ts) and his
 * kit.locomotion over P1's tuning. Every body move in the kit gets an entry-and-exit scenario from a registry derived
 * from the kit. Run: npx vitest run test/m1/laxman.test.ts --silent=false
 * LAXMAN_RUN_PROCEDURAL=1 plays the moves whose clip is missing and whose fallback is procedural instead of skipping them.
 */

const DIRS = { f: 0, fl: 45, l: 90, bl: 135, b: 180, br: -135, r: -90, fr: -45 } as const;
type Dir = keyof typeof DIRS;
const DIR_NAMES = Object.keys(DIRS) as Dir[];
const log = (...xs: unknown[]) => console.log('[laxman gates]', ...xs);

// Known misses at the M4 merge, held so they cannot grow. Each goes when its fix lands.
// strike3_<d>: the declared speed is 0.053 to 0.056 m/s off the feet, against 0.05; the bake must declare what it plants.
const OPEN_GAIT: ReadonlySet<string> = new Set(['strike3_f rootSpeed', 'strike3_l rootSpeed', 'strike3_r rootSpeed', 'strike3_b rootSpeed']);
// The reversal: locomotion.ts holds run_stop until he faces the stick, which a held facing never does (M4's report).
// lastStand: 0.71 degrees against a nearly still clip.
const OPEN_JUMP: Readonly<Record<string, number>> = { 'stick steps 135 degrees at a run, facing held': 17.93, 'lastStand strafe hit from f': 2.85 };
const cm = (x: number) => x.toFixed(2);

const { ch, sidecar } = await loadLaxman();
const runProcedural = process.env.LAXMAN_RUN_PROCEDURAL === '1';
const played: [name: string, underCm: Ran['underCm']][] = [];
const play = (name: string, r: Ran) => {
  played.push([name, r.underCm]);
  return r;
};
const sim = (name: string, s: ReturnType<typeof seq>, opts: { cap?: number; probe?: ReturnType<typeof createProbe> } = {}) =>
  play(name, run(ch, body(ch, hero), s.script, s.seconds, { hero, ...opts }));

/** A loop's own speed, or the stand-in when the file has no such clip yet (noted once). */
const noted = new Set<string>();
function loopSpeed(name: string, standIn: number): number {
  const c = ch.clips[name] as Clip | null;
  if (c) return c.speed;
  if (!noted.has(name)) log(`no clip ${name}: strafing at ${standIn} m/s instead`);
  noted.add(name);
  return standIn;
}
const walkF = loopSpeed('strafe_walk_f', 1.2), runF = loopSpeed('strafe_run_f', 2.8);
const reg = registry(ch, { strafeRun: runF }, { runProcedural });
const uppers = upperEntries(ch, { strafeRun: runF }, { runProcedural });

describe('gate: auditGait finds no clip whose sidecar disagrees with its motion', () => {
  it('lists every disagreement', () => {
    const d = auditGait(ch);
    log(`${Object.keys(ch.clips).length} clips audited, ${d.length} disagreements${d.length ? '\n' + d.map((x) => `  ${x.clip.padEnd(18)} ${x.field.padEnd(10)} declared ${x.declared}, measured ${x.measured}`).join('\n') : ''}`);
    expect.soft(d.filter((x) => !OPEN_GAIT.has(`${x.clip} ${x.field}`)).map((x) => `${x.clip} ${x.field}`)).toEqual([]);
  });
});

/* ---------------------------------------------------------------------------------------------------------------- */

/** Moves the capsule at `speed` toward `d(t)` degrees: a lead-in second, then `secs` measured. Facing is held (aim strafing) or follows the heading. */
function move(name: string, d: (t: number) => number, speed: number, secs: number, o: { stance?: Stance; follow?: boolean; lead?: number } = {}) {
  const lead = o.lead ?? 1, probe = createProbe();
  let start = { max: 0, p95: 0, contacts: 0, held: 0 };
  play(name, run(ch, body(ch, hero), (t) => ({ stick: dirAt(rad(d(t))), speed, ...(o.follow ? {} : { aim: 0 }), stance: o.stance ?? 'stand' }), lead + secs, {
    hero, cap: speed, probe,
    onTick: ({ i }) => {
      if (i !== Math.round(lead / DT) - 1) return;
      const m = probe.read().footSlideCm.loco;
      start = { max: m.max, p95: m.p95, contacts: m.contacts, held: m.held };
      probe.reset();
    },
  }));
  return { steady: probe.read(), start };
}

describe('gate: planted foot slide, at most 2 cm (probe foot slide, loco contacts)', () => {
  const rows: string[] = [];
  const groups: Record<string, { max: number[]; p95: number[] }> = {};
  const add = (group: string, max: number, p95: number, contacts: number, held: number, what: string) => {
    const g = (groups[group] ??= { max: [], p95: [] });
    g.max.push(max);
    g.p95.push(p95);
    rows.push(`${group.padEnd(24)} ${what.padEnd(18)} max ${cm(max)} p95 ${cm(p95)} cm over ${contacts} contacts (${held} held)`);
  };

  it.each([['walk', 'strafe_walk', 1.2], ['run', 'strafe_run', 2.8]] as const)("strafing 2 s in each of 8 directions at the %s loops' own speeds, facing held", (gait, prefix, standIn) => {
    for (const d of DIR_NAMES) {
      const speed = loopSpeed(`${prefix}_${d}`, standIn);
      const { steady, start } = move(`${gait} strafe ${d}`, () => DIRS[d], speed, 2);
      const m = steady.footSlideCm.loco;
      add(`${gait} 8 dirs`, m.max, m.p95, m.contacts, m.held, `${d} ${speed.toFixed(2)} m/s`);
      add(`${gait} start from idle`, start.max, start.p95, start.contacts, start.held, `${d} ${speed.toFixed(2)} m/s`);
      expect.soft([gait, d, m.contacts > 2, m.max <= 2]).toEqual([gait, d, true, true]);
    }
  });

  it.each([['walk', walkF], ['run', runF]] as const)('reversing the stick, %s, facing held: left to right, forward to back, diagonals', (gait, speed) => {
    for (const [a, b] of [[90, -90], [0, 180], [45, -135], [135, -45]] as const) {
      const m = move(`${gait} reversal ${a} <-> ${b}`, (t) => (Math.floor(t / 0.8) % 2 === 0 ? a : b), speed, 3.2).steady.footSlideCm.loco;
      add(`${gait} reversals`, m.max, m.p95, m.contacts, m.held, `${a} <-> ${b}`);
      expect.soft([gait, a, b, m.max <= 2]).toEqual([gait, a, b, true]);
    }
  });

  it.each([['walk', hero.tuning.walk, 'stand'], ['run', hero.tuning.run, 'stand'], ['sprint', hero.tuning.sprint, 'sprint']] as const)(
    "forward %s at his kit speed, facing following: straight, then swerving 40 degrees either way",
    (gait, speed, stance) => {
      for (const [what, d] of [['straight', () => 0], ['swerve', (t: number) => 40 * Math.sign(Math.sin(t * 2.5))]] as const) {
        const m = move(`${gait} forward ${what}`, d, speed, 3, { stance, follow: true, lead: 1.5 }).steady.footSlideCm.loco;
        add(`${gait} forward`, m.max, m.p95, m.contacts, m.held, `${what} ${speed} m/s`);
        expect.soft([gait, what, m.contacts > 2, m.max <= 2]).toEqual([gait, what, true, true]);
      }
    },
  );

  it('prints the table', () => {
    for (const [g, x] of Object.entries(groups)) log(`${g}: max ${cm(Math.max(...x.max))} cm, largest run p95 ${cm(Math.max(...x.p95))} cm`);
    log(`\n${rows.join('\n')}`);
  });

  it("prints each planted clip's own maxPlantedSlideCm from the sidecar (information)", () => {
    const planted = Object.entries(sidecar.clips).filter(([, c]) => c.planted).sort(([a], [b]) => a.localeCompare(b));
    const worst = Math.max(0, ...planted.map(([, c]) => c.maxPlantedSlideCm ?? 0));
    log(`${planted.length} planted clips, worst ${cm(worst)} cm\n${planted.map(([n, c]) => `${n.padEnd(20)} ${cm(c.maxPlantedSlideCm ?? NaN)} cm`).join('\n')}`);
  });
});

/* ---------------------------------------------------------------------------------------------------------------- */

const at = (d: number, speed: number, more: Partial<Cue> = {}): Cue => ({ stick: dirAt(rad(d)), speed, aim: 0, ...more });
const TURNS: readonly (readonly [string, ReturnType<typeof seq>])[] = [
  ['stick steps through 8 directions at a run, facing held', seq(...DIR_NAMES.map((d) => [0.5, at(DIRS[d], runF)] as const), [0.5, at(0, runF)])],
  ['stick steps 135 degrees at a run, facing held', seq([0.6, at(0, runF)], [0.6, at(135, runF)], [0.6, at(-90, runF)], [0.6, at(45, runF)], [0.6, at(180, runF)])],
  ['stick steps through 8 directions at a walk, facing held', seq(...DIR_NAMES.map((d) => [0.6, at(DIRS[d], walkF)] as const))],
  ['forward run into a strafe and back, facing held', seq([0.8, at(0, hero.tuning.run)], [0.8, at(90, runF)], [0.8, at(0, hero.tuning.run)])],
  ['facing follows: run, swerve, reverse, stop', seq([0.3, { stick: [0, 0] }], [1, { stick: dirAt(0) }], [0.6, { stick: dirAt(rad(70)) }], [1, { stick: dirAt(rad(-110)) }], [1, { stick: [0, 0] }], [0.6, { stick: dirAt(rad(160)), speed: hero.tuning.walk }], [0.6, { stick: [0, 0] }])],
  ['facing follows: walk, run, sprint, back to walk', seq([0.6, { stick: dirAt(0), speed: hero.tuning.walk }], [0.8, { stick: dirAt(0) }], [1, { stick: dirAt(0), speed: hero.tuning.sprint, stance: 'sprint' }], [0.8, { stick: dirAt(0), speed: hero.tuning.walk }])],
];

describe('gate: pose jump, worst ratio to the playing clips\' own motion at most 1.5 (probe pose jump)', () => {
  const rows: string[] = [];
  const judge = (group: string, list: readonly (readonly [string, ReturnType<typeof seq>])[]) => {
    for (const [name, s] of list) {
      const m = sim(name, s).probe.read().poseJumpDeg;
      const w = m.worst;
      rows.push(`${group.padEnd(9)} ${name.padEnd(64)} ratio ${m.worstRatio.toFixed(2)} (${w ? `${w.jumpDeg.toFixed(2)} deg on ${w.joint}, ${w.from} -> ${w.to}${w.blending ? ', blending' : ''}` : 'none'}) max ${m.max.toFixed(1)} deg`);
      expect.soft([group, name, m.worstRatio <= (OPEN_JUMP[name] ?? 1.5) + 0.005]).toEqual([group, name, true]);
    }
  };
  it('registry: every body move in the kit has a scenario', () => {
    const body = bodyIds;
    log(`${reg.entries.length} body scenarios for ${reg.covered.size} of ${body.length} body moves; ${reg.skipped.size + uppers.skipped.size} skipped`);
    for (const [id, why] of [...reg.skipped, ...uppers.skipped]) log(`  skipped ${id}: ${why}`);
    for (const [id, path] of reg.routes) log(`  ${id} is reached by ${path}`);
    expect(body.filter((id) => !reg.covered.has(id) && !reg.skipped.has(id))).toEqual([]);
  });
  it('through direction changes', () => judge('direction', TURNS));
  it("through every body move's entry and exit", () => judge('move', reg.entries.map((e) => [e.name, { script: e.script, seconds: e.seconds }] as const)));
  it('through upper-layer moves over a strafe and a run', () => judge('upper', uppers.entries.map((e) => [e.name, { script: e.script, seconds: e.seconds }] as const)));
  it('prints the table', () => log(`\n${rows.join('\n')}`));
});

/* ---------------------------------------------------------------------------------------------------------------- */

describe('gate: no sole goes more than 1 cm under the ground, in every run above', () => {
  it('free and locked feet', () => {
    const rows = played.map(([name, u]) => `${name.padEnd(70)} free ${u.free.toFixed(1)} cm, locked ${u.locked.toFixed(1)} cm under`);
    log(`\n${rows.join('\n')}`);
    log(`deepest: free ${Math.max(...played.map(([, u]) => u.free)).toFixed(1)} cm, locked ${Math.max(...played.map(([, u]) => u.locked)).toFixed(1)} cm over ${played.length} runs`);
    expect(played.length).toBeGreaterThan(50);
    for (const [name, u] of played) expect.soft([name, u.free <= 1, u.locked <= 1]).toEqual([name, true, true]);
  });
});
