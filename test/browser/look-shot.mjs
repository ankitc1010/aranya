// Screenshots of look.html at the phone sizes. Usage: node test/browser/look-shot.mjs [port] [yaw] [tag] [query, e.g. clip=bow_draw&t=0.25&face=shout]
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, phone, sleep, watchProblems } from './cdp.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const port = process.argv[2] ?? '5202';
const yaw = process.argv[3] ?? '0.6';
const tag = process.argv[4] ?? '';
const query = process.argv[5] ? `&${process.argv[5]}` : '';
const sizes = [[844, 390], [932, 430], [667, 375]];
mkdirSync(join(root, 'out', 'shots'), { recursive: true });

const chrome = await launch({ width: 844, height: 390 });
try {
  const problems = watchProblems(chrome.page);
  await chrome.page.send('Runtime.enable');
  for (const [w, h] of sizes) {
    await phone(chrome.page, { width: w, height: h, dpr: 3 });
    await chrome.page.send('Page.navigate', { url: `http://localhost:${port}/look.html?still=${yaw}&manual${query}` });
    for (let i = 0; i < 300; i += 1) {
      if (await chrome.page.js('window.__ready === true').catch(() => false)) break;
      await sleep(200);
    }
    await chrome.page.js('(() => { for (let i = 0; i < 3; i++) window.__look.draw(); return 1; })()');
    await sleep(500);
    await chrome.page.js('window.__look.draw()');
    const shot = await chrome.page.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(root, 'out', 'shots', `look-${w}x${h}${tag}.png`), Buffer.from(shot.data, 'base64'));
    console.log(w, h, JSON.stringify(await chrome.page.js('window.__look.stats()')));
  }
  console.log(problems.length ? problems.join('\n') : 'no problems');
} finally {
  await chrome.close();
}
