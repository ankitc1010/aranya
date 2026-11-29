import { DEFAULT_SETTINGS, type ControlSettings } from '../sim/combat/controls';

const KEY = 'aranya.controls';
export const LOOK_RANGE = { look: [60, 300], aimLook: [30, 150] } as const;
const ASSIST: readonly ControlSettings['aimAssist'][] = ['off', 'low', 'moderate', 'strong'];

/** How the renderer may trade sharpness for frame time. Kept beside the controls in storage; the sim never reads it. */
export interface RenderSettings {
  /** Draw fewer pixels while frames run late, and climb back to full sharpness once they have room. */
  readonly dynamicResolution: boolean;
}

export const DEFAULT_RENDER: RenderSettings = { dynamicResolution: true };

/** How the drawn controls look over the scene. Kept beside the controls in storage; the sim never reads it. */
export interface OverlaySettings {
  /** The button faces' alpha at rest, 0..1. */
  readonly opacity: number;
}

export const DEFAULT_OVERLAY: OverlaySettings = { opacity: 0.45 };
export const OPACITY_RANGE = [0.2, 0.8] as const;

/** Everything the settings panel edits. */
export type Settings = ControlSettings & RenderSettings & OverlaySettings;

export function parseOverlaySettings(raw: unknown): OverlaySettings {
  const o = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const [lo, hi] = OPACITY_RANGE;
  return { opacity: typeof o.opacity === 'number' && Number.isFinite(o.opacity) ? Math.min(hi, Math.max(lo, o.opacity)) : DEFAULT_OVERLAY.opacity };
}

export function parseRenderSettings(raw: unknown): RenderSettings {
  const o = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return { dynamicResolution: typeof o.dynamicResolution === 'boolean' ? o.dynamicResolution : DEFAULT_RENDER.dynamicResolution };
}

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

export function loadSettings(): Settings {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return { ...parseSettings(raw), ...parseRenderSettings(raw), ...parseOverlaySettings(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS, ...DEFAULT_RENDER, ...DEFAULT_OVERLAY };
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Private windows and blocked storage refuse writes; the settings then last for this page only.
  }
}

export const ASSIST_LEVELS = ASSIST;
