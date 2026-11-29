import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseCharacter } from '../../src/sim/character';
import { FOE_CLIPS } from '../../src/sim/combat/foe';

const PUBLIC = join(import.meta.dirname, '..', '..', 'public', 'chars');
const MODELS = ['rk_brute', 'rk_archer', 'rk_spear', 'rk_sword'] as const;

async function load(id: string) {
  const bytes = readFileSync(join(PUBLIC, `${id}.glb`));
  const glb = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return parseCharacter(glb, JSON.parse(readFileSync(join(PUBLIC, `${id}.json`), 'utf8')), FOE_CLIPS);
}

describe('the rakshasa models in public/chars', () => {
  it.each(MODELS)('%s parses with the demon clip needs, its attack event inside the clip', async (id) => {
    const r = await load(id);
    if (!r.ok) throw new Error(`${id} does not load: ${JSON.stringify(r.errors)}`);
    const attack = r.value.clips.attack;
    expect(attack.duration).toBeGreaterThan(0);
    for (const t of Object.values(attack.events)) expect(t).toBeLessThanOrEqual(attack.duration);
    expect(Object.keys(r.value.rig.roles)).toEqual(expect.arrayContaining(['head', 'chest', 'hips', 'hand_R', 'hand_L', 'thigh_L', 'thigh_R']));
  });
});
