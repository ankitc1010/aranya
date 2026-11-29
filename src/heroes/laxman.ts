import { defineHero } from '../sim/hero';
import { createLaxmanBrain } from '../sim/combat/hero-laxman';
import { createAllyLaxman } from '../sim/combat/ally-laxman';
import kit from './laxman-combat';

/**
 * Laxman: C1's model of the film's Lakshmana in public/chars/laxman.glb and laxman.json, with the sword in his right
 * hand, and his combat kit. M1's motion source plays his moves from the file's clips by each move's tag.
 */
export default defineHero({ file: 'laxman', clips: {}, kit, brain: createLaxmanBrain, ally: createAllyLaxman });
