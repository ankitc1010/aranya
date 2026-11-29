// Both of chapter 1's paths in the browser at 844x390, every cutscene skipped: each beat entered at its checkpoint
// and played a few seconds, then the abduction to its film. The Node run (test/s3/chapters.test.ts) proves each beat
// finishes; this proves each one loads, draws and skips in a real page, and that the film comes up.
// Usage: node test/s3/paths.mjs <port> [secondsPerBeat]
// Exits non-zero on a console error, an exception, a failed request, or a beat or film that does not arrive.
import { launch, sleep, watchProblems } from '../browser/cdp.mjs';

const [port = '5320', per = '6'] = process.argv.slice(2);
const W = 844, H = 390;
const PATHS = [
  ['panchavati-ram', 'rama', ['morning', 'the brook', 'the bamboo', 'illusions', 'reveal', 'his cry', 'the run back']],
  ['panchavati-laxman', 'laxman', ['morning', 'practice', 'scouts', 'the cry', 'the line', 'the rekha', 'the brothers']],
];

const chrome = await launch({ width: W, height: H });
const { page } = chrome;
const problems = watchProblems(page);
const failures = [];
await page.send('Runtime.enable');
await page.send('Network.enable');
await page.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: false });

const visible = (sel) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05; })()`;
async function click(sel) {
  const r = await page.js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`).catch(() => null);
  if (!r) return false;
  for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: 'left', clickCount: 1 });
  return true;
}
async function until(test, seconds) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    if (await page.js(test).catch(() => false)) return true;
    await sleep(150);
  }
  return false;
}
const journal = async () => JSON.parse(await page.js('JSON.stringify(window.__story?.journal ?? [])').catch(() => '[]'));

/** Opens a chapter at a beat, taps the splash, and for `seconds` skips anything skippable. */
async function open(chapter, lead, beat, seconds) {
  await page.send('Page.navigate', { url: `http://localhost:${port}/?chapter=${chapter}&lead=${lead}&beat=${beat}` });
  if (!(await until(visible('.st-splash'), 30))) return failures.push(`${chapter} ${beat}: no splash`);
  await click('.st-splash');
  const end = Date.now() + seconds * 1000;
  let skipped = 0;
  while (Date.now() < end) {
    if (await page.js(visible('.st-skip')).catch(() => false)) {
      await click('.st-skip');
      skipped += 1;
    }
    await sleep(250);
  }
  return skipped;
}

for (const [chapter, lead, beats] of PATHS) {
  for (const [i, name] of beats.entries()) {
    const skipped = await open(chapter, lead, i, Number(per));
    const j = await journal();
    const entered = j.some((e) => e.kind === 'beat' && e.detail.endsWith(`/ ${name}`));
    const errors = j.filter((e) => e.kind === 'error');
    console.log(`${lead} ${chapter} beat ${i} ${name}: ${entered ? 'entered' : 'NOT ENTERED'}, ${skipped} skips, journal ${j.map((e) => e.kind).join(' ')}`);
    if (!entered) failures.push(`${chapter} beat ${i} ${name} not entered`);
    if (errors.length) failures.push(`${chapter} beat ${i}: ${errors.map((e) => e.detail).join('; ')}`);
  }
  // The abduction on this path: its first scene skipped, then the film must come up.
  await page.send('Page.navigate', { url: `http://localhost:${port}/?chapter=abduction&lead=${lead}` });
  await until(visible('.st-splash'), 30);
  await click('.st-splash');
  let film = false;
  for (const end = Date.now() + 40_000; !film && Date.now() < end; await sleep(250)) {
    film = await page.js(visible('.st-film')).catch(() => false);
    if (!film && (await page.js(visible('.st-skip')).catch(() => false))) await click('.st-skip');
  }
  const playing = film && (await until(`(() => { const v = document.querySelector('.st-film-video'); return !!v && v.currentTime > 0.5; })()`, 15));
  console.log(`${lead} abduction: film ${film ? 'up' : 'NOT UP'}, ${playing ? 'playing' : 'NOT PLAYING'}`);
  if (!film || !playing) failures.push(`${lead}: the abduction film did not play`);
}

console.log(problems.length ? `problems:\n  ${problems.join('\n  ')}` : 'no console problems');
console.log(failures.length ? `failures:\n  ${failures.join('\n  ')}` : 'every beat entered, both films up');
await chrome.close();
process.exit(problems.length || failures.length ? 1 : 0);
