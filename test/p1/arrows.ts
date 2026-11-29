import { parseCharacter, type Character } from '../../src/sim/character';
import { defineEncounter } from '../../src/sim/combat/encounter';
import { FOE_CLIPS } from '../../src/sim/combat/foe';
import type { ActorFrame, WorldEvent, WorldFrame } from '../../src/sim/combat/world';
import { createGame, type Game } from '../../src/sim/game';
import { createLatch, type Latch } from '../../src/sim/input';
import type { Vec3 } from '../../src/sim/math';
import type { StageDef } from '../../src/sim/stage';
import { createRenderer, type Renderer } from '../../src/render/renderer';
import panchavati from '../../src/stages/02-panchavati';
import gym from '../../src/stages/50-gym';
import { trainingTarget } from '../../src/mechanics/training-target';
import archer from '../../src/foes/archer';
import sword from '../../src/foes/sword';
import { createThumb, groundOf, heroOf } from '../f1/driver';

/**
 * Stills of the hero's arrows on the real world and renderer at 844x390, stepped tick by tick with scripted input.
 * `?shot=` is flight, flight.side, impact, stuck, marker, dodge or killcam; each runs to its moment, then draws it,
 * sometimes from a camera set for the still, and sets `window.__shot`. The extra draws and triangles are measured
 * as the stats at the moment minus the stats one tick before the first arrow.
 */
const W = 844, H = 390;
const SHOT = new URLSearchParams(location.search).get('shot') ?? 'flight';
const TIMEOUT = 60 * 40;

type Impact = Extract<WorldEvent, { kind: 'impact' }>['impact'];
const sub = (a: readonly number[], b: readonly number[]): Vec3 => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!];
const len = (a: readonly number[]) => Math.hypot(a[0]!, a[1]!, a[2]!);
const unit = (a: readonly number[]): Vec3 => { const l = len(a) || 1; return [a[0]! / l, a[1]! / l, a[2]! / l]; };
const round = (a: readonly number[]) => a.map((x) => +x.toFixed(2));
/** A horizontal unit vector at right angles to `d`. */
const beside = (d: readonly number[]): Vec3 => unit([-d[2]!, 0, d[0]!]);

async function character(file: string, clips: Parameters<typeof parseCharacter>[2]) {
  const [glb, sidecar] = await Promise.all([fetch(`/chars/${file}.glb`).then((r) => r.arrayBuffer()), fetch(`/chars/${file}.json`).then((r) => r.json())]);
  const r = await parseCharacter(glb, sidecar, clips);
  if (!r.ok) throw new Error(`${file}: ${JSON.stringify(r.errors)}`);
  return { glb, character: r.value as unknown as Character };
}

function stageOf(): { stage: StageDef; models: readonly string[] } {
  if (SHOT === 'dodge') {
    // Undying, so the shot runs until it dodges an arrow; Ram backs off when it closes, so he keeps shooting rather than swinging the staff.
    const squad = [{ category: { ...sword, vitals: { ...sword.vitals, health: 1e6 } }, at: [1, 12] as [number, number] }];
    return {
      stage: { ...panchavati, heroes: [panchavati.heroes[0]], spawn: { at: [3, -6], yaw: 0 }, encounter: defineEncounter({ waves: [{ name: 'one', trigger: { kind: 'start' }, spawns: squad }], checkpoints: [] }) },
      models: [sword.model],
    };
  }
  // Ram stands 30 m from the first target, so it is the nearest one he sees and the arrow is drawn at the phone's hardest distance.
  const standing = { ...gym, spawn: { at: [0, -8] as [number, number], yaw: 0 } };
  if (SHOT === 'killcam') return { stage: { ...standing, mechanics: [trainingTarget({ at: [0, 22] })] }, models: [archer.model] };
  return { stage: { ...standing, mechanics: gym.mechanics.slice(0, 4) }, models: [archer.model] };
}

async function main() {
  const { stage, models } = stageOf();
  const ram = await character('rama', stage.heroes[0].clips);
  const demons = new Map<string, { glb: ArrayBuffer; character: Character }>();
  for (const m of models) demons.set(m, await character(m, FOE_CLIPS));
  const game: Game = await createGame(stage, ram.character as never, [], new Map([...demons].map(([k, v]) => [k, v.character])));
  const canvas = document.getElementById('c') as HTMLCanvasElement;
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  const renderer: Renderer = await createRenderer(canvas, stage, game.world, ram, demons);
  renderer.resize(W, H);
  const latch: Latch = createLatch();
  const thumb = createThumb(latch);
  /** Within 6 m of the demon the stick backs him 4 m away from it. */
  const backOff = (f: WorldFrame) => {
    const me = groundOf(heroOf(f));
    const d = f.actors.find((a) => a.id !== f.hero && a.health > 0);
    const at = d === undefined ? null : groundOf(d);
    const gap = at === null ? Infinity : Math.hypot(me[0] - at[0], me[1] - at[1]);
    thumb(f, at === null || gap > 6 ? null : [me[0] + ((me[0] - at[0]) / gap) * 4, me[1] + ((me[1] - at[1]) / gap) * 4]);
  };

  const heroArrow = (f: WorldFrame) => f.projectiles.find((p) => p.owner === f.hero);
  const actor = (f: WorldFrame, id: number): ActorFrame | undefined => f.actors.find((a) => a.id === id);
  const impactOf = (f: WorldFrame, into: boolean): Impact | undefined => {
    for (const e of f.events) if (e.kind === 'impact' && e.impact.owner === f.hero && (e.impact.into !== null) === into) return e.impact;
    return undefined;
  };
  const drawn = (camera?: { eye: Vec3; target: Vec3; fovY: number }) => {
    const f = game.frames.cur;
    if (!camera) renderer.draw(game.frames, 1, f.cues);
    else renderer.draw({ prev: { ...game.frames.prev, camera }, cur: { ...f, camera } }, 1, []);
  };
  /** Fire taps: one at tick 20, or one every `period` ticks from there; the release is the next tick. */
  const period = SHOT === 'dodge' ? 54 : SHOT === 'killcam' ? 45 : Infinity;
  const taps = SHOT !== 'marker';
  const pad = (tick: number) => {
    if (!taps || tick < 20) return;
    const k = tick === 20 ? 0 : period === Infinity ? -1 : (tick - 20) % period;
    if (k === 0) latch.press('pad', 'fire');
    else if (k === 1) latch.release('pad', 'fire');
  };

  let baseline = renderer.stats();
  let firedAt = -1, target: number | null = null, born: Vec3 | null = null, start = 0;
  let impact: Impact | null = null, impactTick = -1, dodgeTick = -1, dodger = -1, dodged = -1, nearest = Infinity, killTick = -1;
  const facts: Record<string, unknown> = {};
  let done = false;

  for (let tick = 0; tick < TIMEOUT && !done; tick += 1) {
    pad(tick);
    if (SHOT === 'dodge') backOff(game.frames.cur);
    if (tick === 19) baseline = renderer.stats();
    game.tick(latch.frame(tick));
    const f = game.frames.cur;
    drawn();

    if (SHOT === 'marker') {
      if (target === null && f.hud.reticle.target !== null) { target = f.hud.reticle.target; start = tick; }
      if (target !== null && tick - start >= 30) {
        const t = actor(f, target)!, h = actor(f, f.hero)!;
        Object.assign(facts, { target, zone: f.hud.reticle.zone, distance: +len(sub(t.pos, h.pos)).toFixed(1) });
        done = true;
      }
      continue;
    }

    const arrow = heroArrow(f);
    if (arrow && firedAt < 0) {
      firedAt = tick;
      target = f.hud.reticle.target;
      born = [...arrow.pos] as Vec3;
    }
    if (SHOT === 'flight' || SHOT === 'flight.side') {
      const t = target === null ? undefined : actor(f, target);
      if (arrow && t && born && len(sub(arrow.pos, t.pos)) <= 0.6 * len(sub(born, t.pos))) {
        Object.assign(facts, { target, arrow: round(arrow.pos), speed: +len(arrow.vel).toFixed(1), distanceToTarget: +len(sub(arrow.pos, t.pos)).toFixed(1) });
        done = true;
      }
    } else if (SHOT === 'impact' || SHOT === 'stuck') {
      const hit = impactOf(f, true);
      if (hit && !impact) { impact = hit; impactTick = tick; }
      if (impact && (SHOT === 'impact' || tick - impactTick >= 60)) {
        const a = actor(f, impact.into!.actor);
        Object.assign(facts, { bone: impact.into!.bone, at: round(impact.at), dir: round(impact.dir), actorAt: a ? round(a.pos) : null, impactTick });
        done = true;
      }
    } else if (SHOT === 'dodge') {
      for (const e of f.events) if (e.kind === 'dodge' && dodgeTick < 0) { dodgeTick = tick; dodger = e.actor; dodged = e.projectile; }
      // The tick the dodged arrow passes him: its ground distance to him stops shrinking.
      const p = f.projectiles.find((q) => q.id === dodged), a = actor(f, dodger);
      if (dodgeTick >= 0 && p && a) {
        const d = Math.hypot(p.pos[0] - a.pos[0], p.pos[2] - a.pos[2]);
        if (d > nearest + 1e-6 || d < 0.9) {
          Object.assign(facts, { dodger, dodgeTick, ticksSinceDodge: tick - dodgeTick, arrowFromHim: +d.toFixed(2), dodgerMove: a.move });
          done = true;
        }
        nearest = Math.min(nearest, d);
      }
    } else if (SHOT === 'killcam') {
      if (f.focus.mode === 'killcam' && killTick < 0) killTick = tick;
      if (killTick >= 0 && (tick - killTick >= 10 || !heroArrow(f))) {
        Object.assign(facts, { killTick, arrowInAir: heroArrow(f) !== undefined, mode: f.focus.mode });
        done = true;
      }
    }
  }
  if (!done) {
    (window as unknown as { __shot: unknown }).__shot = { ok: false, error: SHOT === 'dodge' ? 'no dodge' : SHOT === 'killcam' ? 'no killcam' : `${SHOT}: never happened` };
    return;
  }

  const f = game.frames.cur;
  const arrow = heroArrow(f);
  let camera: { eye: Vec3; target: Vec3; fovY: number } | undefined;
  if (SHOT === 'flight.side' && arrow) {
    const d = unit(arrow.vel), s = beside(d);
    camera = { eye: [arrow.pos[0] + s[0] * 3, arrow.pos[1] + 0.3, arrow.pos[2] + s[2] * 3], target: [...arrow.pos] as Vec3, fovY: 0.8 };
  } else if (SHOT === 'impact' && impact) {
    const s = beside(impact.dir);
    camera = { eye: [impact.at[0] + s[0] * 2.2, impact.at[1] + 0.2, impact.at[2] + s[2] * 2.2], target: [...impact.at] as Vec3, fovY: 0.7 };
  } else if (SHOT === 'stuck' && impact) {
    const a = actor(f, impact.into!.actor)!, s = beside(impact.dir);
    camera = { eye: [a.pos[0] + s[0] * 2.6, a.pos[1] + 1.3, a.pos[2] + s[2] * 2.6], target: [a.pos[0], a.pos[1] + 1.1, a.pos[2]], fovY: 0.7 };
  } else if (SHOT === 'dodge') {
    const a = actor(f, dodger)!, h = actor(f, f.hero)!, s = beside(sub(a.pos, h.pos)), back = unit(sub(h.pos, a.pos));
    const p = f.projectiles.find((q) => q.id === dodged);
    const mid: Vec3 = p ? [(a.pos[0] + p.pos[0]) / 2, a.pos[1] + 1.2, (a.pos[2] + p.pos[2]) / 2] : [a.pos[0], a.pos[1] + 1.1, a.pos[2]];
    camera = { eye: [mid[0] + s[0] * 3.4 + back[0] * 1.6, a.pos[1] + 1.6, mid[2] + s[2] * 3.4 + back[2] * 1.6], target: mid, fovY: 0.8 };
  }
  drawn(camera);
  const stats = renderer.stats();
  (window as unknown as { __shot: unknown }).__shot = {
    ok: true, label: SHOT, tick: f.tick, ...facts,
    calls: stats.drawCalls, triangles: stats.triangles,
    addedCalls: stats.drawCalls - baseline.drawCalls, addedTriangles: stats.triangles - baseline.triangles,
  };
}

main().catch((e: unknown) => {
  (window as unknown as { __shot: unknown }).__shot = { ok: false, error: String(e instanceof Error ? e.stack : e) };
});
