import { defineCategory, type KeyPose } from '../sim/combat/foe';

const need = (move: string, describe: string, fallback = 'procedural') => ({ tag: `shade.${move}`, describe, fallback });
const attack = (move: string, describe: string, ...keys: [KeyPose, ...KeyPose[]]) => ({ ...need(move, describe), keys });
const key = (phase: KeyPose['at'][0], u: number, pose: string): KeyPose => ({ at: [phase, u], pose });

const dart = { kind: 'goldenDart', speed: 30, gravity: 1, radius: 0.08, life: 0.9, pierce: 0 };

// A golden illusion of Maricha: half a sword's health and poise, quick feet, short windups. Never armoured.
export default defineCategory({
  id: 'shade',
  model: 'shade',
  vitals: { health: 110, poise: 40, regenDelay: 1.2, regen: 30 },
  hurtboxes: [
    { bone: 'head', zone: 'head', from: [0, 0.02, 0], to: [0, 0.23, 0], radius: 0.13 },
    { bone: 'chest', zone: 'torso', from: [0, -0.14, 0], to: [0, 0.28, 0], radius: 0.24 },
    { bone: 'hips', zone: 'torso', from: [0, -0.05, 0], to: [0, 0.22, 0], radius: 0.21 },
    { bone: 'upperarm_L', zone: 'limb', from: [0, 0, 0], to: [0, -0.3, 0], radius: 0.09 },
    { bone: 'upperarm_R', zone: 'limb', from: [0, 0, 0], to: [0, -0.3, 0], radius: 0.09 },
    { bone: 'thigh_L', zone: 'limb', from: [0, 0, 0], to: [0, -0.5, 0], radius: 0.11 },
    { bone: 'thigh_R', zone: 'limb', from: [0, 0, 0], to: [0, -0.5, 0], radius: 0.11 },
  ],
  senses: { sight: 32, fov: 2.6, hearing: 22, memory: 4 },
  locomotion: { walk: 2.2, run: 7, sprint: 9.5 },
  roles: ['pressure', 'flank', 'hold'],
  spacing: [2, 5],
  attacks: [
    {
      id: 'flickerSlash', range: [0.6, 2],
      telegraph: { cue: 'windBack', lead: 0.2 },
      windup: 0.25, active: 0.2, recover: 0.3,
      hits: [{ shape: { kind: 'arc', inner: 0, radius: 1.9, angle: 2.2, height: [0.5, 1.8] }, damage: 6, poise: 20, reaction: 'flinch', push: 2 }],
      counter: 'dodgeThrough', cooldown: 2.4, token: 'melee', tracking: 3.5, weight: 1,
      motion: attack('flickerSlash', "R_SWORD's blow cut short: one quick forehand at the waist, the figure flickering out and back in over the cut",
        key('windup', 0.8, 'R_SWORD at 0: the blade wound back over the right shoulder, a hair of gold smoke trailing'),
        key('active', 0.5, 'R_SWORD at .45: the cut from his right to his left, rh at about (3, 10, 3)'),
        key('recover', 1, 'K_GUARD'),
      ),
    },
    {
      id: 'phantomThrust', range: [2, 4],
      telegraph: { cue: 'glint', lead: 0.3 },
      windup: 0.35, active: 0.18, recover: 0.4,
      hits: [{ shape: { kind: 'line', length: 1.2, width: 0.5, height: [0.8, 1.6] }, damage: 8, poise: 30, reaction: 'stagger', push: 3 }],
      drive: { kind: 'lunge', distance: 3, dir: 'target' },
      counter: 'sidestep', cooldown: 3.6, token: 'melee', tracking: 3.5, weight: 0.9,
      motion: attack('phantomThrust', 'a point-first lunge that crosses the gap as a streak of gold; the point glints as it is set',
        key('windup', 0, 'K_GUARD'),
        key('windup', 0.8, 'the blade drawn back to the right hip, point forward, rh (-2.2, 8.5, -1); a slight crouch, pel y 7.1'),
        key('active', 0.5, 'the lunge: the sword arm straight out at the chest, rh (-0.8, 10.5, 6); the left foot far forward, lf z 3.5'),
        key('recover', 1, 'K_GUARD'),
      ),
    },
    {
      id: 'blinkStrike', range: [2.5, 4.8],
      telegraph: { cue: 'redFlash', lead: 0.3 },
      windup: 0.4, active: 0.15, recover: 0.5,
      hits: [{ shape: { kind: 'arc', inner: 0, radius: 1.6, angle: 4.4, height: [0.4, 1.8] }, damage: 10, poise: 40, reaction: 'stagger', push: 3 }],
      drive: { kind: 'lunge', distance: 3, dir: 'target' },
      poise: { window: [['windup', 0], ['windup', 1]], scale: 2 },
      counter: 'interrupt', cooldown: 6.0, token: 'melee', tracking: 4, weight: 0.8, favours: ['flank'],
      motion: attack('blinkStrike', 'flickers out at its feet and cuts from where the hero stood a beat ago: a round cut all about the landing place',
        key('windup', 0, 'K_GUARD'),
        key('windup', 0.8, 'crouched and turned away, pelr yaw 120, the body gone translucent; rh (-3, 9, -2), the blade low behind'),
        key('active', 0.4, 'arrives mid-turn, pelr yaw back through 0 and on to -140, the blade at arm\'s length at the waist, rh (4, 10, 2)'),
        key('recover', 1, 'K_GUARD'),
      ),
    },
    {
      id: 'mirageBurst', range: [0.5, 3.2],
      telegraph: { cue: 'groundRing', lead: 0.45 },
      windup: 0.5, active: 0.3, recover: 0.5,
      hits: [{ shape: { kind: 'ring', ahead: 0, inner: 0.9, outer: 3.2, height: 1.2 }, damage: 7, poise: 35, reaction: 'stagger', push: 4 }],
      counter: 'dodgeOut', cooldown: 7.5, token: 'melee', tracking: 0, weight: 0.7,
      motion: attack('mirageBurst', 'stamps the ground and bursts into a ring of gold light that leaves the spot at his own feet safe',
        key('windup', 0, 'K_GUARD'),
        key('windup', 0.8, 'both arms drawn in to the chest, crouched, pel y 6.6, the figure glowing'),
        key('active', 0, 'arms flung wide, rh (-5, 11, 0), lh (5, 11, 0), cher pitch back -15: the ring bursts out'),
        key('recover', 1, 'K_GUARD'),
      ),
    },
    {
      id: 'goldenDart', range: [5, 20],
      telegraph: { cue: 'chant', lead: 0.35 },
      windup: 0.45, active: 0.05, recover: 0.4,
      hits: [{ shape: { kind: 'missile', bone: 'hand_R', projectile: dart, aim: 'lead' }, damage: 7, poise: 20, reaction: 'flinch', push: 1 }],
      track: 'upper',
      counter: 'breakSight', cooldown: 4.5, token: 'ranged', tracking: 3, weight: 0.9, favours: ['hold'],
      motion: attack('goldenDart', 'upper body over any legs: pinches a dart of gold from the air and flicks it overhand ahead of where the hero runs',
        key('windup', 0.7, 'the right hand raised beside the head, rh (-1.5, 14, 1), the dart pinched between two fingers; cher yaw toward the target'),
        key('active', 0, 'the flick: the right arm snaps forward and down, rh (-0.5, 11, 5)'),
        key('recover', 1, 'the arm lowered to the K_GUARD carry'),
      ),
    },
  ],
  // The most evasive in the game: a hop off both feet, often and again soon.
  dodge: {
    chance: 0.45, cooldown: 1.6, tell: 0.06, distance: 2.2, go: 0.2, recover: 0.2, way: 'across', air: 0.25,
    motion: need('dodge', 'a flicker: the figure blurs and hops sideways off both feet, gold smoke where it stood, landing already on guard', 'hurt'),
  },
  reactions: {
    flinch: { phases: [{ name: 'hit', dur: 0.14 }], motion: need('flinch', 'upper body only: chest and head snap away from the blow, the figure flickering') },
    stagger: { phases: [{ name: 'hit', dur: 0.2 }, { name: 'recover', dur: 0.35 }], motion: need('stagger', 'directional stagger, a quick step back toward K_FALL by a third', 'hurt') },
    knockdown: { phases: [{ name: 'fall', dur: 0.45 }, { name: 'ground', dur: 0.7 }, { name: 'rise', dur: 0.5 }], motion: need('knockdown', 'falls away from the blow through K_FALL into K_DOWN and springs up', 'fall') },
    launch: { phases: [{ name: 'air', dur: 0.45 }, { name: 'ground', dur: 0.7 }, { name: 'rise', dur: 0.5 }], motion: need('launch', 'thrown off its feet in K_FALL, lands in K_DOWN, springs up', 'fall') },
    grab: { phases: [{ name: 'held', dur: 0.45 }], motion: need('grabbed', 'seized: dissolves out of the grip and flickers back', 'hurt') },
  },
  death: { phases: [{ name: 'fall', dur: 0.8 }, { name: 'dead', dur: 0 }], motion: need('death', 'the figure stills, fades to gold dust from the feet up, falling through K_FALL as it goes', 'fall') },
});
