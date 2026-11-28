import { BUTTONS, STICK, has, type Button, type InputFrame } from '../sim/input';
import type { Control, Layout, Rect, Viewport } from './layout';

/**
 * The page's DOM: the drawn controls, the game rect, the turn-the-phone prompt, the error card and the `?controls`
 * readout. It positions everything from one Layout and paints the held state it is handed. It reads no devices.
 */

const LABEL: Record<Button, string> = { a: 'A', b: 'B', x: 'X', y: 'Y', l: 'L', r: 'R', start: 'START', select: 'SELECT' };
const FACE = ['a', 'b', 'x', 'y'] as const;
const ARMS = [
  ['up', 'v', 0, 1],
  ['down', 'v', 0, -1],
  ['left', 'h', -1, 0],
  ['right', 'h', 1, 0],
] as const;

export function must<T extends HTMLElement = HTMLElement>(selector: string): T {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`index.html has no ${selector}`);
  return el;
}

/** The viewport in CSS px, with the safe-area insets that eat into the side columns. */
export function viewport(): Viewport {
  const probe = getComputedStyle(must('#insets'));
  return { w: innerWidth, h: innerHeight, insetL: parseFloat(probe.paddingLeft) || 0, insetR: parseFloat(probe.paddingRight) || 0 };
}

export interface View {
  place(l: Layout): void;
  paint(f: InputFrame): void;
  readout(f: InputFrame | null): void;
  card(title: string, body: string): void;
}

export function createView(): View {
  const controls = must('#controls');
  const canvas = must<HTMLCanvasElement>('#game');
  const readoutEl = must('#readout');
  const cardEl = must('#card');
  const rotate = must('#rotate');
  const columns = [must('#col-l'), must('#col-r')] as const;

  const els = {} as Record<Control, HTMLElement>;
  const make = (c: Control): HTMLElement => {
    const el = document.createElement('div');
    el.dataset.c = c;
    els[c] = el;
    controls.append(el);
    return el;
  };
  const dpad = make('dpad');
  dpad.className = 'ctl dpad';
  const armEls = ARMS.map(([name, axis]) => {
    const arm = document.createElement('div');
    arm.className = `arm ${axis}`;
    arm.dataset.dir = name;
    dpad.append(arm);
    return arm;
  });
  const nub = document.createElement('div');
  nub.className = 'nub';
  dpad.append(nub);
  for (const b of Object.keys(BUTTONS) as Button[]) {
    const el = make(b);
    const face = (FACE as readonly string[]).includes(b);
    el.className = `ctl ${face ? 'face' : 'pill'}`;
    el.textContent = LABEL[b];
    if (face && BUTTONS[b].verb === null) el.dataset.idle = 'true';
  }

  const box = (el: HTMLElement, r: Rect) => {
    el.style.left = `${r.x}px`;
    el.style.top = `${r.y}px`;
    el.style.width = `${r.w}px`;
    el.style.height = `${r.h}px`;
  };

  let radius = 1;
  let landscape = false;
  let lastReadout = '';
  let recent: { readonly pressed: string; readonly until: number } = { pressed: '', until: 0 };

  return {
    place(l) {
      landscape = l.kind === 'landscape';
      rotate.hidden = landscape;
      controls.hidden = !landscape;
      canvas.hidden = !landscape;
      for (const c of columns) c.hidden = !landscape;
      if (l.kind !== 'landscape') {
        readoutEl.hidden = true;
        return;
      }
      for (const c of Object.keys(els) as Control[]) {
        box(els[c], l.controls[c]);
        if (c !== 'dpad') els[c].style.fontSize = `${Math.round(Math.max(11, l.controls[c].h * ((FACE as readonly string[]).includes(c) ? 0.42 : 0.3)))}px`;
      }
      radius = l.controls.dpad.w / 2;
      box(canvas, l.game);
      box(readoutEl, l.game);
      readoutEl.hidden = readoutEl.dataset.on !== 'true';
      columns[0].style.width = `${l.game.x}px`;
      columns[1].style.width = `${l.game.x}px`;
    },

    paint(f) {
      for (const b of Object.keys(BUTTONS) as Button[]) els[b].classList.toggle('on', has(f.held, b));
      const [sx, sz] = f.stick;
      dpad.classList.toggle('on', sx !== 0 || sz !== 0);
      ARMS.forEach(([, , dx, dz], i) => armEls[i]?.classList.toggle('on', dx * sx + dz * sz > 0.3));
      const reach = radius * 0.3;
      nub.style.transform = `translate(${sx * reach}px, ${-sz * reach}px)`;
    },

    readout(f) {
      if (f === null) return;
      readoutEl.dataset.on = 'true';
      readoutEl.hidden = !landscape;
      const names = (set: InputFrame['held']) => (Object.keys(BUTTONS) as Button[]).filter((b) => has(set, b)).map((b) => LABEL[b]);
      const pressed = names(f.pressed).join(' ');
      if (pressed) recent = { pressed, until: f.tick + 40 };
      const fmt = (n: number) => (n >= 0 ? '+' : '') + n.toFixed(2);
      const len = Math.hypot(f.stick[0], f.stick[1]);
      const text = [
        '<b>CONTROLS</b> <span class="dim">no game, no renderer</span>',
        '',
        `tick     ${f.tick}`,
        `stick    ${fmt(f.stick[0])} ${fmt(f.stick[1])}   |v| ${len.toFixed(2)}`,
        `look     ${fmt(f.look)}`,
        `held     <b>${names(f.held).join(' ') || '-'}</b>`,
        `pressed  <b>${(f.tick < recent.until ? recent.pressed : '') || '-'}</b>`,
        `deadzone ${STICK.deadzone}  full at ${STICK.thumbFull} of the pad`,
      ].join('\n');
      const ring = `<div class="ring"><div class="dot" style="transform:translate(${f.stick[0] * 37}px,${-f.stick[1] * 37}px)"></div></div>`;
      const html = text + ring;
      if (html !== lastReadout) {
        readoutEl.innerHTML = html;
        lastReadout = html;
      }
    },

    card(title, body) {
      cardEl.hidden = false;
      const wrap = document.createElement('div');
      wrap.className = 'body';
      const h = document.createElement('h1');
      h.textContent = title;
      const pre = document.createElement('pre');
      pre.textContent = body;
      wrap.append(h, pre);
      cardEl.replaceChildren(wrap);
    },
  };
}
