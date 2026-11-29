import { defineMechanic } from '../sim/mechanic';
import { defineKit, type Kit } from '../sim/combat/moves';
import type { Brain } from '../sim/combat/actor';
import type { Radians, Vec2 } from '../sim/math';
import archer from '../foes/archer';

/**
 * A training target for a gym: one full actor (a capsule, hurtboxes on bones, vitals, reactions, death) wearing the
 * rakshasa archer's model, so arrows, headshots, the meter and the kill cam all work on it with no demon code. Its
 * brain is its own: it stands, and a sparring target swats in front of itself on a beat, telegraphed, for dodges,
 * perfect dodges and the last stand.
 */
const need = (move: string, describe: string) => ({ tag: `target.${move}`, describe, fallback: 'procedural' });

function kitOf(swat: { readonly damage: number } | null, health: number): Kit<string> {
  return defineKit({
    vitals: { health, poise: 60, regenDelay: 1.5, regen: 30 },
    hurtboxes: archer.hurtboxes,
    senses: archer.senses,
    locomotion: {},
    reactions: { flinch: 'flinch', stagger: 'stagger', knockdown: 'knockdown', launch: 'knockdown', grab: 'stagger' },
    death: 'death',
    fromLocomotion: swat === null ? {} : { swat: 'any' },
    moves: {
      swat: {
        track: 'body', upper: 'claimed',
        phases: [{ name: 'windup', dur: 0.6 }, { name: 'active', dur: 0.12 }, { name: 'recover', dur: 0.5 }],
        telegraph: { cue: 'windBack', lead: 0.5 },
        hits: [{ shape: { kind: 'arc', inner: 0, radius: 1.9, angle: 2.2, height: [0.3, 1.9] }, live: [['active', 0], ['active', 1]], damage: swat?.damage ?? 0, poise: 40, reaction: 'knockdown', push: 3 }],
        drive: { kind: 'rooted' },
        cancels: { stagger: 'any', knockdown: 'any', death: 'any' },
        motion: need('swat', 'a wide backhand swat at chest height, long windup'),
      },
      flinch: { track: 'upper', phases: [{ name: 'shake', dur: 0.25 }], cancels: {}, motion: need('flinch', 'shaken by a hit') },
      stagger: { track: 'body', upper: 'claimed', phases: [{ name: 'hit', dur: 0.5 }], drive: { kind: 'rooted' }, cancels: {}, motion: need('stagger', 'rocked back') },
      knockdown: { track: 'body', upper: 'claimed', phases: [{ name: 'fall', dur: 0.6 }, { name: 'ground', dur: 0.6 }], drive: { kind: 'rooted' }, cancels: {}, motion: need('knockdown', 'knocked flat') },
      death: { track: 'body', upper: 'claimed', phases: [{ name: 'fall', dur: 1.2 }, { name: 'dead', dur: 0 }], holds: 'dead', drive: { kind: 'rooted' }, cancels: {}, motion: need('death', 'falls') },
    },
  });
}

/** Stands still; a sparring target asks for its swat every `every` seconds of world time. */
function brainOf(every: number | null): Brain<string> {
  return {
    kind: 'foe',
    decide: (ctx) => ({
      move: { dir: [0, 0], speed: 0, stance: 'stand' },
      aim: null,
      want: every !== null && ctx.act.body === null && (ctx.time % every) < 1 / 60 ? 'swat' : null,
      holding: false,
      target: null,
    }),
  };
}

export const trainingTarget = defineMechanic((o: { at: Vec2; yaw?: Radians; health?: number; spar?: { every: number; damage: number } }) => ({
  props: [],
  actors: [{ faction: 'rakshasa' as const, file: archer.model, kit: kitOf(o.spar ?? null, o.health ?? 120), brain: brainOf(o.spar?.every ?? null), at: o.at, yaw: o.yaw ?? Math.atan2(-o.at[0], -o.at[1]) }],
  start: () => ({ tick() {} }),
}));
