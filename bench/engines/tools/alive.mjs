// Evidence that animation runs: canvas screenshots 700 ms apart must differ, per engine.
import { createHash } from 'node:crypto';
import { launch, sleep } from './cdp.mjs';
for (const engine of ['three', 'babylon', 'playcanvas']) {
  const c = await launch({ width: 844, height: 390 });
  try {
    await c.page.send('Page.enable');
    await c.page.send('Page.navigate', { url: 'data:text/html,<canvas id=c></canvas><script>document.getElementById("c").getContext("webgl2")</script>' });
    await sleep(2500);
    await c.page.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: false });
    await c.page.send('Page.navigate', { url: `http://127.0.0.1:4290/${engine}/${engine}.html` });
    await sleep(4000);
    const hashes = [];
    for (let i = 0; i < 4; i += 1) {
      const s = await c.page.send('Page.captureScreenshot', { format: 'png' });
      hashes.push(createHash('md5').update(s.data).digest('hex').slice(0, 8));
      await sleep(700);
    }
    console.log(engine, 'distinct frames', new Set(hashes).size, 'of 4');
  } finally { await c.close(); }
}
