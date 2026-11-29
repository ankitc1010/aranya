import { DEFAULT_SETTINGS, type ControlSettings } from '../sim/combat/controls';

const KEY = 'aranya.controls';
export const LOOK_RANGE = { look: [60, 300], aimLook: [30, 150] } as const;
const ASSIST: readonly ControlSettings['aimAssist'][] = ['off', 'low', 'moderate', 'strong'];

/** Parses whatever storage held: anything missing or out of range falls back to the default for that field. */
export function parseSettings(raw: unknown): ControlSettings {
  const o = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const num = (v: unknown, [lo, hi]: readonly [number, number], dflt: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt);
  return {
    look: num(o.look, LOOK_RANGE.look, DEFAULT_SETTINGS.look),
    aimLook: num(o.aimLook, LOOK_RANGE.aimLook, DEFAULT_SETTINGS.aimLook),
    invertY: typeof o.invertY === 'boolean' ? o.invertY : DEFAULT_SETTINGS.invertY,
    aimAssist: ASSIST.find((a) => a === o.aimAssist) ?? DEFAULT_SETTINGS.aimAssist,
    leftHanded: typeof o.leftHanded === 'boolean' ? o.leftHanded : DEFAULT_SETTINGS.leftHanded,
  };
}

export function loadSettings(): ControlSettings {
  try {
    return parseSettings(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(s: ControlSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Private windows and blocked storage refuse writes; the settings then last for this page only.
  }
}

export const ASSIST_LEVELS = ASSIST;
