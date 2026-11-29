import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { filmPlan, readSeconds } from '../../src/story/kit';
import { shotSpan } from '../../src/story/assets';
import { beatIndexOf, localStore, nextIndex, reach, type FlowEntry } from '../../src/story/flow';
import { createActor, finish, startMove, stepActor } from '../../src/story/actors';
import { createDirector, closeUp } from '../../src/story/director';

const ROOT = join(import.meta.dirname, '..', '..');

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

describe('checkpoints', () => {
  it('saves the beat entered and reads it back after a reload', () => {
    const storage = memoryStorage();
    const store = localStore(() => storage);
    expect(store.load()).toEqual({ save: null, reached: [] });
    let s = reach(store.load(), 'panchavati-ram', 'shades', 'rama');
    s = reach(s, 'panchavati-ram', 'illusions', 'rama');
    store.write(s);
    const again = localStore(() => storage).load();
    expect(again.save).toEqual({ chapter: 'panchavati-ram', beat: 'illusions', lead: 'rama' });
    expect(again.reached).toEqual(['panchavati-ram']);
  });

  it('a broken, foreign or blocked storage gives no save and never throws', () => {
    const storage = memoryStorage();
    storage.setItem('aranya.story.v1', '{not json');
    expect(localStore(() => storage).load()).toEqual({ save: null, reached: [] });
    storage.setItem('aranya.story.v1', JSON.stringify({ save: { chapter: 3, beat: 'x', lead: 'ravana' }, reached: [1, 'vow'] }));
    expect(localStore(() => storage).load()).toEqual({ save: null, reached: ['vow'] });
    const blocked = localStore(() => {
      throw new Error('SecurityError');
    });
    expect(blocked.load()).toEqual({ save: null, reached: [] });
    expect(() => blocked.write({ save: null, reached: [] })).not.toThrow();
  });

  it('a saved beat the chapter no longer has starts the chapter from its first beat', () => {
    const entry = { id: 'x', prefix: 30, stage: { kind: 'play', spec: { beats: [{ name: 'a' }, { name: 'b' }] } } } as unknown as FlowEntry;
    expect(beatIndexOf(entry, 'b')).toBe(1);
    expect(beatIndexOf(entry, 'gone')).toBe(0);
  });

  it('the flow skips the other brother’s path chapter', () => {
    const e = (id: string, f: 'rama' | 'laxman' | null): FlowEntry => ({ id, prefix: 0, stage: (f === null ? { kind: 'screen', spec: { title: id } } : { kind: 'play', spec: { title: id, for: f } }) as never });
    const flow = [e('choose', null), e('ram', 'rama'), e('laxman', 'laxman'), e('abduction', null)];
    expect(nextIndex(flow, 0, 'rama')).toBe(1);
    expect(nextIndex(flow, 1, 'rama')).toBe(3);
    expect(nextIndex(flow, 0, 'laxman')).toBe(2);
  });
});

describe('captions on the films’ shot times', () => {
  it('each prologue caption comes up on its shot, a shot’s second after the first has had its reading time', () => {
    const plan = filmPlan('prologue', {
      captions: { a3: 'one two three', b4: ['At Panchavati, by the Godavari, they built a hut of leaves.', 'second'] },
    });
    expect(plan.start).toBe(0);
    expect(plan.end).toBe(42);
    expect(plan.captions[0]).toEqual({ at: shotSpan('prologue', 'a3').start, text: 'one two three' });
    const b4 = shotSpan('prologue', 'b4').start;
    expect(plan.captions[1]!.at).toBe(b4);
    expect(plan.captions[2]!.at).toBeGreaterThanOrEqual(b4 + readSeconds('At Panchavati, by the Godavari, they built a hut of leaves.') - 1e-9);
  });

  it('a range cut from the film keeps only its own shots’ captions, and holds the last for its reading time', () => {
    const plan = filmPlan('abduction', { from: 'c4', captions: { c3: 'gone', c4: 'here', c5: 'Ravana tore the ground loose, line and all, and rose with her into the sky.' } });
    expect(plan.start).toBe(4.75);
    expect(plan.captions.map((c) => c.text)).toEqual(['here', 'Ravana tore the ground loose, line and all, and rose with her into the sky.']);
    expect(plan.hold).toBe(0);
    const vow = filmPlan('vow', { captions: { c7: 'A caption far longer than the six seconds of the vow film can carry, so the last frame must hold while the words are read to the end of the line.' } });
    expect(vow.hold).toBeGreaterThan(0);
  });
});

describe('skip', () => {
  it('runs an actor’s walk to its end at once, facing the way it was going', () => {
    const a = createActor({ name: 'sita', base: 'x', clips: new Map([['idle', { seconds: 3, loop: true }], ['walk', { seconds: 1, loop: true }]]), at: [0, 0, 0], yaw: 0 });
    startMove(a, [[4, 0, 0], [4, 0, 6]], { speed: 1.4, within: 0.4, run: false, face: null });
    stepActor(a, 1 / 60, () => 0);
    expect(a.clip).toBe('walk');
    finish(a, () => 0.5);
    expect(a.pos).toEqual([4, 0.5, 6]);
    expect(a.yaw).toBeCloseTo(0);
    expect(a.clip).toBe('idle');
    expect(a.task?.done).toBe(true);
  });

  it('a walk held back from its mark still ends, so no beat waits on it forever', () => {
    const a = createActor({ name: 'deer', base: 'x', clips: new Map([['idle', { seconds: 3, loop: true }]]), at: [0, 0, 0], yaw: 0 });
    startMove(a, [[0, 0, 7]], { speed: 4.5, within: 0.4, run: true, face: null });
    let ticks = 0;
    while (!a.task!.done && ticks < 60 * 60) {
      stepActor(a, 1 / 60, () => 0);
      a.pos = [0, 0, 0];
      ticks += 1;
    }
    expect(a.task!.done).toBe(true);
    expect(ticks / 60).toBeLessThanOrEqual((7 / 4.5) * 2 + 3 + 0.1);
  });

  it('a walk arrives within its distance on the story clock', () => {
    const a = createActor({ name: 'deer', base: 'x', clips: new Map([['idle', { seconds: 3, loop: true }]]), at: [0, 0, 0], yaw: 0 });
    startMove(a, [[0, 0, 7]], { speed: 1.4, within: 0.4, run: false, face: null });
    let ticks = 0;
    while (!a.task!.done && ticks < 1000) {
      stepActor(a, 1 / 60, () => 0);
      ticks += 1;
    }
    expect(Math.hypot(a.pos[0], a.pos[2] - 7)).toBeLessThanOrEqual(0.41);
    expect(ticks / 60).toBeCloseTo(6.6 / 1.4, 0);
  });
});

describe('the director', () => {
  it('a glide eases from the last view into the new shot, and a close-up stands in front of the face', () => {
    const d = createDirector({ eye: [0, 2, -5], at: [0, 1, 0], fov: 40 });
    const shot = closeUp([0, 1.6, 0], 0, 0, 1.4);
    expect(shot.eye[2]).toBeCloseTo(1.4);
    d.order(() => ({ ...shot, fov: 34 }), 1);
    const half = (() => {
      let v = d.view;
      for (let i = 0; i < 30; i += 1) v = d.step(1 / 60);
      return v;
    })();
    expect(half.eye[2]).toBeGreaterThan(-5);
    expect(half.eye[2]).toBeLessThan(1.4);
    for (let i = 0; i < 40; i += 1) d.step(1 / 60);
    expect(d.view.eye[2]).toBeCloseTo(1.4);
    expect(d.settled()).toBe(true);
  });
});

describe('the owner’s words', () => {
  // The owner's words live in the archived SCRIPT.md and in the archived stage files (summaries, captions, prompts).
  const script = readFileSync(join(import.meta.dirname, 'SCRIPT.md'), 'utf8') + readFileSync(join(import.meta.dirname, 'archived-stages.txt'), 'utf8');
  const dir = join(ROOT, 'src', 'chapters');
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
  // A story text is a string literal of three words or more: marks, ids, moods and clips are single words.
  const LITERAL = /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g;

  it.each(files)('every line in %s is word for word from SCRIPT.md, or marked // new line', (file) => {
    const strays: string[] = [];
    for (const [i, line] of readFileSync(join(dir, file), 'utf8').split('\n').entries()) {
      const code = line.trimStart();
      if (code.startsWith('//') || code.startsWith('*') || code.startsWith('import ') || line.includes('// new line')) continue;
      // A beat's name is its label for checkpoints and logs, not a line anyone reads.
      if (/^name:\s/.test(code)) continue;
      for (const m of line.matchAll(LITERAL)) {
        const text = (m[1] ?? m[2] ?? '').replace(/\\(.)/g, '$1');
        if (text.trim().split(/\s+/).length < 3) continue;
        if (!script.includes(text)) strays.push(`${file}:${i + 1}: ${text}`);
      }
    }
    expect(strays).toEqual([]);
  });
});
