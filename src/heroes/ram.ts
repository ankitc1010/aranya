import { defineHero } from '../sim/hero';
import kit from './ram-combat';

/**
 * Ram: C1's model of the film's Ram in public/chars/rama.glb and rama.json, and his combat kit. Until M1's motion
 * source lands, the world shows his moves with the core clips and the bow below (combat/hero-clips.ts).
 */
export default defineHero({
  file: 'rama',
  clips: {
    bow_draw: { need: 'required' },
    bow_release: { need: 'required' },
  },
  kit,
});
