import { defineStage } from '../sim/stage';
import { defineEncounter } from '../sim/combat/encounter';
import gym from './50-gym';
import ram from '../heroes/ram';
import laxman from '../heroes/laxman';
import sword from '../foes/sword';
import spear from '../foes/spear';

const { arena: _, ...ground } = gym;

/**
 * The brothers' gym: the gym's flat open ground, Ram and Laxman, and sword demons to parry, a spear demon to lunge at,
 * and a last sword demon for the finisher's kill cam. Where Laxman's kit is driven and photographed.
 */
export default defineStage({
  ...ground,
  heroes: [ram, laxman],
  mechanics: [],
  spawn: { at: [0, -4], yaw: 0 },
  encounter: defineEncounter({
    waves: [
      { name: 'swords', trigger: { kind: 'start' }, spawns: [{ category: sword, at: [-3, 9] }, { category: sword, at: [3, 10] }, { category: spear, at: [0, 16] }] },
      { name: 'last', trigger: { kind: 'cleared', left: 0 }, spawns: [{ category: sword, at: [0, 10] }] },
    ],
    checkpoints: [],
  }),
});
