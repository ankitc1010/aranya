/**
 * Laxman's kit checks, and the motion needs M1's bake reads. `test/x2/kit.test.ts` runs both; from the repo root,
 *
 *   npx tsx docs/laxman/check.ts            print the findings and exit 1 on any, or on a stale motion-needs.json
 *   npx tsx docs/laxman/check.ts --write    rewrite docs/laxman/motion-needs.json from the kit
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkKit, markTime, windowSpan, type HitShape, type HitSpec, type Kit, type MoveDef, type Window } from '../../src/sim/combat/moves';
import kit, { ENTRIES, type LaxmanMotion } from '../../src/heroes/laxman-combat';

type Move = keyof typeof kit.moves;
type Def = MoveDef<string> & { readonly motion: LaxmanMotion };
const moves = kit.moves as Record<string, Def>;
const names = Object.keys(moves) as Move[];
const findings: string[] = [];
const fail = (s: string) => findings.push(s);
const r2 = (x: number) => Math.round(x * 100) / 100;
const total = (m: string) => moves[m]!.phases.reduce((n, p) => n + p.dur, 0);

for (const e of checkKit(kit as unknown as Kit<string>, 'laxman')) fail(`checkKit ${e.kind}: ${e.move}.${e.phase}`);
for (const [m, d] of Object.entries(moves)) {
  const phases = new Set(d.phases.map((p) => p.name));
  const w = (win: Window | undefined, what: string) => {
    if (win === undefined || win === 'any') return;
    for (const mark of [win[0], win[1]]) if (mark !== 'end' && !phases.has(mark[0])) fail(`${m}.${what} names phase ${mark[0]}`);
  };
  w(d.guard?.window, 'guard.window');
  w(d.guard?.parry, 'guard.parry');
  for (const k of d.motion.keys) if (!phases.has(k.at[0])) fail(`${m} key names phase ${k.at[0]}`);
}

const sidecar = JSON.parse(readFileSync(new URL('../../public/chars/laxman.json', import.meta.url), 'utf8')) as { clips: Record<string, unknown> };
const clips = new Set(Object.keys(sidecar.clips));
for (const [m, d] of Object.entries(moves)) {
  const fb = d.motion.fallback;
  if (fb !== 'procedural' && !clips.has(fb)) fail(`${m} falls back to ${fb}, which is not one of his clips`);
  if (d.motion.keys.length === 0 && fb !== 'procedural') fail(`${m} has no keys and no procedural fallback`);
  if (d.motion.keys.length > 0) for (const p of d.phases) if (!d.motion.keys.some((k) => k.at[0] === p.name)) fail(`${m} has no key in phase ${p.name}`);
}

for (const [m, d] of Object.entries(moves)) {
  if (d.guard?.parry === undefined) continue;
  const [g0, g1] = windowSpan(d.phases, d.guard.window), [p0, p1] = windowSpan(d.phases, d.guard.parry);
  if (p0 < g0 || p1 > g1) fail(`${m}: parry window outside the guard window`);
  if (d.holds !== undefined && p1 >= markTime(d.phases, [d.holds, 0]) - 1e-6) fail(`${m}: a held guard would parry for ever`);
}

const owner = new Map<string, string>();
for (const [entry, e] of Object.entries(ENTRIES)) for (const m of e.moves) {
  if (!(m in moves)) fail(`${entry} names ${m}, which the kit lacks`);
  if (owner.has(m)) fail(`${m} is in ${owner.get(m)} and ${entry}`);
  owner.set(m, entry);
}
for (const m of names) if ((moves[m]!.hits ?? []).length > 0 && !owner.has(m)) fail(`${m} lands hits but is in no entry`);

const BLADE_ARM_REACH = 0.9;
const SAME_REACH = 0.25;
function shapeReach(s: HitShape): number {
  switch (s.kind) {
    case 'line': return s.length;
    case 'arc': return s.radius;
    case 'ring': return s.ahead + s.outer;
    case 'blade': return BLADE_ARM_REACH + Math.hypot(...s.to) + s.radius;
    case 'missile': return s.projectile.speed * s.projectile.life;
    case 'ward': return s.radius;
  }
}
/** F1's shapeKey, read the same way, with the two kinds Laxman adds. */
function shapeKey(d: Def, h: HitSpec): string {
  const s = h.shape;
  if (h.execute) return 'paired';
  const driven = d.drive?.kind === 'lunge' ? 'driven' : 'static';
  switch (s.kind) {
    case 'line': return `line ${driven}`;
    case 'arc': return `arc ${s.angle < 1.6 ? 'narrow' : s.angle < 3.5 ? 'wide' : 'round'} ${s.height[1] <= 0.8 ? 'low' : 'high'} ${s.inner > 0 ? 'hollow' : 'solid'}`;
    case 'ring': return `ring ${s.ahead < 0.5 ? 'centred' : 'ahead'} ${s.inner > 0 ? 'hollow' : 'solid'} ${driven}`;
    case 'blade': return `blade ${s.bone} ${driven}`;
    case 'missile': return `missile ${s.aim}`;
    case 'ward': return `ward ${s.around}`;
  }
}
const reachOf = (d: Def) => Math.max(...(d.hits ?? []).map((h) => (d.drive?.kind === 'lunge' ? d.drive.distance : 0) + shapeReach(h.shape)));
const sig = Object.entries(ENTRIES).map(([entry, e]) => {
  const d = moves[e.signature]!;
  return { entry, key: shapeKey(d, d.hits![0]!), reach: reachOf(d), purpose: e.purpose, answer: e.answer };
});
sig.forEach((a, i) => {
  for (const b of sig.slice(i + 1)) {
    if (a.key === b.key && Math.abs(a.reach - b.reach) < SAME_REACH * Math.max(a.reach, b.reach)) fail(`${a.entry} and ${b.entry} share a shape (${a.key}) and reach (${r2(a.reach)}, ${r2(b.reach)})`);
    if (a.purpose === b.purpose) fail(`${a.entry} and ${b.entry} share the purpose ${a.purpose}`);
    if (a.answer === b.answer) fail(`${a.entry} and ${b.entry} share the answer ${a.answer}`);
  }
});

const needs = names.map((m) => {
  const d = moves[m]!;
  let acc = 0;
  const starts = Object.fromEntries(d.phases.map((p) => { const s = acc; acc += p.dur; return [p.name, s]; }));
  return {
    tag: d.motion.tag, clip: m.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), describe: d.motion.describe, fallback: d.motion.fallback,
    track: d.track, variants: d.motion.variants ?? [], phases: Object.fromEntries(d.phases.map((p) => [p.name, p.dur])),
    keys: d.motion.keys.map((k) => ({ phase: k.at[0], u: k.at[1], at: r2(starts[k.at[0]]! + (d.phases.find((p) => p.name === k.at[0])!.dur * k.at[1])), pose: k.pose })),
  };
});
/** motion-needs.json as the kit makes it. */
export const needsJson = JSON.stringify({ laxman: { model: 'laxman', moves: needs } }, null, 1) + '\n';
const path = new URL('./motion-needs.json', import.meta.url);
if (readFileSync(path, 'utf8') !== needsJson) fail('motion-needs.json is stale: rerun with --write');

/** Every check the kit fails, as one line each; empty when it passes. */
export const kitFindings: readonly string[] = findings;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--write')) writeFileSync(path, needsJson);
  const left = process.argv.includes('--write') ? findings.filter((f) => !f.startsWith('motion-needs.json')) : findings;
  console.log(left.length === 0 ? 'checks: none failed' : `checks: ${left.length} failed\n${left.map((f) => `  ${f}`).join('\n')}`);
  process.exit(left.length === 0 ? 0 : 1);
}
