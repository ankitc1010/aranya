import { readFloatingStick, type FloatingStick, type StickReading } from '../sim/combat/controls';
import type { Vec2 } from '../sim/math';
import { STICK, buttonOfKey, buttonOfPad, stickOfAxes, stickOfKeys, type Button, type Latch } from '../sim/input';
import { owner, type Layout } from './layout';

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

type Grip =
  | { readonly kind: 'stick'; readonly radius: number }
  | { readonly kind: 'button'; readonly button: Button; last: Vec2 | null }
  | { readonly kind: 'look'; last: Vec2 };

/** What the view draws for the floating stick: where the thumb landed, where it is now, and the sprint lock. */
export interface StickShow {
  readonly origin: Vec2 | null;
  readonly thumb: Vec2 | null;
  readonly sprint: StickReading['sprint'];
}

export interface Touch {
  detach(): void;
  stick(): StickShow;
  /** Drops a sprint lock the thumb is not holding, for the shell to call when the hero has stopped. */
  breakLock(): void;
}

const LOOKS: readonly Button[] = ['fire', 'aim'];

/**
 * Pointer events on the controls layer, which covers the whole page. A pointer belongs to what it started on until
 * it lifts, as `owner` decides.
 *   stick   The pointer drives readFloatingStick from where it landed. Past the ring it sprints, and lifted there the
 *           lock holds until a thumb touches the stick again or Aim is pressed.
 *   button  latch.press('touch', b) and a 10 ms pulse. Fire and Aim also drag the look from the same pointer.
 *   look    Every move is latch.drag in viewport heights.
 * Two fingers on one button count as two holds, so lifting one does not release it; the stick takes one finger.
 * A mouse press on a button's hit rect presses it here; a mouse press anywhere else belongs to attachMouse.
 */
export function attachTouch(layer: HTMLElement, latch: Latch, layout: () => Layout, haptics: Haptics): Touch {
  const grips = new Map<number, Grip>();
  const holds = new Map<Button, number>();
  let floating: FloatingStick = { origin: null, sprint: 'off' };
  let thumb: Vec2 | null = null;
  let stickOwner: number | null = null;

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
  const steer = (to: Vec2 | null, radius: number) => {
    const r = readFloatingStick(floating, to, radius);
    floating = r.state;
    thumb = to;
    latch.stick('touch', r.reading.stick, r.reading.sprint);
  };
  const breakLock = () => {
    if (stickOwner !== null || floating.sprint !== 'locked') return;
    floating = { origin: null, sprint: 'off' };
    latch.stick('touch', [0, 0], 'off');
  };
  const turn = (g: { last: Vec2 | null }, e: PointerEvent) => {
    if (g.last === null) return;
    const h = innerHeight;
    latch.drag((e.clientX - g.last[0]) / h, (e.clientY - g.last[1]) / h);
    g.last = [e.clientX, e.clientY];
  };

  const down = (e: PointerEvent) => {
    const l = layout();
    if (l.kind !== 'landscape' || grips.has(e.pointerId)) return;
    const at: Vec2 = [e.clientX, e.clientY];
    const o = owner(l, at[0], at[1]);
    if (o === null || (e.pointerType === 'mouse' && o.kind !== 'button')) return;
    if (o.kind === 'stick') {
      if (stickOwner !== null) return;
      const radius = l.controls.stick.w / 2;
      stickOwner = e.pointerId;
      grips.set(e.pointerId, { kind: 'stick', radius });
      steer(at, radius);
    } else if (o.kind === 'button') {
      grips.set(e.pointerId, { kind: 'button', button: o.button, last: LOOKS.includes(o.button) ? at : null });
      if (o.button === 'aim') breakLock();
      grab(o.button);
    } else grips.set(e.pointerId, { kind: 'look', last: at });
    try {
      layer.setPointerCapture(e.pointerId);
    } catch {
      // The pointer may already be gone; the up or cancel event still arrives.
    }
  };

  const move = (e: PointerEvent) => {
    const g = grips.get(e.pointerId);
    if (!g) return;
    if (g.kind === 'stick') steer([e.clientX, e.clientY], g.radius);
    else turn(g, e);
  };

  const up = (e: PointerEvent) => {
    const g = grips.get(e.pointerId);
    if (!g) return;
    grips.delete(e.pointerId);
    if (g.kind === 'stick') {
      stickOwner = null;
      steer(null, g.radius);
    } else if (g.kind === 'button') drop(g.button);
  };

  const quiet = (e: Event) => e.preventDefault();
  layer.addEventListener('pointerdown', down);
  layer.addEventListener('pointermove', move);
  layer.addEventListener('pointerup', up);
  layer.addEventListener('pointercancel', up);
  layer.addEventListener('contextmenu', quiet);
  return {
    detach() {
      layer.removeEventListener('pointerdown', down);
      layer.removeEventListener('pointermove', move);
      layer.removeEventListener('pointerup', up);
      layer.removeEventListener('pointercancel', up);
      layer.removeEventListener('contextmenu', quiet);
      for (const id of [...grips.keys()]) up({ pointerId: id } as PointerEvent);
    },
    stick: () => ({ origin: floating.origin, thumb, sprint: floating.sprint }),
    breakLock,
  };
}

const MOUSE_BUTTONS = [
  [1, 'Mouse0'],
  [2, 'Mouse2'],
] as const;

/**
 * The mouse anywhere but on a button: the left button is Mouse0 (fire), the right is Mouse2 (aim), and moving with a button
 * held drags the look. The context menu is blocked by attachTouch on the same layer.
 */
export function attachMouse(layer: HTMLElement, latch: Latch, layout: () => Layout): () => void {
  let owned: number | null = null;
  let last: Vec2 = [0, 0];
  const held = new Set<Button>();

  const sync = (buttons: number) => {
    for (const [bit, code] of MOUSE_BUTTONS) {
      const b = buttonOfKey(code);
      if (b === null) continue;
      const want = (buttons & bit) !== 0;
      if (want && !held.has(b)) {
        held.add(b);
        latch.press('keys', b);
      } else if (!want && held.has(b)) {
        held.delete(b);
        latch.release('keys', b);
      }
    }
  };
  const down = (e: PointerEvent) => {
    const l = layout();
    if (e.pointerType !== 'mouse' || owned !== null || l.kind !== 'landscape' || owner(l, e.clientX, e.clientY)?.kind === 'button') return;
    owned = e.pointerId;
    last = [e.clientX, e.clientY];
    sync(e.buttons);
    try {
      layer.setPointerCapture(e.pointerId);
    } catch {
      // Capture is a convenience for drags that leave the page.
    }
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== owned) return;
    sync(e.buttons);
    if (e.buttons !== 0) latch.drag((e.clientX - last[0]) / innerHeight, (e.clientY - last[1]) / innerHeight);
    last = [e.clientX, e.clientY];
  };
  const up = (e: PointerEvent) => {
    if (e.pointerId !== owned) return;
    sync(e.buttons);
    if (e.buttons === 0) owned = null;
  };
  layer.addEventListener('pointerdown', down);
  layer.addEventListener('pointermove', move);
  layer.addEventListener('pointerup', up);
  layer.addEventListener('pointercancel', up);
  return () => {
    layer.removeEventListener('pointerdown', down);
    layer.removeEventListener('pointermove', move);
    layer.removeEventListener('pointerup', up);
    layer.removeEventListener('pointercancel', up);
    sync(0);
  };
}

const STICK_KEYS = [
  ['up', STICK.keys.up],
  ['down', STICK.keys.down],
  ['left', STICK.keys.left],
  ['right', STICK.keys.right],
] as const;
const stickKey = (code: string) => STICK_KEYS.some(([, keys]) => (keys as readonly string[]).includes(code)) || (STICK.keys.sprint as readonly string[]).includes(code);

/**
 * keydown and keyup through buttonOfKey and STICK.keys; Shift holds the sprint. Repeats are ignored; blur releases everything.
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
      latch.stick('keys', stickOfKeys(u!, d!, l!, r!), anyDown(STICK.keys.sprint) ? 'held' : 'off');
    }
  };

  const onDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.altKey || (e.ctrlKey && e.code !== 'ControlLeft')) return;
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
 * Only pads with the standard mapping are read, by index, so the bottom face button jumps on every pad.
 */
export function pollPads(latch: Latch): void {
  if (typeof navigator.getGamepads !== 'function') return;
  const now = new Set<Button>();
  let stick: readonly [number, number] = [0, 0];
  let look: Vec2 = [0, 0];
  let sprint = false;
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
    const aim = stickOfAxes(pad.axes[STICK.pad.lookX] ?? 0, pad.axes[STICK.pad.lookY] ?? 0);
    if (Math.hypot(aim[0], aim[1]) > Math.hypot(look[0], look[1])) look = aim;
    sprint ||= key(STICK.pad.sprint);
  }
  const before = padHeld.get(latch) ?? new Set<Button>();
  for (const b of now) if (!before.has(b)) latch.press('pad', b);
  for (const b of before) if (!now.has(b)) latch.release('pad', b);
  padHeld.set(latch, now);
  latch.stick('pad', stick, sprint ? 'held' : 'off');
  latch.rate('pad', look);
}
