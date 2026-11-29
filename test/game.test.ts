import { describe, expect, it, vi } from 'vitest';


/** A stand-in body: it records what the game drives it with, holds the rig's rest pose, and numbers each tick in a scale the bones ignore. */
const body = vi.hoisted(() => ({ drives: [] as import('../src/sim/anim/motion').PoseDrive[] }));
vi.mock('../src/sim/anim/animator', async () => {
  const { createPose } = await import('../src/sim/pose');
  return {
    clipSource: () => ({}),
    createAnimator: (ch: import('../src/sim/character').Character) => {
      const pose = createPose(ch.rig.names.length);
      pose.pos.set(ch.rig.rest.pos);
      const at = [0, 0, 0] as const;
      let steps = 0;
      const sample = { blending: false, jumpDeg: 0, naturalDeg: 1, face: 'neutral', feet: { l: { at, planted: false }, r: { at, planted: false } }, lean: { appliedDeg: 0, physicalDeg: 0 } };
      return {
        pose,
        sample,
        step(d: import('../src/sim/anim/motion').PoseDrive) {
          body.drives.push(d);
          pose.scl[0] = ++steps;
          sample.face = d.motion.body.kind === 'move' ? d.motion.body.tag : 'neutral';
        },
      };
    },
  };
});

import ram from '../src/heroes/ram';
import clearing from '../src/stages/01-clearing';
import { createGame, heroOf, type Game } from '../src/sim/game';
import type { WorldFrame as Frame } from '../src/sim/combat/world';
import { createPhysics } from '../src/sim/physics';
import { defineMechanic, type MechanicSpec } from '../src/sim/mechanic';
import { sparringPost } from '../src/mechanics/sparring-post';
import { defineStage, heightAt, type StageDef } from '../src/sim/stage';
import { CAMERA } from '../src/sim/camera';
import { wrapAngle, type Vec2, type Vec3 } from '../src/sim/math';
import { character, input, type Pad } from './hero-fixture';

const RAM = character();
const deg = (d: number) => (d * Math.PI) / 180;
/** The slice's orbit, 2.6 rad/s, as a look drag a tick at the default 150 degrees per screen height. */
const ORBIT_DRAG = 2.6 / 60 / deg(150);

function stage(mechanics: readonly MechanicSpec[], spawnYaw = 0): StageDef<'bow_draw' | 'bow_release'> {
  return defineStage({
    heroes: [ram],
    light: 'morning',
    seed: 3,
    ground: { size: 80, height: () => 0, pathWidth: 1 },
    path: [[-30, -30], [-29, -30]],
    spawn: { at: [0, 0], yaw: spawnYaw },
    scatter: [],
    mechanics,
  });
}

/** A straight wall of overlapping rocks from `from` to `to`. */
const wall = defineMechanic((o: { from: Vec2; to: Vec2; scale: number }) => {
  const len = Math.hypot(o.to[0] - o.from[0], o.to[1] - o.from[1]);
  const n = Math.ceil(len / (0.9 * o.scale)) + 1;
  const props = Array.from({ length: n }, (_, i) => ({
    kind: 'rock' as const,
    at: [o.from[0] + ((o.to[0] - o.from[0]) * i) / (n - 1), o.from[1] + ((o.to[1] - o.from[1]) * i) / (n - 1)] as Vec2,
    scale: o.scale,
  }));
  return { props, start: () => ({ tick() {} }) };
});

/** Plays `ticks` ticks of `pad` and returns a deep copy of every tick's current frame. */
function play(game: Game, ticks: number, pad: (t: number) => Pad): Frame[] {
  const out: Frame[] = [];
  for (let t = 0; t < ticks; t += 1) {
    game.tick(input(t, pad(t)));
    out.push(structuredClone(game.frames.cur));
  }
  return out;
}

const shoulder = (f: Frame): Vec3 => [heroOf(f).pos[0], heroOf(f).pos[1] + CAMERA.pivot * RAM.height, heroOf(f).pos[2]];
/** What he does: the body move, or the bow over his legs, or `loco`. */
const doing = (f: Frame) => (heroOf(f).move !== 'loco' ? heroOf(f).move : heroOf(f).upper ?? 'loco');

/** A run, a dash, a shot, an orbit and a turn: everything the slice does in five seconds. */
const busy = (t: number): Pad => ({
  stick: t < 200 ? (t < 150 ? [0, 1] : [1, 0]) : [0, 0],
  pressed: t === 60 ? ['dodge'] : t === 100 ? ['fire'] : [],
  drag: t > 120 && t < 150 ? [ORBIT_DRAG, 0] : [0, 0],
});

describe('the game', () => {
  it('gives identical frames, tick for tick, for the same input script', async () => {
    const a = play(await createGame(clearing, RAM, []), 300, busy);
    const b = play(await createGame(clearing, RAM, []), 300, busy);
    const text = (fs: Frame[]) => JSON.stringify(fs.map((f) => ({ ...f, props: [...f.props] })));
    expect(text(b)).toBe(text(a));
    expect(a.at(-1)!.props.size).toBe(2);
    expect(Math.hypot(heroOf(a.at(-1)!).pos[0], heroOf(a.at(-1)!).pos[2])).toBeGreaterThan(10);
    expect(new Set(a.map(doing))).toEqual(new Set(['loco', 'roll', 'quickDraw']));
  });

  it('answers a stick push, A and B on the tick they arrive, through physics', async () => {
    const game = await createGame(clearing, RAM, []);
    play(game, 300, busy);
    const m = game.probe.read().inputToMotion;
    expect(m.samples).toBeGreaterThanOrEqual(4);
    expect(m.max).toBe(0);
  });

  it('keeps the last two ticks in prev and cur, each with its own copy of the pose', async () => {
    const game = await createGame(stage([]), RAM, []);
    for (let t = 0; t < 3; t += 1) game.tick(input(t));
    expect([game.frames.prev.tick, game.frames.cur.tick]).toEqual([1, 2]);
    expect(heroOf(game.frames.cur).pose.scl[0]! - heroOf(game.frames.prev).pose.scl[0]!).toBe(1);
  });

  it('runs him over the clearing’s ground', async () => {
    const game = await createGame(clearing, RAM, []);
    const frames = play(game, 240, () => ({ stick: [0.3, 1] }));
    for (const f of frames) expect(Math.abs(heroOf(f).pos[1] - heightAt(game.world.ground, heroOf(f).pos[0], heroOf(f).pos[2]))).toBeLessThan(0.06);
    expect(Math.hypot(heroOf(frames.at(-1)!).pos[0], heroOf(frames.at(-1)!).pos[2])).toBeGreaterThan(15);
  });

  it('never has a wall between his shoulder and the lens on any tick of a run past one, orbiting through it', async () => {
    const game = await createGame(stage([wall({ from: [2.3, -5], to: [2.3, 30], scale: 2 })]), RAM, []);
    const frames = play(game, 360, (t) => ({ stick: t < 200 ? [0, 1] : [0, 0], drag: t > 30 ? [ORBIT_DRAG, 0] : [0, 0] }));
    const check = await createPhysics(game.world.ground, game.world.placements);
    let pulled = 0;
    for (const f of frames) {
      expect(check.sweep(shoulder(f), f.camera.eye, 0.01)).toBeNull();
      const arm = Math.hypot(...([0, 1, 2] as const).map((i) => f.camera.eye[i] - shoulder(f)[i]));
      if (arm < CAMERA.arm - 0.5) pulled += 1;
    }
    expect(pulled).toBeGreaterThan(30);
  });

  it('the post’s swing hurts him on the tick after its beat, and a dash into it on the wind-up is dodged', async () => {
    // A post 1.2 m ahead swings at 2.5 s, tick 150; its strike meets him on tick 151.
    const still = play(await createGame(stage([sparringPost({ at: [0, 1.2] })]), RAM, []), 200, () => ({}));
    expect(doing(still[150]!)).toBe('loco');
    expect(doing(still[151]!)).toBe('hurt');
    expect(still[151]!.cues).toContainEqual({ kind: 'shake', amp: 0.12, ms: 220 });

    const dodge = play(await createGame(stage([sparringPost({ at: [0, 1.2] })]), RAM, []), 200, (t) => (t >= 145 ? { stick: [0, 1], pressed: t === 145 ? ['dodge'] : [] } : {}));
    expect(doing(dodge[151]!)).toBe('roll');
    expect(dodge[151]!.cues).toContainEqual({ kind: 'vibrate', ms: 8 });
    expect(dodge.some((f) => doing(f) === 'hurt')).toBe(false);
  });

  it('an arrow at the post makes it flash and sway: the quick-draw takes the post as its target', async () => {
    const game = await createGame(stage([sparringPost({ at: [1, 5], swingEvery: 100 })]), RAM, []);
    const frames = play(game, 60, (t) => ({ pressed: t === 5 ? ['fire'] : [] }));
    const post = game.world.placements.findIndex((p) => p.kind === 'post');
    const flash = frames.findIndex((f) => f.cues.some((c) => c.kind === 'flash'));
    // The snap takes 0.16 s (10 ticks) before the arrow leaves, and 5 m at 50 m/s is 6 ticks more.
    expect(flash).toBeGreaterThan(5 + 10);
    expect(flash).toBeLessThan(5 + 10 + 10);
    expect(Math.abs(frames[flash + 12]!.props.get(post)!.tilt[0])).toBeGreaterThan(0.05);
  });

  it('turns his head to the nearest offer in front of him, and to none behind him', async () => {
    const near = sparringPost({ at: [1, 5] }), far = sparringPost({ at: [-2, 6.5] });
    body.drives.length = 0;
    play(await createGame(stage([far, near]), RAM, []), 2, () => ({}));
    expect(body.drives.at(-1)!.look).toEqual([1, 1.4, 5]);

    body.drives.length = 0;
    play(await createGame(stage([near], Math.PI), RAM, []), 2, () => ({}));
    expect(body.drives.at(-1)!.look).toBeNull();
  });

  it('shows on each frame the expression the body reports, on the tick the body reports it', async () => {
    const frames = play(await createGame(stage([]), RAM, []), 30, (t) => ({ pressed: t === 10 ? ['dodge'] : [] }));
    expect(frames.map((f) => heroOf(f).face).slice(8, 13)).toEqual(['neutral', 'neutral', 'ram.roll', 'ram.roll', 'ram.roll']);
  });

  it('hands the body what the capsule did and what the stick asks for', async () => {
    body.drives.length = 0;
    play(await createGame(stage([]), RAM, []), 30, () => ({ stick: [0, 1] }));
    const d = body.drives.at(-1)!;
    expect(d.motion.root.vel[2]).toBeGreaterThan(5);
    const loco = d.motion.body;
    if (loco.kind !== 'loco') throw new Error('running is locomotion');
    expect(loco.intent).toEqual({ dir: [0, 1], speed: 5.6 });
    // The hero's own braking from a run: about 0.63 m.
    expect(loco.stopDistance).toBeGreaterThan(0.55);
    expect(loco.stopDistance).toBeLessThan(0.7);
    expect(Math.abs(wrapAngle(d.motion.root.facing))).toBeLessThan(deg(1));
  });
});
