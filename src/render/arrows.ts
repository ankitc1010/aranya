import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ActorId, BoneRole } from '../sim/combat/actor';
import type { WorldFrame } from '../sim/combat/world';
import { DT } from '../sim/math';
import { starTexture } from './encounter';
import { linear } from './props';

/**
 * The hero's arrows, seen: in flight with a short trail, a spark where one lands, the arrow left standing in the
 * body (riding its bone) or in the world, and the marker over whoever the next arrow is for. It reads WorldFrames only.
 * Five draws at most: flying arrows, stuck arrows, trails, sparks, marker. Lifetimes run on world time, so the kill
 * cam's slow motion stretches them and a stills page that steps ticks sees them as the game does.
 */
export interface ArrowView {
  /** `heightPx` is the view's height in CSS px, which with the camera's fov turns a pixel into metres at any distance. */
  draw(prev: WorldFrame, cur: WorldFrame, alpha: number, camera: THREE.PerspectiveCamera, heightPx: number): void;
  readonly counts: { flying: number; stuck: number; sparks: number; marker: boolean };
}

const LENGTH = 0.8;
const BURY = 0.12;
const BODY_S = 3;
const WORLD_S = 4;
const SPARK_S = 0.17;
const TRAIL_M = 2.5;
const TRAIL_S = 0.05;
/** Smallest widths on screen, CSS px: readable at 30 m on a phone held sideways. */
const PX = { shaft: 3, trail: 3.5, spark: 18, marker: 22, glint: 24 } as const;
const FLY_CAP = 16, STUCK_CAP = 32, TRAIL_CAP = 16, SPARK_CAP = 8, GLINT_CAP = 4;
const VERTS_PER_TRAIL = 12, INDICES_PER_TRAIL = 24;
const MARKER_GLIDE_S = 0.04;
/** The marker's opacity while one of his arrows is in the air, so the arrow reads over it. */
const MARKER_DIM = 0.4;

const paint = (g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry => {
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  const [r, gr, b] = linear(hex);
  const n = g.getAttribute('position').count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 1) c.set([r, gr, b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
};

/** Origin at the tip, the shaft running back along -z. Dark wood, a steel head, a bright gold fletching. */
function arrowGeometry(): THREE.BufferGeometry {
  const shaft = new THREE.CylinderGeometry(0.016, 0.016, LENGTH - 0.1, 5).rotateX(Math.PI / 2).translate(0, 0, -0.1 - (LENGTH - 0.1) / 2);
  const head = new THREE.ConeGeometry(0.03, 0.12, 5).rotateX(Math.PI / 2).translate(0, 0, -0.06);
  const parts = [paint(shaft, 0x3b2a1a), paint(head, 0xe6e9ef)];
  for (let i = 0; i < 3; i += 1) {
    const fin = new THREE.PlaneGeometry(0.17, 0.075).rotateY(Math.PI / 2).translate(0, 0.05, -LENGTH + 0.1).rotateZ((i * Math.PI * 2) / 3);
    parts.push(paint(fin, 0xffc62e));
  }
  return mergeGeometries(parts.map((p) => p.toNonIndexed()), false);
}

/** A downward arrowhead with a dark rim behind it, in the marker's own xy plane, y up. */
function markerGeometry(): THREE.BufferGeometry {
  const tri = (pts: readonly number[][], hex: number) => {
    const [r, g, b] = linear(hex);
    return { pos: pts.flat(), col: pts.flatMap(() => [r, g, b]) };
  };
  const shape = (k: number): number[][][] => [
    [[0, -0.55 * k], [-0.5 * k, 0.4 * k], [0, 0.08 * k]],
    [[0, -0.55 * k], [0, 0.08 * k], [0.5 * k, 0.4 * k]],
  ];
  const parts = [...shape(1.35).map((t) => tri(t.map(([x, y]) => [x!, y! - 0.06, 0]), 0x4a2a08)), ...shape(1).map((t) => tri(t.map(([x, y]) => [x!, y!, 0]), 0xffd24a))];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(parts.flatMap((p) => p.pos.map((v, i) => (i % 3 === 2 ? 0 : v))), 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(parts.flatMap((p) => p.col), 3));
  return g;
}

interface Stuck {
  used: boolean;
  until: number;
  actor: ActorId;
  role: BoneRole;
  bone: THREE.Bone | null;
  readonly local: THREE.Matrix4;
}

interface Spark {
  used: boolean;
  born: number;
  size: number;
  readonly at: THREE.Vector3;
}

export function createArrowView(scene: THREE.Scene, boneOf: (actor: ActorId, role: BoneRole) => THREE.Bone | null): ArrowView {
  const solid = (geometry: THREE.BufferGeometry, cap: number) => {
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), cap);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    return mesh;
  };
  const shape = arrowGeometry();
  const flying = solid(shape, FLY_CAP);
  const standing = solid(shape, STUCK_CAP);

  const trailGeo = new THREE.BufferGeometry();
  const trailPos = new Float32Array(TRAIL_CAP * VERTS_PER_TRAIL * 3);
  const trailCol = new Float32Array(TRAIL_CAP * VERTS_PER_TRAIL * 3);
  const trailIdx = new Uint16Array(TRAIL_CAP * INDICES_PER_TRAIL);
  const edge = linear(0xffa81c), core = linear(0xfff2c0);
  for (let t = 0; t < TRAIL_CAP; t += 1) {
    for (let v = 0; v < VERTS_PER_TRAIL; v += 1) trailCol.set(v < 6 ? edge : core, (t * VERTS_PER_TRAIL + v) * 3);
    for (let layer = 0; layer < 2; layer += 1) {
      const o = t * VERTS_PER_TRAIL + layer * 6;
      trailIdx.set([o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4, o + 3, o + 5, o + 4], t * INDICES_PER_TRAIL + layer * 12);
    }
  }
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3).setUsage(THREE.DynamicDrawUsage));
  trailGeo.setAttribute('color', new THREE.BufferAttribute(trailCol, 3));
  trailGeo.setIndex(new THREE.BufferAttribute(trailIdx, 1));
  const trails = new THREE.Mesh(trailGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));
  trails.frustumCulled = false;
  trails.visible = false;
  trails.matrixAutoUpdate = false;
  trails.renderOrder = 4;
  scene.add(trails);

  const sparks = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: starTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, forceSinglePass: true }),
    (SPARK_CAP + GLINT_CAP) * 2,
  );
  sparks.setColorAt(0, new THREE.Color());
  sparks.frustumCulled = false;
  sparks.visible = false;
  sparks.matrixAutoUpdate = false;
  // Over the marker: seen from behind him, an arrow flies along the line to its target, under the marker.
  sparks.renderOrder = 21;
  scene.add(sparks);

  const marker = new THREE.Mesh(markerGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide }));
  marker.frustumCulled = false;
  marker.visible = false;
  marker.matrixAutoUpdate = false;
  marker.renderOrder = 20;
  scene.add(marker);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.72, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.82, 0.35), transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
  ring.frustumCulled = false;
  ring.visible = false;
  ring.matrixAutoUpdate = false;
  ring.renderOrder = 19;
  scene.add(ring);

  const stuck: Stuck[] = Array.from({ length: STUCK_CAP }, () => ({ used: false, until: 0, actor: 0 as ActorId, role: 'chest', bone: null, local: new THREE.Matrix4() }));
  let stuckNext = 0;
  const sparkSlots: Spark[] = Array.from({ length: SPARK_CAP }, () => ({ used: false, born: 0, size: 0, at: new THREE.Vector3() }));
  let sparkNext = 0;
  const bornId = new Int32Array(TRAIL_CAP).fill(-1), bornAt = new Float32Array(TRAIL_CAP * 3), bornSeen = new Int32Array(TRAIL_CAP);
  let frameNo = 0;

  let lastTick = -1, clock = 0;
  const markerAt = new THREE.Vector3();
  let markerOn = false, markerLast = 0, markerZone = false;

  const fwd = new THREE.Vector3(0, 0, 1);
  const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), qz = new THREE.Quaternion();
  const m = new THREE.Matrix4(), world = new THREE.Matrix4(), inv = new THREE.Matrix4(), fat = new THREE.Matrix4();
  const one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), dir = new THREE.Vector3(), tail = new THREE.Vector3(), side = new THREE.Vector3(), toCam = new THREE.Vector3(), sc = new THREE.Vector3();
  const color = new THREE.Color();
  const counts = { flying: 0, stuck: 0, sparks: 0, marker: false };

  let unit = 0;
  let eyeAt = new THREE.Vector3();
  /** Metres that cover `px` CSS px at `at`'s distance from the eye. */
  const metres = (px: number, at: THREE.Vector3) => px * unit * at.distanceTo(eyeAt);
  const fatten = (out: THREE.Matrix4, s: number) => (s > 1 ? out.multiply(fat.makeScale(s, s, 1)) : out);

  const addStuck = (impact: WorldFrame['events'][number] & { kind: 'impact' }, now: number) => {
    const { at, dir: d, into } = impact.impact;
    dir.set(d[0], d[1], d[2]);
    q.setFromUnitVectors(fwd, dir);
    p.set(at[0] + d[0] * BURY, at[1] + d[1] * BURY, at[2] + d[2] * BURY);
    world.compose(p, q, one);
    const s = stuck[stuckNext]!;
    stuckNext = (stuckNext + 1) % STUCK_CAP;
    const bone = into === null ? null : boneOf(into.actor, into.bone);
    s.used = true;
    s.bone = bone;
    s.until = now + (bone ? BODY_S : WORLD_S);
    if (bone && into) {
      s.actor = into.actor;
      s.role = into.bone;
      inv.copy(bone.matrixWorld).invert();
      s.local.multiplyMatrices(inv, world);
    } else s.local.copy(world);
  };

  const addSpark = (at: readonly number[], size: number, now: number) => {
    const s = sparkSlots[sparkNext]!;
    sparkNext = (sparkNext + 1) % SPARK_CAP;
    s.used = true;
    s.born = now;
    s.size = size;
    s.at.set(at[0]!, at[1]!, at[2]!);
  };

  return {
    counts,
    draw(prev, cur, alpha, camera, heightPx) {
      frameNo += 1;
      const scale = cur.focus.scale;
      if (cur.tick < lastTick) {
        for (const s of stuck) s.used = false;
        for (const s of sparkSlots) s.used = false;
        clock = 0;
        markerOn = false;
      }
      if (cur.tick !== lastTick) {
        const fresh = cur.tick > lastTick;
        const seen = lastTick;
        lastTick = cur.tick;
        if (fresh) clock += DT * scale * (seen < 0 ? 1 : Math.min(cur.tick - seen, 4));
        // The shell may run two ticks between draws; the first of them is still `prev`.
        for (const f of fresh && seen >= 0 && prev.tick > seen ? [prev, cur] : [cur]) {
          for (const e of f.events) {
            if (e.kind !== 'impact' || !brothers(f, e.impact.owner)) continue;
            addStuck(e, clock);
            if (e.impact.into === null) continue;
            const target = e.impact.into.actor;
            const head = f.events.some((h) => h.kind === 'hit' && h.hit.to === target && h.hit.zone === 'head' && h.hit.by.actor === e.impact.owner);
            addSpark(e.impact.at, head ? 0.9 : 0.6, clock);
          }
        }
      }
      const now = clock - (1 - alpha) * DT * scale;
      unit = (2 * Math.tan((camera.fov * Math.PI) / 360)) / heightPx;
      const cp = camera.position;
      eyeAt = cp;

      let n = 0;
      let trailsN = 0;
      let inst = 0;
      for (const pr of cur.projectiles) {
        if (pr.faction !== 'ayodhya' || n >= FLY_CAP) continue;
        let was = pr;
        for (const x of prev.projectiles) if (x.id === pr.id) was = x;
        p.set(was.pos[0] + (pr.pos[0] - was.pos[0]) * alpha, was.pos[1] + (pr.pos[1] - was.pos[1]) * alpha, was.pos[2] + (pr.pos[2] - was.pos[2]) * alpha);
        dir.set(pr.vel[0], pr.vel[1], pr.vel[2]);
        const speed = dir.length();
        if (speed < 1e-3) continue;
        dir.divideScalar(speed);
        q.setFromUnitVectors(fwd, dir);
        const s = Math.max(1, metres(PX.shaft, p) / 0.032);
        flying.setMatrixAt(n, fatten(m.compose(p, q, one), s));
        n += 1;

        if (inst < GLINT_CAP * 2) {
          const g = Math.max(0.2, metres(PX.glint, p));
          sc.setScalar(g);
          sparks.setMatrixAt(inst, m.compose(p, camera.quaternion, sc));
          sparks.setColorAt(inst, color.setRGB(1, 0.8, 0.35));
          sc.setScalar(g * 0.5);
          sparks.setMatrixAt(inst + 1, m.compose(p, camera.quaternion, sc));
          sparks.setColorAt(inst + 1, color.setRGB(1, 1, 1));
          inst += 2;
        }

        let slot = -1;
        for (let i = 0; i < TRAIL_CAP; i += 1) if (bornId[i] === pr.id) slot = i;
        if (slot < 0) {
          slot = bornId.findIndex((id) => id < 0);
          if (slot < 0) continue;
          bornId[slot] = pr.id;
          bornAt.set(was.pos, slot * 3);
        }
        bornSeen[slot] = frameNo;
        const travelled = Math.hypot(p.x - bornAt[slot * 3]!, p.y - bornAt[slot * 3 + 1]!, p.z - bornAt[slot * 3 + 2]!);
        const away = p.distanceTo(cp);
        // Never back into the lens: the kill cam rides just behind the arrow.
        const len = Math.min(TRAIL_M, speed * TRAIL_S, travelled, away * 0.5);
        if (len < 0.05 || away < 1.8 || trailsN >= TRAIL_CAP) continue;
        tail.copy(p).addScaledVector(dir, -LENGTH);
        toCam.subVectors(cp, tail);
        side.crossVectors(dir, toCam);
        if (side.lengthSq() < 1e-8) continue;
        side.normalize();
        const w = Math.max(0.03, PX.trail * unit * away);
        const o = trailsN * VERTS_PER_TRAIL;
        for (let layer = 0; layer < 2; layer += 1) {
          const half = (layer === 0 ? w : w * 0.42) / 2;
          for (let row = 0; row < 3; row += 1) {
            const k = row === 0 ? 1 : row === 1 ? 0.6 : 0;
            const along = (row * len) / 2;
            for (let side2 = 0; side2 < 2; side2 += 1) {
              const sign = side2 === 0 ? -1 : 1;
              const i = (o + layer * 6 + row * 2 + side2) * 3;
              trailPos[i] = tail.x - dir.x * along + side.x * half * k * sign;
              trailPos[i + 1] = tail.y - dir.y * along + side.y * half * k * sign;
              trailPos[i + 2] = tail.z - dir.z * along + side.z * half * k * sign;
            }
          }
        }
        trailsN += 1;
      }
      for (let i = 0; i < TRAIL_CAP; i += 1) if (bornId[i]! >= 0 && bornSeen[i] !== frameNo) bornId[i] = -1;
      flying.count = n;
      flying.visible = n > 0;
      flying.instanceMatrix.needsUpdate = true;
      flying.matrixWorld.identity();
      trails.visible = trailsN > 0;
      trailGeo.setDrawRange(0, trailsN * INDICES_PER_TRAIL);
      trailGeo.getAttribute('position').needsUpdate = true;
      counts.flying = n;

      let k = 0;
      for (const s of stuck) {
        if (!s.used) continue;
        if (now >= s.until || (s.bone !== null && boneOf(s.actor, s.role) !== s.bone)) {
          s.used = false;
          continue;
        }
        if (s.bone) m.multiplyMatrices(s.bone.matrixWorld, s.local);
        else m.copy(s.local);
        p.setFromMatrixPosition(m);
        const f = Math.max(1, metres(PX.shaft, p) / 0.032);
        standing.setMatrixAt(k, fatten(m, f));
        k += 1;
      }
      standing.count = k;
      standing.visible = k > 0;
      standing.instanceMatrix.needsUpdate = true;
      counts.stuck = k;

      let sp = 0;
      const glints = inst;
      for (const s of sparkSlots) {
        if (!s.used) continue;
        const t = (now - s.born) / SPARK_S;
        if (t >= 1) {
          s.used = false;
          continue;
        }
        const size = Math.max(s.size, metres(PX.spark, s.at)) * (0.55 + 0.45 * t);
        const fade = 1 - t * t;
        sc.setScalar(size);
        sparks.setMatrixAt(glints + sp * 2, m.compose(s.at, camera.quaternion, sc));
        sparks.setColorAt(glints + sp * 2, color.setRGB(1.2 * fade, 0.95 * fade, 0.45 * fade));
        q2.copy(camera.quaternion).multiply(qz.setFromAxisAngle(fwd, Math.PI / 8));
        sc.setScalar(size * 0.55);
        sparks.setMatrixAt(glints + sp * 2 + 1, m.compose(s.at, q2, sc));
        sparks.setColorAt(glints + sp * 2 + 1, color.setRGB(fade, fade, fade));
        sp += 1;
      }
      sparks.count = glints + sp * 2;
      sparks.visible = sparks.count > 0;
      sparks.instanceMatrix.needsUpdate = true;
      if (sparks.instanceColor) sparks.instanceColor.needsUpdate = true;
      counts.sparks = sp;

      const target = cur.focus.mode === 'killcam' ? null : cur.hud.reticle.target;
      // Laxman's target shows as a ring under its feet; Ram's as the marker over its head.
      const feet = target === null || cur.hud.label.hero !== 'laxman' ? null : cur.actors.find((a) => a.id === target) ?? null;
      const was = feet === null ? null : prev.actors.find((a) => a.id === feet.id) ?? feet;
      ring.visible = feet !== null;
      if (feet !== null) {
        ring.position.set(was!.pos[0] + (feet.pos[0] - was!.pos[0]) * alpha, feet.pos[1] + 0.04, was!.pos[2] + (feet.pos[2] - was!.pos[2]) * alpha);
        ring.scale.setScalar(1 + Math.sin(now * 6) * 0.04);
        ring.updateMatrix();
        ring.matrixWorld.copy(ring.matrix);
      }
      const head = target === null || feet !== null ? null : boneOf(target, 'head');
      if (head === null) {
        markerOn = false;
        marker.visible = false;
      } else {
        const hx = head.matrixWorld.elements[12]!, hy = head.matrixWorld.elements[13]! + 0.5, hz = head.matrixWorld.elements[14]!;
        if (!markerOn) markerAt.set(hx, hy, hz);
        else markerAt.lerp(p.set(hx, hy, hz), 1 - Math.exp(-Math.min(Math.max(now - markerLast, 0), 0.1) / MARKER_GLIDE_S));
        markerOn = true;
        markerLast = now;
        markerZone = cur.hud.reticle.zone === 'head';
        p.copy(markerAt);
        p.y += Math.sin(now * 6) * 0.05;
        const size = Math.max(0.34, metres(PX.marker, p)) * (markerZone ? 1.2 : 1);
        marker.position.copy(p);
        marker.quaternion.copy(camera.quaternion);
        marker.scale.setScalar(size);
        marker.updateMatrix();
        marker.matrixWorld.copy(marker.matrix);
        const material = marker.material as THREE.MeshBasicMaterial;
        material.color.setScalar(markerZone ? 1.5 : 1);
        material.opacity = n > 0 ? MARKER_DIM : 1;
        marker.visible = true;
      }
      counts.marker = marker.visible;

      for (const mesh of [flying, standing, sparks]) mesh.matrixWorld.identity();
      trails.matrixWorld.identity();
    },
  };
}

/** Whether an actor in this frame is one of the brothers: their arrows are the heroes' arrows. */
function brothers(f: WorldFrame, id: number): boolean {
  return f.actors.find((a) => a.id === id)?.faction === 'ayodhya';
}
