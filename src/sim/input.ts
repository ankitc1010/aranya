import type { Vec2 } from './math';

/**
 * The button table. Every keyboard and gamepad binding and every verb lives here; the on-screen controls take their
 * rects from the layout rule, whose type demands one per key of this table. `Button` and `Verb` derive from it, so a
 * new button is one row and the compiler finds every place that must learn it.
 *
 * Pad indices are the W3C standard mapping by position, not by printed letter: A is the right face button (1), B the
 * bottom (0), X the top (3), Y the left (2), as on a Nintendo pad and on the screen's diamond. Keys put the diamond
 * on I J K L under the right hand and the stick on WASD or the arrows under the left.
 *
 * X and Y have no verb in the slice. They draw, press and buzz, and do nothing else.
 */
export const BUTTONS = {
  a: { verb: 'attack', keys: ['KeyL'], pad: [1] },
  b: { verb: 'dash', keys: ['KeyK', 'Space'], pad: [0] },
  x: { verb: null, keys: ['KeyI'], pad: [3] },
  y: { verb: null, keys: ['KeyJ'], pad: [2] },
  l: { verb: 'orbitLeft', keys: ['KeyQ', 'KeyU'], pad: [4, 6] },
  r: { verb: 'orbitRight', keys: ['KeyE', 'KeyO'], pad: [5, 7] },
  start: { verb: 'pause', keys: ['Enter', 'Escape'], pad: [9] },
  select: { verb: 'recentre', keys: ['Tab'], pad: [8] },
} as const satisfies Record<string, { readonly verb: string | null; readonly keys: readonly string[]; readonly pad: readonly number[] }>;

export type Button = keyof typeof BUTTONS;
/** Gameplay reads verbs, never buttons, so rebinding is an edit to the table above. */
export type Verb = NonNullable<(typeof BUTTONS)[Button]['verb']>;

/** The stick's bindings. The on-screen D-pad is analog: its value is the thumb's offset from the pad's centre. */
export const STICK = {
  keys: { up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'] },
  pad: { x: 0, y: 1, look: 2, dpad: { up: 12, down: 13, left: 14, right: 15 } },
  deadzone: 0.15,
  /** A thumb this far out, as a fraction of the pad's radius, is full stick, so a thumb need not reach the rim to run. */
  thumbFull: 0.75,
} as const;

/** Buttons as a bitmask; bit i is the i-th key of BUTTONS. */
export type ButtonSet = number & { readonly __buttonSet: unique symbol };

export function has(set: ButtonSet, b: Button): boolean {
  throw new Error('not implemented');
}

/** Whether any button bound to `verb` is in `set`. */
export function hasVerb(set: ButtonSet, verb: Verb): boolean {
  throw new Error('not implemented');
}

/** What the simulation reads each tick, and all it knows of devices. */
export interface InputFrame {
  readonly tick: number;
  /** Move intent in the camera's ground frame: x right, z away from the camera. Length 0..1, deadzone applied. */
  readonly stick: Vec2;
  /** Analog camera orbit from a right stick, -1..1. L and R held orbit at full rate through `held`. */
  readonly look: number;
  readonly held: ButtonSet;
  /** Went down since the previous frame. A tap that went down and up inside one tick is still here. */
  readonly pressed: ButtonSet;
  readonly released: ButtonSet;
}

export type Device = 'touch' | 'keys' | 'pad';

/**
 * Collects device facts between ticks and hands out one InputFrame per tick. Each device keeps its own holds, so a
 * key let go does not release the same button a thumb still holds. DOM-free: the shell's readers call it from
 * events, and the input tests call it directly.
 */
export interface Latch {
  press(device: Device, b: Button): void;
  release(device: Device, b: Button): void;
  stick(device: Device, v: Vec2): void;
  look(device: Device, v: number): void;
  /** Merges devices (held is the union, the stick is the longest one) and clears the edges. */
  frame(tick: number): InputFrame;
}

export function createLatch(): Latch {
  throw new Error('not implemented');
}

export function buttonOfKey(code: string): Button | null {
  throw new Error('not implemented');
}

export function buttonOfPad(index: number): Button | null {
  throw new Error('not implemented');
}

/** Thumb offset in CSS px from the D-pad's centre (screen y grows down) to a stick (z forward): radial deadzone, full at `thumbFull`. */
export function stickOfThumb(dx: number, dy: number, radius: number): Vec2 {
  throw new Error('not implemented');
}

/** Four keys to a stick; diagonals have length 1. */
export function stickOfKeys(up: boolean, down: boolean, left: boolean, right: boolean): Vec2 {
  throw new Error('not implemented');
}

/** Pad axes to a stick: radial deadzone, rescaled so the rim still reads 1. */
export function stickOfAxes(x: number, y: number): Vec2 {
  throw new Error('not implemented');
}
