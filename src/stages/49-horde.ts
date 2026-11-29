import { defineStage } from '../sim/stage';
import { defineEncounter } from '../sim/combat/encounter';
import panchavati from './02-panchavati';
import brute from '../foes/brute';
import archer from '../foes/archer';
import spear from '../foes/spear';
import sword from '../foes/sword';

/** The Panchavati arena with eight demons from the first tick, two of each category: the frame-rate gate's stage. */
export default defineStage({
  ...panchavati,
  spawn: { at: [3, -6], yaw: 0 },
  encounter: defineEncounter({
    waves: [{
      name: 'horde',
      trigger: { kind: 'start' },
      spawns: [
        { category: brute, at: [-3, 12] }, { category: brute, at: [4, 13] },
        { category: sword, at: [-9, 10] }, { category: sword, at: [10, 9] },
        { category: spear, at: [-8.5, 19.5] }, { category: spear, at: [6, 19] },
        { category: archer, at: [-4, 25] }, { category: archer, at: [5, 25.5] },
      ],
    }],
    checkpoints: [],
  }),
});
