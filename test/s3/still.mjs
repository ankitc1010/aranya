// One still of the game at 844x390. Usage: node test/s3/still.mjs <port> <query> <out.png> [waitMs] [js to run before the shot]
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { launch, phone, sleep, watchProblems } from '../browser/cdp.mjs';

const [port, query, out, wait = '6000', script = ''] = process.argv.slice(2);
const chrome = await launch({ width: 844, height: 390 });
try {
  const problems = watchProblems(chrome.page);
  await chrome.page.send('Runtime.enable');
  await chrome.page.send('Network.enable');
  await phone(chrome.page, { width: 844, height: 390, dpr: 2 });
  await chrome.page.send('Page.navigate', { url: `http://localhost:${port}/?${query}` });
  await sleep(Number(wait));
  if (script) console.log('script:', JSON.stringify(await chrome.page.js(script)));
  await sleep(script ? Number(process.env.SHOT_DELAY ?? 1500) : 0);
  const shot = await chrome.page.send('Page.captureScreenshot', { format: 'png' });
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, Buffer.from(shot.data, 'base64'));
  console.log(out, problems.length ? `problems: ${problems.join(' | ')}` : 'no problems');
} finally {
  await chrome.close();
}
