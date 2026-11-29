import manifest from './manifest.json';

/**
 * The story's assets, named by the archived manifest: the six films with their shot times, the music beds, the
 * portraits by speaker and mood, and the sounds copied into public/assets/sounds. Each id type is read off the data,
 * so a film, shot, bed or portrait the files lack fails tsc at the line that names it.
 */
export const MANIFEST = manifest;

type Films = (typeof manifest)['films'];
export type FilmId = keyof Films;
export type ShotOf<F extends FilmId> = keyof Films[F]['shots'] & string;
export type MusicId = keyof (typeof manifest)['music'];

type Portraits = (typeof manifest)['portraits'];
/** Everyone with a face in the dialogue box. `choose` is the choose screen's two portraits, not a speaker. */
export type Speaker = Exclude<keyof Portraits, 'choose'>;
/** `speaker.mood`, as the archived stages write it: `sita.delight`, `rama.resolve`. */
export type PortraitKey = { [S in keyof Portraits]: `${S & string}.${Portraits[S][number]}` }[keyof Portraits];

/** Each id has variants `<id>-0.m4a` and up; the player picks one at random. */
export const SOUNDS = {
  birds: 1, bird_cry: 3, wind: 1, leaves: 3, foot: 3, gold: 3, roar: 3, whoosh: 3, hit: 3, steel: 3, splash: 3, river: 1,
  fire: 1, fire_run: 3, flame_up: 3, crack: 3, creak: 3, rumble: 1, wings: 2, feathers: 3, rain: 1, heartbeat: 3,
  breath: 3, temple_bell: 3, ring: 3, spark: 3, crickets: 1,
} as const;
export type SoundId = keyof typeof SOUNDS;

export const filmUrl = (f: FilmId): string => `assets/films/${f}.mp4`;
export const musicUrl = (m: MusicId): string => `assets/sounds/music-${m}.m4a`;
export const soundUrl = (s: SoundId, variant: number): string => `assets/sounds/${s}-${variant % SOUNDS[s]}.m4a`;
export const portraitUrl = (p: PortraitKey): string => `assets/portraits/${p.replace('.', '-')}.webp`;

/** Seconds of the film file where a shot starts, and where it ends (the next shot's start, or the film's end). */
export function shotSpan<F extends FilmId>(film: F, shot: ShotOf<F>): { readonly start: number; readonly end: number } {
  const f = manifest.films[film] as { readonly duration: number; readonly shots: Readonly<Record<string, number>> };
  const starts = Object.entries(f.shots).sort((a, b) => a[1] - b[1]);
  const i = starts.findIndex(([name]) => name === shot);
  if (i < 0) throw new Error(`film ${film} has no shot ${shot}; it has ${starts.map(([n]) => n).join(', ')}`);
  return { start: starts[i]![1], end: starts[i + 1]?.[1] ?? f.duration };
}

export function filmLength(film: FilmId): number {
  return manifest.films[film].duration;
}
