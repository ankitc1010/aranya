import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const rules = JSON.parse(readFileSync(new URL('./owners.json', import.meta.url), 'utf8'));

export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      re += '.*';
      i++;
    } else if (c === '*') {
      re += '[^/]*';
    } else if (c === '[') {
      const end = glob.indexOf(']', i);
      re += glob.slice(i, end + 1);
      i = end;
    } else {
      re += c.replace(/[.+?^${}()|\\\]]/g, '\\$&');
    }
  }
  return new RegExp(`^${re}$`);
}

const matchers = rules.map((r) => ({ ...r, re: globToRegExp(r.glob) }));

/** The first rule that matches: `{ glob, owner, index }`. */
export function ruleOf(file) {
  const index = matchers.findIndex((m) => m.re.test(file));
  const m = matchers[index];
  return { glob: m.glob, owner: m.owner, index };
}

export function changedFiles(base) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).split('\n').filter(Boolean);
  return [...new Set([...git('diff', '--name-only', '--no-renames', base), ...git('ls-files', '--others', '--exclude-standard')])].sort();
}

function main() {
  const [unit = '', base = 'main'] = process.argv.slice(2);
  const units = new Set(rules.map((r) => r.owner).filter((o) => o !== 'coordinator' && o !== 'shared'));
  const mine = unit.split(',');
  if (!mine.every((u) => units.has(u))) {
    console.error(`usage: node tools/owners.mjs <unit[,unit...]> [base]; units: ${[...units].join(', ')}`);
    process.exit(2);
  }
  let foreign = 0;
  for (const file of changedFiles(base)) {
    const { owner } = ruleOf(file);
    const note = mine.includes(owner) ? 'ok' : owner === 'shared' ? 'shared: append under your own heading' : `FOREIGN: belongs to ${owner}`;
    if (!mine.includes(owner) && owner !== 'shared') foreign++;
    console.log(`${owner.padEnd(11)} ${file}  ${note}`);
  }
  console.log(foreign === 0 ? `${unit}: every changed file is yours or shared` : `${unit}: ${foreign} changed file(s) belong to someone else`);
  process.exit(foreign === 0 ? 0 : 1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
