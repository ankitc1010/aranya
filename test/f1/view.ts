import * as THREE from 'three';
import lights from '../../src/look/lights.json';
import { parseCharacter, type Character } from '../../src/sim/character';
import type { ActorId } from '../../src/sim/combat/actor';
import { FOE_CLIPS, type AttackDef, type CategoryDef } from '../../src/sim/combat/foe';
import type { ActorFrame, WorldEvent, WorldFrame } from '../../src/sim/combat/world';
import { DT, type Vec3 } from '../../src/sim/math';
import { createPose, sampleClip, type Pose } from '../../src/sim/pose';
import { createEncounterView } from '../../src/render/encounter';
import { aimSun, createSun } from '../../src/render/renderer';
import { createSky, updateSky } from '../../src/render/sky';
import { parseFilmLight, toonMaterial, toonShared, updateToonView } from '../../src/render/toon';
import panchavati from '../../src/stages/02-panchavati';
import brute from '../../src/foes/brute';
import archer from '../../src/foes/archer';
import spear from '../../src/foes/spear';
import sword from '../../src/foes/sword';

/**
 * The encounter view on synthetic world frames, for stills before the engine can drive it. `?shot=lineup` stands the four
 * categories side by side; `?shot=<category>.<attack>.<telegraph|active>` plays one attack up to that moment against a
 * stand-in marker for Ram; `?shot=arena` shows the Panchavati blocks. Sets `window.__shot` when the frame is drawn.
 */
const CATS: readonly CategoryDef<string>[] = [brute, archer, spear, sword];
const HERO = 1 as ActorId;
const params = new URLSearchParams(location.search);
const shot = params.get('shot') ?? 'lineup';
const W = Number(params.get('w') ?? 844), H = Number(params.get('h') ?? 390);
const LIGHT = (params.get('light') ?? panchavati.light) as typeof panchavati.light;

type FoeCharacter = Character<typeof FOE_CLIPS>;

async function character(file: string): Promise<{ glb: ArrayBuffer; character: FoeCharacter }> {
  const [glb, sidecar] = await Promise.all([fetch(`/chars/${file}.glb`).then((r) => r.arrayBuffer()), fetch(`/chars/${file}.json`).then((r) => r.json())]);
  const r = await parseCharacter(glb, sidecar, FOE_CLIPS);
  if (!r.ok) throw new Error(`${file}: ${JSON.stringify(r.errors)}`);
  return { glb, character: r.value };
}

/** The film's one attack clip stretched over an attack's phases, so a still shows the swing near where the phase is. */
function attackPose(c: FoeCharacter, a: AttackDef, t: number, out: Pose): void {
  const clip = c.clips.attack, hit = clip.events.hit ?? clip.events.release ?? clip.duration * 0.6;
  const at = t < a.windup ? (t / a.windup) * hit * 0.92 : t < a.windup + a.active ? hit : hit + ((t - a.windup - a.active) / a.recover) * (clip.duration - hit);
  sampleClip(clip, Math.min(at, clip.duration), out);
}

function frame(tick: number, actors: readonly ActorFrame[], events: readonly WorldEvent[], projectiles: WorldFrame['projectiles'] = []): WorldFrame {
  return { tick, hero: HERO, actors, projectiles, camera: { eye: [0, 0, 0], target: [0, 0, 1], fovY: 0.9 }, focus: { scale: 1, meter: 0, mode: 'real' }, cues: [], props: new Map(), events, hud: undefined as never };
}

async function main() {
  const light = parseFilmLight(lights, LIGHT);
  const shared = toonShared(light);
  const canvas = document.getElementById('c') as HTMLCanvasElement;
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  const gl = new THREE.WebGLRenderer({ canvas, antialias: true });
  gl.setPixelRatio(1);
  gl.setSize(W, H, false);
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = THREE.PCFShadowMap;
  shared.res.value.set(W, H);
  const scene = new THREE.Scene();
  scene.matrixWorldAutoUpdate = false;
  const camera = new THREE.PerspectiveCamera(50, W / H, 0.1, 200);
  const sun = createSun();
  scene.add(sun, sun.target);
  const sky = createSky(light);
  scene.add(sky);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), toonMaterial(light, { rim: false }));
  (ground.material as THREE.MeshLambertMaterial).color.setRGB(0.32, 0.27, 0.16, THREE.SRGBColorSpace);
  ground.receiveShadow = true;
  scene.add(ground);
  ground.updateMatrixWorld(true);

  const chars = new Map(await Promise.all(CATS.map(async (c) => [c.model, await character(c.model)] as const)));
  const view = await createEncounterView(scene, chars, shot === 'arena' ? panchavati.arena! : null, light);
  const marker = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 1.1, 4, 10).translate(0, 0.85, 0), toonMaterial(light));
  (marker.material as THREE.MeshLambertMaterial).color.setRGB(0.15, 0.3, 0.75, THREE.SRGBColorSpace);
  marker.castShadow = true;
  scene.add(marker);

  const actor = (id: number, c: CategoryDef<string>, pos: Vec3, yaw: number, move: string, pose: Pose): ActorFrame => ({ id: id as ActorId, faction: 'rakshasa', file: c.model, pos, yaw, pose, face: 'neutral', move, health: c.vitals.health });
  const heroFrame = (pos: Vec3): ActorFrame => ({ id: HERO, faction: 'ayodhya', file: 'rama', pos, yaw: Math.PI, pose: createPose(1), face: 'neutral', move: '', health: 100 });
  let label = shot, look: Vec3 = [0, 0.9, 0], eye: Vec3 = [0, 2.5, 8];

  if (shot === 'lineup' || shot === 'arena') {
    const fs = CATS.map((c, k) => {
      const p = createPose(chars.get(c.model)!.character.rig.names.length);
      sampleClip(chars.get(c.model)!.character.clips.idle, 0.4, p);
      return actor(10 + k, c, shot === 'arena' ? [-4 + k * 2.6, 0, 11] : [3.9 - k * 2.6, 0, 0], Math.PI, 'idle', p);
    });
    view.draw(frame(0, fs, []), frame(0, fs, []), 1);
    marker.visible = false;
    if (shot === 'arena') { look = [0, 0.8, 10]; eye = [5, 6, -10]; label = 'Panchavati arena: logs, boulders, the ashram walls'; }
    else { look = [0, 1, 0]; eye = [0, 1.6, -6.2]; label = 'brute, archer, spear, sword'; }
  } else {
    const [cid, aid, phase] = shot.split('.');
    const c = CATS.find((x) => x.id === cid)!;
    const a = c.attacks.find((x) => x.id === aid)!;
    const ch = chars.get(c.model)!.character;
    const d = Math.min((a.range[0] + a.range[1]) / 2, a.hits[0].shape.kind === 'missile' ? 9 : 6.5);
    const heroAt: Vec3 = [0, 0, -d];
    marker.position.set(...heroAt);
    marker.updateMatrixWorld(true);
    const target = phase === 'telegraph' ? a.windup - a.telegraph.lead * 0.4 : a.windup + a.active * 0.5;
    const body = (a.track ?? 'body') === 'body';
    const pose = createPose(ch.rig.names.length);
    let prev = frame(0, [actor(10, c, [0, 0, 0], Math.PI, 'idle', pose), heroFrame(heroAt)], []);
    for (let tick = 1; tick * DT <= target + 1e-9; tick += 1) {
      const t = (tick - 1) * DT;
      attackPose(ch, a, t, pose);
      const lunge = a.drive?.kind === 'lunge' && t > a.windup ? Math.min(1, (t - a.windup) / a.active) * a.drive.distance * 0.5 : 0;
      const events: WorldEvent[] = tick === 1 ? [{ kind: 'attack', actor: 10 as ActorId, move: a.id, instance: 1 }] : [];
      const shotLive = a.hits[0].shape.kind === 'missile' && t >= a.windup;
      const flying: WorldFrame['projectiles'] = shotLive ? [{ id: 1, owner: 10 as ActorId, faction: 'rakshasa', kind: a.hits[0].shape.kind === 'missile' ? a.hits[0].shape.projectile.kind : 'dart', pos: [-0.3, 1.4, -Math.min(d - 1, 1 + (t - a.windup) * 30)], vel: [0, 0, -30] }] : [];
      const cur = frame(tick, [actor(10, c, [0, 0, -lunge], Math.PI, body ? a.id : 'idle', pose), heroFrame(heroAt)], events, flying);
      view.draw(prev, cur, 1);
      prev = cur;
    }
    look = [0, 0.8, -d * 0.35];
    eye = [2.2 + d * 0.15, 2.6 + d * 0.15, -d - 3.2];
    label = `${c.id} ${a.id}: ${phase} (${a.telegraph.cue}, ${a.counter})`;
  }

  camera.position.set(...eye);
  camera.lookAt(...look);
  camera.updateMatrixWorld();
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  aimSun(sun, light, look);
  updateToonView(light, camera);
  updateSky(sky, camera);
  shared.time.value = 1.3;
  gl.render(scene, camera);
  document.getElementById('label')!.textContent = label;
  const sprites: { visible: boolean; at: number[]; scale: number }[] = [];
  scene.traverse((o) => { if ((o as THREE.Sprite).isSprite) sprites.push({ visible: o.visible, at: o.matrixWorld.elements.slice(12, 15).map((x) => +x.toFixed(2)), scale: +o.scale.x.toFixed(2) }); });
  (window as unknown as { __shot: unknown }).__shot = { ok: true, label, gpuBytes: view.gpuBytes, calls: gl.info.render.calls, triangles: gl.info.render.triangles, sprites };
}

main().catch((e: unknown) => {
  (window as unknown as { __shot: unknown }).__shot = { ok: false, error: String(e instanceof Error ? e.stack : e) };
});
