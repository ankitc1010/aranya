import type { Vec2 } from './math';
import { COMBAT_BUTTONS, STICK_RING, type CombatButton, type CombatVerb, type LookInput, type StickReading } from './combat/controls';

export { stickOfThumb } from './combat/controls';

/**
 * Input for the simulation. The button table is COMBAT_BUTTONS (combat/controls.ts): every verb, key, pad index and
 * on-screen slot in one row. `Button` and `Verb` derive from it, so a new button is one row and the compiler finds
 * every place that must learn it. Gameplay reads verbs, never buttons.
 *
 * Pad indices are the W3C standard mapping by position: the bottom face button (0) jumps, the right one (1) dodges,
 * the triggers aim (6) and fire (7). Keys put the stick on WASD or the arrows, sprint on Shift, and the verbs under
 * the right hand; the mouse's left and right buttons fire and aim, and a mouse drag on the game view looks.
 */
export type Button = CombatButton;
export type Verb = CombatVerb;

/** The stick's bindings, and the sprint that keys and pads hold where a thumb pushes past the floating stick's ring. */
export const STICK = {
  keys: { up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], sprint: ['ShiftLeft', 'ShiftRight'] },
  pad: { x: 0, y: 1, lookX: 2, lookY: 3, sprint: 10, dpad: { up: 12, down: 13, left: 14, right: 15 } },
  deadzone: STICK_RING.deadzone,
  /** A thumb this far out, as a fraction of the stick's radius, is full stick, so a thumb need not reach the rim to run. */
  thumbFull: STICK_RING.full,
} as const;

const NAMES = Object.keys(COMBAT_BUTTONS) as readonly Button[];
const BIT = Object.fromEntries(NAMES.map((n, i) => [n, 1 << i])) as Readonly<Record<Button, number>>;
const VERB_BITS = new Map<Verb, number>();
for (const n of NAMES) VERB_BITS.set(COMBAT_BUTTONS[n].verb, (VERB_BITS.get(COMBAT_BUTTONS[n].verb) ?? 0) | BIT[n]);
const KEY_BUTTON = new Map<string, Button>();
const PAD_BUTTON = new Map<number, Button>();
for (const n of NAMES) {
  for (const k of COMBAT_BUTTONS[n].keys as readonly string[]) KEY_BUTTON.set(k, n);
  for (const i of COMBAT_BUTTONS[n].pad as readonly number[]) PAD_BUTTON.set(i, n);
}

/** Buttons as a bitmask; bit i is the i-th key of COMBAT_BUTTONS. */
export type ButtonSet = number & { readonly __buttonSet: unique symbol };

export function has(set: ButtonSet, b: Button): boolean {
  return (set & BIT[b]) !== 0;
}

/** Whether any button bound to `verb` is in `set`. */
export function hasVerb(set: ButtonSet, verb: Verb): boolean {
  return (set & (VERB_BITS.get(verb) ?? 0)) !== 0;
}

/** What the simulation reads each tick, and all it knows of devices. */
export interface InputFrame {
  readonly tick: number;
  /** Move intent in the camera's ground frame: x right, z away from the camera. Length 0..1, deadzone applied. */
  readonly stick: Vec2;
  /** The floating stick's sprint: held past its ring, or locked there after the thumb let go. Keys and pads hold it. */
  readonly sprint: StickReading['sprint'];
  /** The look drag summed over the tick and the pad's look rate. */
  readonly look: LookInput;
  /** Down at the end of the tick, plus any button tapped inside it, so a sub-tick tap is held for one tick. */
  readonly held: ButtonSet;
  /** Went down since the previous frame. A tap that went down and up inside one tick is still here. */
  readonly pressed: ButtonSet;
  /** Held in the previous frame and not in this one. */
  readonly released: ButtonSet;
}

export type Device = 'touch' | 'keys' | 'pad';

/**
 * Collects device facts between ticks and hands out one InputFrame per tick. Each device keeps its own holds, so a
 * key let go does not release the same button a thumb still holds. Drags add up between ticks, so a swipe inside one
 * tick still turns the view. DOM-free: the shell's readers call it from events, and the input tests call it directly.
 */
export interface Latch {
  press(device: Device, b: Button): void;
  release(device: Device, b: Button): void;
  stick(device: Device, v: Vec2, sprint?: StickReading['sprint']): void;
  /** A look drag, CSS px over the viewport's height, x right, y down. */
  drag(dx: number, dy: number): void;
  /** A pad's look stick, -1..1 each way, deadzone applied. */
  rate(device: Device, v: Vec2): void;
  /** Merges devices (held is the union, the stick is the longest one, the strongest sprint) and clears the edges. */
  frame(tick: number): InputFrame;
}

const DEVICES: readonly Device[] = ['touch', 'keys', 'pad'];
const ZERO: Vec2 = [0, 0];
const SPRINT_RANK = { off: 0, held: 1, locked: 2 } as const;

export const NO_LOOK: LookInput = { drag: ZERO, rate: ZERO };

export function createLatch(): Latch {
  const holds: Record<Device, number> = { touch: 0, keys: 0, pad: 0 };
  const sticks: Record<Device, Vec2> = { touch: ZERO, keys: ZERO, pad: ZERO };
  const sprints: Record<Device, StickReading['sprint']> = { touch: 'off', keys: 'off', pad: 'off' };
  const rates: Record<Device, Vec2> = { touch: ZERO, keys: ZERO, pad: ZERO };
  let drag: [number, number] = [0, 0];
  let down = 0;
  let reported = 0;
  const live = () => holds.touch | holds.keys | holds.pad;

  return {
    press(device, b) {
      const before = live();
      holds[device] |= BIT[b];
      if ((before & BIT[b]) === 0) down |= BIT[b];
    },
    release(device, b) {
      holds[device] &= ~BIT[b];
    },
    stick(device, v, sprint = 'off') {
      sticks[device] = v;
      sprints[device] = sprint;
    },
    drag(dx, dy) {
      drag = [drag[0] + dx, drag[1] + dy];
    },
    rate(device, v) {
      rates[device] = v;
    },
    frame(tick) {
      const held = live() | down;
      const stickFrom = DEVICES.reduce((a, d) => (Math.hypot(sticks[d][0], sticks[d][1]) > Math.hypot(sticks[a][0], sticks[a][1]) ? d : a), 'touch' as Device);
      const sprint = DEVICES.map((d) => sprints[d]).reduce((a, b) => (SPRINT_RANK[b] > SPRINT_RANK[a] ? b : a), 'off' as StickReading['sprint']);
      const frame: InputFrame = {
        tick,
        stick: sticks[stickFrom],
        sprint,
        look: { drag, rate: longest(DEVICES.map((d) => rates[d])) },
        held: held as ButtonSet,
        pressed: down as ButtonSet,
        released: (reported & ~held) as ButtonSet,
      };
      reported = held;
      down = 0;
      drag = [0, 0];
      return frame;
    },
  };
}

function longest(vs: readonly Vec2[]): Vec2 {
  let best = ZERO;
  for (const v of vs) if (Math.hypot(v[0], v[1]) > Math.hypot(best[0], best[1])) best = v;
  return best;
}

export function buttonOfKey(code: string): Button | null {
  return KEY_BUTTON.get(code) ?? null;
}

export function buttonOfPad(index: number): Button | null {
  return PAD_BUTTON.get(index) ?? null;
}

/** Radial deadzone with the live range rescaled so the edge of the deadzone reads 0 and `full` reads 1. */
function radial(x: number, z: number, full: number): Vec2 {
  const m = Math.min(1, Math.hypot(x, z) / full);
  if (m < STICK.deadzone) return ZERO;
  const gain = (m - STICK.deadzone) / (1 - STICK.deadzone);
  const len = Math.hypot(x, z);
  return [(x / len) * gain + 0, (z / len) * gain + 0];
}

/** Four keys to a stick; diagonals have length 1. */
export function stickOfKeys(up: boolean, down: boolean, left: boolean, right: boolean): Vec2 {
  const x = Number(right) - Number(left);
  const z = Number(up) - Number(down);
  const len = Math.hypot(x, z);
  return len === 0 ? ZERO : [x / len + 0, z / len + 0];
}

/** Pad axes (y grows down, as the Gamepad API reports it) to a stick: radial deadzone, rescaled so the rim still reads 1. */
export function stickOfAxes(x: number, y: number): Vec2 {
  return radial(x, -y, 1);
}
