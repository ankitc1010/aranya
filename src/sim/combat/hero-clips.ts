import type { ActClip } from '../anim/animator';
import type { Character, Clip } from '../character';
import type { Seconds } from '../math';
import { markTime, type ActOut, type Kit, type MoveDef, type PhaseName } from './moves';

/**
 * The bridge from moves to the clips a character file has, until M1's createAnimator(ch, source) takes a PoseDrive.
 * The design's P1.0 plan: the slice's animator plays one whole-body clip at a time, so a move becomes the clip its
 * row names, warped so the move's phases fill the clip, and the phases no row names play locomotion. It assumes
 * clips on purpose; it goes when the motion source lands.
 *
 * An upper-track move shows only while the legs are in locomotion. A move whose tag has no row plays by its kind:
 * death and a knockdown `fall` (else `hurt`), another reaction `hurt`, an attack `attack`, when the file has them. A row's clip the file lacks plays
 * locomotion.
 */
interface Segment {
  /** The move's phases this clip spans, in order. */
  readonly phases: readonly PhaseName[];
  readonly clip: string;
  /** Loops on its own clock while the phase holds, rather than spanning the phases. */
  readonly loop?: boolean;
  /** Plays as a flight: the body rises and falls over the segment and plants no foot. */
  readonly flight?: boolean;
}

/** Ram's rows, from the clips he declares (ram.ts) and the core set, so his file's clip policy stays the slice's. */
const RAM: Readonly<Record<string, readonly Segment[]>> = {
  'ram.roll': [{ phases: ['go', 'roll'], clip: 'dash', flight: true }],
  'ram.dive': [{ phases: ['go', 'air'], clip: 'dash', flight: true }, { phases: ['land'], clip: 'hurt' }],
  'ram.slide': [{ phases: ['drop', 'slide'], clip: 'dash' }],
  'ram.vault': [{ phases: ['plant', 'over'], clip: 'dash', flight: true }],
  'ram.jump': [{ phases: ['up', 'fall'], clip: 'dash', flight: true }],
  'ram.hurt': [{ phases: ['hit', 'recover'], clip: 'hurt' }],
  'ram.stagger': [{ phases: ['hit', 'recover'], clip: 'hurt' }],
  'ram.knockdown': [{ phases: ['fall', 'ground'], clip: 'hurt' }],
  'ram.grabbed': [{ phases: ['held', 'thrown'], clip: 'hurt' }],
  'ram.lastStand': [{ phases: ['down', 'hold'], clip: 'hurt' }],
  'ram.death': [{ phases: ['fall', 'dead'], clip: 'hurt' }],
  'ram.draw': [{ phases: ['raise', 'pull', 'full'], clip: 'bow_draw' }],
  'ram.release': [{ phases: ['loose', 'nock'], clip: 'bow_release' }],
  'ram.quickDraw': [{ phases: ['snap'], clip: 'bow_draw' }, { phases: ['loose', 'nock'], clip: 'bow_release' }],
  'ram.staff': [{ phases: ['windup', 'active', 'recover'], clip: 'bow_release' }],
  'ram.staff2': [{ phases: ['windup', 'active', 'recover'], clip: 'bow_release' }],
};

export interface ClipBridge {
  /** The act clip for this tick's motion request, or null for locomotion. `dt` is the actor's body dt. */
  act(motion: ActOut<string>['motion'], dt: Seconds): ActClip | null;
}

export function createClipBridge(ch: Character, kit: Kit<string>): ClipBridge {
  const clips = ch.clips as unknown as Readonly<Record<string, Clip | null | undefined>>;
  const reactions = new Set<string>(Object.values(kit.reactions));
  const byTag = new Map<string, { readonly move: string; readonly def: MoveDef<string> }>();
  for (const [move, def] of Object.entries(kit.moves)) byTag.set(def.motion.tag, { move, def });

  const rows = (tag: string): readonly Segment[] => {
    const row = RAM[tag];
    if (row !== undefined) return row;
    const m = byTag.get(tag);
    if (m === undefined) return [];
    const all = m.def.phases.map((p) => p.name);
    const down = m.move === kit.death || m.move === kit.reactions.knockdown;
    const clip = down && clips.fall ? 'fall' : down || reactions.has(m.move) ? 'hurt' : m.def.hits !== undefined ? 'attack' : null;
    return clip === null ? [] : [{ phases: all, clip }];
  };

  // A held phase's clock: real time stands still in it, so the loop keeps its own.
  let held = { key: '', t: 0 };

  const play = (tag: string, instance: number, phase: PhaseName, t: Seconds, dt: Seconds): ActClip | null => {
    const m = byTag.get(tag);
    if (m === undefined) return null;
    const segs = rows(tag);
    const k = segs.findIndex((s) => s.phases.includes(phase));
    if (k < 0) return null;
    const seg = segs[k]!;
    const clip = clips[seg.clip];
    if (!clip) return null;
    const phases = m.def.phases;
    const from = markTime(phases, [seg.phases[0]!, 0]);
    const to = markTime(phases, [seg.phases[seg.phases.length - 1]!, 1]);
    const id = instance * 4 + k;
    if (seg.loop) {
      const key = `${id}`;
      held = held.key === key ? { key, t: held.t + dt } : { key, t: Math.max(0, t - from) };
      return { clip, t: held.t % clip.duration, id };
    }
    const u = to > from ? Math.min(1, Math.max(0, (t - from) / (to - from))) : 1;
    return seg.flight ? { clip, t: u * clip.duration, id, flight: to - from } : { clip, t: u * clip.duration, id };
  };

  return {
    act(motion, dt) {
      if (motion.body.kind === 'move') return play(motion.body.tag, motion.body.instance, motion.body.phase, motion.body.t, dt);
      const up = motion.upper;
      if (up === null) return null;
      const m = byTag.get(up.tag);
      if (m === undefined) return null;
      return play(up.tag, up.instance, up.phase, markTime(m.def.phases, [up.phase, up.u]), dt);
    },
  };
}
