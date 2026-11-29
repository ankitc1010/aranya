import { describe, expect, it } from 'vitest';
import ram from '../../src/heroes/ram-combat';
import { defineKit, initAct, phaseAt, stepAct, type ActCtx, type ActOut, type ActState, type Incoming } from '../../src/sim/combat/moves';
import type { Body, Intent, Vitals } from '../../src/sim/combat/actor';
import type { Vec2, Vec3 } from '../../src/sim/math';
import { kitOf } from '../../src/sim/combat/foe';
import sword from '../../src/foes/sword';

type Move = keyof typeof ram.moves;
const DT = 1 / 60;
const UP: Vitals = { health: 100, poise: 60, lastHit: -Infinity, state: { kind: 'up' } };

interface Tick {
  readonly want?: Move | null;
  readonly stick?: Vec2;
  readonly speed?: number;
  readonly holding?: boolean;
  readonly sprint?: boolean;
  readonly incoming?: readonly Incoming[];
  readonly vitals?: Vitals;
  readonly grounded?: boolean;
  /** Upward speed physics adds this tick on top of what was asked, as the controller does climbing an edge. */
  readonly shove?: number;
}

/** Steps the act system with a bare integrator standing in for physics: the capsule goes where `want` asks. */
function actor(start: Partial<Body> = {}, scale = 1) {
  let s: ActState<Move> = initAct<Move>();
  let body: Body = { pos: [0, 0, 0], vel: [0, 0, 0], facing: 0, facingVel: 0, grounded: true, ...start };
  let tick = 0, time = 0;
  const outs: ActOut<Move>[] = [];
  return {
    get state() { return s; },
    get body() { return body; },
    outs,
    step(x: Tick = {}): ActOut<Move> {
      const stick = x.stick ?? [0, 0];
      const intent: Intent<Move> = {
        move: { dir: stick, speed: x.speed ?? (Math.hypot(stick[0], stick[1]) > 0 ? 5.6 : 0), stance: x.sprint ? 'sprint' : 'stand' },
        aim: null, want: x.want ?? null, holding: x.holding ?? false, target: null,
      };
      const ctx: ActCtx<Move> = { kit: ram, intent, incoming: x.incoming ?? [], vitals: x.vitals ?? UP, body, dt: { body: DT * scale, upper: DT * scale }, time, tick, target: null, landed: [] };
      const out = stepAct(s, ctx);
      const dt = DT * scale;
      const grounded = x.grounded ?? true;
      const vel: Vec3 = [out.want[0], grounded ? 0 : out.want[1] + (x.shove ?? 0), out.want[2]];
      body = { ...body, pos: [body.pos[0] + vel[0] * dt, body.pos[1] + vel[1] * dt, body.pos[2] + vel[2] * dt], vel, grounded };
      s = out.state;
      tick += 1;
      time += dt;
      outs.push(out);
      return out;
    },
  };
}

const started = (o: ActOut<Move>, m: Move) => o.events.some((e) => e.kind === 'started' && e.ref.move === m);

describe('moves (P1)', () => {
  it('a roll started on tick n is invulnerable on tick n, and covers 4.2 m before it rises', () => {
    const a = actor();
    const o = a.step({ want: 'roll', stick: [1, 0], speed: 0 });
    expect(started(o, 'roll')).toBe(true);
    expect(o.invulnerable).toBe(true);
    let n = 1;
    while (a.state.body?.move === 'roll' && n < 100) { a.step(); n += 1; }
    expect(a.body.pos[0]).toBeCloseTo(4.2, 1);
    expect(n * DT).toBeCloseTo(0.6, 1);
  });

  it('a press the current move cannot take fires on the first legal tick within 150 ms of real time, at any time scale', () => {
    for (const scale of [1, 0.3]) {
      const a = actor({}, scale);
      a.step({ want: 'roll', stick: [1, 0] });
      // The roll takes a draw from its rise (0.42 s of actor time); press 100 ms of real time before it opens.
      let ticks = 0;
      while ((a.state.body?.t ?? 0) < 0.42 - 0.1 * scale - 1e-9) { a.step(); ticks += 1; }
      const pressed = a.step({ want: 'draw' });
      expect(pressed.events.some((e) => e.kind === 'buffered'), `scale ${scale}`).toBe(true);
      let fired = -1;
      for (let i = 1; i <= 9 && fired < 0; i += 1) if (started(a.step(), 'draw')) fired = i;
      expect(fired, `scale ${scale}`).toBeGreaterThan(0);
      expect(fired * DT, `scale ${scale}`).toBeLessThanOrEqual(0.15);
      void ticks;
    }
  });

  it('a buffered press lives 150 ms of real time and no longer', () => {
    const a = actor({}, 0.3);
    a.step({ want: 'roll', stick: [1, 0] });
    a.step({ want: 'draw' });
    for (let i = 0; i < 9; i += 1) expect(a.state.buffered?.want).toBe('draw'), a.step();
    a.step();
    expect(a.state.buffered).toBeNull();
  });

  it('a body move that claims the upper track cuts a running draw; one that frees it lets the draw continue', () => {
    const roll = actor();
    roll.step({ want: 'draw', holding: true });
    roll.step({ holding: true });
    const cut = roll.step({ want: 'roll', stick: [1, 0], holding: true });
    expect(cut.state.upper).toBeNull();
    expect(cut.events.some((e) => e.kind === 'cancelled' && e.ref.move === 'draw')).toBe(true);
    const dive = actor();
    dive.step({ want: 'draw', holding: true });
    dive.step({ holding: true });
    const kept = dive.step({ want: 'dive', stick: [1, 0], holding: true });
    expect(kept.state.body?.move).toBe('dive');
    expect(kept.state.upper?.move).toBe('draw');
  });

  it('the draw holds at full while Aim is held and eases off when it is let go', () => {
    const a = actor();
    a.step({ want: 'draw', holding: true });
    for (let i = 0; i < 60; i += 1) a.step({ holding: true });
    expect(a.state.upper?.move).toBe('draw');
    expect(a.state.upper?.t).toBeCloseTo(0.46, 6);
    a.step({ holding: false });
    expect(a.state.upper).toBeNull();
  });

  it('a release looses its arrow on exactly one tick, at full speed and in slow motion', () => {
    for (const scale of [1, 0.3, 0.12]) {
      const a = actor({}, scale);
      a.step({ want: 'draw', holding: true });
      for (let i = 0; i < 200; i += 1) a.step({ holding: true });
      a.step({ want: 'release', holding: true });
      for (let i = 0; i < 200; i += 1) a.step();
      const shots = a.outs.flatMap((o) => o.live.filter((l) => l.hit.shape.kind === 'missile' && l.first));
      expect(shots.length, `scale ${scale}`).toBe(1);
      expect(a.outs.flatMap((o) => o.live).length, `scale ${scale}`).toBe(1);
    }
  });

  it('a quick-draw looses after its snap, once, even when no tick lands on the instant', () => {
    const a = actor();
    a.step({ want: 'quickDraw' });
    const at = a.outs.length;
    for (let i = 0; i < 40; i += 1) a.step();
    const live = a.outs.map((o, i) => (o.live.length > 0 ? i : -1)).filter((i) => i >= 0);
    expect(live.length).toBe(1);
    expect((live[0]! - at + 1) * DT).toBeCloseTo(0.16, 1);
  });

  it('slide distance grows with entry speed', () => {
    const slide = (entry: number) => {
      const a = actor({ vel: [0, 0, entry] });
      expect(started(a.step({ want: 'slide', sprint: true, stick: [0, 1], speed: entry }), 'slide')).toBe(true);
      while (a.state.body?.move === 'slide') a.step();
      return a.body.pos[2];
    };
    const [slow, fast] = [slide(4.6), slide(7.8)];
    expect(fast).toBeGreaterThan(slow * 1.8);
    // Friction 6 m/s²: v²/2f, a little short of it because the slide stands up after 1.2 s.
    expect(slow).toBeCloseTo((4.6 * 4.6) / 12, 0);
  });

  it('a slide needs a sprint and its entry speed', () => {
    expect(started(actor({ vel: [0, 0, 7.8] }).step({ want: 'slide', sprint: false }), 'slide')).toBe(false);
    expect(started(actor({ vel: [0, 0, 3] }).step({ want: 'slide', sprint: true }), 'slide')).toBe(false);
  });

  it('an incoming reaction cuts both tracks, pushes him along the hit, and is dodged inside iframes', () => {
    const a = actor();
    a.step({ want: 'draw', holding: true });
    const hit = a.step({ holding: true, incoming: [{ reaction: 'flinch', dir: [1, 0, 0], push: 3 }] });
    expect(hit.state.body?.move).toBe('hurt');
    expect(hit.state.upper).toBeNull();
    expect(hit.want[0]).toBeCloseTo(3);
    const r = actor();
    r.step({ want: 'roll', stick: [1, 0] });
    const dodged = r.step({ incoming: [{ reaction: 'knockdown', dir: [1, 0, 0], push: 3 }] });
    expect(dodged.state.body?.move).toBe('roll');
    expect(dodged.events.some((e) => e.kind === 'dodged')).toBe(true);
  });

  it('a flinch during a brute charge windup does not cancel the charge; a stagger does', () => {
    const need = (m: string) => ({ tag: `brute.${m}`, describe: m, fallback: 'procedural' });
    const brute = defineKit({
      vitals: ram.vitals, hurtboxes: ram.hurtboxes, senses: ram.senses, locomotion: {}, death: 'death',
      reactions: { flinch: 'flinch', stagger: 'stagger', knockdown: 'stagger', launch: 'stagger', grab: 'stagger' },
      fromLocomotion: { charge: 'any' },
      moves: {
        charge: {
          track: 'body', upper: 'claimed', phases: [{ name: 'windup', dur: 0.7 }, { name: 'active', dur: 0.8 }, { name: 'recover', dur: 0.6 }],
          armour: { window: 'any', scale: 0.2 }, drive: { kind: 'lunge', distance: 10, dir: 'facing' }, cancels: {}, motion: need('charge'),
        },
        flinch: { track: 'upper', phases: [{ name: 'shake', dur: 0.2 }], cancels: {}, motion: need('flinch') },
        stagger: { track: 'body', upper: 'claimed', phases: [{ name: 'hit', dur: 0.5 }], cancels: {}, motion: need('stagger') },
        death: { track: 'body', upper: 'claimed', phases: [{ name: 'fall', dur: 1 }, { name: 'dead', dur: 0 }], holds: 'dead', cancels: {}, motion: need('death') },
      },
    });
    const run = (reaction: 'flinch' | 'stagger' | null) => {
      let s: ActState<string> = initAct<string>();
      const step = (want: string | null, incoming: readonly Incoming[] = []) => {
        const out = stepAct(s, {
          kit: brute, intent: { move: { dir: [0, 0], speed: 0, stance: 'stand' }, aim: null, want, holding: false, target: null }, incoming, vitals: UP,
          body: { pos: [0, 0, 0], vel: [0, 0, 0], facing: 0, facingVel: 0, grounded: true }, dt: { body: DT, upper: DT }, time: 1, tick: 60, target: null, landed: [],
        });
        s = out.state;
        return out;
      };
      step('charge');
      for (let i = 0; i < 20; i += 1) step(null);
      return step(null, reaction === null ? [] : [{ reaction, dir: [0, 0, 1], push: 1.5 }]);
    };
    const shaken = run('flinch');
    expect(shaken.state.body?.move).toBe('charge');
    expect(shaken.state.upper?.move).toBe('flinch');
    expect(shaken.want).toEqual(run(null).want);
    expect(run('stagger').state.body?.move).toBe('stagger');
  });

  it('the strongest reaction of a tick wins, and poise-broken knockdowns get up on their own', () => {
    const a = actor();
    a.step({ incoming: [{ reaction: 'flinch', dir: [0, 0, 1], push: 1 }, { reaction: 'knockdown', dir: [0, 0, 1], push: 4 }] });
    expect(a.state.body?.move).toBe('knockdown');
    for (let i = 0; i < 60; i += 1) a.step();
    expect(a.state.body?.move).toBe('getUp');
  });

  it('vitals force the last stand and death; the last stand aims and ends in a get-up when he recovers', () => {
    const a = actor();
    const down: Vitals = { ...UP, health: 0, state: { kind: 'lastStand', by: 2 as never, until: 9 } };
    a.step({ vitals: down });
    expect(a.state.body?.move).toBe('lastStand');
    expect(started(a.step({ vitals: down, want: 'quickDraw' }), 'quickDraw')).toBe(true);
    expect(started(a.step({ vitals: down, want: 'staff' }), 'staff')).toBe(false);
    for (let i = 0; i < 60; i += 1) a.step({ vitals: down });
    expect(a.state.body?.move).toBe('lastStand');
    a.step({ vitals: UP });
    expect(a.state.body?.move).toBe('getUp');
    const d = actor();
    d.step({ vitals: { ...UP, health: 0, state: { kind: 'dead', at: 0 } } });
    for (let i = 0; i < 200; i += 1) d.step({ vitals: { ...UP, health: 0, state: { kind: 'dead', at: 0 } }, want: 'roll', incoming: [{ reaction: 'flinch', dir: [1, 0, 0], push: 1 }] });
    expect(d.state.body?.move).toBe('death');
  });

  it('a jump rises, comes back to the ground and lands on touchdown', () => {
    const a = actor();
    a.step({ want: 'jump', stick: [0, 1], grounded: false });
    let top = 0;
    for (let i = 0; i < 80 && a.state.body?.move === 'jump'; i += 1) {
      const airborne = a.body.pos[1] > 1e-6 || i < 3;
      a.step({ stick: [0, 1], grounded: !airborne && i > 3 });
      top = Math.max(top, a.body.pos[1]);
    }
    expect(top).toBeGreaterThan(0.5);
    expect(a.state.body?.move ?? null).toBeNull();
  });

  /** Flies a leap or jump started at `speed` along +z with the stick released, grounded again once the capsule is back at the start height. */
  function fly(want: Move, speed: number, shoveAt = -1) {
    const a = actor({ vel: [0, 0, speed] });
    a.step({ want, stick: [0, 1], speed, sprint: speed > 6, grounded: false });
    const along: number[] = [];
    let top = 0, i = 0;
    while (a.state.body?.move === want && i < 120) {
      const phase = phaseAt(ram.moves[want].phases, a.state.body.t)?.[0];
      if (phase === 'up' || phase === 'fall') along.push(a.body.vel[2]);
      a.step({ grounded: a.body.pos[1] <= 0 && i > 3, shove: i === shoveAt ? 2.6 : 0 });
      top = Math.max(top, a.body.pos[1]);
      i += 1;
    }
    return { a, along, top };
  }

  it('a leap from a sprint keeps 7.8 m/s along its way through the rise and fall with the stick released, peaking near 1.6 m', () => {
    const { along, top, a } = fly('leap', 7.8);
    expect(along.length).toBeGreaterThan(30);
    for (const v of along) expect(v).toBeCloseTo(7.8, 5);
    expect(top).toBeGreaterThan(1.5);
    expect(top).toBeLessThan(1.7);
    expect(a.body.pos[2]).toBeGreaterThan(4.5);
  });

  it('a leap shoved upward for a tick, as clearing an edge does, still peaks where its own arc does', () => {
    const plain = fly('leap', 5.6).top;
    const shoved = fly('leap', 5.6, 3).top;
    expect(shoved - plain).toBeGreaterThan(0);
    expect(shoved - plain).toBeLessThan(0.05);
  });

  it('a leap from a walk carries 5.6 m/s', () => {
    const { along } = fly('leap', 2.8);
    expect(along.length).toBeGreaterThan(30);
    for (const v of along) expect(v).toBeCloseTo(5.6, 5);
  });

  it('a plain jump is steered by the stick and loses its speed when it is released', () => {
    const { along } = fly('jump', 7.8);
    expect(along.at(-1)!).toBeLessThan(7.8 - 1);
  });

  it('a leap lands into its land phase once grounded after the rise, and a pushed stick frees it to locomotion', () => {
    const a = actor({ vel: [0, 0, 5.6] });
    a.step({ want: 'leap', stick: [0, 1], grounded: false });
    for (let i = 0; i < 40; i += 1) a.step({ grounded: false });
    a.step({ grounded: true });
    a.step({ grounded: true });
    expect(phaseAt(ram.moves.leap.phases, a.state.body!.t)?.[0]).toBe('land');
    a.step({ stick: [0, 1], grounded: true });
    expect(a.state.body).toBeNull();
  });

  it('a lunge that starts at a later phase stands rooted until then: a demon dodge flinches in place, then moves its distance, in iframes for both', () => {
    const kit = kitOf(sword);
    let s = initAct<string>(), pos: Vec3 = [0, 0, 0];
    const rows: { t: number; x: number; invulnerable: boolean; move: string | null }[] = [];
    for (let tick = 0; tick < 50; tick += 1) {
      const out = stepAct(s, {
        kit, intent: { move: { dir: tick === 0 ? [1, 0] : [0, 0], speed: 0, stance: 'stand' }, aim: null, want: tick === 0 ? 'dodge' : null, holding: false, target: null },
        incoming: [], vitals: UP, body: { pos, vel: [0, 0, 0], facing: 0, facingVel: 0, grounded: true }, dt: { body: DT, upper: DT }, time: tick * DT, tick, target: null, landed: [],
      });
      pos = [pos[0] + out.want[0] * DT, 0, pos[2] + out.want[2] * DT];
      rows.push({ t: tick * DT, x: pos[0], invulnerable: out.invulnerable, move: out.state.body?.move ?? null });
      s = out.state;
    }
    const tell = rows.filter((r) => r.t < 0.1 - 1e-6), dodging = rows.filter((r) => r.move === 'dodge');
    expect(Math.max(...tell.map((r) => r.x))).toBeLessThan(1e-9);
    expect(tell.every((r) => r.invulnerable)).toBe(true);
    expect(rows.filter((r) => r.t < 0.32 - 1e-6).every((r) => r.invulnerable)).toBe(true);
    expect(rows.filter((r) => r.t > 0.33 && r.move === 'dodge').some((r) => r.invulnerable)).toBe(false);
    expect(dodging.at(-1)!.x).toBeCloseTo(2.2, 1);
  });

  it('Running instances are fresh per start, and cooldowns gate a start from locomotion', () => {
    const a = actor();
    a.step({ want: 'dive', stick: [1, 0] });
    const first = a.state.body!.instance;
    while (a.state.body !== null) a.step();
    expect(started(a.step({ want: 'dive', stick: [1, 0] }), 'dive')).toBe(false);
    for (let i = 0; i < 40; i += 1) a.step();
    const again = a.step({ want: 'dive', stick: [1, 0] });
    expect(started(again, 'dive')).toBe(true);
    expect(a.state.body!.instance).not.toBe(first);
  });
});
