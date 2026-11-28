import { STICK, buttonOfKey, buttonOfPad, stickOfAxes, stickOfKeys, stickOfThumb, type Button, type Latch } from '../sim/input';
import { hitTest, type Control, type Layout } from './layout';

/**
 * The DOM halves of input. Each reader only turns events into Latch calls: what a key means lives in
 * sim/input.ts, and where a thumb lands lives in layout.ts. Each returns its own detach.
 */

export interface Haptics {
  /** navigator.vibrate where it exists, nothing elsewhere (iOS Safari has none). */
  pulse(ms: number): void;
}

/** Chrome refuses vibrate, and warns in the console, until the page has had a tap, so the first touches stay silent. */
export function createHaptics(): Haptics {
  return {
    pulse(ms) {
      if (typeof navigator.vibrate !== 'function') return;
      if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
      navigator.vibrate(ms);
    },
  };
}

type Grip = { readonly kind: 'dpad'; readonly cx: number; readonly cy: number; readonly radius: number } | { readonly kind: 'button'; button: Button };

const FACE: readonly Control[] = ['a', 'b', 'x', 'y'];
const isFace = (c: Control | null): c is Button => c !== null && FACE.includes(c);

/**
 * Pointer events on the controls layer, which covers both columns. One pointer binds to one control until it lifts.
 *   down    hitTest; capture the pointer. D-pad: latch.stick('touch', stickOfThumb(dx, dy, radius)).
 *           A button: latch.press('touch', b) and a 10 ms pulse.
 *   move    D-pad: update the stick. A face button: hit-test the face buttons again, so a thumb rolled from B onto A
 *           lets go of B and presses A, as GBA players roll.
 *   up      D-pad: the stick returns to [0, 0]. A button: latch.release. Cancel counts as up.
 * Touches on the game view do nothing in the slice.
 * Two fingers on one button count as two holds, so lifting one does not release it; the D-pad takes one finger.
 */
export function attachTouch(layer: HTMLElement, latch: Latch, layout: () => Layout, haptics: Haptics): () => void {
  const grips = new Map<number, Grip>();
  const holds = new Map<Button, number>();
  let dpadOwner: number | null = null;

  const grab = (b: Button) => {
    const n = holds.get(b) ?? 0;
    holds.set(b, n + 1);
    if (n === 0) {
      latch.press('touch', b);
      haptics.pulse(10);
    }
  };
  const drop = (b: Button) => {
    const n = (holds.get(b) ?? 0) - 1;
    if (n > 0) holds.set(b, n);
    else {
      holds.delete(b);
      latch.release('touch', b);
    }
  };
  const steer = (g: Extract<Grip, { kind: 'dpad' }>, e: PointerEvent) => latch.stick('touch', stickOfThumb(e.clientX - g.cx, e.clientY - g.cy, g.radius));

  const down = (e: PointerEvent) => {
    const l = layout();
    if (l.kind !== 'landscape' || grips.has(e.pointerId)) return;
    const c = hitTest(l, e.clientX, e.clientY);
    if (c === null) return;
    if (c === 'dpad') {
      if (dpadOwner !== null) return;
      const r = l.controls.dpad;
      const g: Grip = { kind: 'dpad', cx: r.x + r.w / 2, cy: r.y + r.h / 2, radius: r.w / 2 };
      dpadOwner = e.pointerId;
      grips.set(e.pointerId, g);
      steer(g, e);
    } else {
      grips.set(e.pointerId, { kind: 'button', button: c });
      grab(c);
    }
    try {
      layer.setPointerCapture(e.pointerId);
    } catch {
      // The pointer may already be gone; the up or cancel event still arrives.
    }
  };

  const move = (e: PointerEvent) => {
    const g = grips.get(e.pointerId);
    if (!g) return;
    if (g.kind === 'dpad') return steer(g, e);
    const to = hitTest(layout(), e.clientX, e.clientY);
    if (isFace(to) && to !== g.button) {
      drop(g.button);
      g.button = to;
      grab(to);
    }
  };

  const up = (e: PointerEvent) => {
    const g = grips.get(e.pointerId);
    if (!g) return;
    grips.delete(e.pointerId);
    if (g.kind === 'dpad') {
      dpadOwner = null;
      latch.stick('touch', [0, 0]);
    } else drop(g.button);
  };

  const quiet = (e: Event) => e.preventDefault();
  layer.addEventListener('pointerdown', down);
  layer.addEventListener('pointermove', move);
  layer.addEventListener('pointerup', up);
  layer.addEventListener('pointercancel', up);
  layer.addEventListener('contextmenu', quiet);
  return () => {
    layer.removeEventListener('pointerdown', down);
    layer.removeEventListener('pointermove', move);
    layer.removeEventListener('pointerup', up);
    layer.removeEventListener('pointercancel', up);
    layer.removeEventListener('contextmenu', quiet);
    for (const id of [...grips.keys()]) up({ pointerId: id } as PointerEvent);
  };
}

const STICK_KEYS = [
  ['up', STICK.keys.up],
  ['down', STICK.keys.down],
  ['left', STICK.keys.left],
  ['right', STICK.keys.right],
] as const;
const stickKey = (code: string) => STICK_KEYS.some(([, keys]) => (keys as readonly string[]).includes(code));

/**
 * keydown and keyup through buttonOfKey and STICK.keys. Repeats are ignored; blur releases everything.
 * A button with two keys stays held until both are up.
 */
export function attachKeys(target: Window, latch: Latch): () => void {
  const downKeys = new Set<string>();
  const anyDown = (keys: readonly string[]) => keys.some((k) => downKeys.has(k));
  const sync = (code: string) => {
    const b = buttonOfKey(code);
    if (b !== null) {
      const codes = [...downKeys].filter((k) => buttonOfKey(k) === b);
      if (codes.length === 0) latch.release('keys', b);
      else latch.press('keys', b);
    }
    if (stickKey(code)) {
      const [u, d, l, r] = STICK_KEYS.map(([, keys]) => anyDown(keys));
      latch.stick('keys', stickOfKeys(u!, d!, l!, r!));
    }
  };

  const onDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (buttonOfKey(e.code) === null && !stickKey(e.code)) return;
    e.preventDefault();
    if (e.repeat || downKeys.has(e.code)) return;
    downKeys.add(e.code);
    sync(e.code);
  };
  const onUp = (e: KeyboardEvent) => {
    if (!downKeys.delete(e.code)) return;
    sync(e.code);
  };
  const onBlur = () => {
    const codes = [...downKeys];
    downKeys.clear();
    for (const c of codes) sync(c);
  };
  target.addEventListener('keydown', onDown);
  target.addEventListener('keyup', onUp);
  target.addEventListener('blur', onBlur);
  return () => {
    target.removeEventListener('keydown', onDown);
    target.removeEventListener('keyup', onUp);
    target.removeEventListener('blur', onBlur);
    onBlur();
  };
}

const padHeld = new WeakMap<Latch, Set<Button>>();

/**
 * Polled once per display frame before the ticks run, because the Gamepad API has no events for axes or buttons.
 * Only pads with the standard mapping are read, by index, so the right face button is A on every pad.
 */
export function pollPads(latch: Latch): void {
  if (typeof navigator.getGamepads !== 'function') return;
  const now = new Set<Button>();
  let stick: readonly [number, number] = [0, 0];
  let look = 0;
  for (const pad of navigator.getGamepads()) {
    if (!pad?.connected || pad.mapping !== 'standard') continue;
    pad.buttons.forEach((btn, i) => {
      const b = buttonOfPad(i);
      if (b !== null && (btn.pressed || btn.value > 0.5)) now.add(b);
    });
    const dir = STICK.pad.dpad;
    const key = (i: number) => pad.buttons[i]?.pressed ?? false;
    const digital = stickOfKeys(key(dir.up), key(dir.down), key(dir.left), key(dir.right));
    const analog = stickOfAxes(pad.axes[STICK.pad.x] ?? 0, pad.axes[STICK.pad.y] ?? 0);
    const best = Math.hypot(digital[0], digital[1]) > Math.hypot(analog[0], analog[1]) ? digital : analog;
    if (Math.hypot(best[0], best[1]) > Math.hypot(stick[0], stick[1])) stick = best;
    const lookAxis = stickOfAxes(pad.axes[STICK.pad.look] ?? 0, 0)[0];
    if (Math.abs(lookAxis) > Math.abs(look)) look = lookAxis;
  }
  const before = padHeld.get(latch) ?? new Set<Button>();
  for (const b of now) if (!before.has(b)) latch.press('pad', b);
  for (const b of before) if (!now.has(b)) latch.release('pad', b);
  padHeld.set(latch, now);
  latch.stick('pad', stick);
  latch.look('pad', look);
}
