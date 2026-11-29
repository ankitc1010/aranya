import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve, dirname } from 'node:path';

const root = resolve(import.meta.dirname, '..', '..');
export const src = join(root, 'src');

export function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

export interface Import {
  readonly from: string;
  readonly spec: string;
  /** The module the specifier names, relative to src/ without extension, or the bare package name. */
  readonly target: string;
  readonly typeOnly: boolean;
}

export function imports(file: string): Import[] {
  const text = readFileSync(file, 'utf8');
  const out: Import[] = [];
  const re = /^\s*(import|export)\s+(type\s+)?[^'"]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/gm;
  for (const m of text.matchAll(re)) {
    const spec = m[3] ?? m[4] ?? '';
    const typeOnly = Boolean(m[2]) || m[0].includes('import(');
    const target = spec.startsWith('.') ? relative(src, resolve(dirname(file), spec)).replace(/\.(ts|json)$/, '') : spec;
    out.push({ from: relative(src, file), spec, target, typeOnly });
  }
  return out;
}

export const all = files(src).flatMap(imports);
export const SIM = /^(sim|heroes|stages|mechanics|foes)\//;
