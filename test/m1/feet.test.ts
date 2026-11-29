import { expect, it } from 'vitest';
import type { Ground } from '../../src/sim/physics';
import { body, dirAt, run } from './harness';
import { loadRam } from './ram';

const ch = await loadRam();

it('a ground that answers with a zero normal, as a ray that starts inside a collider does, leaves every joint finite', () => {
  const inside: Ground = { ground: () => ({ y: 0, normal: [0, 0, 0] }) };
  let bad = 0;
  run(ch, body(ch), () => ({ stick: dirAt(Math.PI / 2), speed: 1.6, aim: 0 }), 1, {
    ground: inside,
    onTick: ({ anim }) => {
      if (![...anim.pose.rot, ...anim.pose.pos].every(Number.isFinite)) bad += 1;
    },
  });
  expect(bad).toBe(0);
});
