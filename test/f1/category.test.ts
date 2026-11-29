import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ATTACK_PHASES, checkCategory, kitOf, type AttackDef, type CategoryDef } from '../../src/sim/combat/foe';
import type { MoveDef, Window } from '../../src/sim/combat/moves';
import brute from '../../src/foes/brute';
import spear from '../../src/foes/spear';
import sword from '../../src/foes/sword';

const files = import.meta.glob<{ default: CategoryDef<string> }>('../../src/foes/*.ts', { eager: true });
const CATEGORIES = Object.values(files).map((m) => m.default);

const rolesOf = (model: string) =>
  new Set(Object.keys((JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'public', 'chars', `${model}.json`), 'utf8')) as { skeleton: { roles: object } }).skeleton.roles));

function bruteWith(edit: (a: AttackDef, i: number) => AttackDef): CategoryDef<string> {
  return { ...brute, attacks: brute.attacks.map(edit) as unknown as CategoryDef<string>['attacks'] };
}
const kinds = (def: CategoryDef<string>) => checkCategory(def).map((e) => e.kind);

describe('every category in src/foes', () => {
  it('there are the six the game names, each on its film model', () => {
    expect(CATEGORIES.map((c) => [c.id, c.model]).sort()).toEqual([['archer', 'rk_archer'], ['brute', 'rk_brute'], ['maricha', 'maricha'], ['shade', 'shade'], ['spear', 'rk_spear'], ['sword', 'rk_sword']]);
  });

  it.each(CATEGORIES.map((c) => [c.id, c] as const))('%s has five or more attacks, pairwise distinct in telegraph, shape and reach, and counter, on bones its rig has', (_, c) => {
    expect(c.attacks.length).toBeGreaterThanOrEqual(5);
    expect(checkCategory(c, rolesOf(c.model))).toEqual([]);
  });
});

describe('checkCategory refuses', () => {
  it('a dodge that cannot work: a chance past 1, no tell, or a cooldown shorter than the dodge', () => {
    const bad = (dodge: Partial<CategoryDef<string>['dodge']>) => checkCategory({ ...brute, dodge: { ...brute.dodge, ...dodge } });
    expect(bad({ chance: 1.5 })).toEqual([{ kind: 'badDodge', category: 'brute', field: 'chance' }]);
    expect(bad({ tell: 0 })).toEqual([{ kind: 'badDodge', category: 'brute', field: 'tell' }]);
    expect(bad({ cooldown: 0.5 })).toEqual([{ kind: 'badDodge', category: 'brute', field: 'cooldown' }]);
  });

  it('an attack named like the dodge', () => {
    expect(kinds(bruteWith((a, i) => (i === 0 ? { ...a, id: 'dodge' } : a)))).toContain('duplicateId');
  });

  it('two attacks with one telegraph cue, naming both', () => {
    const def = bruteWith((a) => (a.id === 'sweep' ? { ...a, telegraph: { ...a.telegraph, cue: 'windBack' } } : a));
    expect(checkCategory(def)).toEqual([{ kind: 'sharedTelegraph', category: 'brute', attacks: ['slam', 'sweep'] }]);
  });

  it('two attacks beaten by one counter', () => {
    const def = bruteWith((a) => (a.id === 'stamp' ? { ...a, counter: 'jump' } : a));
    expect(checkCategory(def)).toEqual([{ kind: 'sharedCounter', category: 'brute', attacks: ['sweep', 'stamp'] }]);
  });

  it('an attack that is another one renamed: same cue, counter, shape and reach', () => {
    const def = bruteWith((a, i) => (i === 4 ? { ...brute.attacks[0], id: 'slam2' } : a));
    expect(kinds(def).sort()).toEqual(['sharedCounter', 'sharedShape', 'sharedTelegraph']);
  });

  it('two lines of one kind whose reaches are within a quarter, and not two a long way apart', () => {
    const grab = brute.attacks.find((a) => a.id === 'grab')!;
    const shapeOf = (length: number): AttackDef => ({ ...grab, id: 'shove', telegraph: { cue: 'glint', lead: 0.3 }, counter: 'breakSight', range: [0, length], hits: [{ ...grab.hits[0], shape: { kind: 'line', length, width: 1, height: [0, 2] } }] });
    const near = bruteWith((a, i) => (i === 4 ? shapeOf(1.9) : a));
    const far = bruteWith((a, i) => (i === 4 ? shapeOf(2.4) : a));
    expect(checkCategory(near)).toEqual([{ kind: 'sharedShape', category: 'brute', attacks: ['grab', 'shove'] }]);
    expect(checkCategory(far)).toEqual([]);
  });

  it('a hollow ring and a solid one are different shapes at one reach', () => {
    const stamp = brute.attacks.find((a) => a.id === 'stamp')!;
    const hit = stamp.hits[0];
    if (hit.shape.kind !== 'ring') throw new Error('stamp is a ring');
    const asSlam = (inner: number) => bruteWith((a) => (a.id === 'stamp' ? { ...a, range: [1, 3], hits: [{ ...hit, shape: { ...hit.shape, ahead: 1.8, inner, outer: 1.4 } }] } : a));
    expect(checkCategory(asSlam(0))).toEqual([{ kind: 'sharedShape', category: 'brute', attacks: ['slam', 'stamp'] }]);
    expect(checkCategory(asSlam(0.6))).toEqual([]);
  });

  it('a duplicate id, and an attack named like a reaction move', () => {
    expect(kinds(bruteWith((a, i) => (i === 1 ? { ...a, id: 'slam' } : a)))).toContain('duplicateId');
    expect(checkCategory(bruteWith((a, i) => (i === 1 ? { ...a, id: 'death' } : a)))).toContainEqual({ kind: 'duplicateId', category: 'brute', attack: 'death' });
  });

  it('a telegraph that would fire before its attack starts', () => {
    expect(checkCategory(bruteWith((a) => (a.id === 'slam' ? { ...a, telegraph: { cue: 'windBack', lead: 1 } } : a)))).toEqual([{ kind: 'leadPastWindup', category: 'brute', attack: 'slam' }]);
  });

  it('a start range past everything its hits reach', () => {
    expect(checkCategory(bruteWith((a) => (a.id === 'charge' ? { ...a, range: [4, 13] } : a)))).toEqual([{ kind: 'outOfReach', category: 'brute', attack: 'charge', range: 13, reach: 11.2 }]);
  });

  it('a phase with no key pose for M1 to author from', () => {
    const def = bruteWith((a) => (a.id === 'stamp' ? { ...a, motion: { ...a.motion, keys: [a.motion.keys[0], ...a.motion.keys.slice(1, 3)] } } : a));
    expect(checkCategory(def)).toEqual([{ kind: 'unkeyedPhase', category: 'brute', attack: 'stamp', phase: 'recover' }]);
  });

  it('a ranged role on a category with no ranged attack', () => {
    expect(checkCategory({ ...brute, roles: ['pressure', 'hold'] })).toEqual([{ kind: 'roleNeedsRanged', category: 'brute', role: 'hold' }]);
  });

  it('a bone the model rig lacks, named once', () => {
    const roles = rolesOf('rk_brute');
    roles.delete('thigh_L');
    expect(checkCategory(brute, roles)).toEqual([{ kind: 'unknownBone', category: 'brute', bone: 'thigh_L' }]);
  });
});

function phaseNames(m: MoveDef<string>): readonly string[] {
  const marks = (w: Window | undefined) => (w === undefined || w === 'any' ? [] : [w[0][0], ...(w[1] === 'end' ? [] : [w[1][0]])]);
  return [
    ...Object.values(m.cancels).flatMap((w) => marks(w)),
    ...(m.hits ?? []).flatMap((h) => marks(h.live)),
    ...marks(m.iframes), ...marks(m.armour?.window), ...marks(m.tracking?.window),
    ...(m.free ? [m.free[0]] : []), ...(m.holds ? [m.holds] : []),
  ];
}

describe('kitOf', () => {
  it.each(CATEGORIES.map((c) => [c.id, c] as const))('%s: every window names a phase of its own move, and every cancel a move the kit has', (_, c) => {
    const kit = kitOf(c);
    for (const [id, m] of Object.entries(kit.moves)) {
      const own = new Set(m.phases.map((p) => p.name));
      expect(phaseNames(m).filter((p) => !own.has(p)).map((p) => `${id} names ${p}`)).toEqual([]);
      expect(Object.keys(m.cancels).filter((k) => !(k in kit.moves))).toEqual([]);
      expect(m.phases.filter((p) => p.dur < 0 || (p.dur === 0 && p.name !== m.holds))).toEqual([]);
    }
    expect([...Object.values(kit.reactions), kit.death].filter((k) => !(k in kit.moves))).toEqual([]);
  });

  it('an attack runs windup, active and recover for the seconds its file gives, and starts from locomotion', () => {
    const kit = kitOf(brute);
    const slam = kit.moves.slam!;
    expect(slam.phases).toEqual([{ name: 'windup', dur: 0.85 }, { name: 'active', dur: 0.1 }, { name: 'recover', dur: 0.9 }]);
    expect(slam.hits?.[0]?.live).toEqual([['active', 0], ['active', 1]]);
    expect(slam.telegraph).toEqual({ cue: 'windBack', lead: 0.8 });
    expect([slam.token, slam.cooldown, slam.tracking]).toEqual(['melee', 4, { window: [['windup', 0], ['windup', 1]], rate: 1.6 }]);
    expect(kit.fromLocomotion).toEqual({ slam: 'any', sweep: 'any', charge: 'any', grab: 'any', stamp: 'any', dodge: 'any' });
  });

  it('the dodge is a body move: a rooted flinch, then a lunge out, with iframes over both, facing the attacker', () => {
    const dodge = kitOf(sword).moves.dodge!;
    expect(dodge.phases).toEqual([{ name: 'tell', dur: 0.1 }, { name: 'go', dur: 0.22 }, { name: 'recover', dur: 0.25 }]);
    expect(dodge.drive).toEqual({ kind: 'lunge', distance: 2.2, dir: 'stick', from: 'go' });
    expect(dodge.iframes).toEqual([['tell', 0], ['go', 1]]);
    expect([dodge.track, dodge.upper, dodge.cooldown, dodge.tracking?.window]).toEqual(['body', 'claimed', 2.5, 'any']);
    expect(kitOf(spear).moves.dodge!.drive).toMatchObject({ air: 0.4 });
  });

  it('a body attack roots the feet unless it drives them, and claims the upper track', () => {
    const kit = kitOf(brute);
    expect([kit.moves.slam!.upper, kit.moves.slam!.drive]).toEqual(['claimed', { kind: 'rooted' }]);
    expect(kit.moves.charge!.drive).toEqual({ kind: 'lunge', distance: 10, dir: 'target' });
  });

  it('an upper-track shot leaves the legs to locomotion', async () => {
    const archer = (await import('../../src/foes/archer')).default;
    const shot = kitOf(archer).moves.aimedShot!;
    expect([shot.track, shot.drive, shot.upper]).toEqual(['upper', undefined, undefined]);
  });

  it('armour and the interrupt windup are one poise scale on a window', () => {
    const kit = kitOf(brute);
    expect(kit.moves.charge!.armour).toEqual({ window: [['active', 0], ['active', 1]], scale: 0.2 });
    expect(kit.moves.grab!.armour).toEqual({ window: [['windup', 0], ['windup', 1]], scale: 5 });
    expect(kit.moves.slam!.armour).toBeUndefined();
  });

  it('a flinch shakes the upper body and cannot cut a body attack; a stagger can', () => {
    const kit = kitOf(brute);
    expect(kit.moves[kit.reactions.flinch]!.track).toBe('upper');
    expect(Object.keys(kit.moves.slam!.cancels)).not.toContain(kit.reactions.flinch);
    expect(Object.keys(kit.moves.slam!.cancels)).toContain(kit.reactions.stagger);
  });

  it('the grab reaction does not collide with the brute grab attack', () => {
    const kit = kitOf(brute);
    expect(kit.reactions.grab).not.toBe('grab');
    expect(kit.moves[kit.reactions.grab]!.motion.tag).toBe('brute.grabbed');
  });

  it('death holds its last phase', () => {
    const death = kitOf(brute).moves[kitOf(brute).death]!;
    expect(death.holds).toBe('dead');
    expect(ATTACK_PHASES.every((p) => !death.phases.some((q) => q.name === p))).toBe(true);
  });

  it('is built once per category', () => {
    expect(kitOf(brute)).toBe(kitOf(brute));
  });
});
