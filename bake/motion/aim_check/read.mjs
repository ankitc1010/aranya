// Open a page in headless Chrome, wait for document.title 'done', print JSON.stringify(window.result). Chrome is closed by its pid.
//   node bake/motion/aim_check/read.mjs <url> <profileDir>
import { spawn } from 'node:child_process';
const [url, profile] = process.argv.slice(2);
const port = 9800 + Math.floor(Math.random() * 150);
const env = { ...process.env }; delete env.__EGL_VENDOR_LIBRARY_DIRS;
const chrome = spawn('google-chrome', ['--headless=new', `--remote-debugging-port=${port}`, '--no-sandbox', '--use-angle=gl', `--user-data-dir=${profile}`, 'about:blank'], { env, detached: true, stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let code = 1;
try {
  let ws;
  for (let i = 0; i < 100 && !ws; i++) {
    await sleep(100);
    try { const pg = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page'); if (pg) ws = pg.webSocketDebuggerUrl; } catch {}
  }
  if (!ws) throw new Error('chrome did not start');
  const sock = new WebSocket(ws); await new Promise((r, j) => { sock.onopen = r; sock.onerror = j; });
  let id = 0; const wait = new Map();
  sock.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; wait.set(i, r); sock.send(JSON.stringify({ id: i, method, params })); });
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result?.result?.value;
  await send('Page.navigate', { url });
  let title = '';
  for (let i = 0; i < 600 && title !== 'done' && !title.startsWith('error'); i++) { await sleep(100); title = (await evaluate('document.title')) ?? ''; }
  if (title !== 'done') throw new Error('page did not finish: ' + title);
  console.log(await evaluate('JSON.stringify(window.result)'));
  await send('Browser.close'); code = 0;
} catch (e) { console.error(String(e)); }
finally { await sleep(200); try { process.kill(-chrome.pid, 'SIGKILL'); } catch {} process.exit(code); }
