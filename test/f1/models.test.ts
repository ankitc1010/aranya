import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseCharacter } from '../../src/sim/character';
import { FOE_CLIPS, kitOf, type CategoryDef } from '../../src/sim/combat/foe';
import { clipSource } from '../../src/sim/anim/animator';
import brute from '../../src/foes/brute';
import archer from '../../src/foes/archer';
import spear from '../../src/foes/spear';
import sword from '../../src/foes/sword';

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

describe('the motion M1 baked for the demons', () => {
  it.each([brute, archer, spear, sword].map((c) => [c.id, c] as const))('%s: every attack plays its own clip, and every reaction and death plays a clip or the procedural flinch', async (_, def: CategoryDef<string>) => {
    const r = await load(def.model);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    const needs = Object.values(kitOf(def).moves).map((m) => m.motion);
    const source = clipSource(r.value as never, needs);
    expect(def.attacks.map((a) => [a.id, source.supports(a.motion)])).toEqual(def.attacks.map((a) => [a.id, 'yes']));
    const rest = Object.fromEntries([...Object.values(def.reactions).map((x) => x.motion), def.death.motion].map((m) => [m.tag, source.supports(m)]));
    console.log(def.id, 'reactions and death:', JSON.stringify(rest));
    expect(Object.entries(rest).filter(([, s]) => s === 'no').map(([t]) => t)).toEqual([]);
  });
});
