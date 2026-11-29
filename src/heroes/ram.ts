import { defineHero } from '../sim/hero';
import { createHeroBrain } from '../sim/combat/hero-brain';
import { createAllyRam } from '../sim/combat/ally-ram';
import kit from './ram-combat';

/**
 * Ram: C1's model of the film's Ram in public/chars/rama.glb and rama.json, and his combat kit. M1's motion source
 * plays his moves from the file's clips by each move's tag; the bow's two clips are the ones the slice required.
 */
export default defineHero({
  file: 'rama',
  clips: {
    bow_draw: { need: 'required' },
    bow_release: { need: 'required' },
  },
  kit,
  brain: createHeroBrain,
  ally: createAllyRam,
});
