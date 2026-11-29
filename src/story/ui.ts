/**
 * The story's screen furniture, in the DOM over the game canvas: letterbox, dialogue, captions, barks, the objective,
 * tutorial prompts, the film player, menus, cards, the fade, the loading line and the skip button. Every call is
 * synchronous and every answer is polled, so the scheduler (src/story/script.ts) can wait on it inside the fixed tick:
 * `yield* s.until(() => ui.film.done())`. Nothing here knows the story; the runtime passes text, urls and times.
 */

import './story.css';

export interface LineView {
  /** A portrait url, or null for no portrait. */
  readonly portrait: string | null;
  /** The speaker's name as shown: 'Ram', 'Sita'. */
  readonly name: string;
  readonly text: string;
}

export interface FilmPlay {
  readonly src: string;
  /** Seconds in the file to start and stop at. */
  readonly start: number;
  readonly end: number;
  /** In seconds of the file. Each shows from its `at` until the next one's `at`, or to the end. */
  readonly captions: readonly { readonly at: number; readonly text: string }[];
  /** The last frame holds until this many seconds after `end`, so the last caption gets its reading time. */
  readonly hold: number;
}

export type MenuBackdrop =
  | { readonly kind: 'black' }
  /** A looping muted video, full screen, behind the menu. */
  | { readonly kind: 'video'; readonly src: string }
  /** Large portraits side by side, behind the menu. */
  | { readonly kind: 'images'; readonly srcs: readonly string[] }
  /** Transparent: the live 3D scene shows behind. */
  | { readonly kind: 'scene' };

export interface MenuView {
  readonly title: string | null;
  readonly subtitle: string | null;
  readonly backdrop: MenuBackdrop;
  readonly items: readonly { readonly label: string; readonly blurb: string | null; readonly portrait: string | null; readonly enabled: boolean }[];
}

export interface CardView {
  readonly title: string;
  readonly lines: readonly string[];
  readonly backdrop: MenuBackdrop;
}

export interface StoryUi {
  /** Bars slide in (or out) over 0.5 s; while in, #app gets the class `story-scene`, which hides #controls and the HUD. */
  letterbox(on: boolean): void;
  /** The Skip button, top right, over everything. `taken()` is true once per press. */
  readonly skip: { show(on: boolean): void; taken(): boolean };
  /** The dialogue box at the foot of the screen; null hides it. A tap anywhere advances: see `tapped`. */
  line(view: LineView | null): void;
  /** True once per tap or click on the page (or Space / Enter / KeyF), outside the Skip button and the menu. */
  tapped(): boolean;
  /** Narration, centred low, no box; null hides it. */
  caption(text: string | null): void;
  /** A small line high on the screen that does not stop play; it fades after `seconds`. */
  bark(view: LineView & { readonly seconds: number }): void;
  /** Top left, under the HUD bars; null hides it. */
  objective(text: string | null): void;
  /** A tutorial prompt centred above the controls, and the control `data-c` (in #controls) pulsing; nulls clear. */
  prompt(text: string | null, control: string | null): void;
  readonly film: {
    /** Full screen over everything, with sound, captions at their times, and the Skip button. */
    play(f: FilmPlay): void;
    /** True once it has played to `end` plus `hold`, or was skipped; the player is then hidden. */
    done(): boolean;
    stop(): void;
  };
  readonly menu: {
    open(view: MenuView): void;
    /** The index of the item picked, once; null until then. Disabled items cannot be picked. */
    picked(): number | null;
    close(): void;
  };
  readonly card: {
    /** A full screen card: title and lines; any tap closes it after a 1 s guard. */
    open(view: CardView): void;
    done(): boolean;
  };
  /** The black layer's opacity, eased to `to` over `seconds`. Above the canvas, below dialogue and films. */
  fade(to: number, seconds: number): void;
  /** A small line centre screen while a chapter loads; null hides it. */
  loading(text: string | null): void;
  /** A "fallen" card ("You fell. Rising at <beat>"); null hides it. */
  fallen(text: string | null): void;
  /** Resolves on the first tap after it shows "Tap to begin": the gesture that lets films and music play with sound. */
  splash(title: string): Promise<void>;
}

export interface StoryAudio {
  /** The bed loops, cross-faded over `fade` seconds; null fades out. The same url again keeps playing. */
  music(url: string | null, fade: number): void;
  sound(url: string, volume: number): void;
  /** Ducks the music to `level` (0..1) over 0.4 s, for a film with its own sound; 1 restores it. */
  duck(level: number): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  parent?.appendChild(e);
  return e;
}

const attempt = (f: () => unknown): void => {
  try {
    const r = f();
    if (r instanceof Promise) r.catch(() => undefined);
  } catch {
    /* media calls may throw or reject; the story must go on */
  }
};

function backdrop(b: MenuBackdrop, parent: HTMLElement): void {
  const d = el('div', `st-bd st-bd-${b.kind}`, parent);
  if (b.kind === 'video') {
    const v = el('video', 'st-bd-video', d);
    v.muted = true;
    v.loop = true;
    v.autoplay = true;
    v.playsInline = true;
    v.src = b.src;
    attempt(() => v.play());
  } else if (b.kind === 'images') {
    for (const src of b.srcs) el('img', 'st-bd-img', d).src = src;
  }
}

export function createStoryUi(root: HTMLElement): StoryUi {
  const story = el('div', 'st', root);
  story.id = 'story';
  const layer = (cls: string): HTMLElement => el('div', cls, story);

  const fadeEl = layer('st-fade');
  const barTop = layer('st-bar st-bar-top');
  const barBot = layer('st-bar st-bar-bot');
  const tapEl = layer('st-tap');
  const objEl = layer('st-obj');
  const barkEl = layer('st-bark');
  const barkPortrait = el('img', 'st-portrait', barkEl);
  const barkBody = el('div', 'st-bark-body', barkEl);
  const capEl = layer('st-cap');
  const promptEl = layer('st-prompt');
  const dlgEl = layer('st-dlg');
  const dlgPortrait = el('img', 'st-portrait', dlgEl);
  const dlgBox = el('div', 'st-box', dlgEl);
  const dlgName = el('div', 'st-name', dlgBox);
  const dlgText = el('div', 'st-text', dlgBox);
  el('div', 'st-chev', dlgBox);
  const filmEl = layer('st-film');
  const video = el('video', 'st-film-video', filmEl);
  const filmCap = el('div', 'st-cap st-film-cap', filmEl);
  const skipEl = el('button', 'st-skip', story);
  skipEl.textContent = 'Skip';
  const loadEl = layer('st-loading');
  const fallenEl = layer('st-fallen');
  const fallenBox = el('div', 'st-box st-fallen-box', fallenEl);
  for (const e of [barTop, barBot, tapEl, objEl, barkEl, capEl, promptEl, dlgEl, filmEl, skipEl, loadEl, fallenEl]) e.hidden = true;
  barTop.hidden = barBot.hidden = false;
  video.playsInline = true;
  video.preload = 'auto';

  let tapFlag = false;
  let skipFlag = false;
  let skipWanted = false;
  let splashEl: HTMLElement | null = null;
  let menuEl: HTMLElement | null = null;
  let cardEl: HTMLElement | null = null;
  let cardAt = 0;
  let cardDone = false;

  const syncTap = (): void => {
    tapEl.hidden = !(!dlgEl.hidden || !capEl.hidden);
  };
  const syncSkip = (): void => {
    skipEl.hidden = !(skipWanted || filmPlaying);
  };

  // dialogue
  let lineKey = '';
  const portraitInto = (img: HTMLImageElement, url: string | null): void => {
    img.hidden = url === null;
    if (url !== null && img.getAttribute('src') !== url) img.src = url;
  };
  const line = (view: LineView | null): void => {
    if (!view) {
      dlgEl.hidden = true;
      lineKey = '';
      syncTap();
      return;
    }
    const key = `${view.name}\n${view.text}\n${view.portrait ?? ''}`;
    dlgEl.hidden = false;
    syncTap();
    if (key === lineKey) return;
    lineKey = key;
    portraitInto(dlgPortrait, view.portrait);
    dlgName.textContent = view.name;
    dlgName.hidden = view.name === '';
    dlgText.textContent = view.text;
    dlgEl.classList.remove('st-in');
    void dlgEl.offsetWidth;
    dlgEl.classList.add('st-in');
  };

  const setText = (e: HTMLElement, text: string | null): void => {
    e.hidden = text === null || text === '';
    if (text !== null) e.textContent = text;
  };

  // barks
  let barkTimer = 0;
  const bark = (view: LineView & { readonly seconds: number }): void => {
    portraitInto(barkPortrait, view.portrait);
    barkBody.replaceChildren();
    const n = el('span', 'st-name', barkBody);
    n.textContent = view.name;
    barkBody.append(' ', view.text);
    barkEl.hidden = false;
    barkEl.classList.remove('st-in');
    void barkEl.offsetWidth;
    barkEl.classList.add('st-in');
    window.clearTimeout(barkTimer);
    barkTimer = window.setTimeout(() => {
      barkEl.hidden = true;
    }, Math.max(0, view.seconds) * 1000);
  };

  // tutorial prompt
  const pulse = (control: string | null): void => {
    for (const c of root.querySelectorAll<HTMLElement>('#controls [data-c]')) {
      c.classList.toggle('story-pulse', control !== null && c.dataset['c'] === control);
    }
  };

  // film
  let filmPlaying = false;
  let filmDone = false;
  let filmSrc = '';
  let filmEnd = 0;
  let filmHold = 0;
  let holdUntil = 0;
  let filmCaps: FilmPlay['captions'] = [];
  let filmTimer = 0;

  const endFilm = (): void => {
    window.clearInterval(filmTimer);
    filmPlaying = false;
    filmDone = true;
    attempt(() => video.pause());
    filmEl.hidden = true;
    filmCap.textContent = '';
    syncSkip();
  };
  const filmTick = (): void => {
    if (!filmPlaying) return;
    const t = video.currentTime;
    let text = '';
    for (const c of filmCaps) if (c.at <= t) text = c.text;
    if (holdUntil === 0) {
      if (t >= filmEnd || video.ended) {
        attempt(() => video.pause());
        holdUntil = performance.now() + filmHold * 1000;
      }
      filmCap.textContent = text;
      filmCap.hidden = text === '';
    } else if (performance.now() >= holdUntil) endFilm();
  };
  const film: StoryUi['film'] = {
    play(f) {
      window.clearInterval(filmTimer);
      filmDone = false;
      filmPlaying = true;
      filmEnd = f.end;
      filmHold = f.hold;
      holdUntil = 0;
      filmCaps = f.captions;
      filmCap.textContent = '';
      filmEl.hidden = false;
      syncSkip();
      const begin = (): void => {
        attempt(() => {
          video.currentTime = f.start;
        });
        video.muted = false;
        const p = video.play();
        if (p instanceof Promise) {
          p.catch(() => {
            video.muted = true;
            attempt(() => video.play());
          });
        }
      };
      attempt(() => {
        if (filmSrc !== f.src) {
          filmSrc = f.src;
          video.src = f.src;
          video.addEventListener('loadedmetadata', begin, { once: true });
        }
        begin();
      });
      filmTimer = window.setInterval(filmTick, 100);
    },
    done() {
      filmTick();
      return filmDone;
    },
    stop: endFilm,
  };

  // menu
  let picked: number | null = null;
  let sel = 0;
  let menuItems: HTMLElement[] = [];
  let menuEnabled: boolean[] = [];
  const setSel = (i: number): void => {
    sel = i;
    menuItems.forEach((b, j) => b.classList.toggle('sel', j === i));
  };
  const moveSel = (dir: number): void => {
    const n = menuItems.length;
    for (let k = 1; k <= n; k++) {
      const j = (((sel + dir * k) % n) + n) % n;
      if (menuEnabled[j]) return setSel(j);
    }
  };
  const closeMenu = (): void => {
    menuEl?.remove();
    menuEl = null;
    menuItems = [];
  };
  const menu: StoryUi['menu'] = {
    open(view) {
      closeMenu();
      picked = null;
      const m = (menuEl = el('div', 'st-menu', story));
      backdrop(view.backdrop, m);
      const inner = el('div', 'st-menu-inner', m);
      if (view.title) el('h1', 'st-title', inner).textContent = view.title;
      if (view.subtitle) el('p', 'st-subtitle', inner).textContent = view.subtitle;
      const cards = view.items.some((it) => it.portrait !== null);
      const list = el('div', cards ? 'st-cards' : 'st-list', inner);
      menuEnabled = view.items.map((it) => it.enabled);
      menuItems = view.items.map((it, i) => {
        const b = el('button', 'st-item', list);
        b.disabled = !it.enabled;
        if (it.portrait !== null) el('img', 'st-item-img', b).src = it.portrait;
        el('span', 'st-item-label', b).textContent = it.label;
        if (it.blurb) el('span', 'st-item-blurb', b).textContent = it.blurb;
        b.addEventListener('click', () => {
          if (it.enabled) picked = i;
        });
        b.addEventListener('pointerenter', () => {
          if (it.enabled) setSel(i);
        });
        return b;
      });
      const first = menuEnabled.indexOf(true);
      setSel(first < 0 ? 0 : first);
    },
    picked() {
      const p = picked;
      picked = null;
      return p;
    },
    close: closeMenu,
  };

  // card
  const closeCard = (): void => {
    cardEl?.remove();
    cardEl = null;
    cardDone = true;
  };
  const card: StoryUi['card'] = {
    open(view) {
      cardEl?.remove();
      cardDone = false;
      cardAt = performance.now();
      const c = (cardEl = el('div', 'st-card', story));
      backdrop(view.backdrop, c);
      const inner = el('div', 'st-card-inner', c);
      el('h2', 'st-card-title', inner).textContent = view.title;
      for (const l of view.lines) el('p', 'st-card-line', inner).textContent = l;
    },
    done: () => cardDone,
  };

  // input
  const onTap = (e: Event): void => {
    const t = e.target instanceof Element ? e.target : null;
    if (splashEl || t?.closest('.st-skip, .st-menu')) return;
    if (cardEl) {
      if (performance.now() - cardAt >= 1000) closeCard();
      return;
    }
    tapFlag = true;
  };
  document.addEventListener('pointerdown', onTap, true);
  document.addEventListener('keydown', (e) => {
    if (menuEl) {
      const dir = e.code === 'ArrowDown' || e.code === 'ArrowRight' ? 1 : e.code === 'ArrowUp' || e.code === 'ArrowLeft' ? -1 : 0;
      if (dir !== 0) moveSel(dir);
      else if (e.code === 'Enter' && menuEnabled[sel]) picked = sel;
      else return;
      e.preventDefault();
      return;
    }
    if (!e.repeat && (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyF')) onTap(e);
  });
  skipEl.addEventListener('click', () => {
    skipFlag = true;
    if (filmPlaying) endFilm();
  });

  return {
    letterbox(on) {
      barTop.classList.toggle('in', on);
      barBot.classList.toggle('in', on);
      root.classList.toggle('story-scene', on);
    },
    skip: {
      show(on) {
        skipWanted = on;
        syncSkip();
      },
      taken() {
        const s = skipFlag;
        skipFlag = false;
        return s;
      },
    },
    line,
    tapped() {
      const t = tapFlag;
      tapFlag = false;
      return t;
    },
    caption(text) {
      setText(capEl, text);
      syncTap();
    },
    bark,
    objective: (text) => setText(objEl, text),
    prompt(text, control) {
      setText(promptEl, text);
      pulse(control);
    },
    film,
    menu,
    card,
    fade(to, seconds) {
      fadeEl.style.transition = `opacity ${Math.max(0, seconds)}s linear`;
      fadeEl.style.opacity = String(to);
    },
    loading: (text) => setText(loadEl, text),
    fallen(text) {
      fallenBox.textContent = text ?? '';
      fallenEl.hidden = text === null;
    },
    splash(title) {
      splashEl?.remove();
      const s = (splashEl = el('div', 'st-splash', story));
      el('h1', 'st-splash-title', s).textContent = title;
      el('p', 'st-splash-tap', s).textContent = 'Tap to begin';
      return new Promise<void>((resolve) => {
        const go = (): void => {
          document.removeEventListener('pointerdown', go, true);
          document.removeEventListener('keydown', go, true);
          s.remove();
          if (splashEl === s) splashEl = null;
          resolve();
        };
        document.addEventListener('pointerdown', go, true);
        document.addEventListener('keydown', go, true);
      });
    },
  };
}

const MUSIC_MAX = 0.55;
const MAX_SOUNDS = 8;

interface Bed {
  readonly a: HTMLAudioElement;
  g: number;
  target: number;
  rate: number;
}

export function createStoryAudio(): StoryAudio {
  const mk = (): Bed => ({ a: new Audio(), g: 0, target: 0, rate: 1 });
  const beds: [Bed, Bed] = [mk(), mk()];
  let active = 0;
  let current: string | null = null;
  let duckCur = 1;
  let duckTarget = 1;
  let timer = 0;
  let last = 0;

  const step = (): void => {
    const now = performance.now();
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    duckCur += Math.max(-dt / 0.4, Math.min(dt / 0.4, duckTarget - duckCur));
    let settled = duckCur === duckTarget;
    for (const b of beds) {
      const d = b.target - b.g;
      b.g = Math.abs(d) <= b.rate * dt ? b.target : b.g + Math.sign(d) * b.rate * dt;
      attempt(() => {
        b.a.volume = Math.max(0, Math.min(1, b.g * duckCur * MUSIC_MAX));
        if (b.g === 0 && b.target === 0 && !b.a.paused) b.a.pause();
      });
      if (b.g !== b.target) settled = false;
    }
    if (settled) {
      window.clearInterval(timer);
      timer = 0;
    }
  };
  const run = (): void => {
    if (timer !== 0) return;
    last = performance.now();
    timer = window.setInterval(step, 50);
  };

  const sounds = new Set<HTMLAudioElement>();
  return {
    music(url, fade) {
      if (url === current) return;
      current = url;
      const rate = fade > 0 ? 1 / fade : 1e6;
      const out = beds[active];
      if (out) {
        out.target = 0;
        out.rate = rate;
      }
      if (url !== null) {
        active = 1 - active;
        const inc = beds[active];
        if (inc) {
          inc.rate = rate;
          inc.target = 1;
          inc.g = 0;
          attempt(() => {
            inc.a.src = url;
            inc.a.loop = true;
            inc.a.volume = 0;
            return inc.a.play();
          });
        }
      }
      run();
    },
    sound(url, volume) {
      if (sounds.size >= MAX_SOUNDS) return;
      attempt(() => {
        const a = new Audio(url);
        a.volume = Math.max(0, Math.min(1, volume));
        sounds.add(a);
        const drop = (): void => {
          sounds.delete(a);
        };
        a.addEventListener('ended', drop);
        a.addEventListener('error', drop);
        return a.play().catch(drop);
      });
    },
    duck(level) {
      duckTarget = Math.max(0, Math.min(1, level));
      run();
    },
  };
}
