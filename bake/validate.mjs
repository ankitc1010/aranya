// Run the Khronos glTF validator on each file given: prints the counts and every error and warning, exits 1 on any error.
import { readFileSync } from 'node:fs';
import validator from 'gltf-validator';
let bad = 0;
for (const f of process.argv.slice(2)) {
  const r = await validator.validateBytes(new Uint8Array(readFileSync(f)), { maxIssues: 200 });
  const i = r.issues;
  console.log(`${f}: errors ${i.numErrors} warnings ${i.numWarnings} infos ${i.numInfos} hints ${i.numHints}`);
  for (const m of i.messages.filter((m) => m.severity <= 1)) console.log(`  ${m.severity ? 'warning' : 'error'} ${m.code} ${m.pointer ?? ''} ${m.message}`);
  bad += i.numErrors;
}
process.exit(bad ? 1 : 0);
