import { defineCategory } from '../sim/combat/foe';

/**
 * The brute (rk_brute): a club, a big frame, and pressure. The example category: copy this file, rename it, change
 * the model and the attacks, and the encounter can import it. Each of its five attacks differs from the others in
 * its telegraph, its reach and shape, and the counter that beats it; checkCategory enforces that at load.
 *
 * D1's first cut of the numbers. F1 owns this file and tunes them.
 */
const need = (move: string, describe: string, fallback = 'procedural') => ({ tag: `brute.${move}`, describe, fallback });

export default defineCategory({
  id: 'brute',
  model: 'rk_brute',
  vitals: { health: 420, poise: 140, regenDelay: 2, regen: 30 },
  hurtboxes: [
    { bone: 'head', zone: 'head', from: [0, 0.02, 0], to: [0, 0.24, 0], radius: 0.15 },
    { bone: 'chest', zone: 'torso', from: [0, -0.15, 0], to: [0, 0.3, 0], radius: 0.3 },
    { bone: 'hips', zone: 'torso', from: [0, -0.05, 0], to: [0, 0.25, 0], radius: 0.26 },
    { bone: 'thigh_L', zone: 'limb', from: [0, 0, 0], to: [0, -0.5, 0], radius: 0.13 },
    { bone: 'thigh_R', zone: 'limb', from: [0, 0, 0], to: [0, -0.5, 0], radius: 0.13 },
  ],
  senses: { sight: 30, fov: 2.4, hearing: 20, memory: 4 },
  locomotion: { walk: 1.4, run: 4.2, sprint: 6.5 },
  roles: ['pressure', 'flank'],
  spacing: [2, 5],
  attacks: [
    {
      id: 'slam', range: [1.2, 2.6],
      telegraph: { cue: 'windBack', lead: 0.8 },
      windup: 0.85, active: 0.1, recover: 0.9,
      hit: { shape: { kind: 'ring', ahead: 1.8, inner: 0, outer: 1.4, height: 1 }, damage: 40, poise: 70, reaction: 'knockdown', push: 4 },
      counter: 'dodgeThrough', cooldown: 4, token: 'melee', tracking: 1.6, weight: 1,
      motion: need('slam', 'overhead two-handed club slam, long windup with the club behind the head'),
    },
    {
      id: 'sweep', range: [0.8, 2.4],
      telegraph: { cue: 'crouch', lead: 0.45 },
      windup: 0.5, active: 0.2, recover: 0.6,
      hit: { shape: { kind: 'arc', radius: 2.6, angle: 3.2, height: [0, 0.7] }, damage: 22, poise: 50, reaction: 'knockdown', push: 2 },
      counter: 'jump', cooldown: 3, token: 'melee', tracking: 2.5, weight: 0.9,
      motion: need('sweep', 'low crouching club sweep at ankle height, a full half turn'),
    },
    {
      id: 'charge', range: [5, 12],
      telegraph: { cue: 'roar', lead: 0.7 },
      windup: 0.75, active: 0.9, recover: 0.8,
      hit: { shape: { kind: 'line', length: 1.2, width: 1.4, height: [0.2, 2] }, damage: 30, poise: 90, reaction: 'launch', push: 7 },
      drive: { kind: 'lunge', distance: 10, dir: 'target' },
      armour: { window: [['active', 0], ['active', 1]], scale: 0.2 },
      counter: 'sidestep', cooldown: 6, token: 'melee', tracking: 3, weight: 0.8, favours: ['pressure'],
      motion: need('charge', 'roar then a straight shoulder charge, head down, cannot turn once running'),
    },
    {
      id: 'grab', range: [0.6, 1.5],
      telegraph: { cue: 'redFlash', lead: 0.5 },
      windup: 0.55, active: 0.15, recover: 1,
      hit: { shape: { kind: 'blade', bone: 'hand_R', from: [0, 0, 0], to: [0, 0.25, 0], radius: 0.3 }, damage: 35, poise: 200, reaction: 'grab', push: 0, throughCover: true },
      windupPoise: 2,
      counter: 'interrupt', cooldown: 8, token: 'melee', tracking: 4, weight: 0.6,
      motion: need('grab', 'one-handed throat grab, lift and throw; the reach hand is open and glowing in the windup'),
    },
    {
      id: 'stamp', range: [0, 4],
      telegraph: { cue: 'stamp', lead: 0.55 },
      windup: 0.6, active: 0.12, recover: 0.7,
      hit: { shape: { kind: 'ring', ahead: 0, inner: 1.2, outer: 4.5, height: 0.5 }, damage: 15, poise: 60, reaction: 'stagger', push: 3 },
      counter: 'close', cooldown: 5, tracking: 0, weight: 0.7,
      motion: need('stamp', 'raises one knee high and stamps: a shockwave ring that leaves his feet safe'),
    },
  ],
  reactions: {
    flinch: { phases: [{ name: 'hit', dur: 0.18 }], motion: need('flinch', 'directional flinch, barely moves') },
    stagger: { phases: [{ name: 'hit', dur: 0.25 }, { name: 'recover', dur: 0.5 }], motion: need('stagger', 'directional stagger back a step', 'flinch') },
    knockdown: { phases: [{ name: 'fall', dur: 0.6 }, { name: 'ground', dur: 1 }, { name: 'rise', dur: 0.8 }], motion: need('knockdown', 'falls heavily, directional, and rises') },
    launch: { phases: [{ name: 'air', dur: 0.5 }, { name: 'ground', dur: 1 }, { name: 'rise', dur: 0.8 }], motion: need('launch', 'thrown back off his feet', 'knockdown') },
    grab: { phases: [{ name: 'held', dur: 0.6 }], motion: need('grabbed', 'shoves free', 'stagger') },
  },
  death: { phases: [{ name: 'fall', dur: 1.4 }, { name: 'dead', dur: 0 }], motion: need('death', 'drops to the knees and falls forward', 'knockdown') },
});
