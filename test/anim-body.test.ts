import { describe, expect, it } from 'vitest';
import { ANIM, JointOverlap, createAnimator, type AnimTuning } from '../src/sim/anim/animator';
import { twoBoneIk } from '../src/sim/anim/feet';
import { mirrorClip } from '../src/sim/anim/locomotion';
import { MOVE } from '../src/sim/move';
import { DT, type Vec2 } from '../src/sim/math';
import { copyPose, createPose, forward, sampleClip } from '../src/sim/pose';
import { biped, BONE, plantedRule } from './fixtures/biped';
import { flat, leanFit, max, measure, p95, scripted, slope, type Script } from './fixtures/drive';

const ch = biped();
const N: Vec2 = [0, 1], S: Vec2 = [0, -1], Z: Vec2 = [0, 0];
const share = (s: number): AnimTuning => ({ ...ANIM, loco: { ...ANIM.loco, cadenceShare: s } });
const log = (...xs: unknown[]) => console.log('[anim]', ...xs);

const GAITS = [
  ['walk', { stick: [0, MOVE.runFrom * 0.999] as Vec2 }],
  ['run', { stick: N }],
  ['sprint', { stick: N, sprint: true }],
] as const;
const GROUNDS = [['flat', flat], ['up 15', slope(15, 0)], ['down 15', slope(15, Math.PI)], ['across 15', slope(15, Math.PI / 2)]] as const;

describe('locomotion: stride matching', () => {
  it.each(GAITS)('%s at the hero speed keeps every planted foot within 2 cm, on flat ground and on 15 degree slopes', (name, cue) => {
    for (const [ground, g] of GROUNDS) {
      const r = measure(createAnimator(ch), scripted(() => cue, 4, g, ch.clips.dash), 60);
      log(`${name} ${ground}: planted slide max ${max(r.slideCm).toFixed(2)} cm, p95 ${p95(r.slideCm).toFixed(2)} cm over ${r.slideCm.length} contacts; source alone ${max(r.sourceSlideCm).toFixed(2)} cm`);
      expect(r.slideCm.length).toBeGreaterThan(4);
      expect(max(r.slideCm)).toBeLessThanOrEqual(2);
    }
  });

  it('a planted foot moves back under the body at exactly the body speed, whatever the cadence and stride split', () => {
    for (const s of [1, 0.6]) {
      for (const [name, cue] of GAITS.slice(1)) {
        const r = measure(createAnimator(ch, share(s)), scripted(() => cue, 3, flat, ch.clips.dash), 60);
        log(`cadenceShare ${s} ${name}: the source's own planted foot slides ${max(r.sourceSlideCm).toFixed(3)} cm at most`);
        expect(max(r.sourceSlideCm)).toBeLessThan(0.5);
      }
    }
  });

  it('gait phase advances by distance: one cycle per warped stride travelled', () => {
    for (const s of [1, 0.6]) {
      const r = measure(createAnimator(ch, share(s)), scripted(() => ({ stick: N }), 4, flat, ch.clips.dash), 60);
      let landings = 0;
      for (let i = 1; i < r.samples.length; i += 1) if (r.samples[i]!.feet.l.planted && !r.samples[i - 1]!.feet.l.planted) landings += 1;
      const warp = (ANIM.loco.runAt / ch.clips.run.speed) ** (1 - s);
      const want = ((MOVE.run / (ch.clips.run.stride! * warp)) * r.samples.length) / 60;
      log(`cadenceShare ${s}: ${landings} left landings in ${(r.samples.length / 60).toFixed(2)} s, expected ${want.toFixed(2)} (cycle ${(ch.clips.run.stride! * warp / MOVE.run).toFixed(3)} s against the clip's ${ch.clips.run.duration.toFixed(3)} s)`);
      expect(Math.abs(landings - want)).toBeLessThanOrEqual(1);
    }
  });

  it('the mirrored stop plays the other foot first, with every planted foot still held in place', () => {
    const stop = ch.clips.run_stop!, m = mirrorClip(stop, ch.rig)!;
    expect(m.contacts.l).toEqual(stop.contacts.r);
    const pose = createPose(ch.rig.names.length), model = createPose(ch.rig.names.length);
    const foot = (clip: typeof stop, f: number, j: number) => {
      sampleClip(clip, f / 60, pose);
      forward(ch.rig, pose, model);
      return [model.pos[j * 3]!, model.pos[j * 3 + 1]!, model.pos[j * 3 + 2]! + clip.travel[f]!];
    };
    for (let f = 0; f < stop.frames; f += 1) {
      const a = foot(stop, f, BONE.foot_L), b = foot(m, f, BONE.foot_R);
      expect(Math.hypot(a[0]! + b[0]!, a[1]! - b[1]!, a[2]! - b[2]!)).toBeLessThan(1e-4);
    }
    let held = 0;
    for (let f = 1; f < m.frames; f += 1) {
      if (!plantedRule(m, 'r', (f - 1) / 60) || !plantedRule(m, 'r', f / 60)) continue;
      const p = foot(m, f, BONE.foot_R), q = foot(m, f - 1, BONE.foot_R);
      expect(Math.hypot(p[0]! - q[0]!, p[2]! - q[2]!)).toBeLessThan(1e-3);
      held += 1;
    }
    expect(held).toBeGreaterThan(5);
  });

  it('walk and run blend in phase: between their speeds the feet still land left, right, left', () => {
    const r = measure(createAnimator(ch), scripted(() => ({ stick: [0, 0.75] }), 4, flat, ch.clips.dash), 60);
    const order: string[] = [];
    for (let i = 1; i < r.samples.length; i += 1) {
      for (const f of ['l', 'r'] as const) if (r.samples[i]!.feet[f].planted && !r.samples[i - 1]!.feet[f].planted) order.push(f);
    }
    expect(order.length).toBeGreaterThan(6);
    for (let i = 1; i < order.length; i += 1) expect(order[i]).not.toBe(order[i - 1]);
  });
});

const SCENES: Record<string, [Script, number]> = {
  'idle to run': [(t) => ({ stick: t < 1 ? Z : N }), 3],
  'run to stop': [(t) => ({ stick: t < 2 ? N : Z }), 4],
  'run, dash, run': [(t) => ({ stick: N, dash: t >= 1.5 && t < 1.5 + DT }), 3.5],
  '180 degree reversal': [(t) => ({ stick: t < 1.5 ? N : S }), 3.5],
};

describe('transitions: inertialized, matched, never gating the capsule', () => {
  it.each(Object.entries(SCENES))('%s keeps the worst blend tick within 1.5x the playing clips own motion', (name, [script, seconds]) => {
    const r = measure(createAnimator(ch), scripted(script, seconds, flat, ch.clips.dash));
    const s = r.samples[r.worstTick]!;
    log(`${name}: ${r.blendTicks} blend ticks, largest jump ${r.maxJumpDeg.toFixed(1)} deg, worst ratio ${r.worstRatio.toFixed(2)} (tick ${r.worstTick}: ${s.jumpDeg.toFixed(1)} against ${s.naturalDeg.toFixed(1)}), planted slide max ${max(r.slideCm).toFixed(1)} cm`);
    expect(r.blendTicks).toBeGreaterThan(10);
    expect(r.worstRatio).toBeLessThanOrEqual(1.5);
  });

  it('a push from rest starts a new source on the very tick the stick moves', () => {
    const push = 4;
    const r = measure(createAnimator(ch), scripted((t) => ({ stick: t < 2 ? N : t < push ? Z : N }), 5, flat, ch.clips.dash));
    const at = Math.round(push / DT);
    expect(r.samples[at - 1]!.blending).toBe(false);
    expect(r.samples[at]!.blending).toBe(true);
  });

  it('a stop brings both feet down under the capsule where it halts, standing in idle with no lock to fight', () => {
    const run = scripted((t) => ({ stick: t < 2 ? N : Z }), 4, flat, ch.clips.dash);
    const anim = createAnimator(ch);
    for (const d of run.drives) anim.step(d, flat, DT);
    const end = run.drives.at(-1)!.root.pos;
    for (const f of ['l', 'r'] as const) {
      const foot = anim.sample.feet[f];
      expect([foot.planted, foot.locked, foot.stepping]).toEqual([true, false, false]);
      expect(Math.hypot(foot.at[0] - end[0], foot.at[2] - end[2])).toBeLessThan(0.2);
    }
  });

  it('a start, a stop and a turn on the spot each report how far the source alone slid its planted feet', () => {
    const stops = [1.95, 2, 2.05, 2.1, 2.15].map((at) => max(measure(createAnimator(ch), scripted((t) => ({ stick: t < at ? N : Z }), at + 1, flat, ch.clips.dash), Math.round(at * 60)).slideCm));
    log(`stop, released at five points of one stride: planted slide ${stops.map((x) => x.toFixed(1)).join(', ')} cm`);
    const cases: Record<string, [Script, number, number]> = {
      start: [(t) => ({ stick: t < 0.5 ? Z : N }), 1.1, 30],
      'turn 135 deg': [(t) => ({ stick: t < 0.5 ? Z : [Math.sin(2.36) * 0.3, Math.cos(2.36) * 0.3] }), 1.5, 30],
    };
    for (const [name, [script, seconds, from]] of Object.entries(cases)) {
      const r = measure(createAnimator(ch), scripted(script, seconds, flat, ch.clips.dash), from);
      log(`${name}: source planted slide max ${max(r.sourceSlideCm).toFixed(1)} cm, shown ${max(r.slideCm).toFixed(1)} cm`);
      expect(r.slideCm.length).toBeGreaterThan(0);
    }
  });
});

describe('the face', () => {
  it('shows the expression of the clip carrying the most weight: the act’s while it plays, the gait’s or idle’s after', () => {
    const faced = { ...ch, clips: { ...ch.clips, idle: { ...ch.clips.idle, face: 'calm' }, run: { ...ch.clips.run, face: 'set' }, dash: { ...ch.clips.dash, face: 'fierce' } } };
    const r = measure(createAnimator(faced), scripted((t) => ({ stick: t < 0.5 ? Z : N, dash: t >= 1.5 && t < 1.5 + DT }), 2.2, flat, faced.clips.dash));
    const at = (s: number) => r.samples[Math.round(s / DT)]!.face;
    expect([at(0.2), at(1.2), at(1.6), at(2.1)]).toEqual(['calm', 'set', 'fierce', 'set']);
  });
});

describe('clips whose feet move on their own', () => {
  it('a turn on the spot plays the turn clip’s own steps: none steps by slack, and past the blend in, no lock holds a foot off the clip', () => {
    const turn: Vec2 = [Math.sin(2.36) * 0.02, Math.cos(2.36) * 0.02];
    const r = measure(createAnimator(ch), scripted((t) => ({ stick: t < 0.5 ? Z : turn }), 1.6, flat, ch.clips.dash));
    const turning = r.samples.filter((s) => s.source.startsWith('turn_'));
    expect(turning.length).toBeGreaterThan(10);
    for (const s of turning) for (const f of ['l', 'r'] as const) expect(s.feet[f].stepping).toBe(false);
    // The blend into the turn holds what it would drag; after it the feet are the clip's.
    let off = 0;
    for (const s of turning.slice(Math.floor(turning.length / 2))) {
      for (const f of ['l', 'r'] as const) {
        expect(s.feet[f].locked).toBe(false);
        off = Math.max(off, Math.hypot(s.feet[f].at[0] - s.feet[f].source[0], s.feet[f].at[2] - s.feet[f].source[2]));
      }
    }
    log(`turn on the spot: ${turning.length} turn ticks, feet at most ${(off * 100).toFixed(2)} cm from the clip's feet`);
    expect(off).toBeLessThan(0.02);
  });
});

describe('lean and look', () => {
  it('lean follows atan(a_lat / g), into the turn, sprung', () => {
    const slalom: Script = (t) => { const h = 0.2 * Math.sin(2 * Math.PI * 0.4 * t); return { stick: [Math.sin(h), Math.cos(h)] }; };
    const r = measure(createAnimator(ch), scripted(slalom, 8, flat, ch.clips.dash), 120);
    const fit = leanFit(r.applied, r.physical);
    let same = 0, strong = 0;
    for (let i = 0; i + fit.lagTicks < r.applied.length; i += 1) {
      if (Math.abs(r.physical[i]!) > 3) { strong += 1; if (Math.sign(r.applied[i + fit.lagTicks]!) === Math.sign(r.physical[i]!)) same += 1; }
    }
    log(`lean slalom: RMS error ${fit.rmsDeg.toFixed(2)} deg at a lag of ${fit.lagTicks} ticks, physical peak ${fit.peakPhysicalDeg.toFixed(1)} deg, applied peak ${max(r.applied.map(Math.abs)).toFixed(1)} deg`);
    expect(same / strong).toBeGreaterThan(0.95);
    expect(fit.rmsDeg).toBeLessThan(3);
    expect(fit.lagTicks).toBeLessThanOrEqual(6);
  });

  it('the head turns toward drive.look, clamped, and lets go of a target behind him', () => {
    const headYaw = (target: [number, number, number] | null) => {
      const anim = createAnimator(ch);
      const model = createPose(ch.rig.names.length);
      const yaws: number[] = [];
      for (let i = 0; i < 90; i += 1) {
        anim.step({ root: { pos: [0, 0, 0], vel: [0, 0, 0], push: [0, 0], facing: 0, facingVel: 0, grounded: true }, intent: { dir: [0, 0], speed: 0 }, act: null, look: target, stopDistance: 0 }, flat, DT);
        forward(ch.rig, anim.pose, model);
        const h = BONE.head * 4, [x, y, z, w] = [model.rot[h]!, model.rot[h + 1]!, model.rot[h + 2]!, model.rot[h + 3]!];
        // The head's forward, its local +Z, in the character's frame.
        const fx = 2 * (x * z + w * y), fz = 1 - 2 * (x * x + y * y);
        yaws.push((Math.atan2(fx, fz) * 180) / Math.PI);
      }
      return yaws;
    };
    const at = (deg: number): [number, number, number] => [3 * Math.sin((deg * Math.PI) / 180), 1.7, 3 * Math.cos((deg * Math.PI) / 180)];
    const none = headYaw(null).at(-1)!;
    const left = headYaw(at(50));
    const far = headYaw(at(100)).at(-1)!;
    const behind = headYaw(at(175)).at(-1)!;
    log(`look: rest ${none.toFixed(1)} deg; target at 50 deg -> ${left[3]!.toFixed(1)} after 3 ticks, ${left.at(-1)!.toFixed(1)} after 1.5 s; target at 100 -> ${far.toFixed(1)} (clamp ${(ANIM.look.maxYaw * 180 / Math.PI).toFixed(1)}); behind -> ${behind.toFixed(1)}`);
    expect(Math.abs(left.at(-1)! - none - 50)).toBeLessThan(4);
    expect(left[3]! - none).toBeLessThan(25);
    expect(far - none).toBeLessThan((ANIM.look.maxYaw * 180) / Math.PI + 2);
    expect(Math.abs(behind - none)).toBeLessThan(3);
  });
});

describe('feet: two-bone IK', () => {
  const rig = ch.rig;
  const leg = rig.legs.l;
  const setup = () => {
    const pose = createPose(rig.names.length), model = createPose(rig.names.length);
    copyPose(rig.rest, pose);
    pose.rot.set([Math.sin(0.15), 0, 0, Math.cos(0.15)].map((v, i) => (i === 3 ? v : v)), leg.shin * 4);
    forward(rig, pose, model);
    return { pose, model };
  };
  const hip = (m: { pos: Float32Array }) => [m.pos[leg.thigh * 3]!, m.pos[leg.thigh * 3 + 1]!, m.pos[leg.thigh * 3 + 2]!] as const;

  it('reaches any target inside soft reach within 1 mm, and never bends the knee backwards or past straight', () => {
    let worst = 0, seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const L = leg.upper + leg.lower;
    for (let n = 0; n < 500; n += 1) {
      const { pose, model } = setup();
      const h = hip(model);
      const u = [rand() * 2 - 1, -rand(), rand() * 2 - 1];
      const ul = Math.hypot(...u);
      const reach = (n < 400 ? 0.2 + 0.77 * rand() : 1 + rand() * 0.3) * L;
      const goal = [h[0] + (u[0]! / ul) * reach, h[1] + (u[1]! / ul) * reach, h[2] + (u[2]! / ul) * reach];
      twoBoneIk(rig, leg, goal, 0, [0, 0, 1], ANIM.feet.soft, pose, model);
      forward(rig, pose, model);
      const a = hip(model), k = leg.shin * 3, f = leg.foot * 3;
      const knee = [model.pos[k]!, model.pos[k + 1]!, model.pos[k + 2]!], ankle = [model.pos[f]!, model.pos[f + 1]!, model.pos[f + 2]!];
      const span = Math.hypot(ankle[0]! - a[0], ankle[1]! - a[1], ankle[2]! - a[2]);
      expect(span).toBeLessThanOrEqual(L + 1e-5);
      // The knee sits on the pole's side of the hip-to-ankle line: bent forward, never back.
      const ux = (ankle[0]! - a[0]) / span, uy = (ankle[1]! - a[1]) / span, uz = (ankle[2]! - a[2]) / span;
      const kx = knee[0]! - a[0], ky = knee[1]! - a[1], kz = knee[2]! - a[2];
      const along = kx * ux + ky * uy + kz * uz;
      const pz = kz - uz * along, py = ky - uy * along;
      if (Math.abs(uz) < 0.9) expect(pz * (1 - uz * uz) - py * uy * uz).toBeGreaterThan(-1e-6);
      if (n < 400) worst = Math.max(worst, Math.hypot(ankle[0]! - goal[0]!, ankle[1]! - goal[1]!, ankle[2]! - goal[2]!));
    }
    log(`IK: worst miss inside soft reach ${(worst * 1000).toFixed(3)} mm over 400 targets; 100 targets past full reach all stop short of straight`);
    expect(worst).toBeLessThan(1e-3);
  });
});

describe('ownership', () => {
  it('createAnimator throws when two layers would write one joint', () => {
    const bad = { ...ch, rig: { ...ch.rig, spine: [BONE.thigh_L, BONE.chest] } };
    expect(() => createAnimator(bad)).toThrow(JointOverlap);
    try { createAnimator(bad); } catch (e) {
      expect((e as JointOverlap).joint).toBe('thigh_L');
      expect((e as JointOverlap).layers).toEqual(['lean', 'feet']);
    }
    const twice = { ...ch, rig: { ...ch.rig, neck: BONE.chest } };
    expect(() => createAnimator(twice)).toThrow(JointOverlap);
    expect(() => createAnimator(ch)).not.toThrow();
  });
});

describe('cost', () => {
  it('one step on the 48-joint rig, median over 2000 ticks', () => {
    const slalom: Script = (t) => { const h = 0.6 * Math.sin(2 * Math.PI * 0.3 * t); return { stick: [Math.sin(h), Math.cos(h)], dash: Math.abs((t % 4) - 2) < DT / 2 }; };
    const run = scripted(slalom, 2400 / 60, slope(8, 0.4), ch.clips.dash);
    const anim = createAnimator(ch);
    for (let i = 0; i < 400; i += 1) anim.step(run.drives[i]!, run.ground, DT);
    const ms: number[] = [];
    for (let i = 400; i < 2400; i += 1) {
      const t0 = performance.now();
      anim.step(run.drives[i]!, run.ground, DT);
      ms.push(performance.now() - t0);
    }
    ms.sort((a, b) => a - b);
    log(`step cost on ${ch.rig.names.length} joints: median ${(ms[1000]! * 1000).toFixed(1)} us, p95 ${(ms[1900]! * 1000).toFixed(1)} us, max ${(ms.at(-1)! * 1000).toFixed(1)} us over 2000 ticks`);
    expect(ms[1000]!).toBeLessThan(0.25);
  });
});
