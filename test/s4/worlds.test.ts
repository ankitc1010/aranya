import { describe, expect, it } from 'vitest';
import chase, { FELLINGS, THORN_WALLS } from '../../src/world/chase/stage';
import clearing, { JATAYU_MARKS, PYRE } from '../../src/world/jatayu/stage';
import hut, { VOW_MARKS } from '../../src/world/vow/stage';
import { WEATHER } from '../../src/world/vow/rain';
import { CHASE_MARKS, RIVER } from '../../src/world/chase/lane';
import type { StageDef } from '../../src/sim/stage';
import type { Vec2 } from '../../src/sim/math';
import { play } from '../x2/game';

const at = (stage: StageDef, p: Vec2 | readonly [number, number, number], yaw = 0): StageDef => ({ ...stage, spawn: { at: p.length === 3 ? [p[0], p[2]] : [p[0], p[1]], yaw } });
const owned = (stage: StageDef, game: { world: { placements: readonly { owner: number | null }[] } }, mechanic: number) =>
  game.world.placements.flatMap((p, i) => (p.owner === mechanic ? [i] : []));

describe('S4 worlds in the real sim', () => {
  it('the chase: running south from the yard, the first burning tree crashes across the lane ahead', async () => {
    const p = await play(chase);
    const fell = owned(chase, p.game, 1);
    expect(fell.length).toBe(FELLINGS.length);
    const z0 = p.hero().pos[2];
    p.stick([0, 1], 'held');
    let fallen = 0;
    p.run(60 * 9, () => {
      const pose = p.cur().props.get(fell[0]!);
      if (pose) fallen = Math.max(fallen, Math.abs(pose.tilt[1]));
    });
    expect(p.hero().pos[2] - z0, 'ran south').toBeGreaterThan(8);
    expect(fallen, 'the tree lies across the lane').toBeGreaterThan(1.3);
  }, 60_000);

  it('the chase: the first thorns throw back a brother who walks into them uncut', async () => {
    const wall = THORN_WALLS[0]!;
    const p = await play(at(chase, CHASE_MARKS.brake));
    p.stick([0, 1], 'held');
    let furthest = -Infinity;
    p.run(60 * 6, () => { furthest = Math.max(furthest, p.hero().pos[2]); });
    expect(furthest, 'he never got through').toBeLessThan(wall.z + 1.4);
  }, 60_000);

  it('the chase: off the stones, the Godavari carries him back toward a bank', async () => {
    const p = await play(at(chase, [CHASE_MARKS.ford[0] + 4, CHASE_MARKS.ford[1] - 2.5]));
    p.run(60 * 2.5);
    const z = p.hero().pos[2];
    expect(z < RIVER.north + 1.5 || z > RIVER.south - 1.5 || Math.abs(z - (CHASE_MARKS.ford[1] - 2.5)) > 1.5, `still mid-river at z ${z.toFixed(2)}`).toBe(true);
  }, 60_000);

  it('Jatayu: the pyre is hidden until built, and burns once lit', async () => {
    PYRE.state = 'none';
    const p = await play(at(clearing, JATAYU_MARKS.byPyre));
    const mine = owned(clearing, p.game, 1);
    p.run(30);
    expect(p.cur().props.get(mine[0]!)?.lift, 'unbuilt: sunk').toBeLessThan(-1);
    PYRE.state = 'lit';
    PYRE.litAt = -1;
    p.run(60 * 3);
    expect(p.cur().props.get(mine[1]!)?.lift ?? 0, 'the fire is up').toBeGreaterThan(2);
    PYRE.state = 'none';
  }, 60_000);

  it('the vow: rain falls around the hut once the story brings it', async () => {
    WEATHER.rain = 1;
    const p = await play(at(hut, VOW_MARKS.stand));
    p.run(20);
    const drops = owned(hut, p.game, 1);
    const falling = drops.filter((i) => (p.cur().props.get(i)?.lift ?? 0) > 1.5).length;
    expect(falling).toBeGreaterThan(drops.length * 0.5);
    WEATHER.rain = 0;
  }, 60_000);

  for (const [name, stage, from, half] of [
    ['Jatayu', clearing, [0, 30] as const, 45],
    ['the vow', hut, [0, 24] as const, 35],
    ['the chase, from the river valley', chase, [CHASE_MARKS.ford[0] + 26, CHASE_MARKS.ford[1]] as const, 110],
  ] as const) {
    it(`${name}: running at the edge of the world, he stays inside it`, async () => {
      const p = await play(at(stage, from, name.startsWith('the chase') ? Math.PI / 2 : 0));
      p.stick([0, 1], 'held');
      let far = 0;
      p.run(60 * 12, (i) => {
        if (i % 90 === 0) p.tap('jump');
        far = Math.max(far, Math.abs(p.hero().pos[0]), Math.abs(p.hero().pos[2]));
      });
      expect(far, 'never past the rim').toBeLessThan(half - 2);
    }, 90_000);
  }
});

