// Headless Chrome over CDP with Node's built-in WebSocket. Starts one Chrome on a fresh profile and ends it by PID.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const CHROME_DIR = '/home/ankit-chauhan/Projects/Games/aranya-slice/.cache/chrome';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch({ width, height, extraFlags = [] }) {
  mkdirSync(CHROME_DIR, { recursive: true });
  const profile = mkdtempSync(join(CHROME_DIR, 'bench-'));
  const flags = [
    '--headless=new',
    `--use-angle=${process.env.BENCH_ANGLE ?? 'vulkan'}`,
    '--enable-features=Vulkan',
    '--ignore-gpu-blocklist',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--mute-audio',
    ...extraFlags,
    'about:blank',
  ];
  const env = { ...process.env };
  delete env.__EGL_VENDOR_LIBRARY_DIRS;
  const proc = spawn('/usr/bin/google-chrome', flags, { stdio: 'ignore', env });
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 150 && !existsSync(portFile); i += 1) await sleep(100);
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = connect(pages.find((p) => p.type === 'page').webSocketDebuggerUrl);
  await page.open;
  return {
    page,
    pid: proc.pid,
    async close() {
      page.close();
      process.kill(proc.pid);
      await new Promise((r) => (proc.exitCode !== null ? r() : proc.once('exit', r)));
      await sleep(1500);
      try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* children still flushing; swept later */ }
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
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    },
  };
}
