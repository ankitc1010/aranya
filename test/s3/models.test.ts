import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseCharacter } from '../../src/sim/character';
import { FOE_CLIPS } from '../../src/sim/combat/foe';

const PUBLIC = join(import.meta.dirname, '..', '..', 'public', 'chars');

const MARICHA_CLIPS = { ...FOE_CLIPS, cry: { need: 'required' }, reveal: { need: 'required' } } as const;

async function load(id: string, clips: Parameters<typeof parseCharacter>[2] = FOE_CLIPS) {
  const bytes = readFileSync(join(PUBLIC, `${id}.glb`));
  const glb = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return parseCharacter(glb, JSON.parse(readFileSync(join(PUBLIC, `${id}.json`), 'utf8')), clips);
}

describe('chapter 1 demon models in public/chars', () => {
  it.each(['shade', 'maricha'])('%s parses with the demon clip needs', async (id) => {
    const r = await load(id);
    if (!r.ok) throw new Error(`${id} does not load: ${JSON.stringify(r.errors)}`);
    expect(r.value.clips.attack?.duration ?? 0).toBeGreaterThan(0);
    expect(Object.keys(r.value.rig.roles)).toEqual(expect.arrayContaining(['head', 'chest', 'hips', 'hand_R', 'hand_L']));
  });

  it("maricha keeps the film's cry, reveal and fall beside the grafted idle, run, attack and hurt", async () => {
    const r = await load('maricha', MARICHA_CLIPS);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    for (const c of ['cry', 'reveal', 'fall', 'idle', 'run', 'attack', 'hurt'] as const) expect(r.value.clips[c]?.duration ?? 0).toBeGreaterThan(0);
  });
});
