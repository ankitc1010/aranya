import { describe, expect, it, vi } from 'vitest';

/** F1's per-tick systems, watched: a gym must never call them. */
const f1 = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock('../../src/sim/combat/perceive', async (orig) => ({ ...(await orig<object>()), perceive: () => { f1.calls.push('perceive'); return new Map(); } }));
vi.mock('../../src/sim/combat/squad', async (orig) => ({ ...(await orig<object>()), direct: (s: unknown) => { f1.calls.push('direct'); return s; } }));
vi.mock('../../src/sim/combat/encounter', async (orig) => ({ ...(await orig<object>()), stepEncounter: () => { f1.calls.push('stepEncounter'); throw new Error('F1 code ran'); } }));
vi.mock('../../src/sim/combat/foe', async (orig) => ({ ...(await orig<object>()), decideFoe: () => { f1.calls.push('decideFoe'); throw new Error('F1 code ran'); } }));

import ram from '../../src/heroes/ram';
import { createGame, heroOf, HERO, type Game } from '../../src/sim/game';
import { defineMechanic } from '../../src/sim/mechanic';
import { defineStage } from '../../src/sim/stage';
import { defineKit, type Kit } from '../../src/sim/combat/moves';
import type { ActorId, Brain } from '../../src/sim/combat/actor';
import type { WorldFrame } from '../../src/sim/combat/world';
import { character, input, type Pad } from '../hero-fixture';

const need = (m: string) => ({ tag: `dummy.${m}`, describe: m, fallback: 'procedural' });
/** A training dummy that swats in front of itself on a beat. */
const DUMMY: Kit<string> = defineKit({
  vitals: { health: 60, poise: 30, regenDelay: 1, regen: 20 },
  hurtboxes: ram.kit.hurtboxes,
  senses: ram.kit.senses,
  locomotion: {},
  reactions: { flinch: 'hurt', stagger: 'hurt', knockdown: 'hurt', launch: 'hurt', grab: 'hurt' },
  death: 'death',
  fromLocomotion: { swat: 'any' },
  moves: {
    swat: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'windup', dur: 0.2 }, { name: 'active', dur: 0.1 }, { name: 'recover', dur: 0.2 }],
      hits: [{ shape: { kind: 'arc', inner: 0, radius: 1.6, angle: 2, height: [0.4, 1.8] }, live: [['active', 0], ['active', 1]], damage: 5, poise: 5, reaction: 'flinch', push: 2 }],
      cancels: {}, motion: need('swat'),
    },
    hurt: { track: 'body', upper: 'claimed', phases: [{ name: 'hit', dur: 0.3 }], cancels: {}, motion: need('hurt') },
    death: { track: 'body', upper: 'claimed', phases: [{ name: 'fall', dur: 1 }, { name: 'dead', dur: 0 }], holds: 'dead', cancels: {}, motion: need('death') },
  },
});

const swatter = (every: number): Brain<string> => ({
  kind: 'foe',
  decide: (ctx) => ({ move: { dir: [0, 0], speed: 0, stance: 'stand' }, aim: null, want: Math.round(ctx.time * 60) % every === 30 ? 'swat' : null, holding: false, target: null }),
});
const dummies = defineMechanic((o: { at: readonly (readonly [number, number])[]; every: number; yaw: number }) => ({
  props: [],
  actors: o.at.map((at) => ({ faction: 'rakshasa' as const, file: 'rama', kit: DUMMY, brain: swatter(o.every), at, yaw: o.yaw })),
  start: () => ({ tick() {} }),
}));

function gym(at: readonly (readonly [number, number])[], every = 1e9, yaw = Math.PI) {
  return defineStage({
    heroes: [ram], light: 'morning', seed: 5, ground: { size: 60, height: () => 0, pathWidth: 1 }, path: [[-20, -20], [-19, -20]],
    spawn: { at: [0, 0], yaw: 0 }, scatter: [], mechanics: [dummies({ at, every, yaw })],
    arena: { blocks: [{ at: [4, 0, 6], size: [3, 1.1, 0.6], yaw: 0, art: 'ruin' }] },
  });
}

function play(game: Game, ticks: number, pad: (t: number) => Pad = () => ({})): WorldFrame[] {
  const out: WorldFrame[] = [];
  for (let t = 0; t < ticks; t += 1) {
    game.tick(input(t, pad(t)));
    out.push(structuredClone(game.frames.cur));
  }
  return out;
}

const actor = (f: WorldFrame, id: number) => f.actors.find((a) => a.id === (id as ActorId))!;

describe('combat world (P1)', () => {
  it('a gym with an arena and no encounter runs no demon code, and its training dummies are actors with hurtboxes', async () => {
    f1.calls.length = 0;
    const game = await createGame(gym([[0, 3]]), character(), []);
    const frames = play(game, 120);
    expect(f1.calls).toEqual([]);
    expect(frames.at(-1)!.actors.map((a) => [a.id, a.faction])).toEqual([[1, 'ayodhya'], [2, 'rakshasa']]);
  });

  it('a hit landed on tick n plays its reaction on tick n+1, whichever actor comes first', async () => {
    // The dummy (actor 2, after the hero) swats Ram at 1.2 m: its hit is logged on the tick it goes live.
    const game = await createGame(gym([[0, 1.2]], 60), character(), []);
    const frames = play(game, 60);
    const hit = frames.findIndex((f) => f.events.some((e) => e.kind === 'hit' && e.hit.to === HERO));
    expect(hit).toBeGreaterThan(0);
    expect(heroOf(frames[hit]!).move).toBe('loco');
    expect(heroOf(frames[hit + 1]!).move).toBe('hurt');
    expect(frames[hit]!.hud.health).toBe(100 - 5);

    // Ram (actor 1, first) swats the dummy back with the staff: A beside a hostile.
    const back = await createGame(gym([[0, 1.4]]), character(), []);
    const shots = play(back, 30, (t) => ({ pressed: t === 3 ? ['fire'] : [] }));
    const landed = shots.findIndex((f) => f.events.some((e) => e.kind === 'hit' && e.hit.to === (2 as ActorId)));
    expect(landed).toBeGreaterThan(3);
    expect(actor(shots[landed]!, 2).move).toBe('loco');
    expect(actor(shots[landed + 1]!, 2).move).toBe('hurt');
  });

  it('a whiffed attack logs exactly one miss and a landed one none; an arrow is judged when it lands, not when the shot ends', async () => {
    const count = (frames: readonly WorldFrame[], kind: 'miss' | 'hit', actor: number) =>
      frames.flatMap((f) => f.events).filter((e) => (e.kind === 'miss' ? e.ref.actor : e.kind === 'hit' ? e.hit.by.actor : -1) === actor && e.kind === kind).length;
    const whiff = play(await createGame(gym([[0, 3]], 60), character(), []), 75);
    expect([count(whiff, 'miss', 2), count(whiff, 'hit', 2)]).toEqual([1, 0]);
    const lands = play(await createGame(gym([[0, 1.2]], 60), character(), []), 75);
    expect([count(lands, 'miss', 2), count(lands, 'hit', 2)]).toEqual([0, 1]);
    // Ram's quick-draw at a dummy 12 m off: the arrow lands after the shot's nock ends, so no miss is logged.
    const shot = play(await createGame(gym([[0, 12]]), character(), []), 60, (t) => ({ pressed: t === 3 ? ['fire'] : [] }));
    expect([count(shot, 'miss', 1), count(shot, 'hit', 1)]).toEqual([0, 1]);
    // A dummy 27 degrees off the view, or behind him, is still the nearest he can see, so the arrow flies to it; one
    // behind a high wall is not in sight, so the arrow flies along the view into the wall and misses.
    const wide = play(await createGame(gym([[6, 12]]), character(), []), 240, (t) => ({ pressed: t === 3 ? ['fire'] : [] }));
    expect([count(wide, 'miss', 1), count(wide, 'hit', 1)]).toEqual([0, 1]);
    const behind = play(await createGame(gym([[0, -12]]), character(), []), 240, (t) => ({ pressed: t === 3 ? ['fire'] : [] }));
    expect([count(behind, 'miss', 1), count(behind, 'hit', 1)]).toEqual([0, 1]);
    const walled = defineStage({ ...gym([[0, 12]]), arena: { blocks: [{ at: [0, 0, 6], size: [4, 2.4, 0.6], yaw: 0, art: 'wall' }] } });
    const hidden = play(await createGame(walled, character(), []), 240, (t) => ({ pressed: t === 3 ? ['fire'] : [] }));
    expect([count(hidden, 'miss', 1), count(hidden, 'hit', 1)]).toEqual([1, 0]);
  });

  it('gives identical frames for the same inputs, and a quick-draw kills a dummy with an arrow', async () => {
    const pad = (t: number): Pad => ({ pressed: t % 40 === 5 ? ['fire'] : [], stick: t > 200 && t < 260 ? [0.5, 0.5] : [0, 0] });
    const a = play(await createGame(gym([[0, 8]]), character(), []), 300, pad);
    const b = play(await createGame(gym([[0, 8]]), character(), []), 300, pad);
    expect(JSON.stringify(b.map((f) => ({ ...f, props: [...f.props] })))).toBe(JSON.stringify(a.map((f) => ({ ...f, props: [...f.props] }))));
    expect(a.some((f) => f.events.some((e) => e.kind === 'kill' && e.victim === (2 as ActorId)))).toBe(true);
    expect(actor(a.at(-1)!, 2).move).toBe('death');
  });

  it('refuses at load a kit that names a bone role the character lacks, naming the file', async () => {
    const bad = defineMechanic(() => ({ props: [], actors: [{ faction: 'rakshasa' as const, file: 'rama', kit: { ...DUMMY, hurtboxes: [{ ...DUMMY.hurtboxes[0]!, bone: 'tail' as never }] }, brain: swatter(60), at: [0, 3] }], start: () => ({ tick() {} }) }));
    const stage = { ...gym([]), mechanics: [bad({})] };
    await expect(createGame(stage, character(), [])).rejects.toThrow(/rama\.json: a hurtbox names bone role "tail"/);
  });
});
