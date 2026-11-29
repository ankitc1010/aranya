import type { PanchavatiKind } from '../../sim/stage';

/**
 * Panchavati's prop art as recipes over a geometry kit. The kit is three.js, and lives in render/props.ts; the recipes
 * only say what to build, so this folder stays clear of the engine. Every part is vertex-coloured for the toon shader.
 * Units are metres, y up, the prop's foot at the origin and its front toward +z.
 */
export type RGB = readonly [number, number, number];
export type Paint = (x: number, y: number, z: number) => RGB;

export interface ArtKit<G> {
  /** A lumpy sphere: `jag` is how far, as a fraction of the radius, each vertex strays. */
  blob(r: number, detail: number, squash: RGB, jag: number, seed: number, at: RGB, colour: Paint): G;
  /** Foot at `at`, rising `h`. */
  cylinder(rTop: number, rBottom: number, h: number, seg: number, at: RGB, colour: Paint): G;
  box(size: RGB, at: RGB, colour: Paint): G;
  /** Turns about x, then y, then z (radians) about the origin, then moves by `to`. */
  place(g: G, turn: RGB, to: RGB): G;
  merge(parts: readonly G[]): G;
  /** An sRGB hex as the vertex colour wants it. */
  linear(hex: number): RGB;
}

export interface KindArt<G> {
  readonly geometry: G;
  readonly ink: boolean;
  readonly far: number;
  readonly tints: readonly RGB[];
}

const mix = (a: RGB, b: RGB, t: number): RGB => {
  const u = Math.max(0, Math.min(1, t));
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
};

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The leaf hut: a round parnashala of woven bamboo on a mud plinth, under two skirts of thatch, its door toward +z. */
function hut<G>(k: ArtKit<G>): G {
  const mud = k.linear(0x9a6a44), mudLight = k.linear(0xc29468);
  const weave = k.linear(0xb88a52), weaveDark = k.linear(0x7a5530);
  const straw = k.linear(0xc9a24e), strawDark = k.linear(0x8a6a2a), strawTip = k.linear(0xe6c878);
  const wood = k.linear(0x6b4a2e), dark = k.linear(0x2a1a10), stone = k.linear(0x8a8478), cloth = k.linear(0xd8642a);
  // Woven walls: the angle round the hut picks a light or dark strand, and the height a band, so it reads as wattle.
  const wattle: Paint = (x, y, z) => {
    const a = Math.atan2(x, z);
    const strand = Math.floor((a / Math.PI) * 28 + Math.floor(y * 4) * 0.5) % 2 === 0;
    return mix(strand ? weave : weaveDark, mudLight, y < 0.5 ? 0.6 - y : 0);
  };
  const thatch = (y0: number, y1: number): Paint => (x, y, z) => {
    const ridge = Math.floor((Math.atan2(x, z) / Math.PI) * 18) % 2 === 0 ? 0.18 : 0;
    return mix(mix(strawDark, straw, (y - y0) / (y1 - y0) + ridge), strawTip, (y - y1 + 0.3) * 2);
  };
  const parts: G[] = [
    k.cylinder(2.75, 2.9, 0.28, 24, [0, 0, 0], (_x, y) => mix(mud, mudLight, y / 0.28)),
    k.cylinder(2.25, 2.3, 1.75, 28, [0, 0.28, 0], wattle),
    // The doorway: a dark opening framed by two posts and a lintel, a cloth hung half across it.
    k.box([1.0, 1.45, 0.3], [0, 1.0, 2.2], () => dark),
    k.cylinder(0.07, 0.08, 1.75, 6, [-0.6, 0.28, 2.32], () => wood),
    k.cylinder(0.07, 0.08, 1.75, 6, [0.6, 0.28, 2.32], () => wood),
    k.box([1.4, 0.12, 0.14], [0, 1.95, 2.34], () => wood),
    k.box([0.42, 1.0, 0.04], [-0.32, 1.42, 2.4], (_x, y) => mix(cloth, k.linear(0xf0a040), (y - 0.9) * 0.8)),
    // Two skirts of thatch, the upper overlapping the lower, and a bound top-knot.
    k.cylinder(1.6, 3.35, 1.1, 28, [0, 1.85, 0], thatch(1.85, 2.95)),
    k.cylinder(0.35, 2.15, 1.5, 24, [0, 2.75, 0], thatch(2.75, 4.25)),
    k.cylinder(0.08, 0.38, 0.5, 10, [0, 4.15, 0], () => strawDark),
    k.blob(0.18, 1, [1, 1.3, 1], 0.1, 3, [0, 4.7, 0], () => straw),
    // The veranda: four posts holding the eave out over the door.
    ...[-1.5, 1.5].map((x) => k.cylinder(0.06, 0.07, 1.85, 6, [x, 0.0, 3.05], () => wood)),
    k.place(k.cylinder(0.05, 0.05, 3.3, 6, [0, 0, 0], () => wood), [0, 0, Math.PI / 2], [1.65, 1.86, 3.05]),
  ];
  // The hearth by the door: a ring of stones and a clay pot.
  const r = rng(7);
  for (let i = 0; i < 7; i += 1) {
    const a = (i / 7) * Math.PI * 2;
    parts.push(k.blob(0.13 + r() * 0.05, 0, [1, 0.7, 1], 0.2, 40 + i, [2.2 + Math.sin(a) * 0.42, 0.06, 3.9 + Math.cos(a) * 0.42], () => stone));
  }
  parts.push(k.blob(0.26, 1, [1, 0.85, 1], 0.04, 50, [2.2, 0.22, 3.9], (_x, y) => mix(k.linear(0x8a3a1e), k.linear(0xb85a30), y * 2)));
  // Bundles of drying grass leant on the wall, and a water pot by the door.
  for (let i = 0; i < 4; i += 1) {
    const a = -2.2 + i * 0.32;
    parts.push(k.place(k.cylinder(0.04, 0.14, 1.5, 6, [0, 0, 0], thatch(0, 1.5)), [0.25, 0, 0], [Math.sin(a) * 2.45, 0.25, Math.cos(a) * 2.45]));
  }
  parts.push(k.blob(0.3, 1, [1, 0.95, 1], 0.03, 51, [-1.15, 0.3, 2.6], (_x, y) => mix(k.linear(0x9a4a28), k.linear(0xc8743c), y * 1.6)));
  return k.merge(parts);
}

/** Sita's ashoka: a slim dark trunk, a tall close crown, and the flower clusters she means to gather, red going to saffron. */
function ashoka<G>(k: ArtKit<G>): G {
  const bark = k.linear(0x4a3424), barkLight = k.linear(0x6e5034);
  const leaf = k.linear(0x2f6a26), leafTop = k.linear(0x5e9a34);
  const red = k.linear(0xd8322a), saffron = k.linear(0xf2a024);
  const crown: Paint = (_x, y) => mix(leaf, leafTop, (y - 2) / 3.5);
  const parts: G[] = [
    k.cylinder(0.12, 0.2, 3.0, 7, [0, 0, 0], (_x, y) => mix(bark, barkLight, y / 3)),
    k.blob(1.15, 1, [1, 1.35, 1], 0.12, 61, [0, 3.6, 0], crown),
    k.blob(0.85, 1, [1, 1.2, 1], 0.12, 62, [0.55, 2.8, 0.3], crown),
    k.blob(0.8, 1, [1, 1.2, 1], 0.12, 63, [-0.5, 3.0, -0.35], crown),
    k.blob(0.7, 1, [1, 1.3, 1], 0.12, 64, [0.05, 4.9, 0.05], crown),
  ];
  const r = rng(65);
  for (let i = 0; i < 26; i += 1) {
    const a = r() * Math.PI * 2, h = 2.3 + r() * 2.9;
    const out = 0.75 + (1 - Math.abs(h - 3.4) / 2.4) * 0.5;
    const c = mix(red, saffron, r());
    parts.push(k.blob(0.16 + r() * 0.08, 0, [1, 0.8, 1], 0.25, 70 + i, [Math.sin(a) * out, h, Math.cos(a) * out], () => c));
  }
  return k.merge(parts);
}

/** A clump of bamboo: green culms ringed at every node, leaning out from the root, with leaf sprays at their tops. */
function bamboo<G>(k: ArtKit<G>): G {
  const culm = k.linear(0x7a9a3a), culmLight = k.linear(0xb4c45a), node = k.linear(0x4e6a24);
  const leaf = k.linear(0x5a8a2c), leafTop = k.linear(0x9cc44a);
  const r = rng(81);
  const parts: G[] = [];
  for (let i = 0; i < 9; i += 1) {
    const a = (i / 9) * Math.PI * 2 + r() * 0.5;
    const h = 5.5 + r() * 2.5;
    const lean = 0.08 + r() * 0.12;
    const ringed: Paint = (_x, y) => (y % 0.55 < 0.06 ? node : mix(culm, culmLight, y / h));
    const stalk = k.cylinder(0.055, 0.075, h, 6, [0, 0, 0], ringed);
    const at: RGB = [Math.sin(a) * 0.3, 0, Math.cos(a) * 0.3];
    parts.push(k.place(stalk, [Math.cos(a) * lean, 0, -Math.sin(a) * lean], at));
    // Leaf sprays down the upper third of the culm: long narrow drooping clusters fanned round it.
    for (let j = 0; j < 4; j += 1) {
      const u = 0.62 + j * 0.12, spin = a + j * 2.1 + r();
      const on: RGB = [at[0] + Math.sin(a) * h * lean * u, h * u, at[2] + Math.cos(a) * h * lean * u];
      const spray = k.blob(0.5, 0, [1.5, 0.22, 0.45], 0.25, 90 + i * 4 + j, [0.6, 0, 0], (x) => mix(leaf, leafTop, 0.3 + x * 0.4));
      parts.push(k.place(spray, [0, spin, -0.35], on));
    }
  }
  return k.merge(parts);
}

/** A stretch of brook, about 3.2 m along x and 2 m across: still water in its bed, pale at the banks, with stones. */
function brook<G>(k: ArtKit<G>): G {
  const deep = k.linear(0x2a6a7a), shallow = k.linear(0x5aa8a8), foam = k.linear(0xbfe4dc), stone = k.linear(0x8d877c), stoneTop = k.linear(0xb4ac98);
  const water: Paint = (x, _y, z) => {
    const d = Math.hypot(x / 1.7, z / 1.05);
    return d > 0.9 ? foam : mix(deep, shallow, d * 1.1);
  };
  const parts: G[] = [k.blob(1, 1, [1.7, 0.03, 1.05], 0, 120, [0, 0.3, 0], water)];
  const r = rng(121);
  for (let i = 0; i < 6; i += 1) {
    const side = i % 2 === 0 ? 1 : -1;
    parts.push(k.blob(0.16 + r() * 0.14, 0, [1.2, 0.6, 1], 0.25, 130 + i, [(r() - 0.5) * 2.8, 0.36, side * (0.95 + r() * 0.25)], (_x, y) => mix(stone, stoneTop, y * 3)));
  }
  return k.merge(parts);
}

/** Reeds at the water: tall blades with brown seed heads. */
function reed<G>(k: ArtKit<G>): G {
  const blade = k.linear(0x4a7a2a), tip = k.linear(0xa8b84a), head = k.linear(0x6a4422);
  const r = rng(141);
  const parts: G[] = [];
  for (let i = 0; i < 9; i += 1) {
    const a = r() * Math.PI * 2, h = 1.0 + r() * 0.8, lean = 0.1 + r() * 0.2;
    const at: RGB = [Math.sin(a) * 0.2, 0, Math.cos(a) * 0.2];
    parts.push(k.place(k.cylinder(0.008, 0.025, h, 4, [0, 0, 0], (_x, y) => mix(blade, tip, y / h)), [Math.cos(a) * lean, 0, -Math.sin(a) * lean], at));
    if (i % 3 === 0) parts.push(k.place(k.cylinder(0.035, 0.035, 0.22, 5, [0, h - 0.05, 0], () => head), [Math.cos(a) * lean, 0, -Math.sin(a) * lean], at));
  }
  return k.merge(parts);
}

/** A reach of the Godavari, about 19 m long and 12 m wide, with lotus pads near its bank. */
function river<G>(k: ArtKit<G>): G {
  const deep = k.linear(0x1e5a72), mid = k.linear(0x3a8aa0), bank = k.linear(0x9ac8c0), pad = k.linear(0x3e7a2a), lotus = k.linear(0xf08aa8);
  const water: Paint = (x, _y, z) => {
    const d = Math.hypot(x / 9.5, z / 6);
    return d > 0.93 ? bank : mix(deep, mid, Math.sin(x * 0.7 + z * 0.4) * 0.15 + 0.4 + d * 0.3);
  };
  const parts: G[] = [k.blob(1, 1, [9.5, 0.03, 6], 0, 150, [0, 0.5, 0], water)];
  const r = rng(151);
  for (let i = 0; i < 7; i += 1) {
    const x = (r() - 0.5) * 12, z = 3.6 + r() * 1.6;
    parts.push(k.blob(0.42, 1, [1, 0.04, 1], 0.1, 160 + i, [x, 0.53, z], () => pad));
    if (i % 2 === 0) parts.push(k.blob(0.14, 0, [1, 0.8, 1], 0.2, 170 + i, [x + 0.1, 0.62, z], () => lotus));
  }
  return k.merge(parts);
}

/** A plantain: a soft green trunk and long leaves arching out, the trunk Laxman cuts in practice. */
function plantain<G>(k: ArtKit<G>): G {
  const trunk = k.linear(0x7aa040), trunkDark = k.linear(0x4e7a2a), leaf = k.linear(0x4a9a30), leafLight = k.linear(0x9ad050);
  const parts: G[] = [k.cylinder(0.16, 0.22, 2.2, 8, [0, 0, 0], (_x, y) => mix(trunkDark, trunk, y / 2.2))];
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    const blade = k.blob(1, 1, [0.22, 0.04, 1.1], 0.05, 180 + i, [0, 0, 0.9], (_x, _y, z) => mix(leaf, leafLight, z / 2));
    parts.push(k.place(blade, [-0.5 - (i % 2) * 0.25, a, 0], [0, 2.1 + (i % 3) * 0.15, 0]));
  }
  return k.merge(parts);
}

/** The glade's floor: tufts of dark leaves holding blue and violet flowers that grow nowhere else in the forest. */
function moss<G>(k: ArtKit<G>): G {
  const leaf = k.linear(0x24502c), blue = k.linear(0x4050c8), violet = k.linear(0x8a40c0), gold = k.linear(0xe8b830);
  const parts: G[] = [];
  const r = rng(191);
  for (let i = 0; i < 60; i += 1) {
    const a = r() * Math.PI * 2, d = 1.5 + Math.sqrt(r()) * 5.5;
    const at: RGB = [Math.sin(a) * d, 0, Math.cos(a) * d];
    const c = i % 9 === 0 ? gold : r() < 0.5 ? blue : violet;
    parts.push(k.blob(0.22, 0, [1.3, 0.45, 1.3], 0.3, 200 + i, [at[0], 0.06, at[2]], () => leaf));
    parts.push(k.blob(0.08 + r() * 0.04, 0, [1, 0.7, 1], 0.2, 300 + i, [at[0], 0.2, at[2]], () => c));
  }
  return k.merge(parts);
}

/** A standing stone, older than the hermits: leaning, moss on its north face, a carved ring worn nearly away. */
function stone<G>(k: ArtKit<G>): G {
  const grey = k.linear(0x7a7468), light = k.linear(0xa8a090), mossy = k.linear(0x4a6a34), carve = k.linear(0x55504a);
  const face: Paint = (x, y, z) => (z < -0.15 && y > 0.4 ? mossy : Math.abs(Math.hypot(x, y - 1.7) - 0.28) < 0.05 && z > 0.2 ? carve : mix(grey, light, y / 2.6));
  return k.merge([
    k.place(k.blob(1, 1, [0.45, 1.35, 0.32], 0.12, 210, [0, 1.25, 0], face), [0.08, 0, 0.05], [0, 0, 0]),
    k.blob(0.35, 0, [1.2, 0.5, 1], 0.3, 211, [0.3, 0.1, 0.2], () => mossy),
  ]);
}

/** Nothing to see: the world's edge is held by its collider alone. */
function bound<G>(k: ArtKit<G>): G {
  return k.box([0.001, 0.001, 0.001], [0, -1, 0], () => [0, 0, 0]);
}

const RECIPES: { readonly [K in PanchavatiKind]: (k: ArtKit<unknown>) => unknown } = { hut, ashoka, bamboo, brook, reed, river, plantain, moss, stone, bound };

const GREENS: readonly RGB[] = [[1, 1, 1], [1.1, 1.05, 0.85], [0.9, 1.02, 0.92]];

/** Every Panchavati kind's art, built with the renderer's kit. */
export function panchavatiArt<G>(k: ArtKit<G>): { readonly [K in PanchavatiKind]: KindArt<G> } {
  const build = (kind: PanchavatiKind) => RECIPES[kind](k as ArtKit<unknown>) as G;
  return {
    hut: { geometry: build('hut'), ink: true, far: 140, tints: [[1, 1, 1]] },
    ashoka: { geometry: build('ashoka'), ink: true, far: 120, tints: [[1, 1, 1]] },
    bamboo: { geometry: build('bamboo'), ink: true, far: 90, tints: GREENS },
    brook: { geometry: build('brook'), ink: false, far: 90, tints: [[1, 1, 1]] },
    reed: { geometry: build('reed'), ink: false, far: 40, tints: GREENS },
    river: { geometry: build('river'), ink: false, far: 160, tints: [[1, 1, 1]] },
    plantain: { geometry: build('plantain'), ink: true, far: 60, tints: GREENS },
    moss: { geometry: build('moss'), ink: false, far: 90, tints: [[1, 1, 1]] },
    stone: { geometry: build('stone'), ink: true, far: 110, tints: [[1, 1, 1], [0.92, 0.95, 1], [1.05, 1, 0.92]] },
    bound: { geometry: build('bound'), ink: false, far: 1, tints: [[1, 1, 1]] },
  };
}
