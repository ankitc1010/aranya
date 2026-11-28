import type { StageDef } from '../sim/stage';

/**
 * The stage registry is the folder. `01-clearing.ts` has id `clearing` and comes first. Adding a stage is adding a
 * file; nothing here changes.
 */
const files = import.meta.glob<{ default: StageDef }>('../stages/*.ts', { eager: true });

const FILE = /(?:^|\/)(\d+)-([^/]+)\.ts$/;

export interface StageEntry {
  readonly id: string;
  readonly stage: StageDef;
}

/** In prefix order. Two files with one prefix, or a file without one, fail at boot in dev and in the registry test. */
export const STAGES: readonly StageEntry[] = order(files);

/** `?stage=<id>`, else the first. An id no file has is an error that lists the ones that exist. */
export function pickStage(search: string, stages: readonly StageEntry[] = STAGES): StageEntry {
  const first = stages[0];
  if (!first) throw new Error('No stage files in src/stages/');
  const id = new URLSearchParams(search).get('stage');
  if (id === null) return first;
  const found = stages.find((s) => s.id === id);
  if (!found) throw new Error(`No stage "${id}". Stages: ${stages.map((s) => s.id).join(', ')}`);
  return found;
}

/** Builds the registry from a glob result: the path's numeric prefix orders it and the rest of the name is the id. */
export function order(found: Record<string, { default: StageDef }>): readonly StageEntry[] {
  const rows = Object.entries(found).map(([path, mod]) => {
    const m = FILE.exec(path);
    if (!m) throw new Error(`Stage file ${path} has no numeric prefix; name it like 01-clearing.ts`);
    return { prefix: Number(m[1]), id: m[2] as string, path, stage: mod.default };
  });
  rows.sort((a, b) => a.prefix - b.prefix);
  for (const [i, r] of rows.entries()) {
    const twin = rows.slice(0, i).find((o) => o.prefix === r.prefix || o.id === r.id);
    if (twin) throw new Error(`Stage files ${twin.path} and ${r.path} share a ${twin.prefix === r.prefix ? 'prefix' : 'id'}`);
  }
  return rows.map(({ id, stage }) => ({ id, stage }));
}
