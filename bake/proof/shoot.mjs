// Load a page in headless Chrome, wait until it sets document.title to 'done' (or 'error: ...'), and save its first canvas as PNG with
// alpha, read straight from the canvas.  Prints the page's console errors.  Chrome runs in its own process group and is closed by id.
//   node bake/proof/shoot.mjs <url> <out.png> [profileDir]
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, out, profile = mkdtempSync(join(tmpdir(), 'shoot-'))] = process.argv.slice(2);
const port = 9300 + Math.floor(Math.random() * 500);
const env = { ...process.env }; delete env.__EGL_VENDOR_LIBRARY_DIRS;
const chrome = spawn('google-chrome', ['--headless=new', `--remote-debugging-port=${port}`, '--no-sandbox', '--use-angle=gl', '--enable-webgl', '--ignore-gpu-blocklist',
  '--hide-scrollbars', `--user-data-dir=${profile}`, '--window-size=1600,1200', 'about:blank'], { env, detached: true, stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kill = () => { try { process.kill(-chrome.pid, 'SIGKILL'); } catch {} };
let code = 1;
try {
  let ws;
  for (let i = 0; i < 100 && !ws; i++) {
    await sleep(100);
    try { const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); const pg = list.find((t) => t.type === 'page'); if (pg) ws = pg.webSocketDebuggerUrl; } catch {}
  }
  if (!ws) throw new Error('chrome did not start');
  const sock = new WebSocket(ws); await new Promise((r, j) => { sock.onopen = r; sock.onerror = j; });
  let id = 0; const wait = new Map(); const logs = [];
  sock.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') logs.push('exception: ' + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text));
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) logs.push(m.params.type + ': ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
  };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; wait.set(i, r); sock.send(JSON.stringify({ id: i, method, params })); });
  await send('Runtime.enable'); await send('Page.enable'); await send('Page.navigate', { url });
  let title = '';
  for (let i = 0; i < 600 && title !== 'done' && !title.startsWith('error'); i++) { await sleep(100); title = (await send('Runtime.evaluate', { expression: 'document.title', returnByValue: true })).result?.result?.value ?? ''; }
  for (const l of logs) console.log(l);
  if (title !== 'done') throw new Error('page did not finish: ' + title);
  const r = await send('Runtime.evaluate', { expression: 'document.querySelector("canvas").toDataURL("image/png")', returnByValue: true });
  writeFileSync(out, Buffer.from(r.result.result.value.split(',')[1], 'base64'));
  await send('Browser.close'); code = 0;
} catch (e) { console.log(String(e)); }
finally { await sleep(200); kill(); process.exit(code); }
