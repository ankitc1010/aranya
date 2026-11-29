import type { ClipNeed } from './character';
import type { Kit } from './combat/moves';

/**
 * A hero file (src/heroes/ram.ts) is a HeroDef: which character file, which clips it needs beyond the core set, and
 * its combat kit. The kit is the same schema every actor runs on (combat/moves.ts); its brain is the player's input,
 * built by the world. A stage names its hero by importing the file.
 */
export interface HeroDef<C extends string> {
  /** public/chars/<file>.glb and <file>.json. Swapping Ram in is replacing those two files. */
  readonly file: string;
  /** Clips this hero needs beyond the core set, and what to do if one is missing. */
  readonly clips: { readonly [K in C]: ClipNeed };
  readonly kit: Kit<string>;
}

export function defineHero<C extends string>(def: HeroDef<C>): HeroDef<C> {
  return def;
}
