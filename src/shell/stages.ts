import type { StageDef } from '../sim/stage';

/**
 * The stage registry is the folder. `01-clearing.ts` has id `clearing` and comes first. Adding a stage is adding a
 * file; nothing here changes.
 */
const files = import.meta.glob<{ default: StageDef }>('../stages/*.ts', { eager: true });

export interface StageEntry {
  readonly id: string;
  readonly stage: StageDef;
}

/** In prefix order. Two files with one prefix, or a file without one, fail at boot in dev and in the registry test. */
export const STAGES: readonly StageEntry[] = order(files);

/** `?stage=<id>`, else the first. */
export function pickStage(search: string): StageEntry {
  throw new Error('not implemented');
}

function order(found: Record<string, { default: StageDef }>): readonly StageEntry[] {
  throw new Error('not implemented');
}
