import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Character } from '../sim/character';
import type { Pose } from '../sim/pose';
import { atlasCell, jawWeight, type BowString, type FilmLook } from './film';
import { characterBytes, type GeometryLike, type ObjectLike, type TextureLike } from './gpu';
import { filmMaterials, type FilmLight } from './toon';

/**
 * One film character as the renderer draws it: the skinned body under the film's shading, its ink, and the bow string
 * where the sidecar names one. The pose, the expression and the clip's material curves arrive from outside; the hero
 * decides nothing.
 */
export interface HeroView {
  /** Add to the scene; its position and yaw place the character. */
  readonly root: THREE.Group;
  readonly body: THREE.SkinnedMesh;
  readonly ink: THREE.SkinnedMesh;
  /** Held in shader uniforms, where a walk over materials does not find them. */
  readonly textures: readonly THREE.Texture[];
  /** Writes every joint's rotation, translation and scale. A gear joint at scale 0 hides its prop. */
  setPose(pose: Pose): void;
  /** Shows an expression (a `Look.face.cells` key): its atlas cell and its jaw weight. Unknown names show `neutral`. */
  setFace(expression: string): void;
  /** A clip's material curves. The game leaves both at 0; Maricha's reveal and the deer's burn drive them. */
  setCurves(c: { readonly gild?: number; readonly burn?: number }): void;
  /** After the world matrices are current: lays the string through its bones, facing the camera. */
  update(camera: THREE.PerspectiveCamera, heightPx: number): void;
  /** GPU bytes this character alone holds: textures with mips, geometry, the morph and bone textures. */
  bytes(maxTextureSize: number): number;
}

export async function loadHero(glb: ArrayBuffer, character: Character, film: FilmLook, light: FilmLight): Promise<HeroView> {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(glb.slice(0), '');
  let found: THREE.SkinnedMesh | undefined;
  gltf.scene.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh && !found) found = o as THREE.SkinnedMesh;
  });
  if (!found) throw new Error('hero glb has no skinned mesh');
  const body = found;
  const bones = body.skeleton.bones;
  const names = character.rig.names;
  if (bones.length !== names.length) throw new Error(`hero skeleton has ${bones.length} bones, the character's rig ${names.length}`);
  for (let i = 0; i < names.length; i += 1) {
    if (bones[i]!.name !== names[i]) throw new Error(`hero bone ${i} is "${bones[i]!.name}" in the glb but "${names[i]}" in the rig`);
  }

  const src = body.material as THREE.MeshStandardMaterial;
  const index = (src.userData as { textures?: Record<string, number> }).textures ?? {};
  const texture = async (name: string, colour: boolean): Promise<THREE.Texture | null> => {
    const i = index[name];
    if (i === undefined) return null;
    const t = (await gltf.parser.getDependency('texture', i)) as THREE.Texture;
    t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return t;
  };
  const [base, shade, face, gild] = await Promise.all([texture('base', true), texture('shade', true), texture('face', true), texture('gild', false)]);
  if (!base || !shade) throw new Error('hero glb material names no "base" and "shade" textures in its extras');
  for (const t of [base, shade]) t.anisotropy = 4;
  // GLTFLoader binds before the mesh node's transform (here gltfpack's dequantization scale) reaches its world matrix,
  // so the skin's own scale is only known once both are in place: the rest pose skins a normal by this much.
  gltf.scene.updateMatrixWorld(true);
  for (const b of bones) b.matrixAutoUpdate = false;
  const rest = new THREE.Matrix4().copy(body.matrixWorld).invert().multiply(bones[0]!.matrixWorld).multiply(body.skeleton.boneInverses[0]!).multiply(body.bindMatrix);
  const mats = filmMaterials(light, film, { base, shade, face, gild }, new THREE.Vector3().setFromMatrixScale(rest).x);
  src.dispose();
  body.material = mats.body;
  body.castShadow = true;
  body.receiveShadow = true;
  body.frustumCulled = false;
  if (mats.depth) body.customDepthMaterial = mats.depth;

  const ink = new THREE.SkinnedMesh(body.geometry, mats.ink);
  ink.bind(body.skeleton, body.bindMatrix);
  ink.position.copy(body.position);
  ink.quaternion.copy(body.quaternion);
  ink.scale.copy(body.scale);
  ink.frustumCulled = false;
  body.parent!.add(ink);
  ink.updateMorphTargets();
  const jaw = film.face.jaw ? body.morphTargetDictionary?.[film.face.jaw.morph] : undefined;

  const bow = film.string ? bowString(film.string, body.skeleton, light) : null;
  const root = new THREE.Group();
  root.add(gltf.scene);
  if (bow) root.add(bow.mesh);

  let shown = '';
  const textures = [base, shade, face, gild].filter((t): t is THREE.Texture => t !== null);
  const view: HeroView = {
    root,
    body,
    ink,
    textures,
    setPose(pose) {
      poseBones(bones, pose);
    },
    setFace(expression) {
      if (expression === shown) return;
      shown = expression;
      const cells = film.face.cells;
      const cell = cells[expression] ?? cells.neutral ?? 0;
      mats.faceRect.value.set(...atlasCell(cell, film.face.grid));
      if (jaw !== undefined) body.morphTargetInfluences![jaw] = ink.morphTargetInfluences![jaw] = jawWeight(film.face, expression);
    },
    setCurves(c) {
      mats.gild.value = c.gild ?? 0;
      mats.burn.value = c.burn ?? 0;
      // The film stops each ray at the first surface and drops the pixel where it has burnt away, so a burning body
      // shows front faces only (a hole shows what is behind the figure), without the hull ink that would show through.
      const burning = mats.burn.value > 0;
      mats.body.side = burning ? THREE.FrontSide : THREE.DoubleSide;
      ink.visible = !burning;
    },
    update(camera, heightPx) {
      bow?.update(camera, heightPx);
    },
    bytes(maxTextureSize) {
      const objects: ObjectLike[] = [body, ink, ...(bow ? [bow.mesh] : [])].map((o) => o as unknown as ObjectLike);
      return characterBytes(objects, textures as readonly TextureLike[], body.geometry as unknown as GeometryLike, maxTextureSize);
    },
  };
  view.setFace('neutral');
  return view;
}

const _bp = new THREE.Vector3();
const _bq = new THREE.Quaternion();
const _bs = new THREE.Vector3();

/**
 * Writes each bone's local matrix straight from the pose. Bones do not compose it from their position, quaternion and
 * scale (loadHero turns matrixAutoUpdate off), so a pose skips both that and the Euler three recomputes on every
 * quaternion write. Those fields keep the rest pose; nothing reads them.
 */
export function poseBones(bones: readonly THREE.Bone[], pose: Pose): void {
  for (let j = 0; j < bones.length; j += 1) {
    const b = bones[j]!;
    b.matrix.compose(_bp.fromArray(pose.pos, j * 3), _bq.fromArray(pose.rot, j * 4), _bs.fromArray(pose.scl, j * 3));
    b.matrixWorldNeedsUpdate = true;
  }
}

const _p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
const _s = new THREE.Vector3();
const _side = new THREE.Vector3();
const _seg = new THREE.Vector3();
const _eye = new THREE.Vector3();
const _toEye = new THREE.Vector3();

/**
 * The string as two camera-facing ribbons, upper tip to nock to lower tip: a core `radiusM` wide on each side (never
 * under half a pixel) inside the film's ink at its full width, as the film draws the string, a thin matte cylinder in
 * the bow. One draw: the ink ribbons come first and the core sits a millimetre nearer the eye. Hidden while any of its
 * bones is scaled to zero, as its bow is.
 */
function bowString(spec: BowString, skeleton: THREE.Skeleton, light: FilmLight): { mesh: THREE.Mesh; update(camera: THREE.PerspectiveCamera, heightPx: number): void } {
  const bones = spec.bones.map((n) => {
    const b = skeleton.getBoneByName(n);
    if (!b) throw new Error(`gear.string names bone "${n}", which the skeleton lacks`);
    return b;
  });
  const pos = new THREE.BufferAttribute(new Float32Array(16 * 3), 3);
  pos.setUsage(THREE.DynamicDrawUsage);
  const core = new THREE.Color().setRGB(...spec.colour, THREE.SRGBColorSpace);
  const colour = new Float32Array(16 * 3);
  for (let v = 0; v < 16; v += 1) colour.set(v < 8 ? light.inkCol : [core.r, core.g, core.b], v * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', pos);
  geometry.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  geometry.setIndex([0, 4, 8, 12].flatMap((o) => [o, o + 1, o + 2, o + 2, o + 1, o + 3]));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.frustumCulled = false;
  // Its vertices are written in world space, so its own matrices stay identity under the hero's root.
  mesh.matrixAutoUpdate = false;
  mesh.matrixWorldAutoUpdate = false;
  return {
    mesh,
    update(camera, heightPx) {
      let live = true;
      bones.forEach((bone, i) => {
        if (_s.setFromMatrixScale(bone.matrixWorld).length() < 1e-3) live = false;
        _p[i]!.set(...spec.points[i]!).applyMatrix4(bone.matrixWorld);
      });
      mesh.visible = live;
      if (!live) return;
      camera.getWorldPosition(_eye);
      const pxAt = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / heightPx;
      const inkPx = (light.ink * heightPx) / 1080;
      for (let s = 0; s < 2; s += 1) {
        const a = _p[s]!, c = _p[s + 1]!;
        const px = pxAt * a.distanceTo(_eye);
        const half = Math.max(spec.radiusM, 0.5 * px);
        _side.crossVectors(_seg.subVectors(c, a), _toEye.subVectors(a, _eye)).normalize();
        _toEye.normalize().multiplyScalar(-0.001);
        for (const [o, w, lift] of [[s * 4, half + inkPx * px, 0], [8 + s * 4, half, 1]] as const) {
          const x = _side.x * w, y = _side.y * w, z = _side.z * w;
          const lx = _toEye.x * lift, ly = _toEye.y * lift, lz = _toEye.z * lift;
          pos.setXYZ(o, a.x - x + lx, a.y - y + ly, a.z - z + lz);
          pos.setXYZ(o + 1, a.x + x + lx, a.y + y + ly, a.z + z + lz);
          pos.setXYZ(o + 2, c.x - x + lx, c.y - y + ly, c.z - z + lz);
          pos.setXYZ(o + 3, c.x + x + lx, c.y + y + ly, c.z + z + lz);
        }
      }
      pos.needsUpdate = true;
    },
  };
}
