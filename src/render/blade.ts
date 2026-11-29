import * as THREE from 'three';
import type { ActorId } from '../sim/combat/actor';
import type { WorldFrame } from '../sim/combat/world';

/**
 * Laxman's sword, seen: the Lakshman Rekha's ring of light, a spark where a brother's blow lands, the parry's flash,
 * the finisher's white-gold streak and the ash and embers it leaves. It reads WorldFrames only; every effect runs on
 * world time, so the hit-stop and the kill cam slow it with the fight.
 */
export interface BladeView {
  draw(prev: WorldFrame, cur: WorldFrame, alpha: number, camera: THREE.PerspectiveCamera): void;
}

const GOLD = new THREE.Color(1.0, 0.78, 0.32);
const WHITE_GOLD = new THREE.Color(1.0, 0.94, 0.75);
const EMBER = new THREE.Color(1.0, 0.45, 0.12);
const ASH = new THREE.Color(0.33, 0.3, 0.28);
const DT = 1 / 60;

/** The rekha rises over RISE world seconds, drawn round from one point, and fades over its last FALL. */
const RISE = 0.35, FALL = 0.6;
/** Seconds each effect lives, world time. */
const LIFE = { spark: 0.22, parry: 0.4, streak: 0.4, ember: 1.6 } as const;
const SPARKS = 24, EMBERS = 160;

/** The renderer's scene does not update world matrices on its own: each mesh here is a root, so its matrix is its world. */
const place = (o: THREE.Object3D) => {
  o.updateMatrix();
  o.matrixWorld.copy(o.matrix);
};

const additive = (color: THREE.Color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });

/** A four-pointed star on a quad, white-hot at its centre: a spark, or the parry's flash. */
function starMaterial(color: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    uniforms: { uCol: { value: new THREE.Vector3(color.r, color.g, color.b) }, uK: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uCol; uniform float uK; varying vec2 vUv;
      void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p); float a = atan(p.y, p.x);
        float star = smoothstep(1.0, 0.0, r * (1.0 + 0.7 * abs(sin(a * 2.0)))); float core = smoothstep(0.35, 0.0, r);
        gl_FragColor = vec4((uCol * 1.6 + vec3(core)) * star * star * uK, 1.0); }`,
  });
}

export function createBladeView(scene: THREE.Scene): BladeView {
  // The rekha: a bright line on the ground and a wall of light over it, fading as it rises. One of each per ward.
  const wardMeshes = new Map<number, { line: THREE.Mesh; wall: THREE.Mesh; glow: THREE.Mesh }>();
  const wallMaterial = () => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uCol: { value: new THREE.Vector3(GOLD.r, GOLD.g, GOLD.b) }, uK: { value: 0 }, uTime: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uCol; uniform float uK; uniform float uTime; varying vec2 vUv;
      void main(){ float h = vUv.y; float fall = pow(1.0 - h, 2.2);
        float strands = 0.55 + 0.45 * sin(vUv.x * 150.0 + uTime * 2.0) * sin(vUv.x * 37.0 - uTime * 1.3);
        gl_FragColor = vec4(uCol * fall * (0.35 + 0.65 * strands) * 0.9 * uK, 1.0); }`,
  });
  const ward = (id: number, radius: number, height: number) => {
    const line = new THREE.Mesh(new THREE.RingGeometry(radius - 0.09, radius + 0.09, 96, 1).rotateX(-Math.PI / 2), additive(WHITE_GOLD));
    const glow = new THREE.Mesh(new THREE.RingGeometry(radius - 0.45, radius + 0.45, 96, 1).rotateX(-Math.PI / 2), additive(GOLD, 0.35));
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 96, 1, true).translate(0, height / 2, 0), wallMaterial());
    for (const m of [line, glow, wall]) {
      m.frustumCulled = false;
      m.renderOrder = 15;
      scene.add(m);
    }
    const w = { line, wall, glow };
    wardMeshes.set(id, w);
    return w;
  };

  // Sparks and the parry's flash: billboards from one pool, each with its own birth and size.
  const sparkGeo = new THREE.PlaneGeometry(1, 1);
  const sparks = Array.from({ length: SPARKS }, () => {
    const m = new THREE.Mesh(sparkGeo, starMaterial(WHITE_GOLD));
    m.visible = false;
    m.frustumCulled = false;
    m.renderOrder = 1002;
    scene.add(m);
    return { m, born: -1, life: 0, size: 0, used: false };
  });
  let nextSpark = 0;
  const spark = (at: readonly number[], size: number, life: number, color: THREE.Color, now: number) => {
    const s = sparks[nextSpark++ % SPARKS]!;
    s.m.position.set(at[0]!, at[1]!, at[2]!);
    (s.m.material as THREE.ShaderMaterial).uniforms.uCol!.value.set(color.r, color.g, color.b);
    Object.assign(s, { born: now, life, size, used: true });
  };
  // The parry also throws a ring out on the ground.
  const parryRing = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2), additive(WHITE_GOLD));
  parryRing.visible = false;
  parryRing.frustumCulled = false;
  scene.add(parryRing);
  let parryAt = -1;

  // The finisher's streak: a flat arc of white-gold at neck height, swept round in front of him.
  const streak = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.35, 40, 1, -Math.PI * 0.45, Math.PI * 0.9).rotateX(-Math.PI / 2), additive(WHITE_GOLD));
  streak.visible = false;
  streak.frustumCulled = false;
  streak.renderOrder = 16;
  scene.add(streak);
  let streakAt = -1;

  // Ash and embers where a finisher's cut killed: points rising and spreading, embers bright, ash dark.
  const emberPos = new Float32Array(EMBERS * 3), emberCol = new Float32Array(EMBERS * 3);
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
  emberGeo.setAttribute('color', new THREE.BufferAttribute(emberCol, 3));
  const embers = new THREE.Points(emberGeo, new THREE.PointsMaterial({ size: 0.09, vertexColors: true, transparent: true, depthWrite: false }));
  embers.frustumCulled = false;
  embers.visible = false;
  scene.add(embers);
  let burst: { at: readonly number[]; born: number; seeds: Float32Array } | null = null;

  let clock = 0, lastTick = -1;
  const seen = new Set<string>();

  return {
    draw(prev, cur, alpha, camera) {
      if (cur.tick < lastTick) {
        clock = 0;
        seen.clear();
      }
      if (cur.tick !== lastTick) {
        clock += cur.tick > lastTick && lastTick >= 0 ? DT * cur.focus.scale * Math.min(cur.tick - lastTick, 4) : 0;
        lastTick = cur.tick;
        const brothers = new Set<ActorId>(cur.actors.filter((a) => a.faction === 'ayodhya').map((a) => a.id));
        for (const f of prev.tick >= 0 ? [prev, cur] : [cur]) {
          for (const e of f.events) {
            const key = `${f.tick}:${e.kind}:${e.kind === 'hit' ? `${e.hit.by.instance}:${e.hit.to}:${e.hit.part}` : e.kind === 'parry' ? e.to : ''}`;
            if (seen.has(key)) continue;
            seen.add(key);
            if (e.kind === 'hit' && brothers.has(e.hit.by.actor) && !brothers.has(e.hit.to)) {
              const heavy = e.hit.reaction !== 'flinch';
              spark(e.hit.at, heavy ? 0.95 : 0.6, LIFE.spark, heavy ? WHITE_GOLD : GOLD, clock);
              if (e.hit.lethal && e.hit.by.move === 'finisherCut') {
                const by = f.actors.find((a) => a.id === e.hit.by.actor);
                if (by) {
                  streak.position.set(by.pos[0], by.pos[1] + 1.62, by.pos[2]);
                  streak.rotation.set(0, by.yaw, 0);
                  streakAt = clock;
                }
                const victim = f.actors.find((a) => a.id === e.hit.to);
                if (victim) burst = { at: victim.pos, born: clock, seeds: Float32Array.from({ length: EMBERS * 4 }, () => Math.random()) };
              }
            } else if (e.kind === 'parry') {
              const d = f.actors.find((a) => a.id === e.by.actor), a = f.actors.find((x) => x.id === e.to);
              if (d && a) {
                const mid = [d.pos[0] * 0.65 + a.pos[0] * 0.35, d.pos[1] + 1.35, d.pos[2] * 0.65 + a.pos[2] * 0.35];
                spark(mid, 1.9, LIFE.parry, WHITE_GOLD, clock);
                parryRing.position.set(d.pos[0], d.pos[1] + 0.05, d.pos[2]);
                parryAt = clock;
              }
            }
          }
        }
        if (seen.size > 512) seen.clear();
      }
      const now = clock - (1 - alpha) * DT * cur.focus.scale;

      // The wards.
      const live = new Set<number>();
      for (const w of cur.wards) {
        live.add(w.id);
        const m = wardMeshes.get(w.id) ?? ward(w.id, w.radius, w.height);
        const k = Math.min(1, w.age / RISE) * Math.min(1, w.left / FALL);
        for (const x of [m.line, m.glow, m.wall]) x.position.set(w.at[0], w.at[1] + 0.04, w.at[2]);
        // Drawn round from one point as it rises: the line's sweep grows with the rise.
        const sweep = Math.min(1, w.age / RISE);
        m.line.scale.set(1, 1, 1);
        (m.line.material as THREE.MeshBasicMaterial).opacity = k;
        (m.glow.material as THREE.MeshBasicMaterial).opacity = 0.35 * k * (0.85 + 0.15 * Math.sin(now * 5));
        m.line.rotation.y = -sweep * Math.PI * 2;
        for (const x of [m.line, m.glow, m.wall]) place(x);
        const u = (m.wall.material as THREE.ShaderMaterial).uniforms;
        u.uK!.value = k * sweep;
        u.uTime!.value = now;
      }
      for (const [id, m] of wardMeshes) {
        if (live.has(id)) continue;
        for (const x of [m.line, m.glow, m.wall]) {
          scene.remove(x);
          x.geometry.dispose();
          (x.material as THREE.Material).dispose();
        }
        wardMeshes.delete(id);
      }

      for (const s of sparks) {
        const age = now - s.born;
        s.m.visible = s.used && age >= 0 && age < s.life;
        if (!s.m.visible) continue;
        const k = 1 - age / s.life;
        s.m.quaternion.copy(camera.quaternion);
        s.m.scale.setScalar(s.size * (0.6 + 0.6 * (1 - k)));
        place(s.m);
        (s.m.material as THREE.ShaderMaterial).uniforms.uK!.value = k;
      }
      const pk = (now - parryAt) / LIFE.parry;
      parryRing.visible = parryAt >= 0 && pk >= 0 && pk < 1;
      if (parryRing.visible) {
        parryRing.scale.setScalar(0.6 + pk * 2.4);
        place(parryRing);
        (parryRing.material as THREE.MeshBasicMaterial).opacity = 1 - pk;
      }
      const sk = (now - streakAt) / LIFE.streak;
      streak.visible = streakAt >= 0 && sk >= 0 && sk < 1;
      if (streak.visible) {
        (streak.material as THREE.MeshBasicMaterial).opacity = 1 - sk * sk;
        place(streak);
      }

      embers.visible = burst !== null && now - burst.born < LIFE.ember;
      if (embers.visible && burst !== null) {
        // A draw between ticks can fall just before the burst's tick: its age starts at zero, not below.
        const t = Math.max(0, now - burst.born), k = t / LIFE.ember;
        for (let i = 0; i < EMBERS; i += 1) {
          const r = burst.seeds[i * 4]!, a = burst.seeds[i * 4 + 1]! * Math.PI * 2, h = burst.seeds[i * 4 + 2]!, hot = burst.seeds[i * 4 + 3]! < 0.45;
          const out = (0.25 + r * 1.1) * Math.sqrt(t) * 1.4;
          emberPos[i * 3] = burst.at[0]! + Math.cos(a) * out;
          emberPos[i * 3 + 1] = burst.at[1]! + 0.2 + h * 1.6 + t * (hot ? 1.1 : 0.5);
          emberPos[i * 3 + 2] = burst.at[2]! + Math.sin(a) * out;
          const c = hot ? EMBER : ASH;
          const fade = hot ? 1 - k : 1 - k * 0.7;
          emberCol[i * 3] = c.r * fade;
          emberCol[i * 3 + 1] = c.g * fade;
          emberCol[i * 3 + 2] = c.b * fade;
        }
        emberGeo.attributes.position!.needsUpdate = true;
        emberGeo.attributes.color!.needsUpdate = true;
      }
    },
  };
}
