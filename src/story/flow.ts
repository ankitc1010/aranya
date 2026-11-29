import { isStoryStage, type HeroId, type Save, type StoryStage } from './api';

/**
 * The story's order is the folder: src/chapters/NN-name.ts, by prefix, as src/stages is for the combat stages. A play
 * chapter `for` one brother is skipped on the other's path. The save is one checkpoint (the beat last entered) and the
 * chapters reached, in localStorage, read and written behind a guard so a full or blocked storage never stops play.
 */

export interface FlowEntry {
  readonly id: string;
  readonly prefix: number;
  readonly stage: StoryStage;
}

const FILE = /(?:^|\/)(\d+)-([^/]+)\.ts$/;

export function order(found: Record<string, { default: unknown }>): readonly FlowEntry[] {
  const rows = Object.entries(found).map(([path, mod]) => {
    const m = FILE.exec(path);
    if (!m) throw new Error(`Chapter file ${path} has no numeric prefix; name it like 30-panchavati-ram.ts`);
    if (!isStoryStage(mod.default)) throw new Error(`${path} must default-export play({...}) or screen({...}) from src/story/api`);
    return { prefix: Number(m[1]), id: m[2]!, stage: mod.default };
  });
  rows.sort((a, b) => a.prefix - b.prefix);
  for (const [i, r] of rows.entries()) {
    const twin = rows.slice(0, i).find((o) => o.prefix === r.prefix || o.id === r.id);
    if (twin) throw new Error(`Chapter files ${twin.id} and ${r.id} share a ${twin.prefix === r.prefix ? 'prefix' : 'id'}`);
  }
  return rows;
}

export const forOf = (e: FlowEntry): HeroId | null => (e.stage.kind === 'play' ? e.stage.spec.for ?? null : null);
export const titleOf = (e: FlowEntry): string => e.stage.spec.title;

/** The next entry after `index` the run plays: screens always, a path chapter only on its brother's path. */
export function nextIndex(flow: readonly FlowEntry[], index: number, lead: HeroId | null): number {
  for (let i = index + 1; i < flow.length; i += 1) {
    const f = forOf(flow[i]!);
    if (f === null || lead === null || f === lead) return i;
  }
  return flow.length;
}

/** Where a new game starts: the first entry after the title. */
export const NEW_GAME_AT = 1;

export interface Stored {
  readonly save: Save | null;
  readonly reached: readonly string[];
}

const KEY = 'aranya.story.v1';

export interface Store {
  load(): Stored;
  write(s: Stored): void;
}

export function localStore(storage: () => Storage | null = () => globalThis.localStorage ?? null): Store {
  return {
    load() {
      try {
        const raw = storage()?.getItem(KEY);
        if (!raw) return { save: null, reached: [] };
        const v = JSON.parse(raw) as Partial<Stored>;
        const s = v.save;
        const save = s && typeof s.chapter === 'string' && typeof s.beat === 'string' && (s.lead === 'rama' || s.lead === 'laxman') ? { chapter: s.chapter, beat: s.beat, lead: s.lead } : null;
        const reached = Array.isArray(v.reached) ? v.reached.filter((x): x is string => typeof x === 'string') : [];
        return { save, reached };
      } catch {
        return { save: null, reached: [] };
      }
    },
    write(s) {
      try {
        storage()?.setItem(KEY, JSON.stringify(s));
      } catch {
        // A full or blocked storage loses the checkpoint, never the game.
      }
    },
  };
}

/** Records reaching a beat: the checkpoint moves there, and the chapter joins the reached list once. */
export function reach(s: Stored, chapter: string, beat: string, lead: HeroId): Stored {
  return { save: { chapter, beat, lead }, reached: s.reached.includes(chapter) ? s.reached : [...s.reached, chapter] };
}

/** The beat index a save names in a chapter; 0 when the chapter no longer has that beat. */
export function beatIndexOf(e: FlowEntry, beat: string): number {
  if (e.stage.kind !== 'play') return 0;
  const i = e.stage.spec.beats.findIndex((b) => b.name === beat);
  return i < 0 ? 0 : i;
}
