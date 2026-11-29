/**
 * The second half's prop kinds, as data. src/sim/stage.ts joins STORY_KINDS to PropKind and STORY_BODIES to its
 * colliders; src/render/props.ts builds each recipe's geometry from these primitives, so no three.js lives here.
 * Colours are sRGB hex. `glow` multiplies a part's colour past 1, which is how a toon flame reads as lit from within.
 */

export type StoryPropKind =
  | 'burning' | 'charred' | 'flame' | 'blaze' | 'ember' | 'thorns' | 'leafhut' | 'feather' | 'pyre' | 'water' | 'raindrop' | 'fordstone' | 'flowers' | 'seat' | 'rekha' | 'jewel' | 'ash';

export const STORY_BODIES = {
  burning: { radius: 0.32, height: 6.5 },
  charred: { radius: 0.3, height: 5 },
  leafhut: { radius: 2.1, height: 3.2 },
  pyre: { radius: 1.1, height: 1.1 },
  fordstone: { radius: 0.75, height: 1.05 },
  // Knee-low, so the brothers' blows find it (melee arcs read solid props) and a body steps over what is cut.
  thorns: { radius: 0.8, height: 0.25 },
  flame: null, blaze: null, ember: null, feather: null, water: null, raindrop: null, flowers: null, seat: null, rekha: null, jewel: null, ash: null,
} as const satisfies Record<StoryPropKind, { readonly radius: number; readonly height: number } | null>;

type V3 = readonly [number, number, number];

/** How far below its base a blaze's art sits, and an ember's: lift them by this to show them on the ground. */
export const BLAZE_DEPTH = 3;
export const EMBER_DEPTH = 1;
export const RAIN_DEPTH = 1;
/** A water tile's surface above the riverbed it is placed on. */
export const WATER_ABOVE_BED = 0.55;

interface Common {
  /** Where the part's base sits in the prop's frame. */
  readonly at: V3;
  /** Euler XYZ about the part's base, radians. */
  readonly rot?: V3;
  /** Colour from its low end to its high end along `axis` (y unless given). */
  readonly col: readonly [number, number];
  readonly axis?: 'x' | 'y' | 'z';
  readonly glow?: number;
}

export type Part =
  | (Common & { readonly shape: 'cyl'; readonly r: readonly [top: number, bottom: number]; readonly h: number; readonly seg?: number })
  | (Common & { readonly shape: 'blob'; readonly r: number; readonly squash?: V3; readonly jag?: number; readonly seed: number; readonly detail?: 0 | 1 })
  | (Common & { readonly shape: 'box'; readonly size: V3 });

export interface Recipe {
  readonly parts: readonly Part[];
  readonly ink: boolean;
  readonly far: number;
  readonly tints: readonly V3[];
  /** Whether it casts into the sun's shadow map. */
  readonly casts: boolean;
}

const CHAR = [0x221812, 0x4a3324] as const;
const FIRE_CORE = [0xfff2a0, 0xffb21e] as const;
const FIRE = [0xffa21a, 0xe8360e] as const;
const FIRE_TIP = [0xff6a10, 0xb81a08] as const;

/** A tongue of toon fire: a bright core inside a taller orange flame with a red tip. */
function tongue(x: number, y: number, z: number, s: number, seed: number): Part[] {
  return [
    { shape: 'blob', r: 0.42 * s, squash: [0.85, 1.7, 0.85], jag: 0.22, seed, detail: 0, at: [x, y + 0.55 * s, z], col: FIRE, glow: 2.1 },
    { shape: 'cyl', r: [0, 0.3 * s], h: 1.3 * s, seg: 6, at: [x, y + 0.75 * s, z], rot: [0.12, 0, -0.1], col: FIRE_TIP, glow: 1.9 },
    { shape: 'blob', r: 0.24 * s, squash: [0.9, 1.5, 0.9], jag: 0.1, seed: seed + 1, detail: 0, at: [x, y + 0.42 * s, z], col: FIRE_CORE, glow: 2.6 },
  ];
}

const branch = (y: number, yaw: number, lean: number, len: number): Part => ({
  shape: 'cyl', r: [0.03, 0.09], h: len, seg: 5, at: [0, y, 0], rot: [lean * Math.cos(yaw), 0, lean * Math.sin(yaw)], col: CHAR,
});

export const STORY_ART: Record<StoryPropKind, Recipe> = {
  burning: {
    parts: [
      { shape: 'cyl', r: [0.12, 0.3], h: 6.2, seg: 7, at: [0, 0, 0], col: CHAR },
      branch(3.4, 0.3, 0.8, 1.7), branch(4.3, 2.4, 0.9, 1.5), branch(5.1, 4.2, 0.7, 1.3),
      ...tongue(0, 5.0, 0, 1.3, 61), ...tongue(0.55, 4.1, 0.25, 0.9, 63), ...tongue(-0.5, 3.4, -0.2, 0.8, 65), ...tongue(0.1, 6.1, -0.05, 0.75, 67),
    ],
    ink: true, far: 120, tints: [[1, 1, 1], [1.08, 1, 0.92]], casts: true,
  },
  charred: {
    parts: [
      { shape: 'cyl', r: [0.1, 0.27], h: 5.2, seg: 7, at: [0, 0, 0], col: CHAR },
      branch(2.8, 0.6, 0.85, 1.6), branch(3.6, 2.9, 0.95, 1.4), branch(4.4, 4.8, 0.7, 1.2), branch(4.9, 1.6, 0.5, 0.9),
      // A few scorched leaves left at the branch ends: small and ragged, so it reads as a burnt tree, not a slab.
      { shape: 'blob', r: 0.42, squash: [1, 0.8, 1], jag: 0.45, seed: 71, detail: 0, at: [1.1, 4.0, 0.5], col: [0x3a2a1c, 0x6a4a2a] },
      { shape: 'blob', r: 0.32, squash: [1, 0.8, 1], jag: 0.45, seed: 72, detail: 0, at: [-0.9, 4.3, -0.6], col: [0x3a2a1c, 0x5a3e24] },
    ],
    ink: true, far: 120, tints: [[1, 1, 1], [0.85, 0.82, 0.8], [1.15, 1.05, 0.95]], casts: true,
  },
  flame: {
    parts: [...tongue(0, 0, 0, 1, 81), ...tongue(0.45, 0, 0.2, 0.7, 83), ...tongue(-0.4, 0, -0.15, 0.75, 85), ...tongue(0.05, 0, -0.45, 0.6, 87)],
    ink: false, far: 120, tints: [[1, 1, 1], [1.1, 0.95, 0.85]], casts: false,
  },
  // A fire sunk below its base, BLAZE_DEPTH down: unposed it is hidden, and a mechanic's lift brings it up or drops it from the sky.
  blaze: {
    parts: [...tongue(0, -BLAZE_DEPTH, 0, 1.1, 89), ...tongue(0.5, -BLAZE_DEPTH, 0.2, 0.75, 91), ...tongue(-0.45, -BLAZE_DEPTH, -0.2, 0.8, 93)],
    ink: false, far: 120, tints: [[1, 1, 1], [1.1, 0.95, 0.85]], casts: false,
  },
  // Sunk EMBER_DEPTH like a blaze, so only the embers a mechanic lifts are seen.
  ember: {
    parts: [{ shape: 'blob', r: 0.06, detail: 0, at: [0, -EMBER_DEPTH, 0], seed: 95, col: [0xffc040, 0xff6a10], glow: 3 }],
    ink: false, far: 45, tints: [[1, 1, 1], [1.2, 0.9, 0.6]], casts: false,
  },
  thorns: {
    parts: [
      { shape: 'blob', r: 0.75, squash: [1.3, 0.85, 1.1], jag: 0.38, seed: 101, detail: 0, at: [0, 0.55, 0], col: [0x2a2a14, 0x5a5022] },
      { shape: 'blob', r: 0.55, squash: [1.1, 0.9, 1], jag: 0.4, seed: 102, detail: 0, at: [0.8, 0.45, 0.25], col: [0x2a2a14, 0x5a5022] },
      { shape: 'blob', r: 0.5, squash: [1, 1, 1.2], jag: 0.4, seed: 103, detail: 0, at: [-0.75, 0.4, -0.2], col: [0x2a2a14, 0x4a4420] },
      ...[0, 1, 2, 3, 4, 5, 6, 7].map((i): Part => ({
        shape: 'cyl', r: [0, 0.035], h: 0.6, seg: 4, at: [Math.sin(i * 0.8) * 0.7, 0.5 + (i % 3) * 0.25, Math.cos(i * 0.8) * 0.6],
        rot: [Math.cos(i * 0.8) * 1.1, 0, -Math.sin(i * 0.8) * 1.1], col: [0x5a3a22, 0xc8b07a],
      })),
      { shape: 'blob', r: 0.06, seed: 104, at: [0.3, 1.15, 0.5], col: [0xa01818, 0xd83020], glow: 1.3 },
      { shape: 'blob', r: 0.05, seed: 105, at: [-0.5, 0.9, 0.45], col: [0xa01818, 0xd83020], glow: 1.3 },
    ],
    ink: true, far: 90, tints: [[1, 1, 1], [1.1, 1, 0.85], [0.9, 0.95, 0.9]], casts: true,
  },
  leafhut: {
    parts: [
      { shape: 'box', size: [4.8, 0.3, 3.8], at: [0, 0, 0], col: [0x7a5a3a, 0x9a7a50] },
      { shape: 'box', size: [4.3, 2.1, 0.16], at: [0, 0.3, -1.65], col: [0xa08048, 0xd0b878] },
      { shape: 'box', size: [0.16, 2.1, 3.3], at: [-2.1, 0.3, 0], col: [0xa08048, 0xd0b878] },
      { shape: 'box', size: [0.16, 2.1, 3.3], at: [2.1, 0.3, 0], col: [0xa08048, 0xd0b878] },
      { shape: 'box', size: [1.55, 2.1, 0.16], at: [-1.35, 0.3, 1.65], col: [0xa08048, 0xd0b878] },
      { shape: 'box', size: [1.55, 2.1, 0.16], at: [1.35, 0.3, 1.65], col: [0xa08048, 0xd0b878] },
      { shape: 'box', size: [1.2, 1.9, 0.05], at: [0, 0.3, 1.58], col: [0x1c120a, 0x2a1a10] },
      ...[-2.15, 2.15].flatMap((x) => [-1.7, 1.7].map((z): Part => ({ shape: 'cyl', r: [0.09, 0.11], h: 2.5, seg: 6, at: [x, 0.25, z], col: [0x6a4a26, 0x9a7a40] }))),
      { shape: 'cyl', r: [0, 3.55], h: 1.9, seg: 4, at: [0, 2.3, 0], rot: [0, Math.PI / 4, 0], col: [0x8a6a2e, 0xc8a650] },
      { shape: 'blob', r: 0.35, squash: [1.2, 0.5, 1.2], jag: 0.3, seed: 111, at: [0, 4.05, 0], col: [0x8a6a2e, 0xb89440] },
      ...[0, 1, 2, 3, 4, 5].map((i): Part => ({ shape: 'blob', r: 0.17, squash: [1, 0.7, 1], jag: 0.2, seed: 120 + i, at: [Math.sin(i * 1.05) * 0.55, 0, 3.1 + Math.cos(i * 1.05) * 0.55], col: [0x5a5650, 0x8a8478] })),
      { shape: 'blob', r: 0.3, squash: [1, 0.25, 1], jag: 0.3, seed: 127, at: [0, 0, 3.1], col: [0x161412, 0x3a3430] },
    ],
    ink: true, far: 150, tints: [[1, 1, 1]], casts: true,
  },
  feather: {
    parts: [
      // Lying in the ash, its tip lifted a little.
      { shape: 'blob', r: 0.42, squash: [0.17, 1, 0.04], jag: 0.05, seed: 131, at: [0, 0.07, 0.3], rot: [1.42, 0, 0], col: [0x2a1e16, 0x8a6a48] },
      { shape: 'cyl', r: [0.006, 0.014], h: 0.85, seg: 4, at: [0, 0.05, -0.1], rot: [1.42, 0, 0], col: [0xd8ccb0, 0xf0e8d0] },
    ],
    ink: true, far: 70, tints: [[1, 1, 1], [0.8, 0.75, 0.7], [1.2, 1.1, 1]], casts: false,
  },
  pyre: {
    parts: [
      ...[0, 1, 2, 3].flatMap((layer) => [-0.5, 0, 0.5].map((o): Part => ({
        shape: 'cyl', r: [0.11, 0.12], h: 2.4, seg: 6, axis: 'y',
        at: layer % 2 === 0 ? [-1.2, 0.12 + layer * 0.22, o] : [o, 0.12 + layer * 0.22, -1.2],
        rot: layer % 2 === 0 ? [0, 0, -Math.PI / 2] : [Math.PI / 2, 0, 0], col: [0x5a3a22, 0x9a6a3a],
      }))),
      { shape: 'box', size: [1.7, 0.1, 0.95], at: [0, 0.98, 0], col: [0xe8d8b0, 0xf4ead0] },
      { shape: 'box', size: [0.9, 0.06, 0.96], at: [0.3, 1.06, 0], col: [0xd88a20, 0xe8a030] },
    ],
    ink: true, far: 120, tints: [[1, 1, 1]], casts: true,
  },
  water: {
    parts: [{ shape: 'box', size: [12, 0.04, 13], at: [0, WATER_ABOVE_BED, 0], axis: 'x', col: [0x2f6f94, 0x5aa0b8] }],
    ink: false, far: 160, tints: [[1, 1, 1], [1.05, 1.05, 1.08]], casts: false,
  },
  // Sunk RAIN_DEPTH: only the drops a rain mechanic lifts are seen.
  raindrop: {
    parts: [{ shape: 'cyl', r: [0.012, 0.012], h: 0.75, seg: 3, at: [0, -RAIN_DEPTH, 0], col: [0x9ab0c8, 0xdce8f4], glow: 1.4 }],
    ink: false, far: 40, tints: [[1, 1, 1]], casts: false,
  },
  fordstone: {
    parts: [{ shape: 'blob', r: 0.85, squash: [1, 0.62, 0.9], jag: 0.12, seed: 141, at: [0, 0.5, 0], col: [0x4a4842, 0x96907e] }],
    ink: true, far: 120, tints: [[1, 1, 1], [0.92, 0.95, 1], [1.08, 1.02, 0.94]], casts: true,
  },
  flowers: {
    parts: [0xe83a3a, 0xf2c230, 0xf4f0e0, 0xe86aa0, 0xf08a20, 0xe83a3a, 0xf2c230, 0xf4f0e0].map((c, i): Part => ({
      shape: 'blob', r: 0.07, squash: [1, 0.5, 1], seed: 150 + i, detail: 0, at: [Math.sin(i * 2.3) * 0.5 * (0.4 + (i % 3) * 0.3), 0.02, Math.cos(i * 2.3) * 0.5 * (0.4 + (i % 3) * 0.3)], col: [c, c],
    })),
    ink: false, far: 40, tints: [[1, 1, 1]], casts: false,
  },
  seat: {
    parts: [
      { shape: 'box', size: [0.9, 0.08, 0.55], at: [0, 0.28, 0], rot: [0, 0, 1.35], col: [0x7a5230, 0xa87a48] },
      ...[-0.3, 0.3].map((z): Part => ({ shape: 'cyl', r: [0.04, 0.04], h: 0.4, seg: 5, at: [0.12, 0.06, z], rot: [0, 0, -0.3], col: [0x6a4626, 0x8a6236] })),
      { shape: 'blob', r: 0.3, squash: [1.4, 0.2, 1], jag: 0.2, seed: 161, at: [0.8, 0, 0.1], col: [0xc84a2a, 0xe0703a] },
    ],
    ink: true, far: 60, tints: [[1, 1, 1]], casts: false,
  },
  // Burnt ground: a ragged dark scorch lying flat where the fire has passed.
  ash: {
    parts: [
      { shape: 'blob', r: 1, squash: [1.5, 0.012, 1.1], jag: 0.35, seed: 181, at: [0, 0.03, 0], col: [0x1c1612, 0x2e241c] },
      { shape: 'blob', r: 0.5, squash: [1.3, 0.012, 1], jag: 0.4, seed: 182, at: [0.9, 0.04, 0.4], col: [0x3a2a1e, 0x4a3424] },
    ],
    ink: false, far: 70, tints: [[1, 1, 1], [0.8, 0.8, 0.8], [1.25, 1.15, 1.05]], casts: false,
  },
  jewel: {
    parts: [
      { shape: 'cyl', r: [0.16, 0.16], h: 0.035, seg: 10, at: [0, 0.04, 0], rot: [0.25, 0, 0.1], col: [0xc89020, 0xffd860], glow: 1.8 },
      { shape: 'blob', r: 0.05, seed: 171, at: [0.16, 0.08, 0], col: [0xc02040, 0xff5070], glow: 1.6 },
      { shape: 'blob', r: 0.035, seed: 172, at: [-0.14, 0.07, 0.06], col: [0xf0f0ff, 0xffffff], glow: 2 },
    ],
    ink: false, far: 60, tints: [[1, 1, 1]], casts: false,
  },
  rekha: {
    // The line around the hut: 22 of its 24 arcs, the two missing where it was crossed, toward the path.
    parts: Array.from({ length: 22 }, (_, i): Part => {
      const a = ((i + 1) / 24) * Math.PI * 2;
      return { shape: 'box', size: [1.2, 0.04, 0.09], at: [Math.sin(a) * 4.6, 0.02, Math.cos(a) * 4.6], rot: [0, a, 0], col: [0xffc850, 0xffe090], glow: 1.6 };
    }),
    ink: false, far: 60, tints: [[1, 1, 1]], casts: false,
  },
};
