import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { auditGait, CORE_CLIPS, measureGait, parseCharacter, planted, type Character, type Clip, type ClipNeed, type SeamWarning } from '../src/sim/character';
import { createPose, forward } from '../src/sim/pose';
import ram from '../src/heroes/ram';
import { BONES, runFoot, synthetic } from './seam.fixture';

const hero = ram.clips;
const deg = (r: number) => (r * 180) / Math.PI;

async function load(glb: ArrayBuffer, sidecar: unknown, clips: Readonly<Record<string, ClipNeed>> = hero) {
  return parseCharacter(glb, sidecar, clips);
}

async function good(): Promise<Character<typeof hero>> {
  const { glb, sidecar } = synthetic();
  const r = await load(glb, sidecar);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.value as Character<typeof hero>;
}

/** The warnings the need table implies for a file holding `names`: a fallback or absence per missing clip, extras named. */
function impliedWarnings(names: readonly string[], heroClips: Readonly<Record<string, ClipNeed>>): SeamWarning[] {
  const needs: Record<string, ClipNeed> = { ...CORE_CLIPS, ...heroClips };
  const out: SeamWarning[] = [];
  for (const [clip, need] of Object.entries(needs)) {
    if (names.includes(clip)) continue;
    if (need.need === 'fallback') out.push({ kind: 'fallback', clip, use: need.use });
    if (need.need === 'optional') out.push({ kind: 'optionalMissing', clip });
  }
  for (const clip of names) if (!(clip in needs)) out.push({ kind: 'extraClip', clip });
  return out;
}

function frameOf(c: Clip, f: number, joint: number, width: 3 | 4): number[] {
  const a = width === 4 ? c.rot : c.pos;
  const at = (f * (a.length / c.frames / width) + joint) * width;
  return Array.from(a.subarray(at, at + width));
}

describe('seam: parsing a character', () => {
  it('resamples to 60 Hz, a loop dropping its repeated last frame', async () => {
    const c = await good();
    expect([c.clips.run.frames, c.clips.run.duration]).toEqual([30, 0.5]);
    expect([c.clips.bow_draw.frames, c.clips.bow_draw.duration]).toEqual([21, 20 / 60]);
    expect(frameOf(c.clips.run, 12, BONES.indexOf('foot_L'), 3).map((x) => +x.toFixed(5))).toEqual(runFoot(12 / 60, 0.1).map((x) => +x.toFixed(5)));
  });

  it('samples STEP as a hold and CUBICSPLINE through its tangents', async () => {
    const c = await good();
    const chest = BONES.indexOf('chest'), head = BONES.indexOf('head');
    expect(frameOf(c.clips.bow_draw, 11, chest, 4)[1]).toBeCloseTo(0, 6);
    expect(frameOf(c.clips.bow_draw, 13, chest, 4)[1]).toBeCloseTo(Math.SQRT1_2, 6);
    // flat tangents at a quarter of the way: 0.1 + 0.2 * (3s² - 2s³) = 0.13125, where a line would give 0.15
    expect(frameOf(c.clips.bow_draw, 5, head, 3)[1]).toBeCloseTo(0.13125, 5);
  });

  it('lifts an authored turn out of the root into `turn`', async () => {
    const c = await good();
    const t = c.clips.turn_l!;
    expect(deg(t.turn[15]!)).toBeCloseTo(45, 4);
    expect(deg(t.turn[30]!)).toBeCloseTo(90, 4);
    for (const f of [0, 15, 30]) expect(frameOf(t, f, BONES.indexOf('root'), 4).map((x) => Math.abs(+x.toFixed(5)))).toEqual([0, 0, 0, 1]);
  });

  it('carries travel as speed times time, or as the speed curve summed the way the bake moves the feet', async () => {
    const c = await good();
    expect(c.clips.run.travel[15]).toBeCloseTo(0.5, 6);
    const stop = c.clips.run_stop!;
    // curve v_k = 2 - 0.05 k; travel at frame 30 = sum over k < 30 of v_k / 60 = (60 - 0.05 * 435) / 60 m
    expect(stop.travel[30]).toBeCloseTo(0.6375, 5);
    expect(stop.speed).toBe(1.25);
  });

  it('joins a contact the sidecar split at the loop seam, and reads phase0 from the left landing', async () => {
    const c = await good();
    expect(c.clips.run.contacts).toEqual({ l: [[0.1, 0.3]], r: [[21 / 60, 3 / 60]] });
    expect(c.clips.run.phase0).toBeCloseTo(0.2, 6);
    expect([planted(c.clips.run, 'r', 0.49), planted(c.clips.run, 'r', 0.02), planted(c.clips.run, 'r', 0.2)]).toEqual([true, true, false]);
    expect([planted(c.clips.run, 'l', 0.6), planted(c.clips.run, 'l', -0.4)]).toEqual([true, true]);
    expect(c.clips.idle.contacts.l).toEqual([[0, 1]]);
  });

  it('names the roles, measures the legs from the rest pose and keeps stride on gaits only', async () => {
    const c = await good();
    const { rig } = c;
    expect([rig.names[rig.hips], rig.spine.map((j) => rig.names[j]), rig.names[rig.head]]).toEqual(['hips', ['spine', 'chest'], 'head']);
    expect([rig.legs.l.upper, rig.legs.l.lower, rig.legs.l.ankle, rig.legs.l.toe]).toEqual([expect.closeTo(0.42, 6), expect.closeTo(0.4, 6), expect.closeTo(0.08, 6), null]);
    expect([c.clips.run.stride, c.clips.idle.stride]).toEqual([1, null]);
    expect(c.look.face.clips.bow_draw).toBe(3);
    expect(c.look.palette['1']).toEqual({ base: [0x4f / 255, 0x7f / 255, 0xb0 / 255], shade: [0x27 / 255, 0x40 / 255, 0x6f / 255], cls: 1 });
  });

  it('falls back and warns by the need table, and the gait audit agrees with the fixture it was keyed from', async () => {
    const { glb, sidecar } = synthetic();
    const r = await load(glb, sidecar);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.warnings).toEqual(impliedWarnings(Object.keys(sidecar.clips), hero));
    expect(r.value.clips.walk).toBe(r.value.clips.run);
    expect(r.value.clips.hurt).toBeNull();
    const m = measureGait(r.value.rig, r.value.clips.run);
    expect([m.speed.measured, m.stride!.measured]).toEqual([expect.closeTo(2, 3), expect.closeTo(1, 3)]);
    expect(m.contacts).toEqual(r.value.clips.run.contacts);
  });
});

describe('seam: a bad character is refused with every error at once', () => {
  it('a missing required clip', async () => {
    const { glb, sidecar } = synthetic(['idle']);
    expect(await load(glb, sidecar)).toEqual({ ok: false, errors: [{ kind: 'missingClip', clip: 'idle' }] });
  });

  it('a role naming a bone the skin does not have', async () => {
    const { glb, sidecar } = synthetic();
    sidecar.skeleton.roles.head = 'skull';
    expect(await load(glb, sidecar)).toEqual({ ok: false, errors: [{ kind: 'unknownJoint', role: 'head', name: 'skull' }] });
  });

  it('an interval outside its clip', async () => {
    const { glb, sidecar } = synthetic();
    sidecar.clips.run!.feet = { L: { intervals: [[0.1, 0.7]] }, R: { intervals: [[0.35, 0.5]] } };
    expect(await load(glb, sidecar)).toEqual({ ok: false, errors: [{ kind: 'intervalOutsideClip', clip: 'run', foot: 'l', interval: [0.1, 0.7] }] });
  });

  it('a gait clip without a stride', async () => {
    const { glb, sidecar } = synthetic();
    sidecar.clips.run!.stride = null;
    expect(await load(glb, sidecar)).toEqual({ ok: false, errors: [{ kind: 'gaitWithoutStride', clip: 'run' }] });
  });

  it('an event the clip cannot place', async () => {
    const { glb, sidecar } = synthetic();
    sidecar.clips.bow_release!.events = { release: 0.9 };
    expect(await load(glb, sidecar)).toEqual({ ok: false, errors: [{ kind: 'unknownEvent', clip: 'bow_release', event: 'release' }] });
  });

  it('a hero clip reusing a core name', async () => {
    const { glb, sidecar } = synthetic();
    expect(await load(glb, sidecar, { ...hero, dash: { need: 'required' } })).toEqual({ ok: false, errors: [{ kind: 'heroRedeclaresCoreClip', clip: 'dash' }] });
  });

  it('all of them in one file, plus a key of the wrong type', async () => {
    const { glb, sidecar } = synthetic(['idle']);
    sidecar.skeleton.roles.head = 'skull';
    sidecar.clips.run!.stride = null;
    sidecar.clips.bow_release!.events = { release: 0.9 };
    sidecar.heightM = 'tall';
    const r = await load(glb, sidecar, { ...hero, dash: { need: 'required' } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.kind)).toEqual(['heroRedeclaresCoreClip', 'badSidecar']);
    sidecar.heightM = 1.6;
    const all = await load(glb, sidecar, { ...hero, dash: { need: 'required' } });
    expect(all.ok ? [] : all.errors.map((e) => e.kind).sort()).toEqual(['gaitWithoutStride', 'heroRedeclaresCoreClip', 'missingClip', 'unknownEvent', 'unknownJoint']);
  });
});

/* -------------------------------------------------------------------------------------------------------------- */

/** Prints one row per clip: what the sidecar says beside what the motion says, by auditGait's rule. */
function table(c: Character): string {
  const rows = [['clip', 'speed decl', 'speed meas', 'pair offset', 'stride decl', 'stride meas', 'contact frames off', 'hips travel m', 'maxStepDeg']];
  const seen = new Set<Clip>();
  for (const clip of Object.values(c.clips) as (Clip | null)[]) {
    if (!clip || seen.has(clip)) continue;
    seen.add(clip);
    const m = measureGait(c.rig, clip);
    const f = m.contactFrames;
    rows.push([
      clip.name, m.speed.declared.toFixed(3), m.speed.measured.toFixed(3), m.speed.offset.toFixed(3),
      m.stride?.declared.toFixed(3) ?? '-', m.stride?.measured.toFixed(3) ?? '-', `${f.extra}+${f.missed} of ${f.declared}`,
      clip.loop ? '-' : m.hipsTravel.toFixed(3), clip.maxStepDeg.toFixed(1),
    ]);
  }
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((r) => r[i]!.length)));
  return rows.map((r) => r.map((x, i) => x.padEnd(widths[i]!)).join('  ')).join('\n');
}

function files(dir: string, id: string): { glb: ArrayBuffer; sidecar: unknown; bytes: number } | null {
  const g = join(dir, `${id}.glb`), j = join(dir, `${id}.json`);
  if (!existsSync(g) || !existsSync(j)) return null;
  const b = readFileSync(g);
  return { glb: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), sidecar: JSON.parse(readFileSync(j, 'utf8')), bytes: b.byteLength };
}

const C1_DIR = process.env.ARANYA_SEAM_DIR ?? '/home/ankit-chauhan/Projects/Games/aranya-chars/assets/chars';

describe("seam: C1's Ram as it stands", () => {
  const c1 = files(C1_DIR, 'rama');
  if (!c1) console.log(`skipping C1's Ram: no rama.glb and rama.json in ${C1_DIR} (set ARANYA_SEAM_DIR to point elsewhere)`);

  it.skipIf(!c1)('parses, with exactly the warnings its clip list implies, and the gait audit agrees or says where not', async () => {
    const t0 = performance.now();
    const r = await load(c1!.glb, c1!.sidecar);
    const ms = performance.now() - t0;
    if (!r.ok) throw new Error(`C1's Ram does not load: ${JSON.stringify(r.errors, null, 1)}`);
    const c = r.value;
    const names = Object.keys((c1!.sidecar as { clips: object }).clips);
    const need = r.warnings.filter((w) => w.kind === 'fallback' || w.kind === 'optionalMissing' || w.kind === 'extraClip');
    expect(need).toEqual(impliedWarnings(names, hero));
    const gait = r.warnings.flatMap((w) => (w.kind === 'gaitDisagrees' ? [w.disagreement] : []));
    expect(gait).toEqual(auditGait(c));
    const dropped = r.warnings.filter((w) => w.kind === 'droppedChannel');
    console.log(
      `C1 rama: ${c1!.bytes} bytes, ${c.rig.names.length} joints, ${names.length} clips, parsed in ${ms.toFixed(1)} ms\n${table(c)}` +
        `\ngait disagreements: ${gait.length === 0 ? 'none' : `\n${gait.map((d) => `  ${d.clip} ${d.field}: declared ${d.declared}, measured ${d.measured}`).join('\n')}`}` +
        `\ndropped channels: ${dropped.map((d) => (d.kind === 'droppedChannel' ? `${d.node} (${d.why}, ${d.clips.length} clips)` : '')).join(', ') || 'none'}`,
    );
  });

  it.skipIf(!c1)('keeps its hips in place: no travel in the gait loops, under 10 cm net in a one-shot', async () => {
    const r = await load(c1!.glb, c1!.sidecar);
    if (!r.ok) return;
    const { rig, clips } = r.value;
    const model = createPose(rig.names.length), pose = createPose(rig.names.length);
    for (const clip of [clips.walk, clips.run, clips.sprint]) {
      const xz = new Set<string>();
      for (let f = 0; f < clip.frames; f += 1) {
        pose.rot.set(clip.rot.subarray(f * rig.names.length * 4, (f + 1) * rig.names.length * 4));
        pose.pos.set(clip.pos.subarray(f * rig.names.length * 3, (f + 1) * rig.names.length * 3));
        forward(rig, pose, model);
        xz.add(`${model.pos[rig.hips * 3]!.toFixed(3)} ${model.pos[rig.hips * 3 + 2]!.toFixed(3)}`);
      }
      expect([clip.name, xz.size]).toEqual([clip.name, 1]);
    }
    for (const clip of Object.values(clips) as (Clip | null)[]) if (clip && !clip.loop) expect([clip.name, measureGait(rig, clip).hipsTravel < 0.1]).toEqual([clip.name, true]);
  });
});
