import { COMBAT_BUTTONS, STICK_RING, type CombatButton } from '../sim/combat/controls';
import type { Hud } from '../sim/combat/world';
import { has, type InputFrame } from '../sim/input';
import type { StickShow } from './devices';
import type { Control, Layout, Rect, Viewport } from './layout';
import { LOOK_RANGE, OPACITY_RANGE, type Settings } from './settings';

/**
 * The page's DOM over the full-screen canvas: the controls, the HUD, the settings panel, the turn-the-phone prompt, the
 * error card and the `?controls` readout. It positions everything from one Layout and paints the state it is handed.
 * It reads no devices.
 */

const BUTTONS = Object.keys(COMBAT_BUTTONS) as readonly CombatButton[];
const NAME: Record<CombatButton, string> = { fire: 'Fire', aim: 'Aim', dodge: 'Dodge', jump: 'Jump', special1: 'S1', special2: 'S2', focus: 'Drishti', pause: 'Pause', swap: 'Swap' };
const LABEL = {
  fire: { fire: 'Fire', quickDraw: 'Quick', staff: 'Staff', strike: 'Strike', counter: 'Counter', finish: 'Finish' },
  dodge: { roll: 'Roll', dive: 'Dive', slide: 'Slide', evade: 'Evade' },
  jump: { jump: 'Jump', leap: 'Leap' },
} as const;
/** Laxman's buttons that Ram's leave as they are. */
const LAXMAN = { aim: 'Block', special1: 'Lunge', special2: 'Rekha' } as const;
/** The swap button's face: the other brother's emblem, a bow for Ram and a sword for Laxman. */
const EMBLEM = {
  ram: '<svg viewBox="0 0 24 24"><path d="M7 3c6 3 6 15 0 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M7 3v18" stroke="currentColor" stroke-width="1.2"/><path d="M4 12h15m-3-3 3 3-3 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  laxman: '<svg viewBox="0 0 24 24"><path d="M18 3 8.5 12.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M6 11l7 7M8 16l-3 3" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M18 3l-.6 2.4L15.6 6" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
} as const;
const NO_VERB: readonly CombatButton[] = ['special1', 'special2'];

/** A hidden div with this id, placed beside `next`. */
function made(id: string, next: HTMLElement, where: 'before' | 'after'): HTMLElement {
  const el = document.createElement('div');
  el.id = id;
  el.hidden = true;
  next[where](el);
  return el;
}

export function must<T extends HTMLElement = HTMLElement>(selector: string): T {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`index.html has no ${selector}`);
  return el;
}

export function viewport(): Viewport {
  const probe = getComputedStyle(must('#insets'));
  return {
    w: innerWidth,
    h: innerHeight,
    insetL: parseFloat(probe.paddingLeft) || 0,
    insetR: parseFloat(probe.paddingRight) || 0,
    insetT: parseFloat(probe.paddingTop) || 0,
    insetB: parseFloat(probe.paddingBottom) || 0,
  };
}

export interface SettingsPanel {
  open(current: Settings, onChange: (s: Settings) => void, onClose: () => void): void;
  close(): void;
  isOpen(): boolean;
}

export interface View {
  place(l: Layout): void;
  opacity(rest: number): void;
  paint(f: InputFrame, stick: StickShow): void;
  hud(h: Hud, mode: string): void;
  readout(f: InputFrame | null): void;
  card(title: string, body: string): void;
  readonly settings: SettingsPanel;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', parent?: HTMLElement): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  parent?.append(e);
  return e;
}

export function createView(): View {
  const controls = must('#controls');
  /** The story swaps in a fresh canvas per chapter, so the view always sizes whichever `#game` is live. */
  const game = (): HTMLCanvasElement => must<HTMLCanvasElement>('#game');
  const readoutEl = must('#readout');
  const cardEl = must('#card');
  const rotate = must('#rotate');
  // The HUD sits under the controls and the settings panel over them; index.html is the shared page, so they are made here.
  const hudEl = made('hud', controls, 'before');

  const els = {} as Record<Control, HTMLElement>;
  for (const b of BUTTONS) {
    const e = el('div', 'ctl btn', controls);
    e.dataset.c = b;
    e.textContent = NAME[b];
    if (NO_VERB.includes(b)) e.dataset.idle = 'true';
    els[b] = e;
  }
  const stickEl = el('div', 'ctl stick idle', controls);
  stickEl.dataset.c = 'stick';
  els.stick = stickEl;
  const nub = el('div', 'nub', stickEl);
  el('div', 'chev', stickEl);

  const health = el('div', 'bar health', hudEl);
  const healthFill = el('i', '', health);
  const meterBar = el('div', 'bar meter', hudEl);
  const meterFill = el('i', '', meterBar);
  const vignette = el('div', 'vignette', hudEl);
  const stand = el('div', 'stand', hudEl);
  vignette.hidden = stand.hidden = true;
  const cross = el('div', 'cross', hudEl);
  el('i', 'head', cross);
  const brotherBar = el('div', 'bar brother', hudEl);
  const brotherFill = el('i', '', brotherBar);
  brotherBar.hidden = true;
  const fade = el('div', 'fade', hudEl);
  let shakeUntil = 0;

  const box = (e: HTMLElement, r: Rect) => {
    e.style.left = `${r.x}px`;
    e.style.top = `${r.y}px`;
    e.style.width = `${r.w}px`;
    e.style.height = `${r.h}px`;
  };

  const bar = (e: HTMLElement, r: Rect, h: number) => {
    box(e, { x: r.x, y: r.y, w: r.w, h });
    e.style.borderRadius = `${h / 2}px`;
  };

  let landscape = false;
  let hudShown = false;
  let stickRect: Rect = { x: 0, y: 0, w: 1, h: 1 };
  const rects = new Map<Control, Rect>();
  // A label's size: its share of the button's height, then smaller if the word would spill past the button's width
  // (a bold glyph runs about 0.62 em), so a long word on a small phone ("Drishti" at 667x375) stays inside.
  const fit = (c: Control): void => {
    const r = rects.get(c);
    if (r === undefined) return;
    const pill = COMBAT_BUTTONS[c as CombatButton]?.slot.size === 'pill';
    const tall = Math.max(10, r.h * (c === 'focus' ? 0.18 : pill ? 0.34 : 0.22));
    const wide = (r.w * 0.84) / (0.62 * Math.max(1, els[c].textContent?.length ?? 1));
    els[c].style.fontSize = `${Math.round(Math.min(tall, wide))}px`;
  };
  let lastReadout = '';
  let recent: { readonly pressed: string; readonly until: number } = { pressed: '', until: 0 };
  const cache = new Map<string, string>();
  const put = (key: string, value: string, apply: () => void) => {
    if (cache.get(key) === value) return;
    cache.set(key, value);
    apply();
  };

  const panel = createPanel(made('panel', controls, 'after'));

  return {
    settings: panel,

    place(l) {
      landscape = l.kind === 'landscape';
      rotate.hidden = landscape;
      controls.hidden = !landscape;
      game().hidden = !landscape;
      hudEl.hidden = !(landscape && hudShown);
      if (l.kind !== 'landscape') {
        readoutEl.hidden = true;
        return;
      }
      for (const c of Object.keys(els) as Control[]) {
        rects.set(c, l.controls[c]);
        box(els[c], l.controls[c]);
        fit(c);
      }
      stickRect = l.controls.stick;
      box(game(), l.screen);
      box(hudEl, l.screen);
      // Between the two thumbs' controls, under the controls layer.
      const u = l.scale;
      box(readoutEl, { x: l.safe.x + 296 * u, y: l.safe.y + 60 * u, w: l.safe.w - 522 * u, h: 170 * u });
      bar(health, l.bars, 8 * u);
      bar(meterBar, { ...l.bars, y: l.bars.y + l.bars.h - 5 * u }, 5 * u);
      bar(brotherBar, { ...l.bars, y: l.bars.y + l.bars.h + 5 * u, w: l.bars.w * 0.6 }, 5 * u);
      box(fade, l.screen);
      readoutEl.hidden = readoutEl.dataset.on !== 'true';
    },

    opacity(rest) {
      controls.style.setProperty('--rest', String(rest));
    },

    paint(f, stick) {
      for (const b of BUTTONS) els[b].classList.toggle('on', has(f.held, b));
      const idle = stick.origin === null;
      stickEl.classList.toggle('idle', idle);
      stickEl.dataset.sprint = stick.sprint;
      const d = stickRect.w;
      const cx = idle ? stickRect.x + d / 2 : stick.origin![0];
      const cy = idle ? stickRect.y + d / 2 : stick.origin![1];
      put('stick', `${cx},${cy},${d}`, () => {
        stickEl.style.left = `${cx - d / 2}px`;
        stickEl.style.top = `${cy - d / 2}px`;
        stickEl.style.width = stickEl.style.height = `${d}px`;
      });
      let nx = 0;
      let ny = 0;
      if (stick.origin !== null && stick.thumb !== null) {
        const dx = stick.thumb[0] - stick.origin[0];
        const dy = stick.thumb[1] - stick.origin[1];
        const len = Math.hypot(dx, dy) || 1;
        const reach = Math.min(len, (d / 2) * STICK_RING.full);
        nx = (dx / len) * reach;
        ny = (dy / len) * reach;
      }
      nub.style.transform = `translate(${nx}px, ${ny}px)`;
    },

    hud(h, mode) {
      hudShown = true;
      hudEl.hidden = !landscape;
      const label = (b: keyof typeof LABEL, now: string) => {
        const text = (LABEL[b] as Record<string, string>)[now] ?? NAME[b];
        put(`label.${b}`, text, () => {
          els[b].textContent = text;
          fit(b);
        });
      };
      label('fire', h.label.fire);
      label('dodge', h.label.dodge);
      label('jump', h.label.jump);
      const lax = h.label.hero === 'laxman';
      for (const b of ['aim', 'special1', 'special2'] as const) {
        const text = lax ? LAXMAN[b] : NAME[b];
        put(`label.${b}`, text, () => {
          els[b].textContent = text;
          fit(b);
        });
        if (b !== 'aim') els[b].dataset.idle = lax ? 'false' : 'true';
        if (b !== 'aim') els[b].hidden = !lax;
      }
      els.aim.classList.toggle('parry', h.label.hero === 'laxman' && h.label.parry);
      els.swap.hidden = h.brother === null;
      if (h.brother !== null) {
        const other = h.brother.hero;
        put('swap.face', other, () => {
          els.swap.innerHTML = EMBLEM[other];
          els.swap.dataset.hero = other;
        });
        const life = (h.brother.state === 'down' ? h.brother.revive : Math.max(0, Math.min(1, h.brother.health / h.brother.maxHealth))).toFixed(3);
        put('swap.life', `${life}${h.brother.state}`, () => {
          els.swap.style.setProperty('--life', life);
          els.swap.classList.toggle('down', h.brother!.state === 'down');
          brotherFill.style.transform = `scaleX(${life})`;
          brotherBar.classList.toggle('down', h.brother!.state === 'down');
        });
      }
      brotherBar.hidden = h.brother === null;
      const now = performance.now();
      if (h.refused) shakeUntil = now + 320;
      els.swap.classList.toggle('shake', now < shakeUntil);
      put('fade', h.fade.toFixed(2), () => { fade.style.opacity = h.fade.toFixed(2); });
      cross.hidden = lax;
      for (const b of BUTTONS) {
        const share = (h.ready[b] ?? 1).toFixed(2);
        put(`ready.${b}`, share, () => els[b].style.setProperty('--ready', share));
      }
      const meter = h.meter.toFixed(3);
      put('meter', meter, () => {
        els.focus.style.setProperty('--meter', meter);
        meterFill.style.transform = `scaleX(${meter})`;
      });
      els.focus.classList.toggle('glow', mode === 'focus');
      const life = Math.max(0, Math.min(1, h.health / h.maxHealth)).toFixed(3);
      put('health', life, () => {
        healthFill.style.transform = `scaleX(${life})`;
        health.classList.toggle('low', Number(life) < 0.3);
      });
      const last = h.lastStand === null ? '' : h.lastStand.toFixed(1);
      put('stand', last, () => {
        stand.textContent = last;
        stand.hidden = vignette.hidden = last === '';
      });
      cross.classList.toggle('aim', h.reticle.aiming);
      cross.classList.toggle('target', h.reticle.target !== null);
      cross.classList.toggle('headzone', h.reticle.zone === 'head');
    },

    readout(f) {
      if (f === null) return;
      readoutEl.dataset.on = 'true';
      readoutEl.hidden = !landscape;
      const names = (set: InputFrame['held']) => BUTTONS.filter((b) => has(set, b)).map((b) => NAME[b]);
      const pressed = names(f.pressed).join(' ');
      if (pressed) recent = { pressed, until: f.tick + 40 };
      const fmt = (n: number) => (n >= 0 ? '+' : '') + n.toFixed(2);
      const len = Math.hypot(f.stick[0], f.stick[1]);
      const text = [
        '<b>CONTROLS</b> <span class="dim">no game, no renderer</span>',
        '',
        `tick     ${f.tick}`,
        `stick    ${fmt(f.stick[0])} ${fmt(f.stick[1])}   |v| ${len.toFixed(2)}`,
        `sprint   <b>${f.sprint}</b>`,
        `look     drag ${fmt(f.look.drag[0] * 1000)} ${fmt(f.look.drag[1] * 1000)}  rate ${fmt(f.look.rate[0])} ${fmt(f.look.rate[1])}`,
        `held     <b>${names(f.held).join(' ') || '-'}</b>`,
        `pressed  <b>${(f.tick < recent.until ? recent.pressed : '') || '-'}</b>`,
      ].join('\n');
      if (text !== lastReadout) {
        readoutEl.innerHTML = text;
        lastReadout = text;
      }
    },

    card(title, body) {
      cardEl.hidden = false;
      const wrap = el('div', 'body');
      const h = el('h1');
      h.textContent = title;
      const pre = el('pre');
      pre.textContent = body;
      wrap.append(h, pre);
      cardEl.replaceChildren(wrap);
    },
  };
}

function createPanel(root: HTMLElement): SettingsPanel {
  let current: Settings;
  let onChange: (s: Settings) => void = () => undefined;
  let onClose: () => void = () => undefined;
  const sync: (() => void)[] = [];
  const card = el('div', 'card', root);
  el('h2', '', card).textContent = 'Controls';
  const update = (patch: Partial<Settings>) => {
    current = { ...current, ...patch };
    onChange(current);
    for (const s of sync) s();
  };

  const slider = (name: string, key: 'look' | 'aimLook') => {
    const row = el('label', 'row', card);
    el('span', '', row).textContent = name;
    const input = el('input', '', row);
    input.type = 'range';
    [input.min, input.max] = LOOK_RANGE[key].map(String) as [string, string];
    const out = el('output', '', row);
    input.addEventListener('input', () => update({ [key]: Number(input.value) }));
    sync.push(() => {
      input.value = String(current[key]);
      out.textContent = `${Math.round(current[key])}°`;
    });
  };
  slider('Look speed', 'look');
  slider('Aimed look speed', 'aimLook');

  const toggle = (name: string, key: 'invertY' | 'leftHanded' | 'dynamicResolution') => {
    const row = el('label', 'row', card);
    el('span', '', row).textContent = name;
    const input = el('input', '', row);
    input.type = 'checkbox';
    input.addEventListener('change', () => update({ [key]: input.checked }));
    sync.push(() => (input.checked = current[key]));
  };
  toggle('Invert Y', 'invertY');

  toggle('Left-handed', 'leftHanded');

  const opacity = el('label', 'row', card);
  el('span', '', opacity).textContent = 'Button opacity';
  const fade = el('input', '', opacity);
  fade.type = 'range';
  [fade.min, fade.max] = OPACITY_RANGE.map(String) as [string, string];
  fade.step = '0.05';
  const percent = el('output', '', opacity);
  fade.addEventListener('input', () => update({ opacity: Number(fade.value) }));
  sync.push(() => {
    fade.value = String(current.opacity);
    percent.textContent = `${Math.round(current.opacity * 100)}%`;
  });
  el('h2', '', card).textContent = 'Graphics';
  toggle('Dynamic resolution', 'dynamicResolution');

  const done = el('button', 'done', card);
  done.type = 'button';
  done.textContent = 'Resume';
  done.addEventListener('click', () => api.close());

  const api: SettingsPanel = {
    open(s, change, close) {
      current = s;
      onChange = change;
      onClose = close;
      for (const f of sync) f();
      root.hidden = false;
    },
    close() {
      if (root.hidden) return;
      root.hidden = true;
      onClose();
    },
    isOpen: () => !root.hidden,
  };
  return api;
}
