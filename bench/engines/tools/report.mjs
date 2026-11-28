// Summarizes out/bench/raw/*.json into markdown tables and out/bench/summary.json.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const raw = '/home/ankit-chauhan/Projects/Games/aranya-slice/out/bench/raw';
const runs = readdirSync(raw).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(raw, f), 'utf8')));
const engines = ['three', 'babylon', 'playcanvas'];
const fmt = (x, d = 2) => (x === undefined || x === null || Number.isNaN(x) ? 'n/a' : x.toFixed(d));
const range = (a, d = 2) => (a.length ? `${fmt(a.reduce((x, y) => x + y, 0) / a.length, d)} (${fmt(Math.min(...a), d)}-${fmt(Math.max(...a), d)})` : 'n/a');
const pick = (mode, throttle, engine) => runs.filter((r) => r.mode === mode && r.throttle === throttle && r.engine === engine && r.result && !r.result.error && !r.error);
const bad = runs.filter((r) => r.error || r.result?.error || r.result?.problems?.length);
const summary = {};
const out = [];

out.push('### Frame interval (ms), mean of runs with min-max across runs');
out.push('| engine | mode | throttle | n | median | p95 | p99 | frames>20ms | fps (1000/mean) |');
out.push('|---|---|---|---|---|---|---|---|---|');
for (const mode of ['free', 'uncapped']) {
  for (const throttle of [1, 4]) {
    for (const e of engines) {
      const r = pick(mode, throttle, e);
      const f = (k) => r.map((x) => x.result.interval[k]);
      summary[`${e}/${mode}/t${throttle}`] = { n: r.length, median: f('median'), p95: f('p95'), p99: f('p99'), mean: f('mean'), over20: r.map((x) => x.result.over20ms), over33: r.map((x) => x.result.over33ms), dpr: r[0]?.result.dpr };
      out.push(`| ${e} | ${mode} | ${throttle}x | ${r.length} | ${range(f('median'))} | ${range(f('p95'))} | ${range(f('p99'))} | ${range(r.map((x) => x.result.over20ms), 0)} | ${range(f('mean').map((m) => 1000 / m), 1)} |`);
    }
  }
}
out.push('');
out.push('### Per-frame main-thread cost (ms): rAF callback time, update plus render submit; sync mode adds a 1-pixel readPixels so the wait for the GPU is included');
out.push('| engine | mode | throttle | n | cost median | cost p95 |');
out.push('|---|---|---|---|---|---|');
for (const mode of ['free', 'sync']) {
  for (const throttle of [1, 4]) {
    for (const e of engines) {
      const r = pick(mode, throttle, e);
      const f = (k) => r.map((x) => x.result.cost[k]);
      summary[`${e}/${mode}/t${throttle}/cost`] = { median: f('median'), p95: f('p95') };
      out.push(`| ${e} | ${mode} | ${throttle}x | ${r.length} | ${range(f('median'))} | ${range(f('p95'))} |`);
    }
  }
}
out.push('');
out.push('### Animation switched off (noanim): per-frame cost (ms) against the same scene animated, free mode');
out.push('| engine | throttle | animated cost | noanim cost | animation share |');
out.push('|---|---|---|---|---|');
for (const throttle of [1, 4]) {
  for (const e of engines) {
    const a = pick('free', throttle, e).map((x) => x.result.cost.median);
    const n = pick('noanim', throttle, e).map((x) => x.result.cost.median);
    const ma = a.reduce((x, y) => x + y, 0) / a.length;
    const mn = n.reduce((x, y) => x + y, 0) / n.length;
    out.push(`| ${e} | ${throttle}x | ${range(a)} | ${range(n)} | ${fmt(ma - mn)} ms (${fmt(((ma - mn) / ma) * 100, 0)}%) |`);
  }
}
out.push('');
out.push('### Tuned variants (three: static ground and grass matrices frozen; Babylon: Aggressive performance priority, no picking, no bounding sync, no culling on robots), free mode');
out.push('| engine | throttle | n | interval median | interval p95 | cost median | untuned cost median |');
out.push('|---|---|---|---|---|---|---|');
for (const throttle of [4, 1]) {
  for (const e of ['three', 'babylon']) {
    const r = pick('tuned', throttle, e);
    out.push(`| ${e} | ${throttle}x | ${r.length} | ${range(r.map((x) => x.result.interval.median))} | ${range(r.map((x) => x.result.interval.p95))} | ${range(r.map((x) => x.result.cost.median))} | ${range(pick('free', throttle, e).map((x) => x.result.cost.median))} |`);
  }
}
out.push('');
out.push('### Time from navigation to first rendered frame (ms), free mode');
out.push('| engine | throttle | first frame | model loaded and first frame submitted |');
out.push('|---|---|---|---|');
for (const throttle of [1, 4]) {
  for (const e of engines) {
    const r = pick('free', throttle, e);
    out.push(`| ${e} | ${throttle}x | ${range(r.map((x) => x.result.timeToFirstFrameMs), 0)} | ${range(r.map((x) => x.result.loadedAtMs), 0)} |`);
  }
}
out.push('');
out.push('### Draw calls and triangles per frame (counted at the WebGL call, shadow pass included)');
out.push('| engine | gl draw calls | gl triangles | engine-reported |');
out.push('|---|---|---|---|');
for (const e of engines) {
  const r = pick('count', 1, e);
  summary[`${e}/count`] = { calls: r.map((x) => x.result.glCount.calls), tris: r.map((x) => x.result.glCount.triangles), engineStats: r[0]?.result.engineStats };
  out.push(`| ${e} | ${range(r.map((x) => x.result.glCount.calls), 0)} | ${range(r.map((x) => x.result.glCount.triangles), 0)} | ${JSON.stringify(r[0]?.result.engineStats)} |`);
}
out.push('');
out.push('### JS speed probe on the idle page (2e7 sqrt loop, ms): shows the throttle took effect');
out.push('| throttle | probe ms |');
out.push('|---|---|');
for (const throttle of [1, 4]) out.push(`| ${throttle}x | ${range(runs.filter((r) => r.throttle === throttle && r.probeMs).map((r) => r.probeMs[0]), 0)} |`);
out.push('');
out.push(`GL renderer strings: ${[...new Set(runs.filter((r) => r.result?.gl).map((r) => r.result.gl.renderer))].join(' ; ')}`);
out.push(`Drawing buffers: ${[...new Set(runs.filter((r) => r.result?.gl).map((r) => r.result.gl.drawingBuffer.join('x')))].join(' ; ')}; runs with errors or console problems: ${bad.length}`);
for (const b of bad) out.push(`- ${b.engine} ${b.mode} t${b.throttle} r${b.run}: ${(b.error ?? b.result?.error ?? b.result?.problems.join('; ')).slice(0, 200)}`);
writeFileSync('/home/ankit-chauhan/Projects/Games/aranya-slice/out/bench/summary.json', JSON.stringify(summary, null, 1));
console.log(out.join('\n'));
