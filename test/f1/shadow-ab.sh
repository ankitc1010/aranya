#!/bin/bash
# A/B of demon shadows, kept as the record of a rejected lever: A shadow-map shadows (src/render/encounter.ts), B blob
# shadows (.cache/f1/encounter.blob.ts, not kept). Run under the GPU lock from a copy holding both versions.
set -e
cd /home/ankit-chauhan/Projects/Games/aranya-foes
C=.cache/f1
cp $C/encounter.shadowmap.ts src/render/encounter.ts
npx vite build --outDir $C/dist-a --emptyOutDir > /dev/null 2>&1
cp $C/encounter.blob.ts src/render/encounter.ts
npx vite build --outDir $C/dist-b --emptyOutDir > /dev/null 2>&1
for v in a b a b; do
  npx vite preview --port 4240 --strictPort --outDir $C/dist-$v > $C/preview-$v.log 2>&1 &
  PV=$!
  until curl -s -o /dev/null http://localhost:4240/; do sleep 0.5; done
  echo "== $v"
  node test/f1/perf.mjs 2 8 | grep '^{"run'
  for c in $(pgrep -P $PV); do for g in $(pgrep -P $c); do kill $g; done; kill $c; done; kill $PV 2>/dev/null || true
  until ! ss -ltn | grep -q ":4240 "; do sleep 0.5; done
done
cp $C/encounter.shadowmap.ts src/render/encounter.ts
sleep 2
node test/f1/stills.mjs lineup sword.slash.active brute.slam.telegraph > /dev/null
for s in lineup sword.slash.active brute.slam.telegraph; do cp $C/stills/$s.png $C/shadow/$s-a.png; done
cp $C/encounter.blob.ts src/render/encounter.ts
sleep 2
node test/f1/stills.mjs lineup sword.slash.active brute.slam.telegraph > /dev/null
for s in lineup sword.slash.active brute.slam.telegraph; do cp $C/stills/$s.png $C/shadow/$s-b.png; done
echo done
