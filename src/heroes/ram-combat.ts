import { defineKit, type Mark, type Window } from '../sim/combat/moves';

/**
 * Ram's combat kit: every move, and the cancel table as data. The act interpreter reads only this, so a cancel
 * window is tuned here and nowhere else. Numbers are D1's first cut; P1 tunes them on the phone. The ids are typed
 * against this kit, so a cancel naming a move Ram lacks fails tsc.
 *
 * Which button asks for which move is the hero brain's job (P1), in context:
 *   Fire       drawing: release. Not drawing, a hostile inside 2.2 m: staff. Otherwise: quickDraw
 *   Aim        held: draw, holding at full; released without Fire: the draw eases back down
 *   Dodge      aiming: dive (the shoot-dodge). Sprinting: slide. Otherwise: roll, toward the stick
 *   Jump       facing vaultable low cover within reach, or in low cover: vault. Otherwise: jump
 *   Crouch     sprinting: slide. Otherwise: toggles the crouch stance. It is not the cover button
 *   stick      pushed into a cover wall for 0.15 s: coverEnter. Away from it in cover for 0.2 s: coverLeave
 * Body moves that free the upper track (slide, dive, jump, cover, lastStand) let the bow keep drawing and firing.
 */

const any: Window = 'any';
const from = (phase: string, u: number, to: Mark | 'end' = 'end'): Window => [[phase, u], to];

const need = (move: string, describe: string, fallback = 'procedural') => ({ tag: `ram.${move}`, describe, fallback });

export default defineKit({
  vitals: { health: 100, poise: 60, regenDelay: 1.2, regen: 40 },
  hurtboxes: [
    { bone: 'head', zone: 'head', from: [0, 0.02, 0], to: [0, 0.2, 0], radius: 0.11 },
    { bone: 'chest', zone: 'torso', from: [0, -0.1, 0], to: [0, 0.25, 0], radius: 0.19 },
    { bone: 'hips', zone: 'torso', from: [0, -0.05, 0], to: [0, 0.2, 0], radius: 0.17 },
    { bone: 'thigh_L', zone: 'limb', from: [0, 0, 0], to: [0, -0.42, 0], radius: 0.09 },
    { bone: 'thigh_R', zone: 'limb', from: [0, 0, 0], to: [0, -0.42, 0], radius: 0.09 },
  ],
  senses: { sight: 60, fov: 2.6, hearing: 30, memory: 2 },
  locomotion: {},
  reactions: { flinch: 'hurt', stagger: 'stagger', knockdown: 'knockdown', launch: 'knockdown', grab: 'grabbed' },
  death: 'death',
  lastStand: 'lastStand',
  moves: {
    /* body track */
    roll: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'go', dur: 0.1 }, { name: 'roll', dur: 0.32 }, { name: 'rise', dur: 0.18 }],
      iframes: [['go', 0.3], ['roll', 1]],
      drive: { kind: 'lunge', distance: 4.2, dir: 'stick' },
      cooldown: 0.12,
      free: ['rise', 0.5],
      cancels: { roll: from('rise', 0.5), draw: from('rise', 0), quickDraw: from('rise', 0), staff: from('rise', 0), jump: from('rise', 0.5) },
      motion: need('roll', 'directional combat roll, any of eight directions, archer rises bow ready'),
    },
    dive: {
      track: 'body', upper: 'free',
      phases: [{ name: 'go', dur: 0.12 }, { name: 'air', dur: 0.48 }, { name: 'land', dur: 0.4 }],
      iframes: [['go', 0.5], ['air', 0.3]],
      drive: { kind: 'lunge', distance: 4.8, dir: 'stick', air: 0.6 },
      cooldown: 0.6,
      free: ['land', 0.7],
      cancels: { roll: from('land', 0), getUp: from('land', 0.3) },
      motion: need('dive', 'Max Payne shoot-dodge: horizontal leap sideways or back, lands on the back or side, torso free to aim', 'roll'),
    },
    slide: {
      track: 'body', upper: 'free',
      phases: [{ name: 'drop', dur: 0.1 }, { name: 'slide', dur: 0.9 }, { name: 'rise', dur: 0.2 }],
      drive: { kind: 'slide', friction: 6, minEntry: 4.5 },
      free: ['slide', 0.3],
      cancels: { roll: any, jump: any, vault: any, coverEnter: from('slide', 0.2) },
      motion: need('slide', 'sprint slide on one hip, leading leg out, torso upright to aim, rises into a run'),
    },
    vault: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'plant', dur: 0.12 }, { name: 'over', dur: 0.3 }, { name: 'land', dur: 0.15 }],
      drive: { kind: 'vault', over: 1.4, height: 1.1 },
      free: ['land', 0.5],
      cancels: { roll: from('land', 0), draw: from('land', 0), quickDraw: from('over', 0.7), staff: from('land', 0) },
      motion: need('vault', 'one-hand vault over waist-high cover at a run, lands running'),
    },
    jump: {
      track: 'body', upper: 'free',
      phases: [{ name: 'up', dur: 0.35 }, { name: 'fall', dur: 0.4 }, { name: 'land', dur: 0.1 }],
      drive: { kind: 'jump', up: 4.5 },
      free: ['land', 0],
      cancels: { roll: from('land', 0), slide: from('land', 0) },
      motion: need('jump', 'running jump, knees up, bow ready for a mid-air shot'),
    },
    coverEnter: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'in', dur: 0.2 }],
      then: 'cover',
      cancels: { roll: any },
      motion: need('coverEnter', 'shoulder to the wall, crouch if low, from a walk or a run'),
    },
    cover: {
      track: 'body', upper: 'free',
      phases: [{ name: 'hold', dur: 0 }],
      holds: 'hold',
      drive: { kind: 'stick', maxSpeed: 1.6 },
      cancels: { coverLeave: any, roll: any, vault: any, dive: any },
      motion: need('cover', 'in cover, low and high, shuffling along it; peeking left, right and over is the upper track'),
    },
    coverLeave: {
      track: 'body', upper: 'free',
      phases: [{ name: 'out', dur: 0.2 }],
      free: ['out', 0.5],
      cancels: { roll: any },
      motion: need('coverLeave', 'push off the wall into a run'),
    },
    hurt: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'hit', dur: 0.12 }, { name: 'recover', dur: 0.25 }],
      free: ['recover', 0.5],
      cancels: { roll: from('recover', 0), draw: from('recover', 0.3), quickDraw: from('recover', 0.3) },
      motion: need('hurt', 'directional flinch from front, back, left or right, weight shifts, feet stay'),
    },
    stagger: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'hit', dur: 0.2 }, { name: 'recover', dur: 0.4 }],
      drive: { kind: 'rooted' },
      free: ['recover', 0.7],
      cancels: { roll: from('recover', 0.3) },
      motion: need('stagger', 'heavy directional stagger, two steps back', 'hurt'),
    },
    knockdown: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'fall', dur: 0.45 }, { name: 'ground', dur: 0.5 }],
      drive: { kind: 'rooted' },
      then: 'getUp',
      cancels: { roll: from('ground', 0.5) },
      motion: need('knockdown', 'knocked flat, directional, lands on the back'),
    },
    getUp: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'rise', dur: 0.5 }],
      free: ['rise', 0.8],
      cancels: { roll: from('rise', 0.4) },
      motion: need('getUp', 'rises from the back to a ready stance'),
    },
    grabbed: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'held', dur: 1.2 }, { name: 'thrown', dur: 0.4 }],
      then: 'knockdown',
      cancels: {},
      motion: need('grabbed', 'lifted by the throat and thrown by a brute', 'knockdown'),
    },
    lastStand: {
      track: 'body', upper: 'free',
      phases: [{ name: 'down', dur: 0.3 }, { name: 'hold', dur: 0 }],
      holds: 'hold',
      drive: { kind: 'rooted' },
      then: 'getUp',
      cancels: {},
      motion: need('lastStand', 'on the ground on one elbow, torso up, bow raised: the upper track aims from here', 'knockdown'),
    },
    death: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'fall', dur: 1.2 }, { name: 'dead', dur: 0 }],
      holds: 'dead',
      drive: { kind: 'rooted' },
      cancels: {},
      motion: need('death', 'falls, bow dropped', 'knockdown'),
    },

    /* upper track */
    draw: {
      track: 'upper',
      phases: [{ name: 'raise', dur: 0.16 }, { name: 'pull', dur: 0.3 }, { name: 'full', dur: 0 }],
      holds: 'full',
      cancels: { release: from('pull', 0.35), staff: any },
      motion: need('draw', 'raise and draw over any legs, aim poses from -60 to +60 degrees of pitch, hold at full'),
    },
    release: {
      track: 'upper',
      phases: [{ name: 'loose', dur: 0.06 }, { name: 'nock', dur: 0.28 }],
      hits: [{
        shape: { kind: 'missile', bone: 'hand_L', aim: 'direct', projectile: { kind: 'arrow', speed: 62, gravity: 5.5, radius: 0.03, life: 3, pierce: 0 } },
        live: [['loose', 0], ['loose', 0]],
        damage: 34, poise: 30, reaction: 'flinch', push: 1.5,
      }],
      cancels: { draw: from('nock', 0.5), quickDraw: from('nock', 0.5), staff: any },
      motion: need('release', 'loose and nock the next arrow, string hand back to the quiver'),
    },
    quickDraw: {
      track: 'upper',
      phases: [{ name: 'snap', dur: 0.16 }, { name: 'loose', dur: 0.06 }, { name: 'nock', dur: 0.28 }],
      hits: [{
        shape: { kind: 'missile', bone: 'hand_L', aim: 'direct', projectile: { kind: 'arrow', speed: 50, gravity: 5.5, radius: 0.03, life: 3, pierce: 0 } },
        live: [['loose', 0], ['loose', 0]],
        damage: 20, poise: 16, reaction: 'flinch', push: 1,
      }],
      cancels: { quickDraw: from('nock', 0.4), draw: from('nock', 0.4), staff: any },
      motion: need('quickDraw', 'hip-height snap draw and loose, no full pull, over any legs', 'release'),
    },
    staff: {
      track: 'upper',
      phases: [{ name: 'windup', dur: 0.1 }, { name: 'active', dur: 0.12 }, { name: 'recover', dur: 0.25 }],
      hits: [{ shape: { kind: 'arc', radius: 1.7, angle: 2.4, height: [0.4, 1.8] }, live: [['active', 0], ['active', 1]], damage: 18, poise: 45, reaction: 'stagger', push: 3 }],
      cancels: { staff2: from('recover', 0), draw: from('recover', 0.4), quickDraw: from('recover', 0.4) },
      motion: need('staff', 'bow swung as a staff, a flat backhand, no stance change'),
    },
    staff2: {
      track: 'upper',
      phases: [{ name: 'windup', dur: 0.12 }, { name: 'active', dur: 0.12 }, { name: 'recover', dur: 0.3 }],
      hits: [{ shape: { kind: 'arc', radius: 1.8, angle: 2.0, height: [0.6, 2] }, live: [['active', 0], ['active', 1]], damage: 24, poise: 60, reaction: 'knockdown', push: 5 }],
      cancels: { draw: from('recover', 0.3), quickDraw: from('recover', 0.3) },
      motion: need('staff2', 'rising overhead staff strike, the finisher of the pair', 'staff'),
    },
  },
});
