import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../src/sim/math';
import { parseCharacter, type Character } from '../../src/sim/character';
import { createGame } from '../../src/sim/game';
import { createLatch } from '../../src/sim/input';
import ram from '../../src/heroes/ram';
import laxman from '../../src/heroes/laxman';
import { panchavati, HUNT_LOGS } from '../../src/world/panchavati/world';
import { MARKS, TRAIL } from '../../src/world/panchavati/layout';
import { createThumb, groundOf, heroOf } from '../f1/driver';

const dir = resolve(import.meta.dirname, '..', '..', 'public', 'chars');
const HEROES = { rama: ram, laxman } as const;
async function load(id: keyof typeof HEROES): Promise<Character> {
  const b = readFileSync(resolve(dir, `${HEROES[id].file}.glb`));
  const r = await parseCharacter(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), JSON.parse(readFileSync(resolve(dir, `${HEROES[id].file}.json`), 'utf8')), HEROES[id].clips);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.value as unknown as Character;
}

const flat = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const OBSTACLES: readonly { readonly name: string; readonly at: Vec2 }[] = [
  ...HUNT_LOGS.map((b, i) => ({ name: `log ${i}`, at: [b.at[0], b.at[2]] as Vec2 })),
  { name: 'brook', at: MARKS.brook },
].sort((a, b) => TRAIL.findIndex((p) => flat(p, a.at) < 9) - TRAIL.findIndex((p) => flat(p, b.at) < 9));

/** Runs the hero down the deer's trail from the yard; `leaps` says whether he taps Jump as he nears each obstacle. */
async function runTrail(leaps: boolean, seconds: number, hero: keyof typeof HEROES = 'rama') {
  const game = await createGame(panchavati({ heroes: [HEROES[hero]], at: 'yard', face: 'edge' }) as never, (await load(hero)) as never, [], new Map());
  const latch = createLatch();
  const thumb = createThumb(latch);
  const route = TRAIL.slice(TRAIL.indexOf(MARKS.yard) + 1);
  let next = 0;
  const tapped = new Set<string>();
  const leapt: string[] = [];
  let furthest = 0;
  for (let tick = 0; tick < seconds * 60 && next < route.length; tick += 1) {
    const f = game.frames.cur;
    const at = groundOf(heroOf(f));
    if (flat(at, route[next]!) < 2) next += 1;
    furthest = Math.max(furthest, next);
    thumb(f, route[Math.min(next, route.length - 1)]!);
    latch.release('pad', 'jump');
    const near = OBSTACLES.find((o) => !tapped.has(o.name) && flat(at, o.at) < 2.6);
    if (leaps && near) {
      tapped.add(near.name);
      latch.press('pad', 'jump');
    }
    game.tick(latch.frame(tick));
    const h = heroOf(game.frames.cur);
    if (h.move === 'leap' && heroOf(f).move !== 'leap') leapt.push(OBSTACLES.reduce((a, b) => (flat(groundOf(h), a.at) < flat(groundOf(h), b.at) ? a : b)).name);
  }
  return { reached: next >= route.length, furthest, route, leapt, at: groundOf(heroOf(game.frames.cur)) };
}

describe("the deer's trail through Panchavati", () => {
  it('the hero runs it from the yard to the clearing, leaping each fallen trunk and the brook', async () => {
    const run = await runTrail(true, 70);
    console.log('leapt', run.leapt.join(', '), 'ended at', run.at.map((v) => v.toFixed(1)).join(','));
    expect(run.reached).toBe(true);
    expect(new Set(run.leapt)).toEqual(new Set(OBSTACLES.map((o) => o.name)));
  }, 60_000);

  it('Laxman runs it too, leaping what Ram leaps', async () => {
    const run = await runTrail(true, 70, 'laxman');
    console.log('laxman leapt', run.leapt.join(', '), 'ended at', run.at.map((v) => v.toFixed(1)).join(','));
    expect(run.reached).toBe(true);
    expect(new Set(run.leapt)).toEqual(new Set(OBSTACLES.map((o) => o.name)));
  }, 60_000);

  it('the brook stops him when he does not leap', async () => {
    const run = await runTrail(false, 40);
    const brookAt = run.route.indexOf(MARKS.brook);
    expect(run.furthest).toBeLessThanOrEqual(brookAt);
  }, 60_000);
});
