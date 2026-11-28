// Chrome over the DevTools protocol with Node's own WebSocket.
// `launch` starts Chrome on a fresh profile under .cache/chrome (not /tmp, which has a small quota);
// `close` ends that one process by its PID. Touch helpers press on-screen controls by their DOM rect.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export async function launch({ width, height, headed = false, chrome = '/usr/bin/google-chrome' }) {
  const base = join(root, '.cache', 'chrome');
  mkdirSync(base, { recursive: true });
  const profile = mkdtempSync(join(base, 'run-'));
  const flags = [
    `--user-data-dir=${profile}`,
    '--remote-debugging-port=0',
    `--window-size=${width},${height}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--mute-audio',
    '--ignore-gpu-blocklist',
    // Headless Chrome reaches the real GPU through ANGLE on Vulkan.
    '--use-angle=vulkan',
    '--enable-features=Vulkan',
    ...(headed ? [] : ['--headless=new']),
    'about:blank',
  ];
  const env = { ...process.env };
  // WebGL fails in Chrome launched from this shell while this is set.
  delete env.__EGL_VENDOR_LIBRARY_DIRS;
  const proc = spawn(chrome, flags, { stdio: 'ignore', env });
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 150 && !existsSync(portFile); i += 1) await sleep(100);
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = connect(pages.find((p) => p.type === 'page').webSocketDebuggerUrl);
  await page.open;
  // A fresh headless Chrome loses its first WebGL context while the GPU process starts (bench/engines/RESULTS.md),
  // so spend one on a throwaway page before the game asks for its own.
  await page.send('Page.navigate', { url: 'data:text/html,<canvas id=c></canvas><script>document.getElementById("c").getContext("webgl2")</script>' });
  await sleep(500);
  return {
    page,
    pid: proc.pid,
    async close() {
      page.close();
      process.kill(proc.pid);
      await sleep(400);
      rmSync(profile, { recursive: true, force: true });
    },
  };
}

function connect(url) {
  const ws = new WebSocket(url);
  let id = 0;
  const waiting = new Map();
  const handlers = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && waiting.has(msg.id)) {
      const { ok, ko } = waiting.get(msg.id);
      waiting.delete(msg.id);
      if (msg.error) ko(new Error(msg.error.message));
      else ok(msg.result);
    } else if (msg.method) for (const h of handlers) h(msg.method, msg.params);
  };
  const send = (method, params = {}) =>
    new Promise((ok, ko) => {
      id += 1;
      waiting.set(id, { ok, ko });
      ws.send(JSON.stringify({ id, method, params }));
    });
  return {
    open: new Promise((r) => (ws.onopen = r)),
    send,
    on: (h) => handlers.push(h),
    close: () => ws.close(),
    async js(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(`${expression.slice(0, 80)}: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
      return r.result.value;
    },
  };
}

/** Console errors, exceptions and failed requests, collected as they arrive. */
export function watchProblems(page) {
  const problems = [];
  page.on((method, p) => {
    if (method === 'Runtime.exceptionThrown') problems.push(`exception: ${p.exceptionDetails.exception?.description ?? p.exceptionDetails.text}`);
    if (method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'assert')) problems.push(`console.${p.type}: ${p.args.map((a) => a.value ?? a.description).join(' ')}`);
    if (method === 'Network.loadingFailed' && !p.canceled) problems.push(`request failed: ${p.errorText}`);
  });
  return problems;
}

/** Emulates a phone held sideways (or upright) with touch. */
export async function phone(page, { width, height, dpr = 3 }) {
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile: true });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
}

/** Centre of the element matching `selector`, in CSS px. */
export async function centre(page, selector) {
  const r = await page.js(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, h: b.height }; })()`);
  if (!r) throw new Error(`no element ${selector}`);
  return r;
}

/**
 * Multi-touch through CDP. Each finger has a stable id; `set` sends the whole set of fingers down now,
 * so a held D-pad and a tapped button coexist as real multi-touch.
 */
export function fingers(page) {
  const down = new Map();
  const points = () => [...down.entries()].map(([id, p]) => ({ x: p.x, y: p.y, id, radiusX: 8, radiusY: 8, force: 1 }));
  return {
    async press(id, x, y) {
      down.set(id, { x, y });
      await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points() });
    },
    async move(id, x, y) {
      down.set(id, { x, y });
      await page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points() });
    },
    // Measured in Chrome: a touchEnd lifts exactly the points it lists and leaves the others down.
    async release(id) {
      const p = down.get(id);
      if (!p) return;
      down.delete(id);
      await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x: p.x, y: p.y, id }] });
    },
    async tap(id, x, y, holdMs = 60) {
      await this.press(id, x, y);
      await sleep(holdMs);
      await this.release(id);
    },
  };
}
