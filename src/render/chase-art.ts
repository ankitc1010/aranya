import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { STORY_ART, type Part, type StoryPropKind } from '../world/chase/art';
import { blob, linear, mix, paint, type PropArt, type RGB } from './props';

/** One primitive of a story prop's recipe: built at the origin, turned about its base, then set at its place. */
function recipePart(p: Part): THREE.BufferGeometry {
  const lo = linear(p.col[0]), hi = linear(p.col[1]);
  const glow = p.glow ?? 1;
  const raw = p.shape === 'cyl' ? new THREE.CylinderGeometry(p.r[0], p.r[1], p.h, p.seg ?? 6, 1).translate(0, p.h / 2, 0)
    : p.shape === 'box' ? new THREE.BoxGeometry(p.size[0], p.size[1], p.size[2]).translate(0, p.size[1] / 2, 0)
    : null;
  let g: THREE.BufferGeometry;
  if (raw === null && p.shape === 'blob') {
    g = blob(p.r, p.detail ?? 1, p.squash ?? [1, 1, 1], p.jag ?? 0, p.seed, [0, 0, 0], () => lo);
  } else if (p.shape === 'box') {
    // A box keeps its split, flat normals: welded, the toon ramp would round it.
    raw!.deleteAttribute('uv');
    g = raw!;
  } else {
    raw!.deleteAttribute('normal');
    raw!.deleteAttribute('uv');
    g = mergeVertices(raw!, 1e-4);
    g.computeVertexNormals();
  }
  g.computeBoundingBox();
  const box = g.boundingBox!;
  const axis = p.axis === 'x' ? 0 : p.axis === 'z' ? 2 : 1;
  const min = box.min.getComponent(axis), span = Math.max(1e-6, box.max.getComponent(axis) - min);
  paint(g, (x, y, z) => mix(lo, hi, ([x, y, z][axis]! - min) / span).map((c) => c * glow) as unknown as RGB);
  if (p.rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(p.rot[0], p.rot[1], p.rot[2], 'XYZ')));
  return g.translate(p.at[0], p.at[1], p.at[2]);
}

/** The second half's kinds (src/world/chase/art.ts), each merged from its recipe's parts. */
export function storyArt(): Record<StoryPropKind, PropArt> {
  return Object.fromEntries(Object.entries(STORY_ART).map(([kind, r]) => [kind, { geometry: mergeGeometries(r.parts.map(recipePart))!, ink: r.ink, far: r.far, tints: r.tints }])) as Record<StoryPropKind, PropArt>;
}

/** Which story kinds cast into the sun's shadow map. */
export const STORY_CASTERS: readonly StoryPropKind[] = (Object.keys(STORY_ART) as StoryPropKind[]).filter((k) => STORY_ART[k].casts);

