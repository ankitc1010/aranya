/**
 * The models a chapter may cast as story actors, with the baked clips each sidecar in public/chars carries. A cast
 * member is drawn in the film's toon look and moved only by direction: it never fights. `act(clip)` on one is typed by
 * this table; a clip the model lacks fails tsc. Locomotion (idle, walk, run) is chosen by the runtime from its speed,
 * with procedural motion for a model that has no such clip.
 */
export const CAST_CLIPS = {
  sita: ['idle', 'walk', 'point', 'lookup', 'afraid'],
  deer: ['idle', 'alert', 'graze', 'walk', 'run', 'leap', 'struck', 'look_l', 'look_r'],
  jatayu: ['glide', 'flap', 'dive', 'brake', 'strike', 'wing_lost', 'lying'],
  pushpaka: ['fly'],
  maricha: ['cry', 'reveal', 'fall'],
  shade: ['idle', 'run', 'attack', 'hurt', 'fall'],
  rama: ['idle', 'walk', 'run', 'sprint', 'dash', 'hurt', 'run_start', 'run_stop', 'turn_l', 'turn_r', 'fall', 'kneel', 'bow_draw', 'bow_aim', 'bow_release', 'knockdown', 'death', 'get_up', 'last_stand', 'slide', 'vault', 'leap', 'jump', 'dive_b', 'dive_l', 'dive_r', 'draw', 'release', 'quick_draw', 'staff', 'staff2', 'aim'],
  laxman: ['idle', 'walk', 'run', 'sprint', 'run_start', 'run_stop', 'turn_l', 'turn_r', 'dash', 'hurt', 'fall', 'kneel', 'strike1_f', 'strike1_l', 'strike1_r', 'strike1_b', 'strike2_f', 'strike2_l', 'strike2_r', 'strike2_b', 'strike3_f', 'strike3_l', 'strike3_r', 'strike3_b', 'strike4_f', 'strike4_l', 'strike4_r', 'strike4_b', 'charge', 'heavy', 'heavy_full', 'guard', 'block', 'guard_hit', 'guard_break', 'deflect', 'riposte', 'evade_f', 'evade_b', 'evade_l', 'evade_r', 'evade_strike', 'slide_sweep', 'lunge', 'rekha', 'finisher', 'finisher_cut', 'grabbed', 'get_up', 'last_stand', 'knockdown', 'death', 'downed', 'slide', 'jump'],
} as const;

export type CastModel = keyof typeof CAST_CLIPS;
export type ClipOf<M extends CastModel> = (typeof CAST_CLIPS)[M][number];

/**
 * Where a cast model's files are served from. The story-only models live in public/assets/cast, beside the films, so
 * the combat seam's check of every file in public/chars (M1's) never reads them as heroes; the brothers and the
 * demons' models are the combat ones in public/chars.
 */
export function castBase(m: CastModel): string {
  return m === 'sita' || m === 'deer' || m === 'jatayu' || m === 'pushpaka' ? `assets/cast/${m}` : `chars/${m}`;
}
