import { parseCharacter, type Character } from '../../src/sim/character';
import { defineEncounter } from '../../src/sim/combat/encounter';
import { FOE_CLIPS, type CategoryDef } from '../../src/sim/combat/foe';
import type { WorldFrame } from '../../src/sim/combat/world';
import { createGame } from '../../src/sim/game';
import { createLatch } from '../../src/sim/input';
import type { Vec2, Vec3 } from '../../src/sim/math';
import type { StageDef } from '../../src/sim/stage';
import { createRenderer } from '../../src/render/renderer';
import panchavati from '../../src/stages/02-panchavati';
import brute from '../../src/foes/brute';
import archer from '../../src/foes/archer';
import spear from '../../src/foes/spear';
import sword from '../../src/foes/sword';
import { busyHero, coverFacing, createThumb, groundOf, heroOf } from './driver';

/**
 * Stills of the real world: the engine, the real models and the real renderer, stepped tick by tick. `?shot=<category>.
 * <attack>.<telegraph|active>` plays one demon of that category against the gates' busy hero until the attack starts, then
 * draws every tick to that moment of it; `?shot=flank` plays the flank gate's squad until the flank and 1.5 s more. The
 * camera is set for the still: over the hero's shoulder onto the attacker, or high behind his cover for the flank. Sets
 * `window.__shot` when drawn.
 */
const CATS: Readonly<Record<string, CategoryDef<string>>> = { brute, archer, spear, sword };
const W = 844, H = 390;
const shot = new URLSearchParams(location.search).get('shot') ?? 'brute.slam.telegraph';

async function character(file: string, clips: Parameters<typeof parseCharacter>[2]) {
  const [glb, sidecar] = await Promise.all([fetch(`/chars/${file}.glb`).then((r) => r.arrayBuffer()), fetch(`/chars/${file}.json`).then((r) => r.json())]);
  const r = await parseCharacter(glb, sidecar, clips);
  if (!r.ok) throw new Error(`${file}: ${JSON.stringify(r.errors)}`);
  return { glb, character: r.value as unknown as Character };
}

const dist = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

async function main() {
  const flank = shot === 'flank';
  const [cid, move, phase] = shot.split('.');
  const squad = flank
    ? [{ category: brute, at: [-3, 15] as Vec2 }, { category: sword, at: [3, 16] as Vec2 }, { category: archer, at: [-5, 22] as Vec2 }, { category: spear, at: [5, 20] as Vec2 }]
    : [{ category: CATS[cid!]!, at: [1, 12] as Vec2 }];
  const stage: StageDef = { ...panchavati, spawn: { at: [3, -6], yaw: 0 }, encounter: defineEncounter({ waves: [{ name: 'squad', trigger: { kind: 'start' }, spawns: squad }], checkpoints: [] }) };
  const ram = await character('rama', panchavati.hero.clips);
  const demons = new Map<string, { glb: ArrayBuffer; character: Character }>();
  for (const m of new Set(squad.map((s) => s.category.model))) demons.set(m, await character(m, FOE_CLIPS));
  const game = await createGame(stage, ram.character as never, [], new Map([...demons].map(([k, v]) => [k, v.character])));
  const canvas = document.getElementById('c') as HTMLCanvasElement;
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  const renderer = await createRenderer(canvas, stage, game.world, ram, demons);
  renderer.resize(W, H);
  const latch = createLatch();
  const thumb = createThumb(latch);
  const post = coverFacing(game.cover, [-0.5, 6.2], [0, 18]);
  const busy = busyHero(game.cover, latch, [3, -2], [-0.5, 6.2]);
  const drive = (f: WorldFrame, t: number) => (flank ? thumb(f, [post.at[0], post.at[2]], 0.1, 0.6) : busy(f, t));

  let start: { tick: number; actor: number } | null = null, end = Infinity, drawing = false;
  const attack = flank ? null : CATS[cid!]!.attacks.find((a) => a.id === move)!;
  for (let tick = 0; tick < 60 * 400 && tick <= end; tick += 1) {
    drive(game.frames.cur, tick / 60);
    game.tick(latch.frame(tick));
    const f = game.frames.cur;
    if (!start) {
      for (const e of f.events) {
        if (attack && e.kind === 'attack' && e.move === attack.id) start = { tick, actor: e.actor };
        if (flank && e.kind === 'flank') start = { tick, actor: e.actor };
      }
      if (start) {
        const at = attack ? (phase === 'telegraph' ? attack.windup - attack.telegraph.lead * 0.4 : attack.windup + attack.active * 0.5) : 1.5;
        end = tick + Math.round(at * 60);
        drawing = true;
      }
    }
    if (drawing && tick < end) renderer.draw(game.frames, 1, f.cues);
  }
  if (!start) throw new Error(`${shot}: never happened in 400 s`);

  const f = game.frames.cur;
  const hero = heroOf(f);
  const foe = f.actors.find((a) => a.id === start!.actor) ?? hero;
  const h = groundOf(hero), d = groundOf(foe);
  let eye: Vec3, target: Vec3;
  if (flank) {
    const c: Vec2 = [post.at[0], post.at[2]];
    eye = [c[0] - 3.5, 6.5, c[1] - 6.5];
    target = [c[0] - 0.5, 0.6, c[1] + 1.5];
  } else {
    const len = Math.max(dist(h, d), 0.5), ux = (d[0] - h[0]) / len, uz = (d[1] - h[1]) / len;
    const back = 2.6 + len * 0.3, side = 2.4 + len * 0.15;
    eye = [h[0] - ux * back - uz * side, hero.pos[1] + 2 + len * 0.08, h[1] - uz * back + ux * side];
    const k = len > 6 ? 0.6 : 0.5;
    target = [h[0] + (d[0] - h[0]) * k, foe.pos[1] + 0.9, h[1] + (d[1] - h[1]) * k];
  }
  const camera = { eye, target, fovY: 0.95 };
  const framed = { prev: { ...game.frames.prev, camera }, cur: { ...f, camera } };
  renderer.draw(framed, 1, []);
  (window as unknown as { __shot: unknown }).__shot = { ok: true, label: shot, tick: f.tick, startTick: start.tick, actor: start.actor, distance: +dist(h, d).toFixed(2), heroAt: h.map((x) => +x.toFixed(1)), foeAt: d.map((x) => +x.toFixed(1)), foeMove: foe.move, foeUpper: foe.upper ?? null };
}

main().catch((e: unknown) => {
  (window as unknown as { __shot: unknown }).__shot = { ok: false, error: String(e instanceof Error ? e.stack : e) };
});
