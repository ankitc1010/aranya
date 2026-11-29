import type { CardSpec, FilmOpts, MenuSpec, StoryKit, Backdrop } from './api';
import { filmLength, filmUrl, musicUrl, portraitUrl, shotSpan, soundUrl, SOUNDS, type FilmId, type PortraitKey, type ShotOf, type Speaker } from './assets';
import type { Scheduler, Step } from './script';
import type { MenuBackdrop, StoryAudio, StoryUi } from './ui';

/** Seconds a line needs to be read: a beat to notice it, then a quarter second a word (the archive's rule). */
export const readSeconds = (text: string): number => 1 + 0.25 * text.trim().split(/\s+/).length;
/** A spoken line stays up a little longer than it takes to read, so a tap is the usual way on. */
export const lineSeconds = (text: string): number => 1.6 + 0.32 * text.trim().split(/\s+/).length;

/** The film player holds the last frame for the caption that is up; it must be up this long before the end. */
const HELD_LEAD = 0.2;

export const NAMES: Readonly<Record<Speaker, string>> = { rama: 'Ram', laxman: 'Laxman', sita: 'Sita', jatayu: 'Jatayu', maricha: 'Maricha' };

/**
 * When the captions of one shot come up, in seconds of the film file: each after the one before has had its reading
 * time, the shot's spare time shared between them, and one the shot has no time for left out. `holds` says the film
 * ends with this shot, so the last caption only has to begin before the end. The archive's rule, unchanged.
 */
export function captionTimes(span: { readonly start: number; readonly end: number }, texts: readonly string[], holds: boolean): { readonly at: number; readonly text: string }[] {
  const length = span.end - span.start;
  const read = texts.map(readSeconds);
  const upTo = (n: number): number => read.slice(0, n).reduce((sum, seconds) => sum + seconds, 0);
  const fits = (n: number): boolean => upTo(n) <= length || (holds && upTo(n - 1) <= length - HELD_LEAD);
  let shown = texts.length;
  while (shown > 1 && !fits(shown)) shown -= 1;
  const stretch = Math.max(1, length / upTo(shown));
  return texts.slice(0, shown).map((text, i) => ({ at: span.start + upTo(i) * stretch, text }));
}

/** The film's range and its captions on the manifest's shot times. */
export function filmPlan<F extends FilmId>(film: F, o?: FilmOpts<F>): { start: number; end: number; captions: { at: number; text: string }[]; hold: number } {
  const start = o?.from ? shotSpan(film, o.from).start : 0;
  const end = o?.to ? shotSpan(film, o.to).end : filmLength(film);
  const captions = Object.entries(o?.captions ?? {})
    .flatMap(([shot, said]) => {
      const span = shotSpan(film, shot as ShotOf<F>);
      const texts = said as string | readonly string[];
      return captionTimes(span, typeof texts === 'string' ? [texts] : texts, span.end >= end);
    })
    .filter((c) => c.at >= start && c.at < end)
    .sort((a, b) => a.at - b.at);
  const last = captions[captions.length - 1];
  const hold = last ? Math.max(0, last.at + readSeconds(last.text) - end) : 0;
  return { start, end, captions, hold };
}

export function backdropOf(b: Backdrop | undefined): MenuBackdrop {
  if (b === undefined || b.kind === 'black') return { kind: 'black' };
  if (b.kind === 'film') return { kind: 'video', src: filmUrl(b.film) };
  if (b.kind === 'portraits') return { kind: 'images', srcs: b.ids.map(portraitUrl) };
  return { kind: 'scene' };
}

export const speakerOf = (who: PortraitKey): string => who.slice(0, who.indexOf('.'));

export interface KitDeps {
  readonly sched: Scheduler;
  readonly ui: StoryUi;
  readonly audio: StoryAudio;
  /** Story seconds: the clock waits run on. */
  readonly clock: () => number;
  /** Lines said, for the headless log and the word-for-word test. */
  readonly said?: (who: string, text: string) => void;
}

let soundVariant = 0;

export function storyKit(d: KitDeps): StoryKit {
  const { sched, ui, audio } = d;
  const k = sched.kit;
  return {
    ...k,
    say(who, text, o) {
      return sched.track(`say('${who}', ...)`, function* () {
        d.said?.(who, text);
        const speaker = speakerOf(who);
        ui.line({ portrait: portraitUrl(who), name: NAMES[speaker as Speaker] ?? speaker, text });
        ui.tapped();
        const shown = d.clock();
        const auto = o?.seconds ?? lineSeconds(text);
        try {
          // A tap in the first 0.3 s is the one that closed the line before, not this one.
          yield* k.until(() => (ui.tapped() && d.clock() - shown > 0.3) || d.clock() - shown >= auto);
        } finally {
          ui.line(null);
        }
      });
    },
    bark(who, text, o) {
      d.said?.(who, text);
      const speaker = speakerOf(who);
      ui.bark({ portrait: portraitUrl(who), name: NAMES[speaker as Speaker] ?? speaker, text, seconds: Math.max(o?.seconds ?? 2.5, readSeconds(text)) });
    },
    caption(text, o) {
      return sched.track('caption(...)', function* () {
        d.said?.('caption', text);
        ui.caption(text);
        const shown = d.clock();
        try {
          yield* k.until(() => d.clock() - shown >= (o?.seconds ?? readSeconds(text)));
        } finally {
          ui.caption(null);
        }
      });
    },
    film(film, o) {
      const plan = filmPlan(film, o);
      return sched.track(`film('${film}')`, function* () {
        for (const c of plan.captions) d.said?.('film', c.text);
        audio.duck(0);
        ui.film.play({ src: filmUrl(film), ...plan });
        try {
          yield* k.until(() => ui.film.done());
        } finally {
          ui.film.stop();
          audio.duck(1);
        }
      });
    },
    menu<const V>(spec: MenuSpec<V>): Step<V> {
      return sched.track('menu({...})', function* () {
        ui.menu.open({
          title: spec.title ?? null,
          subtitle: spec.subtitle ?? null,
          backdrop: backdropOf(spec.backdrop),
          items: spec.items.map((i) => ({ label: i.label, blurb: i.blurb ?? null, portrait: i.portrait ? portraitUrl(i.portrait) : null, enabled: i.enabled ?? true })),
        });
        try {
          const index = yield* k.when(() => ui.menu.picked() ?? undefined);
          return (spec.items[index] ?? spec.items[0]!).value;
        } finally {
          ui.menu.close();
        }
      });
    },
    card(card: CardSpec) {
      return sched.track('card({...})', function* () {
        for (const l of card.lines) d.said?.('card', l);
        ui.card.open({ title: card.title, lines: card.lines, backdrop: backdropOf(card.backdrop) });
        yield* k.until(() => ui.card.done());
      });
    },
    music(bed, o) {
      audio.music(bed === null ? null : musicUrl(bed), o?.fade ?? 1.2);
    },
    sound(id, o) {
      soundVariant += 1;
      audio.sound(soundUrl(id, soundVariant % SOUNDS[id]), o?.volume ?? 0.8);
    },
  };
}
