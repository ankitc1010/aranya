import type { BrainCtx, Intent } from './actor';
import type { CategoryDef } from './foe';

/**
 * The decision model: utility over the category's options, every tick, pure. Options are each attack (when in range,
 * off cooldown, and holding its token if it needs one), plus `approach`, `strafe`, `takeCover`, `flank`, `retreat`.
 * Each scores base weight times considerations (distance against the band, line of sight, role, health, the hero's
 * stance and cover), with a small bonus for the option chosen last tick.
 */
export function decideFoe(def: CategoryDef<string>, ctx: BrainCtx): Intent<string> {
  throw new Error('not implemented: F1');
}
