import { describe, expect, it } from 'vitest';
import type { Clip } from '../src/sim/character';
import { createPose, forward, sampleClip } from '../src/sim/pose';
import { ANKLE, biped, plantedRule } from './fixtures/biped';

const ch = biped();
const J = ch.rig.names.length;

/** The foot joint's position in the clip's own world: character space turned by the lifted yaw and moved by the lifted travel. */
function clipWorldFoot(clip: Clip, frame: number, foot: 'l' | 'r'): [number, number, number] {
  const pose = createPose(J), model = createPose(J);
  sampleClip(clip, frame / 60, pose);
  forward(ch.rig, pose, model);
  const j = ch.rig.legs[foot].foot;
  const x = model.pos[j * 3]!, y = model.pos[j * 3 + 1]!, z = model.pos[j * 3 + 2]!;
  const yaw = clip.turn[frame]!;
  return [x * Math.cos(yaw) + z * Math.sin(yaw), y, -x * Math.sin(yaw) + z * Math.cos(yaw) + clip.travel[frame]!];
}

const clips = Object.values(ch.clips).filter((c): c is Clip => c !== null);

describe('biped fixture', () => {
  it('has C1 layout: 48 joints, legs of a 1.8 m man', () => {
    expect(J).toBe(48);
    expect(ch.rig.legs.l.upper + ch.rig.legs.l.lower).toBeCloseTo(0.824, 3);
    expect(ANKLE).toBeGreaterThan(0.07);
    expect(ANKLE).toBeLessThan(0.1);
  });

  it('gait speeds and strides are close to C1s', () => {
    expect(ch.clips.walk.speed).toBeCloseTo(0.77, 2);
    expect(ch.clips.run.speed).toBeCloseTo(3.06, 2);
    expect(ch.clips.run.stride).toBeCloseTo(2.04, 2);
    expect(ch.clips.sprint.speed).toBeCloseTo(4.29, 2);
  });

  it.each(clips.map((c) => [c.name, c] as const))('%s: a planted foot holds still in the clip world, on the ground or heel-up', (_, clip) => {
    let checked = 0;
    for (const foot of ['l', 'r'] as const) {
      let anchor: [number, number, number] | null = null;
      for (let f = 0; f < clip.frames; f += 1) {
        if (!plantedRule(clip, foot, f / 60) || !plantedRule(clip, foot, (f + 1) / 60) && f + 1 < clip.frames) { anchor = null; continue; }
        const p = clipWorldFoot(clip, f, foot);
        expect(p[1] - ANKLE).toBeGreaterThan(-5e-4);
        expect(p[1] - ANKLE).toBeLessThan(0.06);
        if (anchor) {
          expect(Math.hypot(p[0] - anchor[0], p[2] - anchor[2])).toBeLessThan(1e-3);
          checked += 1;
        } else anchor = p;
      }
    }
    expect(checked).toBeGreaterThan(5);
  });

  it('every gait clip lands its left foot at its own phase0', () => {
    for (const c of [ch.clips.walk, ch.clips.run, ch.clips.sprint]) {
      const down = c.phase0 * c.duration;
      expect(plantedRule(c, 'l', down + 1e-3)).toBe(true);
      expect(plantedRule(c, 'l', down - 1 / 60)).toBe(false);
    }
  });

  it('every clip moves: maxStepDeg is measured', () => {
    for (const c of clips) expect(c.maxStepDeg).toBeGreaterThan(0.05);
  });
});
