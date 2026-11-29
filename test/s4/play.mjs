// S4's headless browser run: plays the chase, Jatayu and the vow on the story runtime, cutscenes and films skipped,
// with a thumb that runs south, leaps, fights and taps through lines. Stills at 844x390 go to out/s4/.
// Usage: node test/s4/play.mjs [--base http://localhost:5330/] [--chapter chase] [--lead rama] [--beat 0]
//          [--seconds 240] [--watch] [--stills name@seconds,...] [--leap: a still just after the first leap]
// Exits non-zero on a console error, an exception, a failed request, or a chapter that does not finish in time.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values: arg } = parseArgs({
  options: {
    base: { type: 'string', default: 'http://localhost:5330/' },
    chapter: { type: 'string', default: '' },
    lead: { type: 'string', default: 'rama' },
    beat: { type: 'string', default: '0' },
    seconds: { type: 'string', default: '300' },
    watch: { type: 'boolean', default: false },
    stills: { type: 'string', default: '' },
    leap: { type: 'boolean', default: false },
    query: { type: 'string', default: '' },
  },
});
const W = 844, H = 390;
const out = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'out', 's4');
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Chrome's profile lives outside the worktree: inside it, the dev server's watcher reloads the page on every write.
async function launch() {
  const base = join(homedir(), '.cache', 'aranya-s4-chrome');
  mkdirSync(base, { recursive: true });
  const profile = mkdtempSync(join(base, 'run-'));
  const env = { ...process.env };
  delete env.__EGL_VENDOR_LIBRARY_DIRS;
  const proc = spawn('/usr/bin/google-chrome', [
    `--user-data-dir=${profile}`, '--remote-debugging-port=0', `--window-size=${W},${H}`, '--no-first-run', '--no-default-browser-check',
    '--mute-audio', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan', '--autoplay-policy=no-user-gesture-required', '--headless=new', 'about:blank',
  ], { stdio: 'ignore', env });
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 150 && !existsSync(portFile); i += 1) await sleep(100);
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const ws = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl);
  let id = 0;
  const waiting = new Map(), handlers = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && waiting.has(msg.id)) {
      const { ok, ko } = waiting.get(msg.id);
      waiting.delete(msg.id);
      if (msg.error) ko(new Error(msg.error.message));
      else ok(msg.result);
    } else if (msg.method) for (const h of handlers) h(msg.method, msg.params);
  };
  await new Promise((r) => (ws.onopen = r));
  const send = (method, params = {}) => new Promise((ok, ko) => { id += 1; waiting.set(id, { ok, ko }); ws.send(JSON.stringify({ id, method, params })); });
  const page = {
    send,
    on: (h) => handlers.push(h),
    async js(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    },
  };
  await send('Page.navigate', { url: 'data:text/html,<canvas id=c></canvas><script>document.getElementById("c").getContext("webgl2")</script>' });
  await sleep(500);
  return { page, pid: proc.pid, async close() { ws.close(); process.kill(proc.pid); await sleep(400); rmSync(profile, { recursive: true, force: true }); } };
}

const { page, close, pid } = await launch();
console.log('chrome', pid);
const problems = [];
page.on((method, p) => {
  if (method === 'Runtime.exceptionThrown') problems.push(`exception: ${p.exceptionDetails.exception?.description ?? p.exceptionDetails.text}`);
  if (method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'assert')) {
    const where = (p.stackTrace?.callFrames ?? []).slice(0, 6).map((f) => `${f.functionName}@${f.url.split('/').pop()}:${f.lineNumber}`).join(' < ');
    problems.push(`console.${p.type}: ${p.args.map((a) => a.value ?? a.description).join(' ')} [${where}]`);
  }
  if (method === 'Runtime.consoleAPICalled' && p.type === 'log' && /^\[(story|s4)\]/.test(String(p.args[0]?.value ?? ''))) console.log(' ', p.args.map((a) => a.value ?? a.description).join(' '));
  if (method === 'Network.loadingFailed' && !p.canceled) problems.push(`request failed: ${p.errorText}`);
});
await page.send('Runtime.enable');
await page.send('Network.enable');
await page.send('Page.enable');
// The probe the worlds and the chase's fights write to, and dynamic resolution off: S2's fresh canvas lacks the view's
// inline size, so a lowered scale would shrink the picture into a corner (reported to the coordinator).
await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__s4probe = {}; try { localStorage.setItem('aranya.controls', JSON.stringify({ dynamicResolution: false })); } catch {}
  { const err = console.error.bind(console); console.error = (...a) => { const g = a.find((x) => x && x.isBufferGeometry); if (g) { const p = g.attributes.position; err('NaN geometry: vertices ' + (p ? p.count : '-') + ', attrs ' + Object.keys(g.attributes).join('/') + ', index ' + (g.index ? g.index.count : '-') + ', first ' + (p ? Array.from(p.array.slice(0, 6)).join(',') : '')); } err(...a); }; }` });
await page.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });

const visible = (sel) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05; })()`;
const is = (sel) => page.js(visible(sel)).catch(() => false);
async function click(sel) {
  const r = await page.js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`);
  if (!r) return;
  for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: 'left', clickCount: 1 });
}
const key = (type, code) => page.send('Input.dispatchKeyEvent', { type, code, key: code });
const held = new Set();
async function hold(codes) {
  for (const c of held) if (!codes.includes(c)) { await key('keyUp', c); held.delete(c); }
  for (const c of codes) if (!held.has(c)) { await key('keyDown', c); held.add(c); }
}
async function tapKey(code) {
  await key('keyDown', code);
  await sleep(70);
  await key('keyUp', code);
}
async function still(name) {
  const shot = await page.send('Page.captureScreenshot', { format: 'png' });
  const path = join(out, `${name}.png`);
  writeFileSync(path, Buffer.from(shot.data, 'base64'));
  console.log('still', path);
}
const journal = async () => (await page.js('JSON.stringify(window.__story?.journal ?? [])').then(JSON.parse).catch(() => []));

// The eight stick directions the keys make, as yaw offsets from the camera's forward (toward +x is positive, so A,
// screen left, is +90 degrees).
const COMBOS = [
  { keys: ['KeyW'], offset: 0 }, { keys: ['KeyW', 'KeyA'], offset: Math.PI / 4 }, { keys: ['KeyA'], offset: Math.PI / 2 },
  { keys: ['KeyS', 'KeyA'], offset: (3 * Math.PI) / 4 }, { keys: ['KeyS'], offset: Math.PI }, { keys: ['KeyS', 'KeyD'], offset: -(3 * Math.PI) / 4 },
  { keys: ['KeyD'], offset: -Math.PI / 2 }, { keys: ['KeyW', 'KeyD'], offset: -Math.PI / 4 },
];
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const TITLES = { chase: 'The chase', jatayu: 'Jatayu', vow: 'The vow' };
const stills = arg.stills ? arg.stills.split(',').map((s) => { const [n, t] = s.split('@'); return { name: n, at: Number(t) }; }) : [];
let failed = false;
const chapters = arg.chapter ? [arg.chapter] : ['chase', 'jatayu', 'vow'];
for (const chapter of chapters) {
  console.log(`-- ${chapter}, ${arg.lead}'s path, from beat ${arg.beat}${arg.watch ? ', watched' : ''}`);
  await page.send('Page.navigate', { url: `${arg.base}?storylog&${arg.query || `chapter=${chapter}&lead=${arg.lead}&beat=${arg.beat}`}` });
  for (let i = 0; i < 100 && !(await is('.st-splash')); i += 1) await sleep(200);
  await click('.st-splash');
  const t0 = Date.now();
  const end = t0 + Number(arg.seconds) * 1000;
  let n = 0, finished = false, falls = 0, moved = 0, last = [0, 0], leapt = false;
  let cam = NaN, combo = null;
  const left = [...stills];
  while (Date.now() < end) {
    await sleep(250);
    n += 1;
    const secs = (Date.now() - t0) / 1000;
    while (left.length && left[0].at <= secs) await still(`${chapter}-${arg.lead}-${left.shift().name}`);
    const j = await journal();
    // Done when the flow has moved on: another chapter's beat, or a screen.
    // From this chapter's first beat on: the passed film before the vow is a screen too.
    const first = j.findIndex((x) => x.kind === 'beat' && x.detail.startsWith(`${TITLES[chapter]} /`));
    const after = first < 0 ? [] : j.slice(first + 1);
    if (after.some((x) => (x.kind === 'beat' && !x.detail.startsWith(`${TITLES[chapter]} /`)) || x.kind === 'screen')) { finished = true; break; }
    const fell = after.filter((x) => x.kind === 'fell').length;
    if (fell > falls) { falls = fell; console.log(`  fell (${falls})`); }
    if (await is('.st-card')) { await sleep(1500); await still(`${chapter}-${arg.lead}-card`); finished = true; break; }
    if (!arg.watch && (await is('.st-skip'))) { await click('.st-skip'); continue; }
    if (await is('.st-box')) { if (!arg.watch) await click('.st-box'); continue; }
    if (await is('.st-film-video')) continue;
    // Play: run along the world's route toward the next point ahead of him, sprinting; leap what can be leapt;
    // loose arrows or swing at whatever is near; roll when stuck (a roll cuts through thorns).
    const p = await page.js('JSON.stringify(window.__s4probe)').then(JSON.parse).catch(() => ({}));
    if (!p.pos || !p.route) { await hold([]); continue; }
    const [x, , z] = p.pos;
    if (Number.isNaN(cam)) cam = p.facing;
    let near = 0;
    p.route.forEach((r, i) => { if (Math.hypot(r[0] - x, r[1] - z) < Math.hypot(p.route[near][0] - x, p.route[near][1] - z)) near = i; });
    let target = p.route[Math.min(near + 1, p.route.length - 1)];
    // Between two route points, aim a few metres along the segment ahead of him.
    const a = p.route[near], b = p.route[Math.min(near + 1, p.route.length - 1)];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const t = Math.min(1, Math.max(0, ((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / (len * len)) + 6 / len);
    // A long lane is followed a few metres ahead along it; short legs (a clearing's places) are walked to one by one.
    if (len < 8) target = Math.hypot(b[0] - x, b[1] - z) > 1.5 ? b : p.route[Math.min(near + 2, p.route.length - 1)];
    else target = t >= 1 && near + 2 < p.route.length ? p.route[near + 2] : [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    // A fight: to the nearest demon, close enough for the lead's weapon, then face him and strike.
    const foes = (p.foes ?? []).filter((f) => Math.hypot(f[0] - x, f[2] - z) < 40);
    const foe = foes.sort((u, v) => Math.hypot(u[0] - x, u[2] - z) - Math.hypot(v[0] - x, v[2] - z))[0];
    const reach = arg.lead === 'laxman' ? 2.2 : 9;
    if (foe) target = [foe[0], foe[2]];
    const close = foe ? Math.hypot(foe[0] - x, foe[2] - z) < reach : false;
    // The stick is the camera's: learn where it looks from how he moves under the keys held, then hold the keys
    // that point nearest where he should go. Yaw is toward +x positive, so screen right is -90 degrees.
    const want = Math.atan2(target[0] - x, target[1] - z);
    const speed = Math.hypot(p.vel?.[0] ?? 0, p.vel?.[2] ?? 0);
    if (combo !== null && speed > 1.5) {
      const seen = Math.atan2(p.vel[0], p.vel[2]) - combo.offset;
      cam += Math.atan2(Math.sin(seen - cam), Math.cos(seen - cam)) * 0.5;
    }
    combo = COMBOS.reduce((best, c) => (Math.abs(wrap(cam + c.offset - want)) < Math.abs(wrap(cam + best.offset - want)) ? c : best));
    await hold(close ? [] : [...combo.keys, 'ShiftLeft']);
    if (close) {
      // Face him: a short push toward him turns the body.
      const face = COMBOS.reduce((best, c) => (Math.abs(wrap(cam + c.offset - want)) < Math.abs(wrap(cam + best.offset - want)) ? c : best));
      if (Math.abs(wrap(p.facing - want)) > 0.5) { await hold(face.keys); await sleep(90); await hold([]); }
    }
    if (close) await tapKey('KeyL');
    if (process.env.S4_DEBUG) console.log(JSON.stringify({ x: +x.toFixed(1), z: +z.toFixed(1), f: +p.facing.toFixed(2), cam: +cam.toFixed(2), want: +want.toFixed(2), keys: combo?.keys, v: p.vel }));
    if (n % 40 === 0) console.log(`  at ${x.toFixed(1)}, ${z.toFixed(1)}${foe ? `, ${foes.length} demons, nearest ${Math.hypot(foe[0] - x, foe[2] - z).toFixed(1)} m` : ''}`);
    moved = Math.hypot(x - last[0], z - last[1]) > 0.3 ? 0 : moved + 1;
    last = [x, z];
    if (await page.js(`[...document.querySelectorAll('button, div')].some((e) => e.textContent === 'Leap')`).catch(() => false)) {
      await tapKey('KeyI');
      if (arg.leap && !leapt) {
        leapt = true;
        await sleep(330);
        await still(`${chapter}-${arg.lead}-leap`);
      }
    }
    if (n % 2 === 0) await tapKey('KeyL');
    // At the thorns: roll into them (a roll cuts a clump through) and swing.
    const task = await page.js(`document.querySelector('.st-obj')?.textContent ?? ''`).catch(() => '');
    if (/thorns/i.test(task) && n % 3 === 0) await tapKey('KeyK');
    if (moved > 5) { await tapKey(n % 4 < 2 ? 'KeyK' : 'KeyI'); }
    // Still stuck against something: sidestep it for a moment.
    if (moved > 9) { await hold([n % 16 < 8 ? 'KeyA' : 'KeyD', 'ShiftLeft']); await sleep(700); moved = 0; }
  }
  await hold([]);
  if (!finished) { console.log(`FAIL ${chapter}: did not finish in ${arg.seconds} s`); failed = true; await still(`${chapter}-${arg.lead}-stuck`); }
  for (const j of (await journal()).slice(-6)) console.log(`  ${j.kind}: ${j.detail}`);
}
for (const p of problems) { console.log('FAIL', p); failed = true; }
await close();
console.log(failed ? 's4 run: FAILED' : 's4 run: ok');
process.exit(failed ? 1 : 0);
