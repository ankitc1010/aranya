// The runtime's film materials beside each of C1's proof stills (film render, C1's three.js render, ours), with IoU and
// colour difference against the film: Ram drawn the runtime's way, the rest of the cast posed as C1 poses them.
// Usage: flock <lock> node test/browser/proof.mjs [port] [stillsDir]
// ONLY=<regex> picks stills by name. Writes out/proof/<still>.png and out/proof/report.json.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep, watchProblems } from './cdp.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const port = process.argv[2] ?? '5204';
const dir = process.argv[3] ?? '/home/ankit-chauhan/Projects/Games/aranya-chars/bake/out/proof';
const out = join(root, 'out', 'proof');
mkdirSync(out, { recursive: true });

const chars = join(dir, '..', '..', '..', 'assets', 'chars');
const stills = readdirSync(dir)
  .filter((f) => f.endsWith('.json') && existsSync(join(dir, f.replace(/\.json$/, '_three.png'))))
  .map((f) => ({ tag: f.replace(/\.json$/, ''), cfg: JSON.parse(readFileSync(join(dir, f), 'utf8')) }))
  .map((s) => ({ ...s, who: /\/([a-z_]+)\.glb/.exec(s.cfg.glb)[1] }))
  .filter((s) => Array.isArray(s.cfg.cams) && new RegExp(process.env.ONLY ?? '').test(s.tag))
  .sort((a, b) => (a.who === 'rama') - (b.who === 'rama') || a.tag.localeCompare(b.tag))
  .reverse();
if (stills.length === 0) throw new Error(`no stills with a film render in ${dir}`);

const chrome = await launch({ width: 900, height: 700 });
const report = [];
try {
  const problems = watchProblems(chrome.page);
  await chrome.page.send('Runtime.enable');
  await chrome.page.send('Page.navigate', { url: `http://localhost:${port}/look.html?proof` });
  for (let i = 0; i < 300; i += 1) {
    if (await chrome.page.js('window.__ready === true').catch(() => false)) break;
    await sleep(200);
  }
  if (!(await chrome.page.js('window.__ready === true'))) throw new Error(`proof page did not start: ${problems.join('\n')}`);
  const joined = new Set(['rama']);
  for (const { tag, cfg, who } of stills) {
    if (!joined.has(who)) {
      const glb = `data:model/gltf-binary;base64,${readFileSync(join(chars, `${who}.glb`)).toString('base64')}`;
      const side = readFileSync(join(chars, `${who}.json`), 'utf8');
      await chrome.page.js(`window.__proof.cast(${JSON.stringify(who)}, ${JSON.stringify(glb)}, ${side})`);
      joined.add(who);
    }
    const sheet = `data:image/png;base64,${readFileSync(join(dir, `${tag}.png`)).toString('base64')}`;
    const still = { clip: cfg.clip, t: cfg.t, w: cfg.w, h: cfg.h, light: cfg.light, cams: cfg.cams };
    let r;
    try {
      r = await chrome.page.js(`window.__proof.render(${JSON.stringify(still)}, ${JSON.stringify(sheet)}${who === 'rama' ? '' : `, ${JSON.stringify(who)}`})`);
    } catch (e) {
      console.log(`${tag}: ${String(e).slice(0, 300)}`);
      report.push({ still: tag, who, error: String(e) });
      continue;
    }
    writeFileSync(join(out, `${tag}.png`), Buffer.from(r.png.split(',')[1], 'base64'));
    report.push({ still: tag, who, clip: cfg.clip, t: cfg.t, rows: r.rows });
    for (const row of r.rows) {
      const f = (m) => `IoU ${m.iou.toFixed(3)} dRGB ${m.meanAbsRgb.toFixed(1)}`;
      console.log(`${tag.padEnd(22)} ${row.cam.padEnd(6)} runtime ${f(row.runtime)}   C1 ${f(row.c1)}`);
    }
  }
  const facesCfg = join(dir, 'rama_faces.json');
  let faces = null;
  if (existsSync(facesCfg) && !process.env.ONLY) {
    const cfg = JSON.parse(readFileSync(facesCfg, 'utf8'));
    const all = Object.keys(JSON.parse(readFileSync(join(root, 'public', 'chars', 'rama.json'), 'utf8')).face.cells);
    const sheet = `data:image/png;base64,${readFileSync(join(dir, 'rama_faces.png')).toString('base64')}`;
    const still = { w: cfg.w, h: cfg.h, light: cfg.light, shots: cfg.shots };
    faces = await chrome.page.js(`window.__proof.faces(${JSON.stringify(still)}, ${JSON.stringify(sheet)}, ${JSON.stringify(all)})`);
    writeFileSync(join(out, 'rama_faces.png'), Buffer.from(faces.png.split(',')[1], 'base64'));
    for (const r of faces.rows) console.log(`face ${r.face.padEnd(11)} ${r.vsC1 ? `vs C1 IoU ${r.vsC1.iou.toFixed(3)} dRGB ${r.vsC1.meanAbsRgb.toFixed(1)}` : 'not in C1 sheet'}`);
  }
  writeFileSync(join(out, 'report.json'), JSON.stringify({ stills: report, faces: faces?.rows ?? null }, null, 1));
  for (const [name, pick] of [['rama', (s) => s.who === 'rama'], ['cast', (s) => s.who !== 'rama']]) {
    const rows = report.filter((s) => s.rows && pick(s)).flatMap((s) => s.rows);
    if (rows.length === 0) continue;
    const mean = (k, m) => rows.reduce((a, r) => a + r[k][m], 0) / rows.length;
    console.log(`${name}: mean over ${rows.length} views: runtime IoU ${mean('runtime', 'iou').toFixed(3)} dRGB ${mean('runtime', 'meanAbsRgb').toFixed(1)}   C1 IoU ${mean('c1', 'iou').toFixed(3)} dRGB ${mean('c1', 'meanAbsRgb').toFixed(1)}`);
  }
  console.log(problems.length ? problems.join('\n') : 'no problems');
} finally {
  await chrome.close();
}
