import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import gymStage from '../../src/stages/50-gym';
import { trainingTarget } from '../../src/mechanics/training-target';
import { parseCharacter, type Character } from '../../src/sim/character';
import { createGame, heroOf, type Game } from '../../src/sim/game';
import { createLatch, type Button, type Latch } from '../../src/sim/input';
import { FOE_CLIPS } from '../../src/sim/combat/foe';
import { defineStage, type StageDef } from '../../src/sim/stage';
import type { WorldFrame } from '../../src/sim/combat/world';
import type { Vec2 } from '../../src/sim/math';

/** Ram's kit on the real world, C1's models, driven only through the buttons a player has. */
const dir = resolve(import.meta.dirname, '..', '..', 'public', 'chars');
const present = existsSync(resolve(dir, 'rama.glb')) && existsSync(resolve(dir, 'rk_archer.glb'));
let ram: Character, archer: Character;

async function load(file: string, clips: Parameters<typeof parseCharacter>[2]): Promise<Character> {
  const glb = readFileSync(resolve(dir, `${file}.glb`));
  const p = await parseCharacter(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), JSON.parse(readFileSync(resolve(dir, `${file}.json`), 'utf8')), clips);
  if (!p.ok) throw new Error(`${file}: ${JSON.stringify(p.errors)}`);
  return p.value as unknown as Character;
}

/** A game and a thumb: `hold` keeps buttons down, `tap` presses for a thumb's four ticks, `run` ticks. */
async function play(stage: StageDef = gymStage) {
  const game: Game = await createGame(stage, ram as never, [], new Map([['rk_archer', archer]]));
  const latch: Latch = createLatch();
  const frames: WorldFrame[] = [];
  let t = 0;
  const taps: { b: Button; until: number }[] = [];
  const run = (ticks: number, each?: (i: number) => void) => {
    for (let i = 0; i < ticks; i += 1) {
      each?.(i);
      for (const k of taps.filter((x) => x.until === t)) latch.release('touch', k.b);
      game.tick(latch.frame(t++));
      frames.push(structuredClone(game.frames.cur));
    }
  };
  const tap = (b: Button) => { latch.press('touch', b); taps.push({ b, until: t + 4 }); };
  const stick = (v: Vec2, sprint: 'off' | 'held' = 'off') => latch.stick('touch', v, sprint);
  const hero = () => heroOf(game.frames.cur);
  return { game, latch, frames, run, tap, stick, hero, body: () => game.frames.cur };
}

const without = (stage: StageDef, keep: (i: number) => boolean): StageDef => defineStage({ ...stage, mechanics: stage.mechanics.filter((_, i) => keep(i)) });

describe.skipIf(!present)('Ram’s kit in the gym (P1)', () => {
  beforeAll(async () => {
    ram = await load('rama', gymStage.hero.clips);
    archer = await load('rk_archer', FOE_CLIPS);
  });

  it('vaults the waist-high ruin from a run with Jump, landing on the far side', async () => {
    const p = await play(without(gymStage, (i) => i < 4));
    p.stick([0, 1]);
    p.run(200, () => {
      if (p.hero().pos[2] > 6.4 && p.hero().move === 'loco' && !p.frames.some((f) => f.actors[0]!.move === 'vault')) p.tap('jump');
    });
    expect(p.frames.some((f) => heroOf(f).move === 'vault')).toBe(true);
    expect(p.hero().pos[2]).toBeGreaterThan(9);
  });

  it('enters cover by pushing into the ruin, peeks over it with Aim, and leaves by pushing away', async () => {
    const p = await play(without(gymStage, (i) => i < 4));
    p.stick([0, 1]);
    p.run(150);
    const covered = p.frames.findIndex((f) => heroOf(f).move === 'cover');
    expect(covered).toBeGreaterThan(0);
    p.latch.press('touch', 'aim');
    p.run(40);
    expect(heroOf(p.body()).move).toBe('cover');
    expect(heroOf(p.body()).upper).toBe('draw');
    p.latch.release('touch', 'aim');
    p.stick([0, -1]);
    p.run(40);
    expect(p.frames.slice(-40).some((f) => heroOf(f).move === 'coverLeave')).toBe(true);
  });

  it('slides from a sprint with Dodge, and slides farther from a faster entry', async () => {
    const slide = async (sprintTicks: number) => {
      const p = await play(without(gymStage, () => false));
      p.stick([0, -1], 'held');
      p.run(sprintTicks);
      const from = p.hero().pos, speed = Math.hypot(p.game.frames.cur.actors[0]!.pos[0] - p.game.frames.prev.actors[0]!.pos[0], p.game.frames.cur.actors[0]!.pos[2] - p.game.frames.prev.actors[0]!.pos[2]) * 60;
      p.tap('dodge');
      p.run(90);
      const sliding = p.frames.slice(-90).filter((f) => heroOf(f).move === 'slide');
      expect(sliding.length, `slide after ${sprintTicks} ticks of sprint`).toBeGreaterThan(50);
      const to = heroOf(sliding.at(-1)!).pos;
      return { speed, dist: Math.hypot(to[0] - from[0], to[2] - from[2]) };
    };
    const slow = await slide(12), fast = await slide(120);
    console.log(`slide: entry ${slow.speed.toFixed(2)} m/s -> ${slow.dist.toFixed(2)} m; entry ${fast.speed.toFixed(2)} m/s -> ${fast.dist.toFixed(2)} m`);
    expect(fast.speed).toBeGreaterThan(slow.speed + 0.5);
    expect(fast.dist).toBeGreaterThan(slow.dist);
  });

  it('dives with Aim held and Dodge: the dive brings its own slow motion, and Fire looses mid-air', async () => {
    const p = await play(without(gymStage, (i) => i < 1));
    p.latch.press('touch', 'aim');
    p.run(40);
    p.stick([-1, 0]);
    p.tap('dodge');
    p.run(8);
    p.tap('fire');
    p.run(30);
    const dive = p.frames.filter((f) => heroOf(f).move === 'dive');
    expect(dive.length).toBeGreaterThan(10);
    expect(Math.min(...p.frames.map((f) => f.focus.scale))).toBeCloseTo(0.45, 2);
    expect(p.frames.some((f) => heroOf(f).move === 'dive' && f.projectiles.some((q) => q.owner === f.hero))).toBe(true);
  });

  it('Divya Drishti on a tap: the world runs at 0.3 and the stick still answers on its tick', async () => {
    const p = await play(without(gymStage, () => false));
    p.tap('focus');
    p.run(30);
    expect(p.body().focus.mode).toBe('focus');
    expect(p.body().focus.scale).toBeCloseTo(0.3, 6);
    p.game.probe.reset();
    p.stick([0, -1]);
    p.run(20);
    p.stick([1, 0]);
    p.run(20);
    const i = p.game.probe.read().inputToMotion;
    expect(i.samples).toBeGreaterThanOrEqual(2);
    expect(i.max).toBe(0);
    p.tap('focus');
    p.run(20);
    expect(p.body().focus.mode).toBe('real');
  });

  it('the kill cam rides the arrow that kills the last target, then gives the view back', async () => {
    // 20 health: any arrow kills, limb (24), body (34) or head, so the test is the kill cam's, not the aim's.
    const one = defineStage({ ...without(gymStage, () => false), mechanics: [trainingTarget({ at: [0, 16], health: 20 })] });
    const p = await play(one);
    p.latch.press('touch', 'aim');
    p.run(60);
    p.tap('fire');
    p.run(150);
    const cam = p.frames.filter((f) => f.focus.mode === 'killcam');
    expect(cam.length).toBeGreaterThan(5);
    expect(Math.min(...cam.map((f) => f.focus.scale))).toBeCloseTo(0.12, 2);
    expect(p.frames.some((f) => f.events.some((e) => e.kind === 'kill' && e.last))).toBe(true);
    expect(p.body().focus.mode).toBe('real');
  });

  it('a downing blow starts the last stand; killing the one who downed him recovers him and spends the meter', async () => {
    const brawl = defineStage({ ...without(gymStage, () => false), mechanics: [trainingTarget({ at: [0, 1.6], yaw: Math.PI, health: 40, spar: { every: 1, damage: 150 } })] });
    const p = await play(brawl);
    p.run(80);
    const down = p.frames.findIndex((f) => heroOf(f).move === 'lastStand');
    expect(down).toBeGreaterThan(0);
    expect(p.frames[down + 15]!.focus.mode).toBe('lastStand');
    for (let k = 0; k < 6; k += 1) {
      p.tap('fire');
      p.run(45);
    }
    expect(p.frames.some((f) => f.events.some((e) => e.kind === 'kill'))).toBe(true);
    expect(p.body().hud.health).toBeGreaterThan(0);
    expect(['getUp', 'loco']).toContain(heroOf(p.body()).move);
    expect(p.body().hud.meter).toBeLessThan(0.1);
  });

  it('a last stand that runs out ends in death, and he comes back at the spawn at full health', async () => {
    const brawl = defineStage({ ...without(gymStage, () => false), mechanics: [trainingTarget({ at: [0, 1.6], yaw: Math.PI, spar: { every: 1, damage: 150 } })] });
    const p = await play(brawl);
    p.run(60 * 9);
    const died = p.frames.findIndex((f) => heroOf(f).move === 'death');
    expect(died).toBeGreaterThan(0);
    // The stand lasts its 3.5 s of real time at a quarter speed.
    const down = p.frames.findIndex((f) => heroOf(f).move === 'lastStand');
    expect((died - down) / 60).toBeCloseTo(3.5, 0);
    const back = p.frames.findIndex((f, i) => i > died && heroOf(f).move === 'loco');
    expect(p.frames[back]!.hud.health).toBe(100);
    expect(Math.hypot(heroOf(p.frames[back]!).pos[0], heroOf(p.frames[back]!).pos[2])).toBeLessThan(0.1);
  });

  it('the HUD labels follow context and Dodge shows its cooldown', async () => {
    const p = await play(without(gymStage, (i) => i === 0));
    p.run(10);
    expect(p.body().hud.label).toEqual({ fire: 'quickDraw', dodge: 'roll', jump: 'jump', crouch: 'crouch' });
    p.latch.press('touch', 'aim');
    p.run(30);
    expect(p.body().hud.label.fire).toBe('fire');
    expect(p.body().hud.label.dodge).toBe('dive');
    expect(p.body().hud.reticle.aiming).toBe(true);
    p.latch.release('touch', 'aim');
    p.stick([0, 1], 'held');
    p.run(30);
    expect(p.body().hud.label.dodge).toBe('slide');
    expect(p.body().hud.label.crouch).toBe('slide');
    p.stick([0, 1]);
    for (let i = 0; i < 180 && p.hero().pos[2] < 6.6; i += 1) p.run(1);
    p.stick([0, 0]);
    p.run(10);
    expect(p.body().hud.label.jump).toBe('vault');
    p.stick([0, 0]);
    p.tap('crouch');
    p.run(10);
    expect(p.body().hud.label.crouch).toBe('stand');
    p.stick([-1, 0]);
    p.tap('dodge');
    p.run(40);
    expect(p.frames.slice(-40).some((f) => (f.hud.ready.dodge ?? 1) < 1)).toBe(true);
    expect(p.body().hud.ready.dodge).toBe(1);
  });

  it('in Divya Drishti the world and his body advance 0.3 s a real second, his bow 0.6 s, the camera a full second', async () => {
    const p = await play(without(gymStage, () => false));
    p.tap('focus');
    p.run(30);
    p.latch.press('touch', 'aim');
    p.run(1);
    const before = p.frames.at(-1)!;
    p.stick([1, 0]);
    p.run(60);
    const after = p.frames.at(-1)!;
    expect(after.focus.scale).toBeCloseTo(0.3, 6);
    // A real second at 0.3 is 18 ticks of his own time: the same strafe at full speed for 18 ticks goes as far.
    const moved = Math.hypot(heroOf(after).pos[0] - heroOf(before).pos[0], heroOf(after).pos[2] - heroOf(before).pos[2]);
    const ref = await play(without(gymStage, () => false));
    ref.latch.press('touch', 'aim');
    ref.run(31);
    const r0 = ref.hero().pos;
    ref.stick([1, 0]);
    ref.run(18);
    const r1 = ref.hero().pos;
    expect(moved).toBeCloseTo(Math.hypot(r1[0] - r0[0], r1[2] - r0[2]), 1);
    // The draw's raise and pull take 0.46 s of his upper track's time: 0.77 s of real time at 0.6.
    const drawn = p.frames.findIndex((f, i) => i > p.frames.length - 61 && heroOf(f).upper === 'draw');
    expect(drawn).toBeGreaterThan(0);
    p.game.probe.reset();
    p.latch.drag(0.1, 0);
    p.run(1);
    const turned = p.frames.at(-1)!.camera;
    p.run(1);
    // The camera answers the drag on its tick, at full speed: a tenth of a screen turns 7 degrees aimed.
    const yaw = (c: typeof turned) => Math.atan2(c.target[0] - c.eye[0], c.target[2] - c.eye[2]);
    expect(Math.abs(yaw(turned) - yaw(after.camera))).toBeCloseTo((7 * Math.PI) / 180, 2);
  });

  it('gives the same frames for the same inputs with slow motion on', async () => {
    const script = async () => {
      const p = await play(without(gymStage, (i) => i < 2));
      p.tap('focus');
      p.run(20);
      p.latch.press('touch', 'aim');
      p.stick([0.6, 0.6]);
      p.run(60, (i) => {
        if (i === 30) p.tap('fire');
        if (i === 45) p.tap('dodge');
      });
      return JSON.stringify(p.frames.map((f) => ({ ...f, props: [...f.props] })));
    };
    expect(await script()).toBe(await script());
  });
});
