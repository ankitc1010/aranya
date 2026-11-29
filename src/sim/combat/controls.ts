import type { Vec2 } from '../math';

/**
 * The combat controls. This table replaces the slice's BUTTONS (sim/input.ts) in one wave: P1 moves input.ts, the
 * layout rule and the device readers onto it and deletes the old table in the same change, so there is never a
 * second button table to copy from. Until then the slice plays on its own table, unchanged.
 *
 * Every verb, key, pad index and on-screen slot lives in one row. `slot` places the control in its column in the 60/40
 * layout as a share of the column (x from the game view's edge outward, y from the top), with a size class; the
 * layout rule turns it into rects of at least 44 px. The left-handed mirror swaps the columns and flips x, and
 * nothing else changes.
 *
 * Right column, in the right thumb's arc (its pivot is the column's lower outer corner):
 *   fire     large, lowest on the arc: the thumb's rest, the most-pressed control
 *   dodge    medium, inside fire: the thumb rolls onto it without lifting
 *   aim      large, above fire: hold to draw; drag from it to look while drawn
 *   special  two small, between aim and dodge
 *   jump     small, top outer: jump and vault, rarely under pressure
 *   focus    medium, top inner: Divya Drishti. It is a deliberate choice, never a reflex, so it sits at the arc's far
 *            end where a slipping thumb cannot hit it, and next to the game view, where its meter ring is in sight.
 *            It is a toggle, so the thumb leaves it at once.
 * Left column:
 *   stick    floating: it appears where the left thumb lands in the column's middle band, and sprint locks past its ring
 *   crouch   small, bottom inner corner. Crouch is a stance, chosen before a fight, not a timing verb: the slide, its
 *            one timing use, is Dodge held while sprinting. Taking the left thumb off the stick for a beat costs
 *            nothing because the stick floats back to wherever the thumb lands, and the right arc is full.
 *   pause    top
 * Camera drag: the right column's free space and the right half of the game view.
 */
export const COMBAT_BUTTONS = {
  fire: { verb: 'fire', keys: ['KeyL', 'Mouse0'], pad: [7], slot: { col: 'right', x: 0.62, y: 0.8, size: 'large' } },
  aim: { verb: 'aim', keys: ['KeyO', 'Mouse2'], pad: [6], slot: { col: 'right', x: 0.66, y: 0.5, size: 'large' } },
  dodge: { verb: 'dodge', keys: ['KeyK', 'Space'], pad: [1], slot: { col: 'right', x: 0.2, y: 0.88, size: 'medium' } },
  jump: { verb: 'jump', keys: ['KeyI'], pad: [0], slot: { col: 'right', x: 0.78, y: 0.24, size: 'small' } },
  special1: { verb: 'special1', keys: ['KeyU'], pad: [4], slot: { col: 'right', x: 0.18, y: 0.64, size: 'small' } },
  special2: { verb: 'special2', keys: ['KeyJ'], pad: [5], slot: { col: 'right', x: 0.18, y: 0.46, size: 'small' } },
  focus: { verb: 'focus', keys: ['KeyF'], pad: [3], slot: { col: 'right', x: 0.26, y: 0.22, size: 'medium' } },
  crouch: { verb: 'crouch', keys: ['KeyC', 'ControlLeft'], pad: [2, 11], slot: { col: 'left', x: 0.15, y: 0.9, size: 'small' } },
  pause: { verb: 'pause', keys: ['Enter', 'Escape'], pad: [9], slot: { col: 'left', x: 0.5, y: 0.07, size: 'pill' } },
} as const satisfies Record<string, { readonly verb: string; readonly keys: readonly string[]; readonly pad: readonly number[]; readonly slot: ControlSlot }>;

export interface ControlSlot {
  readonly col: 'left' | 'right';
  readonly x: number;
  readonly y: number;
  readonly size: 'small' | 'medium' | 'large' | 'pill';
}

export type CombatButton = keyof typeof COMBAT_BUTTONS;
export type CombatVerb = (typeof COMBAT_BUTTONS)[CombatButton]['verb'];

/** Diameters in CSS px at 844x390 before the layout's scale; never under 44. */
export const SLOT_SIZE = { small: 46, medium: 56, large: 72, pill: 44 } as const satisfies Record<ControlSlot['size'], number>;

/** The look input of one tick: the drag summed over the tick (so a sub-tick swipe is not lost) and a pad stick rate. */
export interface LookInput {
  /** CSS px over the viewport's height, x right, y down. */
  readonly drag: Vec2;
  /** Right stick, -1..1, deadzone applied. */
  readonly rate: Vec2;
}

/** The floating stick's reading: the shell measures the thumb, this says what it means. */
export interface StickReading {
  readonly stick: Vec2;
  /** `locked` keeps sprinting with the thumb off until the stick is touched again, Aim is pressed or he stops. */
  readonly sprint: 'off' | 'held' | 'locked';
}

export interface FloatingStick {
  /** Where the thumb landed, CSS px. Null while no thumb is down. */
  readonly origin: Vec2 | null;
  readonly sprint: StickReading['sprint'];
}

export const STICK_RING = {
  /** Thumb distance as a share of the stick radius at which it reads full. */
  full: 0.75,
  /** Past this share, pushed forward within `lockCone` of straight up, it sprints; released there, it locks. */
  sprint: 1.15,
  lockCone: 0.5,
} as const;

/** Pure: the thumb's place against the stick's origin to a reading, with the lock carried from the last one. */
export function readFloatingStick(s: FloatingStick, thumb: Vec2 | null, radius: number): { readonly state: FloatingStick; readonly reading: StickReading } {
  void s;
  void thumb;
  void radius;
  throw new Error('not implemented: P1');
}

/** The player's settings. The sim reads all but `leftHanded`, which only the layout reads. */
export interface ControlSettings {
  /** Degrees turned by a drag the height of the screen. */
  readonly look: number;
  readonly aimLook: number;
  readonly invertY: boolean;
  readonly aimAssist: 'off' | 'low' | 'moderate' | 'strong';
  readonly leftHanded: boolean;
}

/** Moderate assist and slightly large buttons by default, as note 3 asks; experts tighten both. */
export const DEFAULT_SETTINGS: ControlSettings = { look: 150, aimLook: 70, invertY: false, aimAssist: 'moderate', leftHanded: false };
