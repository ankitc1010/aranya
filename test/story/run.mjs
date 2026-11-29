// The story's headless run: the title, the prologue and the choose, into chapter 1's opening scene, at 844x390, once with
// every film and scene skipped and once watched; then the example chapter's cutscene. Stills go to out/story/.
// Usage: node test/story/run.mjs [--base http://localhost:5310/] [--only skip|watch|example] [--chapter id --lead rama]
// Exits non-zero on a console error, an exception, a failed request, or a step that does not arrive in time.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { launch, sleep, watchProblems } from '../browser/cdp.mjs';

const { values: arg } = parseArgs({
  options: {
    base: { type: 'string', default: 'http://localhost:5310/' },
    only: { type: 'string', default: '' },
    chapter: { type: 'string', default: '' },
    lead: { type: 'string', default: 'rama' },
    beat: { type: 'string', default: '0' },
    seconds: { type: 'string', default: '60' },
    watch: { type: 'boolean', default: false },
    every: { type: 'string', default: '2.5' },
    query: { type: 'string', default: '' },
    tag: { type: 'string', default: '' },
  },
});
const W = 844, H = 390;
const out = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'out', 'story');
mkdirSync(out, { recursive: true });

const { page, close, pid } = await launch({ width: W, height: H });
console.log('chrome', pid);
const problems = watchProblems(page);
await page.send('Runtime.enable');
await page.send('Network.enable');
await page.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: false });

let failed = false;
const fail = (why) => {
  console.log('FAIL', why);
  failed = true;
};

async function until(test, seconds, what) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    if (await page.js(test).catch(() => false)) return true;
    await sleep(150);
  }
  fail(`timed out waiting for ${what}`);
  return false;
}

const visible = (sel) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05; })()`;

async function click(sel, text) {
  const r = await page.js(`(() => {
    const all = [...document.querySelectorAll(${JSON.stringify(sel)})];
    const e = ${text ? `all.find((x) => x.textContent.includes(${JSON.stringify(text)}))` : 'all[0]'};
    if (!e) return null;
    const b = e.getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  })()`);
  if (!r) return fail(`no ${sel} ${text ?? ''}`);
  for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: 'left', clickCount: 1 });
}

async function tap() {
  for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x: W / 2, y: H * 0.45, button: 'left', clickCount: 1 });
}

async function still(name) {
  const shot = await page.send('Page.captureScreenshot', { format: 'png' });
  const path = join(out, `${name}.png`);
  writeFileSync(path, Buffer.from(shot.data, 'base64'));
  console.log('still', path);
}

const journal = async () => (await page.js('JSON.stringify(window.__story?.journal ?? [])').then(JSON.parse).catch(() => []));

async function front(skip, query = '') {
  await page.send('Page.navigate', { url: `${arg.base}?storylog${query}` });
  await until(visible('.st-splash'), 20, 'the splash');
  await sleep(300);
  await click('.st-splash');
  // The lamp film opens the title.
  await until(visible('.st-film-video'), 10, 'the lamp film');
  if (skip) await click('.st-skip');
  await until(visible('.st-item'), skip ? 10 : 15, 'the title menu');
  await sleep(800);
  if (!skip) await still('title');
  await click('.st-item', 'New game');
  await until(visible('.st-film-video'), 10, 'the prologue film');
  if (skip) {
    await sleep(600);
    await click('.st-skip');
  } else {
    await sleep(2600);
    await still('film-caption');
    await until(visible('.st-item-img'), 60, 'the choose screen');
  }
  await until(visible('.st-item-img'), 15, 'the choose screen');
  await sleep(900);
  if (!skip) await still('choose');
  await click('.st-item', 'Ram');
}

if (!arg.only || arg.only === 'skip') {
  console.log('-- skipped');
  await front(true);
  await until(`window.__story.session?.debug().state === 'running'`, 60, 'chapter 1, running, after the choose');
  if (await page.js(`window.__story.session.inScene`)) await click('.st-skip');
  await sleep(1500);
  await still('chapter1-after-skip');
}
if (!arg.only || arg.only === 'watch') {
  console.log('-- watched');
  await front(false);
  await until(`window.__story.session?.debug().state === 'running' && window.__story.session.inScene`, 60, 'chapter 1’s opening scene, after the choose');
  await sleep(6000);
  await still('chapter1-scene');
}
if (!arg.only || arg.only === 'example') {
  console.log('-- example chapter');
  await page.send('Page.navigate', { url: `${arg.base}?storylog&example&lead=${arg.lead}` });
  await until(visible('.st-splash'), 20, 'the splash');
  await click('.st-splash');
  await until(`document.querySelector('#app')?.classList.contains('story-scene')`, 40, 'the letterbox');
  // The lines advance on their own: a still every 1.3 s shows each shot in turn.
  for (let i = 0; i < 30; i += 1) {
    await sleep(1300);
    await still(`example-${String(i).padStart(2, '0')}`);
    console.log(i, JSON.stringify(await page.js('window.__story.session?.debug()')));
    if (!(await page.js(`document.querySelector('#app')?.classList.contains('story-scene')`))) break;
  }
  await sleep(1500);
  await still('example-after');
  // Walk out (the move lesson), then the demons the beat spawns.
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyW', key: 'w' });
  await sleep(1200);
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w' });
  await sleep(3000);
  await still('example-fight');
  const dbg = await page.js('window.__story.session?.debug()');
  console.log('after the scene', JSON.stringify({ beat: dbg?.beat, state: dbg?.state, foes: dbg?.foes, hero: dbg?.hero }));
  if (!dbg || dbg.foes.length < 2) fail('the beat did not spawn its two demons');
  // The chapter's fresh canvas fills the screen, and follows a relayout.
  const box = () => page.js(`(() => { const r = document.querySelector('#game').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })()`);
  const before = await box();
  await page.send('Emulation.setDeviceMetricsOverride', { width: 780, height: 360, deviceScaleFactor: 2, mobile: false });
  await sleep(600);
  const after = await box();
  await page.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: false });
  await sleep(600);
  console.log('canvas', JSON.stringify(before), '->', JSON.stringify(after));
  if (before[0] !== W || before[1] !== H || after[0] !== 780 || after[1] !== 360) fail(`the canvas is ${before} then ${after}, not the screen`);
  // The light changes mid-chapter: the renderer is rebuilt under a fade.
  await page.js(`window.__story.session.poke('dusk')`);
  await sleep(2500);
  await still('example-dusk');
  // A fall rebuilds the world at the beat's start and plays the beat again.
  await page.js(`window.__story.session.poke('fall')`);
  await sleep(900);
  await still('example-fallen');
  await until(`window.__story.session.debug().state === 'running' && window.__story.session.inScene`, 15, 'the beat again after the fall');
  const beats = (await journal()).filter((j) => j.kind === 'beat').length;
  if (beats < 2) fail(`the beat did not restart after the fall (${beats} beat entries)`);
  await sleep(1200);
  await still('example-risen');
}
if (arg.only === 'sky') {
  console.log('-- the sky beat: the Pushpaka and Jatayu');
  await page.send('Page.navigate', { url: `${arg.base}?storylog&example&beat=1` });
  await until(visible('.st-splash'), 20, 'the splash');
  await click('.st-splash');
  await until(`document.querySelector('#app')?.classList.contains('story-scene')`, 40, 'the letterbox');
  for (let i = 0; i < 12; i += 1) {
    await sleep(1300);
    await still(`sky-${String(i).padStart(2, '0')}`);
    if (!(await page.js(`document.querySelector('#app')?.classList.contains('story-scene')`))) break;
  }
}
if (arg.only === 'continue') {
  // A scratch chapter joins the flow for this run only, so Continue and chapter select have a chapter to return to.
  const scratch = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'chapters', '29-scratch.ts');
  writeFileSync(scratch, "export { default } from '../story/example';\n");
  try {
    await sleep(800);
    console.log('-- continue and chapter select');
    await page.send('Page.navigate', { url: `${arg.base}?storylog` });
    await page.js('localStorage.clear()');
    await page.send('Page.navigate', { url: `${arg.base}?storylog` });
    await until(visible('.st-splash'), 20, 'the splash');
    await click('.st-splash');
    await until(visible('.st-film-video'), 10, 'the lamp film');
    await click('.st-skip');
    await until(visible('.st-item'), 10, 'the title menu');
    await sleep(500);
    await click('.st-item', 'New game');
    await until(visible('.st-film-video'), 10, 'the prologue');
    await sleep(500);
    await click('.st-skip');
    await until(visible('.st-item-img'), 15, 'the choose screen');
    await sleep(600);
    await click('.st-item', 'Laxman');
    await until(`document.querySelector('#app')?.classList.contains('story-scene')`, 40, 'the chapter’s scene');
    await click('.st-skip');
    await sleep(1500);
    const saved = await page.js(`localStorage.getItem('aranya.story.v1')`);
    console.log('saved', saved);
    if (!saved || !saved.includes('"lead":"laxman"')) fail('no checkpoint saved for the chapter');
    // A reload: Continue is offered and returns to the beat.
    await page.send('Page.navigate', { url: `${arg.base}?storylog` });
    await until(visible('.st-splash'), 20, 'the splash after the reload');
    await click('.st-splash');
    await until(visible('.st-film-video'), 10, 'the lamp film');
    await click('.st-skip');
    await until(visible('.st-item'), 10, 'the title menu');
    await sleep(500);
    await still('title-continue');
    await click('.st-item', 'Continue');
    await until(`window.__story.session?.debug().state === 'running'`, 40, 'the chapter, continued');
    const at = await page.js('window.__story.session.debug().beat');
    console.log('continued at', at);
    if (at !== 'morning') fail(`continued at ${at}, not the saved beat`);
    // Chapter select lists the chapter reached.
    await page.send('Page.navigate', { url: `${arg.base}?storylog` });
    await until(visible('.st-splash'), 20, 'the splash');
    await click('.st-splash');
    await until(visible('.st-film-video'), 10, 'the lamp film');
    await click('.st-skip');
    await until(visible('.st-item'), 10, 'the title menu');
    await sleep(500);
    await click('.st-item', 'Chapter select');
    await until(visible('.st-item') + ` && document.body.textContent.includes('Example')`, 10, 'the chapter list');
    await sleep(500);
    await still('chapter-select');
    await click('.st-item', 'Example');
    await until(`window.__story.session?.debug().state === 'running'`, 40, 'the chosen chapter');
  } finally {
    rmSync(scratch, { force: true });
  }
}
if (arg.chapter) {
  console.log(`-- chapter ${arg.chapter}`);
  await page.send('Page.navigate', { url: `${arg.base}?storylog&chapter=${arg.chapter}&lead=${arg.lead}&beat=${arg.beat}${arg.query}` });
  await until(visible('.st-splash'), 20, 'the splash');
  await click('.st-splash');
  const end = Date.now() + Number(arg.seconds) * 1000;
  let n = 0;
  while (Date.now() < end) {
    await sleep(arg.watch ? Number(arg.every) * 1000 : 1500);
    n += 1;
    if (arg.watch) {
      await still(`watch-${arg.chapter}${arg.tag}-${String(n).padStart(3, '0')}`);
      const d = await page.js('window.__story.session?.debug()').catch(() => null);
      if (d) console.log(n, JSON.stringify({ shot: d.shot, view: d.view, actors: d.actors.filter((a) => a.visible).map((a) => [a.name, a.head]) }));
      continue;
    }
    if (await page.js(visible('.st-skip')).catch(() => false)) await click('.st-skip');
    if (n % 4 === 1) await still(`chapter-${arg.chapter}-${n}`);
  }
}

for (const j of await journal()) console.log(`  ${j.kind}: ${j.detail}`);
for (const p of problems) fail(p);
await close();
console.log(failed ? 'story run: FAILED' : 'story run: ok');
process.exit(failed ? 1 : 0);
