// Bytes of the JS in each page's production build: raw (minified) and gzip -9, plus brotli for reference.
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, gzipSync, constants } from 'node:zlib';

const dist = new URL('../dist', import.meta.url).pathname;
const rows = {};
const rawDir = '/home/ankit-chauhan/Projects/Games/aranya-slice/out/bench/raw';
const fetchedBy = (page) => {
  const f = readdirSync(rawDir).find((n) => n.startsWith(`${page}-count-`));
  return f ? JSON.parse(readFileSync(join(rawDir, f), 'utf8')).jsFetched.map((p) => p.split('/').pop()) : null;
};
for (const page of ['three', 'babylon', 'playcanvas', 'rapier']) {
  const dir = join(dist, page, 'assets');
  let raw = 0, gz = 0, br = 0;
  let fraw = 0, fgz = 0, fbr = 0, fcount = 0;
  const fetched = fetchedBy(page);
  const files = [];
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.js'))) {
    const b = readFileSync(join(dir, f));
    const g = gzipSync(b, { level: 9 }).length;
    const r = brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
    raw += b.length; gz += g; br += r;
    if (fetched?.includes(f)) { fraw += b.length; fgz += g; fbr += r; fcount += 1; }
    files.push({ f, raw: b.length, gz: g });
  }
  rows[page] = { raw, gz, br, fetched: { files: fcount, raw: fraw, gz: fgz, br: fbr }, files };
  console.log(page.padEnd(11), `raw ${(raw / 1024).toFixed(1)} KB  gzip ${(gz / 1024).toFixed(1)} KB  brotli ${(br / 1024).toFixed(1)} KB | fetched by the page: ${fcount} of ${files.length} files, raw ${(fraw / 1024).toFixed(1)} KB gzip ${(fgz / 1024).toFixed(1)} KB brotli ${(fbr / 1024).toFixed(1)} KB`);
}
mkdirSync('/home/ankit-chauhan/Projects/Games/aranya-slice/out/bench', { recursive: true });
writeFileSync('/home/ankit-chauhan/Projects/Games/aranya-slice/out/bench/bundle-sizes.json', JSON.stringify(rows, null, 1));
