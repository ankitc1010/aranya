import type { Character, SeamWarning } from './character';
import { placeProps, sampleGround, type Heightfield, type Placement, type StageDef } from './stage';
import type { ActorId } from './combat/actor';
import type { Kit } from './combat/moves';
import { DEFAULT_SETTINGS, type ControlSettings } from './combat/controls';
import { createWorld, type World, type WorldFrame } from './combat/world';

/**
 * One running stage: the stage file turned into a combat world. It samples the ground, places the props, gives the
 * hero his kit and the player's brain, and hands the rest to createWorld, which owns every table from then on. The
 * shell calls `tick` at 60 Hz and reads `frames`.
 */
export interface Game extends World {
  /** The ground and every prop, built once here. The renderer draws this same list, so what you see is what collides. */
  readonly world: { readonly ground: Heightfield; readonly placements: readonly Placement[] };
}

/** The hero the player starts as is always actor 1; his brother is 2. */
export const HERO = 1 as ActorId;

/** The hero's own frame: his actor in the world frame. */
export function heroOf(f: WorldFrame) {
  return f.actors.find((a) => a.id === f.hero)!;
}

/**
 * `others` holds every other character file the stage names (his brother's, each category's model), parsed at the
 * boundary like the hero's.
 */
export async function createGame<C extends string>(
  stage: StageDef<C>,
  character: Character<StageDef<C>['heroes'][0]['clips']>,
  warnings: readonly SeamWarning[],
  others: ReadonlyMap<string, Character> = new Map(),
  settings: ControlSettings = DEFAULT_SETTINGS,
  /** A measurement's own heroes: a health that keeps both brothers standing, so a run is the demons fighting them throughout. */
  measure: { readonly heroHealth?: number } = {},
): Promise<Game> {
  const first = stage.heroes[0];
  const hardy = (k: Kit<string>): Kit<string> => (measure.heroHealth === undefined ? k : { ...k, vitals: { ...k.vitals, health: measure.heroHealth } });
  const kit = hardy(first.kit);
  const ground = sampleGround(stage);
  const placements = placeProps(stage, ground);
  const characters = new Map<string, Character>([...others, [first.file, character as unknown as Character]]);
  const world = await createWorld({
    heroes: [
      { id: HERO, faction: 'ayodhya', file: first.file, kit, brain: first.brain(), ...(first.ally ? { ally: first.ally() } : {}) },
      ...stage.heroes.slice(1).map((h, i) => ({ id: (HERO + 1 + i) as ActorId, faction: 'ayodhya' as const, file: h.file, kit: hardy(h.kit), brain: h.brain(), ...(h.ally ? { ally: h.ally() } : {}) })),
    ],
    spawn: { at: [stage.spawn.at[0], 0, stage.spawn.at[1]], yaw: stage.spawn.yaw },
    arena: stage.arena ?? null,
    encounter: stage.encounter ?? null,
    settings,
    scene: { ground, placements, mechanics: stage.mechanics, seed: stage.seed },
    characters,
  });
  return Object.assign(world, { world: { ground, placements }, warnings: [...warnings, ...world.warnings] });
}
