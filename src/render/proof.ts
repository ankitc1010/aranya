import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { CORE_CLIPS, parseCharacter, type Character, type Clip, type ClipNeed, type Look } from '../sim/character';
import { createPose, sampleClip } from '../sim/pose';
import { filmLook } from './film';
import { loadHero, type HeroView } from './hero';
import { aimSun, createSun } from './renderer';
import { withSidecarRules } from './standin';
import { readFilmLight, toonShared, type FilmLight } from './toon';

/**
 * Dev-only: the runtime's hero beside C1's proof stills (aranya-chars bake/proof.py). A still names a clip, a time, a
 * light and cameras in film units; this page draws the character there with the game's own film materials, shadow
 * map and ink, and lays the film's render, C1's three.js render and ours side by side. Both comparisons are measured with
 * one rule: a pixel is figure where it differs from the stills' paper colour, and colour difference is the mean
 * absolute RGB difference (0..255) where both figures cover.
 */

interface Cam {
  readonly eye: readonly [number, number, number];
  readonly at: readonly [number, number, number];
  readonly fov: number;
}

interface Still {
  readonly clip: string;
  readonly t: number;
  readonly w: number;
  readonly h: number;
  readonly light: Record<string, unknown>;
  readonly cams: readonly Cam[];
}

interface Measure {
  readonly iou: number;
  readonly meanAbsRgb: number;
  readonly px: number;
}

interface ProofRow {
  readonly cam: string;
  readonly filmPx: number;
  readonly runtime: Measure;
  readonly c1: Measure;
}

/** The paper colour C1 composites its stills over, as its uint8 cast leaves it. */
const PAPER = [237, 232, 219] as const;
/** Further than this from the paper on any channel is figure. */
const FIGURE = 10;
/** C1's labels sit in each tile's top left. The box is left out of every mask. */
const LABEL = { w: 330, h: 22 } as const;
const CAM_NAMES = ['front', 'side'];

type WireClip = { readonly face?: string; readonly loop?: boolean; readonly gild?: readonly number[]; readonly burn?: readonly number[] };
type Sidecar = { readonly clips: Readonly<Record<string, WireClip>>; readonly metresPerFilmUnit: number; readonly face?: Partial<Look['face']> };

/** A character lit by one still's light, in its own scene with the game's sun. */
interface Staged {
  readonly scene: THREE.Scene;
  readonly hero: HeroView;
  readonly sun: THREE.DirectionalLight;
  readonly light: FilmLight;
}

/** Poses a character at a clip's time, with an expression (the clip's own without one), under a still's light. */
type Place = (light: Record<string, unknown>, clip: string, t: number, face: string | undefined) => Promise<Staged>;

/** A character the page can draw, and its film unit, which scales the stills' cameras. */
interface Subject {
  readonly place: Place;
  readonly metresPerFilmUnit: number;
}

export async function proofPage(canvas: HTMLCanvasElement, glb: ArrayBuffer, sidecar: unknown): Promise<void> {
  const gl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  gl.setPixelRatio(1);
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = THREE.PCFShadowMap;
  gl.setClearColor(0x000000, 0);
  const ram = await ramPlace(glb, sidecar);
  const cast = new Map<string, Subject>();

  const shoot = (s: Staged, cam: Cam, K: number, w: number, h: number): ImageData => {
    const shared = toonShared(s.light);
    shared.res.value.set(w, h);
    shared.time.value = 0;
    aimSun(s.sun, s.light, [0, 0.9, 0]);
    gl.setSize(w, h, false);
    const camera = new THREE.PerspectiveCamera(cam.fov, w / h, 0.05, 200);
    camera.position.set(cam.eye[0] * K, cam.eye[1] * K, cam.eye[2] * K);
    camera.lookAt(cam.at[0] * K, cam.at[1] * K, cam.at[2] * K);
    camera.updateMatrixWorld();
    s.hero.update(camera, h);
    gl.render(s.scene, camera);
    const ours = paper(w, h);
    ours.drawImage(canvas, 0, 0);
    return ours.getImageData(0, 0, w, h);
  };

  /**
   * `sheet` is C1's still (film front, C1 front, film side, C1 side) as a data URL. Ram is drawn the runtime's way;
   * `who` names a character `cast` registered, posed by three's mixer as C1's page poses it.
   */
  const render = async (still: Still, sheet: string, who?: string): Promise<{ png: string; rows: ProofRow[] }> => {
    const subject = who ? cast.get(who) : ram;
    if (!subject) throw new Error(`no cast member ${who}`);
    const s = await subject.place(still.light, still.clip, still.t, undefined);
    const K = subject.metresPerFilmUnit;
    const src = await pixels(sheet);
    const { w, h } = still;
    const out = document.createElement('canvas');
    out.width = w * 3;
    out.height = h * still.cams.length;
    const g = out.getContext('2d')!;
    const rows: ProofRow[] = [];
    for (const [i, cam] of still.cams.entries()) {
      const ourTile = shoot(s, cam, K, w, h);
      const filmTile = src.getImageData(i * 2 * w, 0, w, h);
      const c1Tile = src.getImageData((i * 2 + 1) * w, 0, w, h);
      const fm = figure(filmTile), cm = figure(c1Tile), om = figure(ourTile);
      const name = CAM_NAMES[i] ?? `cam${i}`;
      const row: ProofRow = { cam: name, filmPx: count(fm), runtime: measure(om, ourTile, fm, filmTile), c1: measure(cm, c1Tile, fm, filmTile) };
      rows.push(row);
      g.putImageData(filmTile, 0, i * h);
      g.putImageData(c1Tile, w, i * h);
      g.putImageData(ourTile, 2 * w, i * h);
      label(g, 0, i * h, w * 3, [`${who ?? 'rama'} ${still.clip} t=${still.t}s ${name}  film`, `C1 three.js  ${said(row.c1)}`, `runtime  ${said(row.runtime)}`], w);
    }
    return { png: out.toDataURL('image/png'), rows };
  };

  /**
   * C1's expression sheet (no film render exists for it): each of `faces` from C1's face camera, C1's tile above ours
   * where C1 drew that face. Measured against C1's tile, so it checks the decal and jaw port, not the film.
   */
  const faces = async (still: { readonly w: number; readonly h: number; readonly light: Record<string, unknown>; readonly shots: readonly (Cam & { readonly clip: string; readonly t: number; readonly face: string })[] }, sheet: string, all: readonly string[]) => {
    const { w, h } = still;
    const src = await pixels(sheet);
    const perRow = Math.round(src.canvas.width / w);
    const out = document.createElement('canvas');
    out.width = w * all.length;
    out.height = h * 2;
    const g = out.getContext('2d')!;
    g.fillStyle = `rgb(${PAPER.join(',')})`;
    g.fillRect(0, 0, out.width, out.height);
    const rows: { face: string; vsC1: Measure | null }[] = [];
    for (const [i, face] of all.entries()) {
      const at = still.shots.findIndex((x) => x.face === face);
      const shot = still.shots[Math.max(0, at)]!;
      const ourTile = shoot(await ram.place(still.light, shot.clip, shot.t, face), shot, ram.metresPerFilmUnit, w, h);
      g.putImageData(ourTile, i * w, h);
      let vsC1: Measure | null = null;
      if (at >= 0) {
        const c1Tile = src.getImageData((at % perRow) * w, Math.floor(at / perRow) * h, w, h);
        vsC1 = measure(figure(ourTile), ourTile, figure(c1Tile), c1Tile);
        g.putImageData(c1Tile, i * w, 0);
      }
      label(g, i * w, h, w, [`${face}${vsC1 ? `  ${said(vsC1)}` : ''}`], w);
      rows.push({ face, vsC1 });
    }
    return { png: out.toDataURL('image/png'), rows };
  };

  /** Registers one of C1's other characters, from its glb (a data URL) and sidecar. */
  const join = async (id: string, glbUrl: string, castSidecar: unknown): Promise<true> => {
    cast.set(id, await castPlace(await (await fetch(glbUrl)).arrayBuffer(), castSidecar as Sidecar));
    return true;
  };

  (window as unknown as Record<string, unknown>).__proof = { render, faces, cast: join };
  (window as unknown as Record<string, unknown>).__ready = true;
}

/** One scene per still light, made on first use. */
function perLight(make: (light: FilmLight) => Promise<HeroView>): (raw: Record<string, unknown>) => Promise<Staged> {
  const made = new Map<string, Staged>();
  return async (raw) => {
    const key = JSON.stringify(raw);
    let s = made.get(key);
    if (!s) {
      const light = readFilmLight(raw, 'still.light', (v) => v);
      const hero = await make(light);
      const scene = new THREE.Scene();
      const sun = createSun();
      scene.add(hero.root, sun, sun.target);
      s = { scene, hero, sun, light };
      made.set(key, s);
    }
    return s;
  };
}

/** A clip's material curves at `t`, as C1's page reads them: the nearest 60 Hz frame. */
function curvesAt(wire: WireClip, t: number): { gild: number; burn: number } {
  const frame = Math.round(t * 60);
  const at = (c: readonly number[] | undefined) => (c ? c[Math.min(c.length - 1, frame)]! : 0);
  return { gild: at(wire.gild), burn: at(wire.burn) };
}

/** Ram the runtime's way: the seam's parse, `sampleClip`, and the lifted root turn put back as his yaw. */
async function ramPlace(glb: ArrayBuffer, sidecar: unknown): Promise<Subject> {
  const sc = sidecar as Sidecar;
  const extra = Object.fromEntries(Object.keys(sc.clips).filter((n) => !Object.hasOwn(CORE_CLIPS, n)).map((n) => [n, { need: 'optional' } as ClipNeed]));
  const parsed = await parseCharacter(glb, sidecar, extra);
  if (!parsed.ok) throw new Error(`rama does not load: ${JSON.stringify(parsed.errors)}`);
  const character = { ...parsed.value, look: withSidecarRules(parsed.value.look, sidecar) };
  const clips = character.clips as unknown as Readonly<Record<string, Clip | null>>;
  const film = filmLook(character.look);
  const scenes = perLight((light) => loadHero(glb, character, film, light));
  const pose = createPose(character.rig.names.length);
  const place: Place = async (light, clipName, t, face) => {
    const clip = clips[clipName];
    if (!clip) throw new Error(`no clip ${clipName}`);
    const s = await scenes(light);
    sampleClip(clip, t, pose);
    s.hero.setPose(pose);
    const wire = sc.clips[clipName]!;
    s.hero.setCurves(curvesAt(wire, t));
    s.hero.setFace(face ?? wire.face ?? 'neutral');
    s.hero.root.rotation.y = turnAt(clip, t);
    s.hero.root.updateMatrixWorld(true);
    return s;
  };
  return { place, metresPerFilmUnit: sc.metresPerFilmUnit };
}

/**
 * Another of C1's characters, drawn by the runtime's film materials but posed by three's mixer on the glb's own clips,
 * as C1's page poses it: the seam parses human rigs only, and this checks the material rules, not the body. A figure
 * without a face atlas gets a one-cell stand-in, which it never samples.
 */
async function castPlace(glb: ArrayBuffer, sc: Sidecar): Promise<Subject> {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(glb.slice(0), '');
  let names: string[] = [];
  gltf.scene.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh && names.length === 0) names = (o as THREE.SkinnedMesh).skeleton.bones.map((b) => b.name);
  });
  const face = sc.face?.cells ? sc.face : { grid: [1, 1] as const, cells: { neutral: 0 }, shadowTint: [1, 1, 1] as const, flatAbove: 1 };
  const look = withSidecarRules({ face: { texture: 'face', cellPx: 0, clips: {}, ...face } as Look['face'], palette: {} }, sc);
  const character = { rig: { names } } as unknown as Character;
  const film = filmLook(look);
  const scenes = perLight((light) => loadHero(glb, character, film, light));
  const mixers = new Map<HeroView, THREE.AnimationMixer>();
  const place: Place = async (light, clipName, t, faceName) => {
    const s = await scenes(light);
    let mixer = mixers.get(s.hero);
    if (!mixer) mixers.set(s.hero, (mixer = new THREE.AnimationMixer(s.hero.root)));
    mixer.stopAllAction();
    const clip = THREE.AnimationClip.findByName(gltf.animations, clipName);
    if (!clip) throw new Error(`no clip ${clipName}`);
    const wire = sc.clips[clipName] ?? {};
    const action = mixer.clipAction(clip);
    if (!wire.loop) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    action.play();
    mixer.setTime(t);
    s.hero.setCurves(curvesAt(wire, t));
    s.hero.setFace(faceName ?? wire.face ?? 'neutral');
    s.hero.root.updateMatrixWorld(true);
    return s;
  };
  return { place, metresPerFilmUnit: sc.metresPerFilmUnit };
}

/** The clip's lifted root turn at `t`, put back as the hero's yaw, since C1's stills play the clip with its root. */
function turnAt(clip: Clip, t: number): number {
  const n = clip.frames;
  const f = clip.loop ? (((t % clip.duration) + clip.duration) % clip.duration) * 60 : Math.max(0, Math.min(n - 1, t * 60));
  const i0 = Math.floor(f) % n, i1 = clip.loop ? (i0 + 1) % n : Math.min(n - 1, i0 + 1);
  return clip.turn[i0]! + (clip.turn[i1]! - clip.turn[i0]!) * (f - Math.floor(f));
}

const said = (m: Measure) => `IoU ${m.iou.toFixed(3)}  dRGB ${m.meanAbsRgb.toFixed(1)}`;

function label(g: CanvasRenderingContext2D, x: number, y: number, width: number, texts: readonly string[], step: number): void {
  g.fillStyle = `rgb(${PAPER.join(',')})`;
  g.fillRect(x, y, width, LABEL.h);
  g.fillStyle = 'rgb(30,20,30)';
  g.font = '12px sans-serif';
  texts.forEach((t, i) => g.fillText(t, x + i * step + 8, y + 15));
}

function paper(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = `rgb(${PAPER.join(',')})`;
  g.fillRect(0, 0, w, h);
  return g;
}

async function pixels(src: string): Promise<CanvasRenderingContext2D> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  return g;
}

function figure(im: ImageData): Uint8Array {
  const m = new Uint8Array(im.width * im.height);
  for (let y = 0; y < im.height; y += 1) {
    for (let x = 0; x < im.width; x += 1) {
      if (x < LABEL.w && y < LABEL.h) continue;
      const k = (y * im.width + x) * 4, d = im.data;
      if (Math.max(Math.abs(d[k]! - PAPER[0]), Math.abs(d[k + 1]! - PAPER[1]), Math.abs(d[k + 2]! - PAPER[2])) > FIGURE) m[y * im.width + x] = 1;
    }
  }
  return m;
}

function count(m: Uint8Array): number {
  let n = 0;
  for (const v of m) n += v;
  return n;
}

function measure(m: Uint8Array, im: ImageData, ref: Uint8Array, refIm: ImageData): Measure {
  let both = 0, either = 0, diff = 0;
  for (let p = 0; p < m.length; p += 1) {
    if (m[p] || ref[p]) either += 1;
    if (!(m[p] && ref[p])) continue;
    both += 1;
    const k = p * 4;
    diff += Math.abs(im.data[k]! - refIm.data[k]!) + Math.abs(im.data[k + 1]! - refIm.data[k + 1]!) + Math.abs(im.data[k + 2]! - refIm.data[k + 2]!);
  }
  return { iou: both / Math.max(either, 1), meanAbsRgb: both ? diff / (both * 3) : Number.NaN, px: count(m) };
}
