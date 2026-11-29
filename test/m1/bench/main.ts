import { clipSource, createAnimator, type BodySource, type PoseAnimator } from '../../../src/sim/anim/animator';
import { parseCharacter } from '../../../src/sim/character';
import ram from '../../../src/heroes/ram';
import { dirAt, NEEDS, rad, run, seq, type Cue } from '../harness';

/*
 * The clip source's cost per character per tick, and the whole animator's, on Ram's shipped file in the browser. One
 * scripted minute: aim strafing round a circle with the bow held, runs, and each body move from a run.
 */

const at = (d: number, speed = 2.8, more: Partial<Cue> = {}): Cue => ({ stick: dirAt(rad(d)), speed, aim: 0, ...more });
const SCRIPT = seq(
  ...Array.from({ length: 8 }, (_, k) => [0.5, { ...at(k * 45), pitch: rad(20 * Math.sin(k)), ...(k === 0 ? { upper: 'draw' as const } : {}) }] as const),
  [0.6, { ...at(0), upper: 'release' }],
  [1, at(0, 5.6)], [0.8, { ...at(90, 5.6), start: 'roll' }], [0.6, at(0, 5.6)],
  [1.2, { ...at(-90, 0), start: 'dive', toward: dirAt(rad(-90)) }], [0.6, at(0, 5.6)],
  [1, at(0, 6.5, { stance: 'sprint' })], [1.2, { ...at(0, 6.5), start: 'slide' }],
  [0.6, at(0, 5.6)], [0.9, { ...at(0, 5.6), start: 'jump' }], [0.6, at(0, 5.6)], [0.6, { ...at(0, 5.6), start: 'vault' }],
  [0.4, { ...at(0, 0), start: 'coverEnter' }], [1, at(90, 1.6, { stance: 'cover' })], [0.6, { ...at(0, 5.6), start: 'coverLeave' }],
  [1, at(45, 1, { stance: 'crouch' })], [0.6, { ...at(0, 0), start: 'hurt', toward: dirAt(Math.PI) }], [0.6, { ...at(0, 2.8), upper: 'staff' }],
);

interface Stats { readonly ticks: number; readonly meanUs: number; readonly p50: number; readonly p95: number; readonly p99: number; readonly max: number }
const stats = (us: readonly number[], totalMs: number): Stats => {
  const s = [...us].sort((a, b) => a - b), q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))]!;
  return { ticks: us.length, meanUs: (totalMs * 1000) / us.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: s.at(-1)! };
};

async function bench(rounds: number) {
  const [glb, sidecar] = await Promise.all([fetch('chars/rama.glb').then((r) => r.arrayBuffer()), fetch('chars/rama.json').then((r) => r.json())]);
  const parsed = await parseCharacter(glb, sidecar, ram.clips);
  if (!parsed.ok) throw new Error('rama does not load');
  const ch = parsed.value;
  const inner = clipSource(ch, NEEDS);
  const sourceUs: number[] = [], animUs: number[] = [];
  const source: BodySource = {
    supports: (n) => inner.supports(n), upperMask: (r) => inner.upperMask(r), previous: (o) => inner.previous(o),
    sample(req, out) {
      const t0 = performance.now();
      const f = inner.sample(req, out);
      sourceUs.push((performance.now() - t0) * 1000);
      return f;
    },
  };
  const real = createAnimator(ch, source);
  const timed: PoseAnimator = {
    pose: real.pose, sample: real.sample,
    step(d, ground, dt) {
      const t0 = performance.now();
      real.step(d, ground, dt);
      animUs.push((performance.now() - t0) * 1000);
    },
  };
  for (let k = 0; k < rounds; k += 1) run(ch, timed, SCRIPT.script, SCRIPT.seconds);
  // The first round warms the JIT; the numbers are the rounds after it.
  const warm = Math.round(SCRIPT.seconds * 60);
  const keep = (xs: number[]) => xs.slice(warm);
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / 1000;
  return { crossOriginIsolated, ticksPerRound: warm, source: stats(keep(sourceUs), sum(keep(sourceUs))), animator: stats(keep(animUs), sum(keep(animUs))) };
}

(window as unknown as { __bench: typeof bench }).__bench = bench;
(window as unknown as { __ready: boolean }).__ready = true;
