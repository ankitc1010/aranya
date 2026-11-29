import type { Vec2 } from '../math';

/**
 * `slot` places the control over the full-screen view: a corner of the safe area, the centre's distance in from that
 * corner's side edge (x) and top or bottom edge (y), and a size class. Distances are CSS px on a 390 px tall phone;
 * the layout rule scales them and grows each hit rect to at least 44 px. The left-handed mirror swaps left and right
 * and changes nothing else.
 */
export const COMBAT_BUTTONS = {
  fire: { verb: 'fire', keys: ['KeyL', 'Mouse0'], pad: [7], slot: { corner: 'bottomRight', x: 100, y: 96, size: 'large' } },
  aim: { verb: 'aim', keys: ['KeyO', 'Mouse2'], pad: [6], slot: { corner: 'bottomRight', x: 72, y: 206, size: 'large' } },
  dodge: { verb: 'dodge', keys: ['KeyK', 'Space'], pad: [1], slot: { corner: 'bottomRight', x: 190, y: 52, size: 'medium' } },
  jump: { verb: 'jump', keys: ['KeyI'], pad: [0], slot: { corner: 'topRight', x: 52, y: 74, size: 'small' } },
  special1: { verb: 'special1', keys: ['KeyU'], pad: [4], slot: { corner: 'bottomRight', x: 186, y: 146, size: 'small' } },
  special2: { verb: 'special2', keys: ['KeyJ'], pad: [5], slot: { corner: 'bottomRight', x: 166, y: 222, size: 'small' } },
  focus: { verb: 'focus', keys: ['KeyF'], pad: [3], slot: { corner: 'topRight', x: 150, y: 62, size: 'medium' } },
  crouch: { verb: 'crouch', keys: ['KeyC', 'ControlLeft'], pad: [2, 11], slot: { corner: 'bottomLeft', x: 270, y: 52, size: 'small' } },
  pause: { verb: 'pause', keys: ['Enter', 'Escape'], pad: [9], slot: { corner: 'topLeft', x: 50, y: 30, size: 'pill' } },
} as const satisfies Record<string, { readonly verb: string; readonly keys: readonly string[]; readonly pad: readonly number[]; readonly slot: ControlSlot }>;

export interface ControlSlot {
  /** The safe area's corner the control is measured from. The left-handed mirror swaps left and right. */
  readonly corner: 'bottomRight' | 'topRight' | 'bottomLeft' | 'topLeft';
  /** The centre's distance in from the corner's side edge, and from its top or bottom edge: CSS px on a 390 px tall phone, before the layout's scale. */
  readonly x: number;
  readonly y: number;
  readonly size: 'small' | 'medium' | 'large' | 'pill';
}

export type CombatButton = keyof typeof COMBAT_BUTTONS;
export type CombatVerb = (typeof COMBAT_BUTTONS)[CombatButton]['verb'];

/** Diameters in CSS px on a 390 px tall phone before the layout's scale; the pill is this tall and 84 wide. */
export const SLOT_SIZE = { small: 46, medium: 56, large: 72, pill: 44 } as const satisfies Record<ControlSlot['size'], number>;

/** The look input of one tick: the drag summed over the tick and a pad stick rate. */
export interface LookInput {
  /** CSS px over the viewport's height, x right, y down. */
  readonly drag: Vec2;
  /** Right stick, -1..1, deadzone applied. */
  readonly rate: Vec2;
}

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
  /** Below this share of full the stick reads zero. */
  deadzone: 0.15,
  /** Thumb distance as a share of the stick radius at which it reads full. */
  full: 0.75,
  /** Past this share, pushed forward within `lockCone` of straight up, it sprints; released there, it locks. */
  sprint: 1.15,
  lockCone: 0.5,
} as const;

/**
 * Pure: the thumb's place against the stick's origin to a reading, with the lock carried from the last one.
 * Breaking the lock on Aim or on stopping is the caller's job.
 */
export function readFloatingStick(s: FloatingStick, thumb: Vec2 | null, radius: number): { readonly state: FloatingStick; readonly reading: StickReading } {
  if (thumb === null) {
    if (s.sprint === 'off') return result(null, 'off', [0, 0]);
    return result(null, 'locked', [0, 1]);
  }
  if (s.origin === null) return result(thumb, 'off', [0, 0]);
  const dx = thumb[0] - s.origin[0];
  const dy = thumb[1] - s.origin[1];
  const len = Math.hypot(dx, dy);
  const ahead = Math.abs(Math.atan2(dx, -dy)) <= STICK_RING.lockCone;
  if (len > STICK_RING.sprint * radius && ahead) return result(s.origin, 'held', [dx / len + 0, -dy / len + 0]);
  return result(s.origin, 'off', stickOfThumb(dx, dy, radius));
}

function result(origin: Vec2 | null, sprint: StickReading['sprint'], stick: Vec2) {
  return { state: { origin, sprint }, reading: { stick, sprint } } as const;
}

/** The sim reads all but `leftHanded`, which only the layout reads. */
export interface ControlSettings {
  /** Degrees turned by a drag the height of the screen. */
  readonly look: number;
  readonly aimLook: number;
  readonly invertY: boolean;
  readonly aimAssist: 'off' | 'low' | 'moderate' | 'strong';
  readonly leftHanded: boolean;
}

export const DEFAULT_SETTINGS: ControlSettings = { look: 150, aimLook: 70, invertY: false, aimAssist: 'moderate', leftHanded: false };

/** Thumb offset in CSS px from the stick's origin (screen y grows down) to a stick (z forward): radial deadzone, full at STICK_RING.full of the radius. */
export function stickOfThumb(dx: number, dy: number, radius: number): Vec2 {
  const full = radius * STICK_RING.full;
  const m = Math.min(1, Math.hypot(dx, dy) / full);
  if (m < STICK_RING.deadzone) return [0, 0];
  const gain = (m - STICK_RING.deadzone) / (1 - STICK_RING.deadzone);
  const len = Math.hypot(dx, dy);
  return [(dx / len) * gain + 0, (-dy / len) * gain + 0];
}
