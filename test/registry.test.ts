import { describe, expect, it } from 'vitest';
import type { StageDef } from '../src/sim/stage';
import { STAGES, order, pickStage } from '../src/shell/stages';

const fake = (name: string) => ({ default: { name } as unknown as StageDef });
const names = (entries: ReturnType<typeof order>) => entries.map((e) => `${e.id}:${(e.stage as unknown as { name: string }).name}`);

describe('stage registry', () => {
  it('derives ids and order from file names alone', () => {
    const files = { '../stages/10-bridge.ts': fake('bridge'), '../stages/01-clearing.ts': fake('clearing'), '../stages/02-river-bend.ts': fake('river') };
    expect(names(order(files))).toEqual(['clearing:clearing', 'river-bend:river', 'bridge:bridge']);
  });

  it('picks up a new file with no other edit', () => {
    const before = { '../stages/01-clearing.ts': fake('clearing') };
    const after = { ...before, '../stages/02-cave.ts': fake('cave') };
    expect(order(before).map((e) => e.id)).toEqual(['clearing']);
    expect(order(after).map((e) => e.id)).toEqual(['clearing', 'cave']);
  });

  it('orders prefixes as numbers, not text', () => {
    const files = { '../stages/9-a.ts': fake('a'), '../stages/10-b.ts': fake('b') };
    expect(order(files).map((e) => e.id)).toEqual(['a', 'b']);
  });

  it('refuses a file with no prefix and two files with one prefix or one id', () => {
    expect(() => order({ '../stages/clearing.ts': fake('x') })).toThrow(/numeric prefix/);
    expect(() => order({ '../stages/01-a.ts': fake('a'), '../stages/01-b.ts': fake('b') })).toThrow(/share a prefix/);
    expect(() => order({ '../stages/01-a.ts': fake('a'), '../stages/02-a.ts': fake('b') })).toThrow(/share a id/);
  });

  it('picks the stage named by ?stage, else the first, else fails naming the ones that exist', () => {
    const entries = order({ '../stages/01-a.ts': fake('a'), '../stages/02-b.ts': fake('b') });
    expect(pickStage('', entries).id).toBe('a');
    expect(pickStage('?stage=b&controls', entries).id).toBe('b');
    expect(() => pickStage('?stage=zzz', entries)).toThrow(/Stages: a, b/);
  });

  it('finds the real stage folder, with the clearing first', () => {
    expect(STAGES[0]?.id).toBe('clearing');
  });
});
