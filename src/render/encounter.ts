import * as THREE from 'three';
import { clone as cloneRig } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Scene } from 'three';
import type { Character } from '../sim/character';
import type { ArenaDef, Box } from '../sim/combat/arena';
import type { ActorId } from '../sim/combat/actor';
import { DEATH_MOVE, REACTION_MOVE, type AttackDef, type CategoryDef, type TelegraphCue } from '../sim/combat/foe';
import type { WorldFrame } from '../sim/combat/world';
import { DT, type Vec3 } from '../sim/math';
import { createPose, type Pose } from '../sim/pose';
import { seeded } from '../sim/stage';
import { filmLook } from './film';
import { loadHero, type HeroView } from './hero';
import { lerpPose, lerpVec3, lerpYaw } from './interp';
import { linear } from './props';
import { inkHull, toonMaterial, type FilmLight } from './toon';

/** Draws every actor that is not the hero, the arena's blocks, and every projectile not fired by the hero, from WorldFrames. */
export interface EncounterView {
  draw(prev: WorldFrame, cur: WorldFrame, alpha: number): void;
  /** Its share of the GPU budget. */
  readonly gpuBytes: number;
}

const CATEGORIES = Object.values(import.meta.glob<{ default: CategoryDef<string> }>('../foes/*.ts', { eager: true })).map((m) => m.default);
const BY_MODEL = new Map(CATEGORIES.map((c) => [c.model, c]));
/** The hand that holds each category's weapon, where a glint shows. */
const WEAPON_HAND = { brute: 'hand_R', archer: 'hand_L', spear: 'hand_R', sword: 'hand_R' } as const;

/** One demon on screen: a clone of its model's rig sharing the model's geometry, textures and materials. */
interface Demon {
  readonly file: string;
  readonly root: THREE.Object3D;
  readonly bones: readonly THREE.Bone[];
  readonly glow: THREE.SkinnedMesh;
  readonly hand: THREE.Bone;
  readonly head: THREE.Bone;
  readonly pose: Pose;
}

/** An attack in progress as the view tracks it, in world seconds from the view's own clock. */
interface Threat {
  readonly attack: AttackDef;
  readonly start: number;
  /** Where the telegraph cue shows, world seconds: from the move's start when only the move is known, from the world's telegraph event once it comes. */
  cue: readonly [from: number, to: number];
  /** The hero's feet when it began: the volley's ring falls there. */
  readonly hero: Vec3;
  /** Root and yaw frozen when the hit goes live, so the marked ground stays where the blow lands. */
  frozen: { readonly at: Vec3; readonly yaw: number } | null;
  readonly decal: THREE.Mesh | null;
  readonly art: THREE.Object3D;
}

const additive = (hex: number, opacity = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(...linear(hex), THREE.LinearSRGBColorSpace), transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const flat = (hex: number, opacity: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(...linear(hex), THREE.LinearSRGBColorSpace), transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
const onGround = (g: THREE.BufferGeometry) => g.rotateX(-Math.PI / 2);

function starTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,236,170,0.8)');
  g.addColorStop(1, 'rgba(255,200,80,0)');
  x.fillStyle = g;
  x.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4, r = i % 2 === 0 ? 32 : 5;
    x.lineTo(32 + Math.sin(a) * r, 32 - Math.cos(a) * r);
  }
  x.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Where a cue's art reads its place each frame: the demon's feet and facing, its weapon hand and head, the hero's feet when the attack began. */
interface CueAt {
  readonly feet: Vec3;
  readonly yaw: number;
  readonly hand: THREE.Vector3;
  readonly head: THREE.Vector3;
  readonly hero: Vec3;
  readonly glow: THREE.SkinnedMesh;
}

/** Each cue's art: built once per use, then placed every frame by `k`, its progress through the cue 0..1. Every cue differs in colour, shape and place. */
interface CueArt {
  build(): THREE.Object3D;
  place(o: THREE.Object3D, at: CueAt, k: number, time: number): void;
}

const STAR = { tex: null as THREE.Texture | null };
const sprite = (hex: number) => {
  STAR.tex ??= starTexture();
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: STAR.tex, color: new THREE.Color().setRGB(...linear(hex), THREE.LinearSRGBColorSpace), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true }));
  s.renderOrder = 10;
  return s;
};

const CUES = {
  /** A gold star flaring on the weapon: a thrust or shot is about to fly straight. */
  glint: {
    build: () => sprite(0xfff0b0),
    place(o, at, k) {
      o.position.copy(at.hand);
      o.scale.setScalar(0.4 + 1.1 * Math.sin(Math.PI * Math.min(1, k * 1.3)));
    },
  },
  /** Crimson rings thrown forward from the mouth: a charge or a hurled weapon. */
  roar: {
    build: () => {
      const g = new THREE.Group();
      for (let i = 0; i < 3; i += 1) g.add(new THREE.Mesh(new THREE.TorusGeometry(1, 0.045, 6, 40), additive(0xff2a44)));
      return g;
    },
    place(o, at, k) {
      o.position.copy(at.head);
      o.rotation.set(0, at.yaw, 0);
      o.children.forEach((r, i) => {
        const p = (k * 2 + i / 3) % 1;
        r.position.set(0, 0, 0.3 + p * 1.6);
        r.scale.setScalar(0.25 + p * 0.9);
        ((r as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 1 - p;
      });
    },
  },
  /** An orange ring on the ground round the hero, closing in: arrows will fall there. */
  groundRing: {
    build: () => {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(onGround(new THREE.RingGeometry(2.7, 3, 56)), flat(0xff8a1e, 0.9)));
      g.add(new THREE.Mesh(onGround(new THREE.CircleGeometry(2.7, 56)), flat(0xff8a1e, 0.18)));
      return g;
    },
    place(o, at, k) {
      o.position.set(at.hero[0], at.hero[1] + 0.05, at.hero[2]);
      o.scale.setScalar(1.15 - 0.15 * k);
    },
  },
  /** A white crescent swinging back over the weapon shoulder: a cut is coming. */
  windBack: {
    build: () => new THREE.Mesh(new THREE.RingGeometry(0.85, 1.05, 28, 1, 0, Math.PI * 0.8), additive(0xffffff, 0.85)),
    place(o, at, k) {
      o.position.set(at.feet[0], at.feet[1] + 1.3, at.feet[2]);
      o.rotation.set(0, at.yaw - Math.PI / 2, 0);
      o.rotateZ(-0.4 + k * 1.6);
    },
  },
  /** The whole body glowing red under a red halo: an attack cover will not stop. */
  redFlash: {
    build: () => sprite(0xff1a1a),
    place(o, at, k, time) {
      at.glow.visible = k < 1;
      const pulse = 0.5 + 0.5 * Math.sin(time * 28);
      (at.glow.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.35 * pulse;
      o.position.set(at.head.x, at.head.y - 0.35, at.head.z);
      o.scale.setScalar(1.6 + 0.6 * pulse);
    },
  },
  /** Violet runes circling the waist and burning in the hands: a slow, open windup to punish. */
  chant: {
    build: () => {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.02, 6, 48), additive(0xb04cff)));
      for (let i = 0; i < 6; i += 1) g.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.06), additive(0xd08cff)));
      g.add(sprite(0xc070ff));
      return g;
    },
    place(o, at, _k, time) {
      o.position.set(at.feet[0], at.feet[1] + 1, at.feet[2]);
      o.children[0]!.rotation.set(Math.PI / 2, 0, 0);
      for (let i = 1; i <= 6; i += 1) {
        const a = time * 3 + (i * Math.PI) / 3;
        o.children[i]!.position.set(Math.sin(a) * 0.6, Math.sin(time * 5 + i) * 0.08, Math.cos(a) * 0.6);
      }
      o.children[7]!.position.set(at.hand.x - o.position.x, at.hand.y - o.position.y, at.hand.z - o.position.z);
      o.children[7]!.scale.setScalar(0.35);
    },
  },
  /** A dust ring bursting out across the ground from his feet: a shockwave, or a landing. */
  stamp: {
    build: () => new THREE.Mesh(onGround(new THREE.RingGeometry(0.88, 1, 56)), flat(0xc89a52, 0.85)),
    place(o, at, k) {
      o.position.set(at.feet[0], at.feet[1] + 0.05, at.feet[2]);
      o.scale.setScalar(0.6 + 3.9 * k);
      ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - k * 0.6);
    },
  },
  /** A yellow band at ankle height drawing in round him: a low attack, go over it or through it. */
  crouch: {
    build: () => new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.12, 48, 1, true), additive(0xffe03a, 0.8)),
    place(o, at, k) {
      o.position.set(at.feet[0], at.feet[1] + 0.25, at.feet[2]);
      o.scale.set(2.6 - 1.4 * k, 1, 2.6 - 1.4 * k);
    },
  },
} satisfies Record<TelegraphCue, CueArt>;

/** The marked ground of an attack's first hit, laid on the ground ahead of the attacker; a lunge's reach is part of it. */
function decalGeometry(a: AttackDef): THREE.BufferGeometry | null {
  const s = a.hits[0].shape;
  const lunge = a.drive?.kind === 'lunge' ? a.drive.distance : 0;
  switch (s.kind) {
    case 'line': return onGround(new THREE.PlaneGeometry(s.width, s.length + lunge)).translate(0, 0, (s.length + lunge) / 2);
    case 'arc': return onGround(new THREE.RingGeometry(Math.max(s.inner, 0.05), s.radius, 40, 1, -Math.PI / 2 - s.angle / 2, s.angle));
    case 'ring': return onGround(new THREE.RingGeometry(Math.max(s.inner, 0.02), s.outer, 56)).translate(0, 0, s.ahead + lunge);
    case 'blade':
    case 'missile': return null;
  }
}

const DECAL = 0xd8241e;
/** A body move that cuts whatever attack ran: its cue and marked ground go at once. */
const CUT_BY: ReadonlySet<string> = new Set([...Object.values(REACTION_MOVE), DEATH_MOVE]);

/** Arena blocks by art kind: unit geometry standing on y 0, scaled to each box. */
function blockGeometry(art: Box['art']): THREE.BufferGeometry {
  const rng = seeded(art.length * 31);
  const paint = (g: THREE.BufferGeometry, colour: (x: number, y: number, z: number) => readonly [number, number, number]) => {
    const p = g.getAttribute('position');
    const out = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i += 1) out.set(colour(p.getX(i), p.getY(i), p.getZ(i)), i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(out, 3));
    return g;
  };
  switch (art) {
    case 'wall': {
      const g = new THREE.BoxGeometry(1, 1, 1, 4, 3, 1).translate(0, 0.5, 0);
      const stone = linear(0xc9b896), dark = linear(0x8f7e62);
      return paint(g, (_x, y) => (y < 0.15 ? dark : stone));
    }
    case 'ruin': {
      const g = new THREE.BoxGeometry(1, 1, 1, 8, 2, 1).translate(0, 0.5, 0);
      const p = g.getAttribute('position');
      const drop = new Map<number, number>();
      for (let i = 0; i < p.count; i += 1) {
        if (p.getY(i) < 0.99) continue;
        const key = Math.round(p.getX(i) * 100);
        if (!drop.has(key)) drop.set(key, rng() * 0.35);
        p.setY(i, 1 - drop.get(key)!);
      }
      g.computeVertexNormals();
      const sand = linear(0xb79c6e), moss = linear(0x5f7a3a);
      return paint(g, (_x, y) => (y < 0.3 ? moss : sand));
    }
    case 'log': {
      const g = new THREE.CylinderGeometry(0.5, 0.5, 1, 10, 1).rotateZ(Math.PI / 2).translate(0, 0.5, 0);
      const bark = linear(0x5e3f24), cut = linear(0xb08a58);
      return paint(g, (x) => (Math.abs(x) > 0.49 ? cut : bark));
    }
    case 'boulder': {
      const g = new THREE.IcosahedronGeometry(0.55, 1);
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i += 1) {
        const k = 0.85 + rng() * 0.25;
        p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
      }
      g.translate(0, 0.42, 0).computeVertexNormals();
      const grey = linear(0x8b8a84), lichen = linear(0x9a9a6a);
      return paint(g, (_x, y) => (y > 0.75 ? lichen : grey));
    }
  }
}

/** The projectile art keys demons fire, as a shaft of this length and thickness and a tint; an unknown key draws a dart. */
const MISSILES: Readonly<Record<string, { readonly length: number; readonly radius: number; readonly hex: number; readonly glow?: number }>> = {
  arrow: { length: 0.8, radius: 0.012, hex: 0x3b2a1a },
  fireArrow: { length: 0.8, radius: 0.014, hex: 0x3b2a1a, glow: 0xff7a1a },
  heavyArrow: { length: 1.0, radius: 0.022, hex: 0x6a1010, glow: 0xff2020 },
  spear: { length: 1.8, radius: 0.025, hex: 0x6b5232 },
  dart: { length: 0.5, radius: 0.015, hex: 0x222222 },
};
const MISSILE_CAP = 24;

/** `light` is the stage's film light, the one the hero is shaded under, so demons and blocks share his look. */
export async function createEncounterView(scene: Scene, chars: ReadonlyMap<string, { readonly glb: ArrayBuffer; readonly character: Character }>, arena: ArenaDef | null, light: FilmLight): Promise<EncounterView> {
  const templates = new Map<string, { readonly view: HeroView; readonly character: Character }>();
  for (const [file, c] of chars) {
    if (!BY_MODEL.has(file)) continue;
    const view = await loadHero(c.glb, c.character, filmLook(c.character.look), light);
    view.setFace('neutral');
    templates.set(file, { view, character: c.character });
  }

  const glowMat = additive(0xff1a1a, 0.5);
  const make = (file: string): Demon => {
    const t = templates.get(file)!;
    const root = cloneRig(t.view.root);
    let body: THREE.SkinnedMesh | null = null;
    root.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh && (o as THREE.SkinnedMesh).material === t.view.body.material) body = o as THREE.SkinnedMesh;
    });
    const b = body as THREE.SkinnedMesh | null;
    if (!b) throw new Error(`${file}: the cloned rig has no body`);
    const glow = new THREE.SkinnedMesh(b.geometry, glowMat);
    glow.bind(b.skeleton, b.bindMatrix);
    glow.position.copy(b.position);
    glow.quaternion.copy(b.quaternion);
    glow.scale.copy(b.scale);
    glow.frustumCulled = false;
    glow.visible = false;
    b.parent!.add(glow);
    const bones = b.skeleton.bones;
    const roles = t.character.rig.roles;
    const category = BY_MODEL.get(file)!;
    const hand = bones[roles[WEAPON_HAND[category.id as keyof typeof WEAPON_HAND] ?? 'hand_R'] ?? roles.hand_R ?? 0]!;
    root.matrixAutoUpdate = true;
    scene.add(root);
    return { file, root, bones, glow, hand, head: bones[roles.head ?? 0]!, pose: createPose(bones.length) };
  };
  const pool = new Map<string, Demon[]>();
  const shown = new Map<ActorId, Demon>();

  const blocks: THREE.Object3D[] = [];
  for (const art of ['wall', 'ruin', 'log', 'boulder'] as const) {
    const mine = (arena?.blocks ?? []).filter((b) => b.art === art);
    if (mine.length === 0) continue;
    const mesh = new THREE.InstancedMesh(blockGeometry(art), toonMaterial(light, { vertexColors: true }), mine.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    mine.forEach((b, i) => mesh.setMatrixAt(i, m.compose(new THREE.Vector3(...b.at), q.setFromAxisAngle(up, b.yaw), new THREE.Vector3(...b.size))));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    const hull = inkHull(mesh, light);
    for (const o of [mesh, hull]) {
      scene.add(o);
      o.updateMatrixWorld(true);
      blocks.push(o);
    }
  }

  const missiles = new Map<string, THREE.InstancedMesh>();
  for (const [kind, s] of Object.entries(MISSILES)) {
    const g = new THREE.CylinderGeometry(s.radius, s.radius, s.length, 5).rotateX(Math.PI / 2);
    const mesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(...linear(s.glow ?? s.hex), THREE.LinearSRGBColorSpace) }), MISSILE_CAP);
    mesh.count = 0;
    mesh.frustumCulled = false;
    scene.add(mesh);
    missiles.set(kind, mesh);
  }

  const threats = new Map<ActorId, Threat>();
  let world = 0, lastTick = -1;
  const lastMove = new Map<ActorId, string>();
  const feet: [number, number, number] = [0, 0, 0];
  const hand = new THREE.Vector3(), head = new THREE.Vector3();
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), fwd = new THREE.Vector3(0, 0, 1), dirV = new THREE.Vector3(), posV = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);

  const begin = (who: ActorId, file: string, move: string, heroAt: Vec3, viaCue: boolean) => {
    const attack = BY_MODEL.get(file)?.attacks.find((a) => a.id === move);
    if (!attack) return;
    const running = threats.get(who);
    if (running && running.attack === attack && world - running.start < attack.windup) {
      if (viaCue) running.cue = [world, world + attack.telegraph.lead];
      return;
    }
    end(who);
    const g = decalGeometry(attack);
    const decal = g ? new THREE.Mesh(g, flat(DECAL, 0.2)) : null;
    const art = CUES[attack.telegraph.cue].build();
    for (const o of [decal, art]) if (o) { o.renderOrder = 5; scene.add(o); }
    const cue: [number, number] = viaCue ? [world, world + attack.telegraph.lead] : [world + attack.windup - attack.telegraph.lead, world + attack.windup];
    threats.set(who, { attack, start: world, cue, hero: heroAt, frozen: null, decal, art });
  };
  const end = (who: ActorId) => {
    const t = threats.get(who);
    if (!t) return;
    for (const o of [t.decal, t.art]) if (o) { scene.remove(o); if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } }
    const d = shown.get(who);
    if (d) d.glow.visible = false;
    threats.delete(who);
  };

  const view: EncounterView = {
    draw(prev, cur, alpha) {
      if (cur.tick !== lastTick) {
        world += Math.max(0, cur.tick - Math.max(lastTick, cur.tick - 1)) * DT * cur.focus.scale;
        lastTick = cur.tick;
        const heroFrame = cur.actors.find((a) => a.id === cur.hero);
        const heroAt: Vec3 = heroFrame ? heroFrame.pos : [0, 0, 0];
        for (const a of cur.actors) {
          if (a.id === cur.hero || !templates.has(a.file) || lastMove.get(a.id) === a.move) continue;
          lastMove.set(a.id, a.move);
          if (CUT_BY.has(a.move)) end(a.id);
          else begin(a.id, a.file, a.move, heroAt, false);
        }
        for (const e of cur.events) {
          if (e.kind !== 'telegraph' && e.kind !== 'attack') continue;
          const a = cur.actors.find((x) => x.id === e.actor);
          if (a && a.id !== cur.hero && templates.has(a.file)) begin(a.id, a.file, e.move, heroAt, e.kind === 'telegraph');
        }
      }

      const here = new Set<ActorId>();
      for (const a of cur.actors) {
        if (a.id === cur.hero || !templates.has(a.file)) continue;
        here.add(a.id);
        let d = shown.get(a.id);
        if (!d) {
          d = pool.get(a.file)?.pop() ?? make(a.file);
          d.root.visible = true;
          shown.set(a.id, d);
        }
        const p = prev.actors.find((x) => x.id === a.id) ?? a;
        lerpPose(p.pose, a.pose, alpha, d.pose);
        for (let j = 0; j < d.bones.length; j += 1) {
          const b = d.bones[j]!;
          b.quaternion.set(d.pose.rot[j * 4]!, d.pose.rot[j * 4 + 1]!, d.pose.rot[j * 4 + 2]!, d.pose.rot[j * 4 + 3]!);
          b.position.set(d.pose.pos[j * 3]!, d.pose.pos[j * 3 + 1]!, d.pose.pos[j * 3 + 2]!);
          b.scale.set(d.pose.scl[j * 3]!, d.pose.scl[j * 3 + 1]!, d.pose.scl[j * 3 + 2]!);
        }
        lerpVec3(p.pos, a.pos, alpha, feet);
        const yaw = lerpYaw(p.yaw, a.yaw, alpha);
        d.root.position.set(feet[0], feet[1], feet[2]);
        d.root.rotation.set(0, yaw, 0);
        d.root.updateMatrixWorld(true);

        const t = threats.get(a.id);
        if (!t) continue;
        const age = world - t.start;
        if (age > t.attack.windup + t.attack.active + 0.15) { end(a.id); continue; }
        if (age >= t.attack.windup && !t.frozen) t.frozen = { at: [feet[0], feet[1], feet[2]], yaw };
        if (t.decal) {
          const at = t.frozen?.at ?? feet, y = t.frozen?.yaw ?? yaw;
          t.decal.position.set(at[0], at[1] + 0.04, at[2]);
          t.decal.rotation.set(0, y, 0);
          (t.decal.material as THREE.MeshBasicMaterial).opacity = age >= t.attack.windup ? 0.75 : 0.12 + 0.33 * (age / t.attack.windup);
          t.decal.updateMatrixWorld(true);
        }
        const k = (world - t.cue[0]) / Math.max(t.cue[1] - t.cue[0], 1e-3);
        t.art.visible = k >= 0 && k <= 1;
        if (t.art.visible || t.attack.telegraph.cue === 'redFlash') {
          d.hand.getWorldPosition(hand);
          d.head.getWorldPosition(head);
          CUES[t.attack.telegraph.cue].place(t.art, { feet: [feet[0], feet[1], feet[2]], yaw, hand, head, hero: t.hero, glow: d.glow }, Math.min(Math.max(k, 0), 1.0001), world);
          if (k > 1 || k < 0) d.glow.visible = false;
          t.art.updateMatrixWorld(true);
        }
      }
      for (const [who, d] of shown) {
        if (here.has(who)) continue;
        end(who);
        d.root.visible = false;
        shown.delete(who);
        lastMove.delete(who);
        (pool.get(d.file) ?? pool.set(d.file, []).get(d.file)!).push(d);
      }

      for (const mesh of missiles.values()) mesh.count = 0;
      for (const pr of cur.projectiles) {
        if (pr.owner === cur.hero) continue;
        const mesh = missiles.get(pr.kind) ?? missiles.get('dart')!;
        if (mesh.count >= MISSILE_CAP) continue;
        const was = prev.projectiles.find((x) => x.id === pr.id) ?? pr;
        posV.set(was.pos[0] + (pr.pos[0] - was.pos[0]) * alpha, was.pos[1] + (pr.pos[1] - was.pos[1]) * alpha, was.pos[2] + (pr.pos[2] - was.pos[2]) * alpha);
        q4.setFromUnitVectors(fwd, dirV.set(pr.vel[0], pr.vel[1], pr.vel[2]).normalize());
        mesh.setMatrixAt(mesh.count, m4.compose(posV, q4, one));
        mesh.count += 1;
      }
      for (const mesh of missiles.values()) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.updateMatrixWorld(true);
      }
    },
    get gpuBytes() {
      let n = 0;
      for (const t of templates.values()) n += t.view.bytes(4096);
      return n;
    },
  };
  return view;
}
