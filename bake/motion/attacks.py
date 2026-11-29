"""A soldier's attack as one row of data, made into a clip on the film's rig.

F1's table (src/foes/<category>.ts) gives an attack three phases, `windup`, `active` and `recover`, each with its seconds, and key poses
placed at (phase, u).  A row (Attack) is that: the Phases with F1's seconds, and in each the Keys, each a pose authored on the film's rig
at fraction u of its phase.  A hero's move has its own phase list (Laxman's charge is gather, build and full); a phase of 0 seconds is a
hold, which starts where the phase before it ends.  A key can also say how the segment that ends on it eases (`ease`) and how far the root moves
along the row's `dir` (`move`, metres; degrees from his facing toward his left).  A key pose is in the figure's frame at the root
where it lands: a foot that stays on the ground while the root moves m metres sits m / anim.K units further back.  The clip starts on
the row's `start` (the soldier's guard, which his idle starts on), so a key at (windup, 0) is that guard and is not written.

The segment between two keys is authored if shorter than MotionBricks' shortest generation (GEN_MIN, 0.6 s): the pose before it
eased into the key pose (EASE: 'smooth'; 'in' accelerates from rest and 'linear' holds one speed, so a blow that lands at full speed
is an 'in' segment then 'linear' ones; 'out' decelerates).  A longer one is generated: MotionBricks makes the motion from the last
four 30 Hz frames before it to the key pose, placed `move` metres on, and every frame is retargeted onto the film's rig.  A generation
comes in steps of 4/30 s, so a generated segment lasts the nearest length the model makes and the keys after it land a little off F1's
time.  The root moves along a smoothstep over each segment; the clip's feet are planted on it (anim.plant).  A foot only steps if a
key pose lifts it: two keys on the ground slide the foot between them.

Events (fractions of the clip, as cast.Motion keeps them): each phase's start, and `hit`, at (phase, u) of the row's `hit`
(the start of active unless the row says otherwise, none when it is None), both read off the clip's real times.

A row's `feet` replaces the key poses' ankles with footwork laid out on the ground: a function of the clip's time, how far the root
has moved along `dir` and how far it has turned, giving each foot where it stands or swings, so a foot that is down stays down
wherever the root goes.  It needs every segment authored.

    flock ~/Projects/Games/.gpu.lock ~/Projects/Movies/ramayana/.mm/env/bin/python bake/motion/attacks.py rk_brute slam

draws a row's start and key poses on its soldier with the film engine (bake/out/motion/sheet_<id>_<name>.png), to author them;
`... rk_brute slam clip` draws twelve frames of the clip as made, before the bake plants its feet.  The rows are in rows_<id>.py."""
import os, sys, math
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.dirname(HERE)); sys.path.insert(0, HERE)
from dataclasses import dataclass
from typing import Callable
import numpy as np
import cast as CA, anim as AN
from film import Pose, Face
import mb, retarget as RT, moves as MV
from chars import rakshasa as RK

GEN_MIN = (6 * mb.PER_TOKEN - 2 * mb.BOUNDARY) / mb.FPS
EASE = dict(smooth=CA.smooth01, linear=lambda u: u, out=lambda u: 1 - (1 - u) ** 2, **{'in': lambda u: u * u})


@dataclass(frozen=True)
class Key:
    u: float
    pose: Pose
    ease: str = 'smooth'
    move: float = 0.


@dataclass(frozen=True)
class Phase:
    name: str
    seconds: float
    keys: tuple


@dataclass(frozen=True)
class Attack:
    name: str
    does: str
    start: Pose
    phases: tuple                  # windup, active, recover
    hit: tuple = ('active', 0.)
    dir: float = 0.
    face: Face = None
    carried: str = ''              # a move that leaves the ground: what the capsule carries
    spin: float = 0.               # degrees the root turns over the `turn` span (a turn the key poses cannot hold); his feet turn with him
    turn: tuple = ('active', 'recover')   # the spin's span: from the start of one phase to the start of another (None: the clip's end)
    feet: Callable = None          # footwork in the ground frame: (seconds, root metres along dir, root yaw degrees) -> Pose fields; None: the keys' feet
    plant: bool = True             # False: a move whose feet leave the ground or skid (its speed is then measured from the touching feet)
    root: Callable = None          # metres the root has moved along dir by clip seconds (a hero's drive law); None: each key's `move` on a smoothstep
    measure: bool = False          # an unplanted clip's speed is measured from its touching feet, as the film's falls are (a hero's); False: the root's
    mix: Callable = None           # (a, b, t) -> Pose between two keys on an authored segment; None: Pose.mix


def weapon(c, fingers):
    """rfing and rpalm that turn a soldier's right hand so the spear, sword or club in it (it runs along the hand's thumb side,
    chars/rakshasa.glsl) points along c, the fingers as near `fingers` as that allows"""
    c = RT.nz(c); f = np.asarray(fingers, float); y = RT.nz(f - c * (c @ f))
    return dict(rfing=tuple(float(x) for x in y), rpalm=tuple(float(x) for x in np.cross(c, y)))


def rows(cid):
    """(the film figure the soldier's key poses are authored on, his attack rows)"""
    import importlib; m = importlib.import_module('rows_' + cid); return m.FIG, m.ROWS


def motion(row, fig):
    """the row as a cast.Motion on figure `fig`, the film figure its key poses were authored on"""
    body = RT.Body(fig.dim, fig.build); a = math.radians(row.dir); u = np.array([math.sin(a), math.cos(a)])
    root = lambda s: (u[0] * s / body.leg, u[1] * s / body.leg, 0.)          # s metres along dir -> SOMA's (x, z, heading)
    segs, t, s, end = [], 0., 0., row.start                                  # segs: (start s, seconds, root s, move, pose of 0..1)
    starts = np.cumsum([0.] + [ph.seconds for ph in row.phases]); nominal = lambda ph, x: starts[[p.name for p in row.phases].index(ph)] + x * next(p.seconds for p in row.phases if p.name == ph)
    keys = [(starts[i] + k.u * ph.seconds, k) for i, ph in enumerate(row.phases) for k in ph.keys]
    assert all(b[0] > a_[0] + 1e-6 for a_, b in zip(keys, keys[1:])) and keys[0][0] > 0, 'keys must rise in time and start after 0'

    def find(tt):
        for sg in segs:
            if tt <= sg[0] + sg[1] + 1e-9: return sg, min(1., max(0., (tt - sg[0]) / sg[1]))
        return segs[-1], 1.

    def keyed(tt):
        if tt <= 0 or not segs: return row.start
        (_, _, _, _, f), x = find(tt); return f(x)

    def pose_at(tt):
        p = keyed(tt)
        return p if not stepped else p.set(**row.feet(tt, root_at(tt), yaw(tt / T) if row.spin else 0.))

    def root_at(tt):
        if row.root is not None: return row.root(max(0., tt))
        if tt <= 0 or not segs: return 0.
        (_, _, s0, m, _), x = find(tt); return s0 + m * CA.smooth01(x)

    nom, act, gen, prev, stepped = [0.], [0.], [], 0., False
    for tn, k in keys:
        if tn - prev < GEN_MIN:
            d = round((tn - prev) * 60) / 60; gen.append(False)
            f = (lambda a_, b, e: lambda x: row.mix(a_, b, e(x)) if row.mix else a_.mix(b, e(x)))(end, k.pose, EASE[k.ease])
        else:
            ctx = [RT.soma_of(body, pose_at(t - (3 - i) * MV.DT), root(root_at(t - (3 - i) * MV.DT))) for i in range(4)]
            c = MV.generate(ctx, [mb.Slot(pose=RT.soma_of(body, k.pose, root(s + k.move)))], MV.tokens_for(tn - prev))
            n = len(c.hips) - 1; d = n * MV.DT; gen.append(True)
            roots = [root(s + k.move * CA.smooth01(j / n)) for j in range(1, n + 1)]
            f = MV.interp(MV.unwrap([end] + MV.film_frames(body, c.R[1:], c.hips[1:], roots, (k.pose.lhand, k.pose.rhand))), False)
        segs.append((t, d, s, k.move, f)); t += d; s += k.move; end = f(1.); prev = tn; nom.append(tn); act.append(t)
    assert row.feet is None or not any(gen), f'{row.name}: footwork needs every segment authored'
    T = t; real = lambda tn: float(np.interp(tn, nom, act)); last = len(row.phases) - 1
    ev = {ph.name: real(starts[i]) for i, ph in enumerate(row.phases)}; hit = {} if row.hit is None else dict(hit=real(nominal(*row.hit)))
    speed = lambda x: (lambda sg, y: sg[3] * 6 * y * (1 - y) / sg[1])(*find(x * T))      # m/s: the smoothstep's slope
    # m/s over the frame that starts at x: the runtime and anim.plant carry a frame's speed to the next frame (travel[f + 1] = travel[f]
    # + v[f] / 60), so a drive law that slows fast (a lunge) declares the root's real travel only as a frame difference, not its slope.
    if row.root is not None: speed = lambda x: (row.root(min(T, x * T + 1 / AN.FPS)) - row.root(x * T)) * AN.FPS
    note = row.does + '; ' + ', '.join(f'{ph.name} {ev[ph.name]:.2f}-{(ev[row.phases[i + 1].name] if i < last else T):.2f} s' for i, ph in enumerate(row.phases))
    note += f'; {sum(not g for g in gen)} segments authored, {sum(gen)} MotionBricks' + (f'; {row.carried}' if row.carried else '')
    t0, t1 = (ev[row.turn[0]], ev[row.turn[1]] if row.turn[1] else T) if row.spin else (0., T)
    yaw = (lambda x: row.spin * CA.smooth01((x * T - t0) / (t1 - t0))) if row.spin else None
    stepped = row.feet is not None
    planted = row.plant and not row.spin
    m = CA.Motion(row.name, lambda x: pose_at(x * T), T, plant=planted, speed=None if row.measure and not planted else speed, yaw=yaw, dir=row.dir, face=row.face, note=note,
                  source='motionbricks' if any(gen) else 'authored', events={**{k: round(v / T, 4) for k, v in {**ev, **hit}.items()}})
    m.speed_of = None; return m


if __name__ == '__main__':
    import attacks as AT, sheet as SH
    cid, name = sys.argv[1:3]; fig, rs = AT.rows(cid); row = next(r for r in rs if r.name == name)
    if sys.argv[3:4] == ['clip']:
        m = AT.motion(row, fig); P = {f'{x * m.period:.2f}s': (m.at(x), None) for x in np.linspace(0, 1, 12)}; tag = f'{cid}_{name}_clip'
    else: P = {'start': (row.start, None), **{f'{ph.name[0]}{k.u:g}': (k.pose, None) for ph in row.phases for k in ph.keys}}; tag = f'{cid}_{name}'
    SH.sheet(P, os.path.join(HERE, '..', 'out', 'motion', f'sheet_{tag}.png'), ('right',), fig=fig, at=(0, 9.5, 2.), half=11.)
