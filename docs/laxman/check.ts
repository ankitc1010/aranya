/**
 * Checks Laxman's draft kit and prints the tables DESIGN_LAXMAN.md quotes. Run from the repo root:
 *
 *   npx tsc -p docs/laxman && npx tsx docs/laxman/check.ts            print the tables, exit 1 on any finding
 *   npx tsx docs/laxman/check.ts --write                              also rewrite docs/laxman/motion-needs.json
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { checkKit, markTime, windowSpan, type HitShape, type Kit, type Window } from '../../src/sim/combat/moves';
import kit, { ENTRIES, type LxHitSpec, type LxMoveDef, type WardShape } from './kit.draft';

type Move = keyof typeof kit.moves;
const moves = kit.moves as Record<string, LxMoveDef<string>>;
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

const sidecar = JSON.parse(readFileSync(new URL('../../assets/chars/laxman.json', import.meta.url), 'utf8')) as { clips: Record<string, unknown> };
const clips = new Set(Object.keys(sidecar.clips));
for (const [m, d] of Object.entries(moves)) {
  const fb = d.motion.fallback;
  if (fb !== 'procedural' && !clips.has(fb) && !(fb in moves)) fail(`${m} falls back to ${fb}, which is neither a clip nor a move`);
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
function shapeReach(s: HitShape | WardShape): number {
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
function shapeKey(d: LxMoveDef<string>, h: LxHitSpec): string {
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
const reachOf = (d: LxMoveDef<string>) => Math.max(...(d.hits ?? []).map((h) => (d.drive?.kind === 'lunge' ? d.drive.distance : 0) + shapeReach(h.shape)));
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

const win = (m: string, w: Window | undefined) => {
  if (w === undefined) return '';
  const [a, b] = windowSpan(moves[m]!.phases, w);
  return `${r2(a)}-${r2(b)}`;
};
const shape = (h: LxHitSpec): string => {
  const s = h.shape;
  switch (s.kind) {
    case 'arc': return `arc ${s.radius} m, ${Math.round((s.angle * 180) / Math.PI)}°, ${s.height[0]}-${s.height[1]} m high`;
    case 'line': return `line ${s.length} x ${s.width} m, ${s.height[0]}-${s.height[1]} m high`;
    case 'ward': return `ward ring ${s.radius} m round his brother, ${s.height} m high, ${s.life} s`;
    default: return s.kind;
  }
};
const drive = (d: LxMoveDef<string>): string => {
  const k = d.drive;
  if (k === undefined) return '';
  switch (k.kind) {
    case 'lunge': return `lunge ${k.distance} m (${k.dir})`;
    case 'stick': return `stick, ${k.maxSpeed} m/s`;
    case 'slide': return `slide, friction ${k.friction}`;
    case 'jump': return `jump ${k.up} m/s`;
    case 'rooted': return 'rooted';
    default: return k.kind;
  }
};

const kitRows = names.map((m) => {
  const d = moves[m]!;
  const hits = (d.hits ?? []).map((h) => `${shape(h)}; ${h.damage} dmg, ${h.poise} poise, ${h.reaction}, push ${h.push}${h.execute ? ', execute' : ''} (live ${win(m, h.live)} s)`).join('; ');
  const guard = d.guard ? `guard ${win(m, d.guard.window)}${d.guard.parry ? `, parry ${win(m, d.guard.parry)}` : ''}` : '';
  return `| ${m} | ${d.track} | ${d.phases.map((p) => `${p.name} ${p.dur}`).join(', ')} | ${r2(total(m))} | ${win(m, d.iframes)} | ${d.armour ? `${win(m, d.armour.window)} x${d.armour.scale}` : ''} | ${[guard, hits].filter(Boolean).join('; ')} | ${drive(d)} | ${d.cooldown ?? ''} |`;
});
const kitTable = ['| Move | Track | Phases (s) | Total s | Iframes s | Armour | Guard and hits | Drive | Cooldown s |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- |', ...kitRows].join('\n');

const cell = (m: string, w: Window) => (w === 'any' ? 'any' : `${w[0][0]} ${w[0][1]}${w[1] === 'end' ? '' : ` to ${w[1][0]} ${w[1][1]}`}`);
const cancelTable = ['| From | Into, with the window | Free |', '| --- | --- | --- |', `| locomotion | ${Object.entries(kit.fromLocomotion).map(([k, v]) => `${k} ${v}`).join(', ')} | - |`, ...names.map((m) => {
  const d = moves[m]!;
  const into = Object.entries(d.cancels as Record<string, Window>).map(([k, w]) => `${k} ${cell(m, w)}`).join(', ');
  return `| ${m} | ${into || 'none'}${d.then ? `; then ${d.then}` : ''} | ${d.free ? `${d.free[0]} ${d.free[1]}` : ''} |`;
})].join('\n');

const entryTable = ['| Entry | Input | Shape | Reach m | Purpose | Answered by |', '| --- | --- | --- | --- | --- | --- |', ...sig.map((s) => `| ${s.entry} | ${ENTRIES[s.entry as keyof typeof ENTRIES].input} | ${s.key} | ${r2(s.reach)} | ${s.purpose} | ${s.answer} |`)].join('\n');

const chain = ['strike1', 'strike2', 'strike3', 'strike4'] as const;
let t = 0, dmg = 0;
chain.forEach((m, i) => {
  const next = chain[i + 1];
  const d = moves[m]!;
  dmg += d.hits!.reduce((n, h) => n + h.damage, 0);
  t += next === undefined ? total(m) : windowSpan(d.phases, (d.cancels as Record<string, Window>)[next]!)[0];
});
const rhythmLine = `Four strikes chained at their earliest windows take ${r2(t)} s and deal ${dmg} to one target, ${r2(dmg / t)} damage a second.`;
console.log(`## Kit\n\n${kitTable}\n\n## Cancels\n\n${cancelTable}\n\n## Entries\n\n${entryTable}\n\n## Combo rhythm\n\n${rhythmLine}`);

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
const out = JSON.stringify({ laxman: { model: 'laxman', moves: needs } }, null, 1) + '\n';
const path = new URL('./motion-needs.json', import.meta.url);
const write = process.argv.includes('--write');
if (write) writeFileSync(path, out);
else if (readFileSync(path, 'utf8') !== out) fail('motion-needs.json is stale: rerun with --write');

const gen: Record<string, string> = { kit: kitTable, cancels: cancelTable, entries: entryTable, rhythm: rhythmLine };
const docPath = new URL('../DESIGN_LAXMAN.md', import.meta.url);
let doc = readFileSync(docPath, 'utf8');
for (const [name, body] of Object.entries(gen)) {
  const re = new RegExp(`(<!-- gen:${name} -->\\n)[\\s\\S]*?(<!-- /gen:${name} -->)`);
  if (!re.test(doc)) fail(`DESIGN_LAXMAN.md has no gen:${name} block`);
  doc = doc.replace(re, (_, a: string, b: string) => `${a}${body}\n${b}`);
}
if (write) writeFileSync(docPath, doc);
else if (readFileSync(docPath, 'utf8') !== doc) fail('DESIGN_LAXMAN.md tables are stale: rerun with --write');

console.log(findings.length === 0 ? '\nchecks: none failed' : `\nchecks: ${findings.length} failed\n${findings.map((f) => `  ${f}`).join('\n')}`);
process.exit(findings.length === 0 ? 0 : 1);
