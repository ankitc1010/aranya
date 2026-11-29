import { describe, expect, it } from 'vitest';
import type { BodySource } from '../../src/sim/anim/animator';
import { clipSource, createAnimator } from '../../src/sim/anim/animator';
import type { Stance } from '../../src/sim/anim/motion';
import type { Clip } from '../../src/sim/character';
import { DT } from '../../src/sim/math';
import { MOVE } from '../../src/sim/move';
import { copyPose, createPose, forward, maxJointAngle, rotateVec, sampleClip, type Pose } from '../../src/sim/pose';
import { createProbe } from '../../src/sim/probe';
import { body, deg, dirAt, NEEDS, rad, run, seq, type Cue, type MoveId, type Ran } from './harness';
import { loadRam } from './ram';

/*
 * The slice's gates (docs/DESIGN_RUNTIME.md, Measurements; src/sim/probe.ts defines each number) on Ram's real file,
 * played by clipSource through createAnimator's PoseDrive path. Each describe names the gate it measures.
 */

const DIRS = { f: 0, fl: 45, l: 90, bl: 135, b: 180, br: -135, r: -90, fr: -45 } as const;
type Dir = keyof typeof DIRS;
const DIR_NAMES = Object.keys(DIRS) as Dir[];
const log = (...xs: unknown[]) => console.log('[m1 gates]', ...xs);
const cm = (x: number) => x.toFixed(2);

const ch = await loadRam();
/** Every run this file plays, by name, with how deep its soles went: the last describe gates them all. */
const played: [name: string, underCm: Ran['underCm']][] = [];
const play = (name: string, r: Ran) => {
  played.push([name, r.underCm]);
  return r;
};
const clip = (name: string): Clip => {
  const c = ch.clips[name];
  if (!c) throw new Error(`rama has no ${name}`);
  return c;
};

/** Strafes the capsule at `speed` toward `d` with his facing held forward: a lead-in second, then `secs` measured. */
function strafe(name: string, d: (t: number) => number, speed: number, secs: number, stance: Stance = 'stand', lead = 1) {
  const anim = body(ch), probe = createProbe();
  let start = { max: 0, p95: 0, contacts: 0, held: 0 };
  play(name, run(ch, anim, (t) => ({ stick: dirAt(rad(d(t))), speed, aim: 0, stance }), lead + secs, {
    cap: speed, probe,
    onTick: ({ i }) => {
      if (i !== Math.round(lead / DT) - 1) return;
      const m = probe.read().footSlideCm.loco;
      start = { max: m.max, p95: m.p95, contacts: m.contacts, held: m.held };
      probe.reset();
    },
  }));
  return { steady: probe.read(), start };
}

describe('gate: planted foot slide, at most 2 cm (probe foot slide, loco contacts)', () => {
  const rows: string[] = [];
  const groups: Record<string, { max: number[]; p95: number[] }> = {};
  const add = (group: string, max: number, p95: number, contacts: number, held: number, what: string) => {
    const g = (groups[group] ??= { max: [], p95: [] });
    g.max.push(max);
    g.p95.push(p95);
    rows.push(`${group.padEnd(22)} ${what.padEnd(16)} max ${cm(max)} p95 ${cm(p95)} cm over ${contacts} contacts (${held} held)`);
  };

  it.each([['walk', 'strafe_walk'], ['run', 'strafe_run'], ['crouch', 'crouch']] as const)(
    'strafing 2 s in each of 8 directions at the %s loops\' own speeds, facing held',
    (gait, prefix) => {
      for (const d of DIR_NAMES) {
        const speed = clip(`${prefix}_${d}`).speed;
        const { steady, start } = strafe(`${gait} strafe ${d}`, () => DIRS[d], speed, 2, gait === 'crouch' ? 'crouch' : 'stand');
        const m = steady.footSlideCm.loco;
        add(`${gait} 8 dirs`, m.max, m.p95, m.contacts, m.held, `${d} ${speed.toFixed(2)} m/s`);
        add(`${gait} start from idle`, start.max, start.p95, start.contacts, start.held, `${d} ${speed.toFixed(2)} m/s`);
        expect.soft([gait, d, m.contacts > 2, m.max <= 2]).toEqual([gait, d, true, true]);
      }
    },
  );

  it.each([['walk', 1.2, 'stand'], ['run', 2.8, 'stand'], ['crouch', 1.05, 'crouch']] as const)(
    'turning the stick a full circle at 90 degrees a second, %s, facing held',
    (gait, speed, stance) => {
      for (const sense of [1, -1]) {
        const m = strafe(`${gait} circle ${sense > 0 ? 'left' : 'right'}`, (t) => sense * 90 * t, speed, 4, stance).steady.footSlideCm.loco;
        add(`${gait} circle`, m.max, m.p95, m.contacts, m.held, sense > 0 ? 'toward left' : 'toward right');
        expect.soft([gait, sense, m.max <= 2]).toEqual([gait, sense, true]);
      }
    },
  );

  it.each([['walk', 1.2, 'stand'], ['run', 2.8, 'stand'], ['crouch', 1.05, 'crouch']] as const)(
    'reversing the stick, %s, facing held: left to right, forward to back, diagonals',
    (gait, speed, stance) => {
      for (const [a, b] of [[90, -90], [0, 180], [45, -135], [135, -45]] as const) {
        const m = strafe(`${gait} reversal ${a} <-> ${b}`, (t) => (Math.floor(t / 0.8) % 2 === 0 ? a : b), speed, 3.2, stance).steady.footSlideCm.loco;
        add(`${gait} reversals`, m.max, m.p95, m.contacts, m.held, `${a} <-> ${b}`);
        expect.soft([gait, a, b, m.max <= 2]).toEqual([gait, a, b, true]);
      }
    },
  );

  it("at the hero's run speed, 5.6 m/s, in 8 directions (information: the loops are 2.8 m/s)", () => {
    for (const d of DIR_NAMES) {
      const m = strafe(`5.6 m/s strafe ${d}`, () => DIRS[d], MOVE.run, 2).steady.footSlideCm.loco;
      add('5.6 m/s info', m.max, m.p95, m.contacts, m.held, d);
    }
  });

  it('prints the table', () => {
    for (const [g, x] of Object.entries(groups)) log(`${g}: max ${cm(Math.max(...x.max))} cm, largest run p95 ${cm(Math.max(...x.p95))} cm`);
    log(`\n${rows.join('\n')}`);
  });
});

/* ---------------------------------------------------------------------------------------------------------------- */

const run28: Cue = { stick: dirAt(0), speed: 2.8, aim: 0 };
const at = (d: number, speed = 2.8, more: Partial<Cue> = {}): Cue => ({ stick: dirAt(rad(d)), speed, aim: 0, ...more });

/** Each body move from a run and back to it, the stick held. Directional moves go each way they are baked. */
const MOVES: readonly (readonly [string, ReturnType<typeof seq>])[] = [
  ...(['f', 'l', 'b', 'r'] as const).map((d) => [`roll ${d}`, seq([0.8, run28], [1, { ...at(DIRS[d], 5.6), start: 'roll' }], [0.8, run28])] as const),
  ...(['l', 'b', 'r'] as const).map((d) => [`dive ${d}`, seq([0.8, run28], [1.4, { ...at(DIRS[d], 0), start: 'dive', toward: dirAt(rad(DIRS[d])) }], [0.8, run28])] as const),
  ['slide', seq([1, at(0, 6.5, { stance: 'sprint' })], [1.3, { ...at(0, 6.5), start: 'slide' }], [0.8, at(0, 5.6)])],
  ['vault', seq([0.8, at(0, 5.6)], [0.8, { ...at(0, 5.6), start: 'vault' }], [0.8, at(0, 5.6)])],
  ['jump', seq([0.8, at(0, 5.6)], [1, { ...at(0, 5.6), start: 'jump' }], [0.8, at(0, 5.6)])],
  ['cover enter, shuffle, leave', seq([0.8, at(0, 5.6)], [0.4, { ...at(0, 0), start: 'coverEnter' }], [0.8, at(90, 1.6, { stance: 'cover' })], [0.8, at(-90, 1.6)], [0.6, { ...at(0, 5.6), start: 'coverLeave' }], [0.8, at(0, 5.6)])],
  ...(['f', 'b', 'l', 'r'] as const).map((d) => [`hurt from ${d}`, seq([0.8, run28], [0.6, { ...at(0, 0), start: 'hurt', toward: dirAt(rad(DIRS[d] + 180)) }], [0.8, run28])] as const),
  ...(['f', 'b'] as const).map((d) => [`stagger from ${d}`, seq([0.8, run28], [0.8, { ...at(0, 0), start: 'stagger', toward: dirAt(rad(DIRS[d] + 180)) }], [0.8, run28])] as const),
  ['knockdown and get up', seq([0.8, run28], [1.8, { ...at(0, 0), start: 'knockdown', toward: dirAt(Math.PI) }], [0.8, run28])],
  ['grabbed, thrown, get up', seq([0.8, run28], [3.4, { ...at(0, 0), start: 'grabbed', toward: dirAt(Math.PI) }], [0.8, run28])],
  ['last stand and get up', seq([0.8, run28], [1.2, { ...at(0, 0), start: 'lastStand' }], [0.8, { ...at(0, 0), start: 'getUp' }], [0.8, run28])],
  ['death', seq([0.8, run28], [2, { ...at(0, 0), start: 'death' }])],
];

const UPPERS: readonly (readonly [string, ReturnType<typeof seq>])[] = [
  ['draw, hold, release, over a left strafe', seq([0.5, at(90)], [1, { ...at(90), upper: 'draw' }], [0.6, { ...at(90), upper: 'release' }], [0.6, at(90)])],
  ['draw cut by release mid-pull, standing', seq([0.5, at(0, 0)], [0.3, { ...at(0, 0), upper: 'draw' }], [0.6, { ...at(0, 0), upper: 'release' }], [0.5, at(0, 0)])],
  ['quick draw over a back strafe', seq([0.5, at(180)], [0.8, { ...at(180), upper: 'quickDraw' }], [0.5, at(180)])],
  ['staff then staff2 over a run', seq([0.5, at(0, 5.6)], [0.47, { ...at(0, 5.6), upper: 'staff' }], [0.8, { ...at(0, 5.6), upper: 'staff2' }], [0.5, at(0, 5.6)])],
  ['draw cut by staff, aim pitched up', seq([0.5, at(-90)], [0.8, { ...at(-90, 2.8, { pitch: rad(30) }), upper: 'draw' }], [0.8, { ...at(-90), upper: 'staff' }], [0.5, at(-90)])],
];

const TURNS: readonly (readonly [string, ReturnType<typeof seq>])[] = [
  ['stick steps through 8 directions at a run, facing held', seq(...DIR_NAMES.map((d) => [0.5, at(DIRS[d])] as const), [0.5, at(0)])],
  ['stick steps 135 degrees at a run, facing held', seq([0.6, at(0)], [0.6, at(135)], [0.6, at(-90)], [0.6, at(45)], [0.6, at(180)])],
  ['stick steps through 8 directions at a walk, facing held', seq(...DIR_NAMES.map((d) => [0.6, at(DIRS[d], 1.2)] as const))],
  ['forward run into a strafe and back, facing held', seq([0.8, at(0, 5.6)], [0.8, at(90)], [0.8, at(0, 5.6)])],
  ['facing follows: run, swerve, reverse, stop (the slice start, stop and turn)', seq([0.3, { stick: [0, 0] }], [1, { stick: dirAt(0) }], [0.6, { stick: dirAt(rad(70)) }], [1, { stick: dirAt(rad(-110)) }], [1, { stick: [0, 0] }], [0.6, { stick: dirAt(rad(160)), speed: 1.2 }], [0.6, { stick: [0, 0] }])],
];

const STANCES: readonly (readonly [string, ReturnType<typeof seq>])[] = [
  ['stand to crouch and back, moving left', seq([0.6, at(90, 1.1)], [0.8, at(90, 1.1, { stance: 'crouch' })], [0.8, at(90, 1.1)])],
  ['stand to crouch and back, still', seq([0.6, at(0, 0)], [0.8, at(0, 0, { stance: 'crouch' })], [0.8, at(0, 0)])],
  ['crouch to sprint', seq([0.8, at(0, 1, { stance: 'crouch' })], [1, at(0, 7.8, { stance: 'sprint' })])],
  ['crouch walk circling into cover', seq([0.8, at(45, 1, { stance: 'crouch' })], [0.8, at(-90, 1.2, { stance: 'cover' })], [0.8, at(135, 1, { stance: 'crouch' })])],
];

describe('gate: pose jump, worst ratio to the playing clips\' own motion at most 1.5 (probe pose jump)', () => {
  const rows: string[] = [];
  // Open defects, each held at its measured ratio: it may not get worse, and the fix that brings it to 1.5 removes its row.
  // Every other scenario holds 1.5. Cover (2.33 at 60376fb, 2.15 since the release eases the leg in joint space): the
  // cover space's reversal slides the clip's planted foot 12 cm under its lock, and the knee it leaves 42 degrees
  // straighter than the clip's can only bend back fast or sweep the foot through the floor.
  const OPEN: Readonly<Record<string, number>> = {
    'cover enter, shuffle, leave': 2.15,
  };
  const judge = (group: string, list: typeof MOVES) => {
    for (const [name, s] of list) {
      const m = play(name, run(ch, body(ch), s.script, s.seconds)).probe.read().poseJumpDeg;
      const w = m.worst!;
      rows.push(`${group.padEnd(10)} ${name.padEnd(58)} ratio ${m.worstRatio.toFixed(2)} (${w.jumpDeg.toFixed(2)} deg on ${w.joint}, ${w.from} -> ${w.to}${w.blending ? ', blending' : ''}) max ${m.max.toFixed(1)} deg`);
      expect.soft([group, name, m.worstRatio <= (OPEN[name] ?? 1.5) + 0.005]).toEqual([group, name, true]);
    }
  };
  it('through direction changes', () => judge('direction', TURNS));
  it('through stance changes', () => judge('stance', STANCES));
  it("through every body move's entry and exit", () => judge('move', MOVES));
  it('through upper-layer changes', () => judge('upper', UPPERS));
  it('prints the table', () => log(`\n${rows.join('\n')}`));
});

/* ---------------------------------------------------------------------------------------------------------------- */

describe('gate: the torso settles on a new aim within 3 degrees inside 150 ms, legs running any way', () => {
  const J = ch.rig.names.length, arrow = ch.rig.names.indexOf('arrow'), aim = clip('aim');
  const [lo, hi] = aim.aimPitch!;
  const model = createPose(J), pose = createPose(J), v = new Float32Array(3);
  const elevation = (p: Pose, axis: readonly number[]) => {
    forward(ch.rig, p, model);
    rotateVec(model.rot, arrow * 4, axis[0]!, axis[1]!, axis[2]!, v, 0);
    return deg(Math.asin(Math.max(-1, Math.min(1, v[1]! / Math.hypot(v[0]!, v[1]!, v[2]!)))));
  };
  const reference = (pitch: number, axis: readonly number[]) => {
    sampleClip(aim, ((pitch - lo) / (hi - lo)) * aim.duration, pose);
    return elevation(pose, axis);
  };
  // The arrow's shaft is the local axis whose elevation sweeps with the aim clip's pitch.
  const axis = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0], [0, -1, 0], [0, 0, -1]].reduce((best, a) =>
    Math.abs(reference(lo, a) - deg(lo)) + Math.abs(reference(hi, a) - deg(hi)) < Math.abs(reference(lo, best) - deg(lo)) + Math.abs(reference(hi, best) - deg(hi)) ? a : best);

  it('the aim sweep puts the arrow at its pitch (the yardstick)', () => {
    for (const p of [-40, 0, 40]) expect(Math.abs(reference(rad(p), axis) - p)).toBeLessThan(1);
  });

  it.each([['walk', 1.2], ['run', 2.8]] as const)('stepping the pitch 0 to +40 and +40 to -40 with the bow drawn, strafing at a %s in 8 directions', (gait, speed) => {
    const steps = [[1.2, 0, 40], [1.8, 40, -40]] as const;
    const rows: string[] = [];
    for (const d of DIR_NAMES) {
      const err: number[] = [];
      const pitch = (t: number) => rad(t < steps[0][0] ? 0 : t < steps[1][0] ? 40 : -40);
      play(`aim ${gait} ${d}`, run(ch, body(ch), (t, i) => ({ ...at(DIRS[d], speed), pitch: pitch(t), ...(i === 0 ? { upper: 'draw' as const } : {}) }), 2.4, {
        cap: speed,
        onTick: ({ i, req, anim }) => { err[i] = Math.abs(elevation(anim.pose, axis) - reference(req.upper!.pitch, axis)); },
      }));
      const settle = steps.map(([t0]) => {
        const i0 = Math.round(t0 / DT), i1 = Math.round((t0 + 0.6) / DT);
        let last = i0 - 1;
        for (let i = i0; i < i1; i += 1) if (err[i]! > 3) last = i;
        return { ms: (last - i0 + 1) * DT * 1000, after: Math.max(...err.slice(i0 + 9, i1)) };
      });
      const before = Math.max(...err.slice(Math.round(0.8 / DT), Math.round(steps[0][0] / DT)));
      rows.push(`${gait} ${d.padEnd(2)}: settle 0 -> +40 in ${settle[0]!.ms.toFixed(0)} ms, +40 -> -40 in ${settle[1]!.ms.toFixed(0)} ms; error held at 0 ${before.toFixed(2)} deg, after 150 ms ${settle[0]!.after.toFixed(2)} / ${settle[1]!.after.toFixed(2)} deg`);
      expect.soft([gait, d, settle[0]!.ms <= 150, settle[1]!.ms <= 150]).toEqual([gait, d, true, true]);
    }
    log(`\n${rows.join('\n')}`);
  });
});

/* ---------------------------------------------------------------------------------------------------------------- */

describe('gate: input to motion, the body follows the capsule within one tick of the stick changing', () => {
  /** The source's own pose each tick, read as the animator receives it. */
  function watched(inner: BodySource) {
    const poses: Pose[] = [];
    const src: BodySource = {
      supports: (n) => inner.supports(n), upperMask: (r) => inner.upperMask(r), previous: (o) => inner.previous(o),
      sample(req, out) {
        const f = inner.sample(req, out);
        const p = createPose(ch.rig.names.length);
        copyPose(out, p);
        poses.push(p);
        return f;
      },
    };
    return { src, poses };
  }
  /** One run, the stick turning from `a` to `b` degrees on tick `k0` (never, for the control): capsule, source and final pose each tick. */
  function trace(a: number, b: number | null, speed: number, aim: boolean, k0: number) {
    const { src, poses } = watched(clipSource(ch, NEEDS));
    const anim = createAnimator(ch, src), vel: number[][] = [], shown: Pose[] = [];
    const cue = (d: number): Cue => (aim ? at(d, speed) : { stick: dirAt(rad(d)), speed });
    play(`input ${speed} m/s${aim ? '' : ' facing follows'} ${a} -> ${b ?? 'held'}`, run(ch, anim, (_, i) => cue(b !== null && i >= k0 ? b : a), (k0 + 20) * DT, {
      cap: speed,
      onTick: ({ req }) => {
        vel.push([req.root.vel[0], req.root.vel[2]]);
        const p = createPose(ch.rig.names.length);
        copyPose(anim.pose, p);
        shown.push(p);
      },
    }));
    return { vel, poses, shown };
  }
  // Facing held, the source alone turns the body. Facing following, the root's yaw turns him and the source keeps the
  // film's forward run while he is within forwardCatch of his facing, by design, so the shown pose is what answers.
  it.each([['run, facing held', 2.8, true], ['walk, facing held', 1.2, true], ['run, facing follows', 5.6, false]] as const)(
    'stick steps at a %s: ticks from the stick to the capsule, the source and the shown pose answering',
    (name, speed, aim) => {
      const rows: string[] = [];
      for (const [a, b] of [[0, 90], [90, 180], [180, -90], [-90, 45], [45, -135]] as const) {
        const k0 = 90, base = trace(a, null, speed, aim, k0), step = trace(a, b, speed, aim, k0);
        const first = (differs: (i: number) => boolean) => {
          for (let i = 0; i < step.vel.length; i += 1) if (differs(i)) return i - k0;
          return Infinity;
        };
        const capsule = first((i) => Math.hypot(step.vel[i]![0]! - base.vel[i]![0]!, step.vel[i]![1]! - base.vel[i]![1]!) > 1e-6);
        const source = first((i) => maxJointAngle(step.poses[i]!, base.poses[i]!, ch.rig.body) > 0.1);
        const shown = first((i) => maxJointAngle(step.shown[i]!, base.shown[i]!, ch.rig.body) > 0.1);
        rows.push(`${name} ${a} -> ${b}: capsule ${capsule}, source ${source}, shown pose ${shown} ticks`);
        expect.soft([name, a, b, capsule, (aim ? source : shown) - capsule <= 1, shown - capsule <= 1]).toEqual([name, a, b, 0, true, true]);
      }
      log(`\n${rows.join('\n')}`);
    },
  );
});

/* ---------------------------------------------------------------------------------------------------------------- */

describe("gate: slide distance grows with entry speed (D1's slide law: friction 6 m/s², minEntry 4.5 m/s)", () => {
  it('slides at 4.5, 5.5 and 6.5 m/s entry, the clip warped to each slide, with pose jumps held', () => {
    const rows: string[] = [];
    const out: number[] = [];
    for (const entry of [4.5, 5.5, 6.5]) {
      const lasts = entry / 6;
      const s = seq([1.2, at(0, entry, { stance: 'sprint' })], [lasts, { ...at(0, entry), start: 'slide' as MoveId, lasts }], [0.8, at(0, MOVE.run)]);
      const r = play(`slide entry ${entry} m/s`, run(ch, body(ch), s.script, s.seconds));
      const distance = [...r.moveDistance.values()][0]!;
      const m = r.probe.read().poseJumpDeg;
      out.push(distance);
      rows.push(`entry ${entry} m/s: slide lasts ${lasts.toFixed(3)} s, covers ${distance.toFixed(2)} m (law v0²/2f ${(entry * entry / 12).toFixed(2)} m); pose jump ratio ${m.worstRatio.toFixed(2)} (${m.worst!.joint}, ${m.worst!.from} -> ${m.worst!.to})`);
      expect.soft([entry, m.worstRatio <= 1.5]).toEqual([entry, true]);
    }
    log(`\n${rows.join('\n')}`);
    expect(out[1]!).toBeGreaterThan(out[0]!);
    expect(out[2]!).toBeGreaterThan(out[1]!);
  });
});

/* ---------------------------------------------------------------------------------------------------------------- */

describe('gate: no sole goes more than 1 cm under the ground, in every run above', () => {
  it('free and locked feet', () => {
    const rows = played.map(([name, u]) => `${name.padEnd(62)} free ${u.free.toFixed(1)} cm, locked ${u.locked.toFixed(1)} cm under`);
    log(`\n${rows.join('\n')}`);
    log(`deepest: free ${Math.max(...played.map(([, u]) => u.free)).toFixed(1)} cm, locked ${Math.max(...played.map(([, u]) => u.locked)).toFixed(1)} cm over ${played.length} runs`);
    expect(played.length).toBeGreaterThan(100);
    for (const [name, u] of played) expect.soft([name, u.free <= 1, u.locked <= 1]).toEqual([name, true, true]);
  });
});
