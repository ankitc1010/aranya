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
  rama: ['idle', 'walk', 'run', 'kneel', 'bow_draw', 'bow_aim', 'bow_release', 'hurt', 'fall', 'get_up', 'turn_l', 'turn_r'],
  laxman: ['idle', 'walk', 'run', 'kneel', 'hurt', 'fall', 'turn_l', 'turn_r', 'strike1_f', 'strike2_f', 'strike3_f'],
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
