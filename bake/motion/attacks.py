"""A soldier's attack as one row of data, made into a clip on the film's rig.

A row (Attack) names the attack, says in one line what a player sees, and lists its phases in order.  Each Phase lasts some
seconds, ends on a key pose authored on the film's rig, and moves the root `move` metres along the row's `dir` (degrees from his
facing toward his left).  A key pose is in the figure's frame at the root where its phase ends: a foot that stays on the ground
while the root moves m metres sits m / anim.K units further back.  The clip starts on the row's `start` (the soldier's guard,
which his idle starts on), and ends on the last phase's pose.

A phase shorter than MotionBricks' shortest generation (GEN_MIN, 0.6 s) is authored: the pose before it eased into its key pose
(EASE: 'smooth'; 'in' accelerates from rest and 'linear' holds one speed, so a blow that lands at full speed is an 'in' phase
then 'linear' ones; 'out' decelerates).  A longer one is generated: MotionBricks makes the motion from
the last four 30 Hz frames before it to its key pose, placed `move` metres on, and every frame is retargeted onto the film's rig.
A generation comes in steps of 4/30 s, so a generated phase lasts the nearest length the model makes.  The root moves along a
smoothstep over each phase; the clip's feet are planted on it (anim.plant).  A foot only steps if a key pose lifts it: two keys on
the ground slide the foot between them.

Events (fractions of the clip, as cast.Motion keeps them): each phase's start, and `hit`, the end of the phase the row names.

    flock ~/Projects/Games/.gpu.lock ~/Projects/Movies/ramayana/.mm/env/bin/python bake/motion/attacks.py rk_brute slam

draws a row's start and key poses on its soldier with the film engine (bake/out/motion/sheet_<id>_<name>.png), to author them;
`... rk_brute slam clip` draws twelve frames of the clip as made, before the bake plants its feet."""
import os, sys, math
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.dirname(HERE)); sys.path.insert(0, HERE)
from dataclasses import dataclass
import numpy as np
import cast as CA
from film import Pose, Face
import mb, retarget as RT, moves as MV
from chars import rakshasa as RK

GEN_MIN = (6 * mb.PER_TOKEN - 2 * mb.BOUNDARY) / mb.FPS
EASE = dict(smooth=CA.smooth01, linear=lambda u: u, out=lambda u: 1 - (1 - u) ** 2, **{'in': lambda u: u * u})


@dataclass(frozen=True)
class Phase:
    name: str
    seconds: float
    pose: Pose
    move: float = 0.
    ease: str = 'smooth'


@dataclass(frozen=True)
class Attack:
    name: str
    does: str
    start: Pose
    phases: tuple
    hit: str
    dir: float = 0.
    face: Face = None


def weapon(c, fingers):
    """rfing and rpalm that turn a soldier's right hand so the spear, sword or club in it (it runs along the hand's thumb side,
    chars/rakshasa.glsl) points along c, the fingers as near `fingers` as that allows"""
    c = RT.nz(c); f = np.asarray(fingers, float); y = RT.nz(f - c * (c @ f))
    return dict(rfing=tuple(float(x) for x in y), rpalm=tuple(float(x) for x in np.cross(c, y)))


def motion(row, fig):
    """the row as a cast.Motion on figure `fig`, the film figure its key poses were authored on"""
    body = RT.Body(fig.dim, fig.build); a = math.radians(row.dir); u = np.array([math.sin(a), math.cos(a)])
    root = lambda s: (u[0] * s / body.leg, u[1] * s / body.leg, 0.)          # s metres along dir -> SOMA's (x, z, heading)
    segs, t, s, end = [], 0., 0., row.start                                  # segs: (start s, seconds, root s, move, pose of 0..1)

    def find(tt):
        for sg in segs:
            if tt <= sg[0] + sg[1] + 1e-9: return sg, min(1., max(0., (tt - sg[0]) / sg[1]))
        return segs[-1], 1.

    def pose_at(tt):
        if tt <= 0 or not segs: return row.start
        (_, _, _, _, f), x = find(tt); return f(x)

    def root_at(tt):
        if tt <= 0 or not segs: return 0.
        (_, _, s0, m, _), x = find(tt); return s0 + m * CA.smooth01(x)

    for ph in row.phases:
        if ph.seconds < GEN_MIN:
            d = round(ph.seconds * 60) / 60; f = (lambda a_, b, e: lambda x: a_.mix(b, e(x)))(end, ph.pose, EASE[ph.ease])
        else:
            ctx = [RT.soma_of(body, pose_at(t - (3 - i) * MV.DT), root(root_at(t - (3 - i) * MV.DT))) for i in range(4)]
            c = MV.generate(ctx, [mb.Slot(pose=RT.soma_of(body, ph.pose, root(s + ph.move)))], MV.tokens_for(ph.seconds))
            n = len(c.hips) - 1; d = n * MV.DT
            roots = [root(s + ph.move * CA.smooth01(k / n)) for k in range(1, n + 1)]
            f = MV.interp(MV.unwrap([end] + MV.film_frames(body, c.R[1:], c.hips[1:], roots, (ph.pose.lhand, ph.pose.rhand))), False)
        segs.append((t, d, s, ph.move, f)); t += d; s += ph.move; end = f(1.)
    T = t; starts = {ph.name: sg[0] for ph, sg in zip(row.phases, segs)}
    hit = next(sg[0] + sg[1] for ph, sg in zip(row.phases, segs) if ph.name == row.hit)
    speed = lambda x: (lambda sg, y: sg[3] * 6 * y * (1 - y) / sg[1])(*find(x * T))      # m/s: the smoothstep's slope
    gen = [ph.seconds >= GEN_MIN for ph in row.phases]
    note = row.does + '; ' + ', '.join(f'{ph.name} {sg[1]:.3f} s {"MotionBricks" if g else "authored, " + ph.ease}' for ph, sg, g in zip(row.phases, segs, gen))
    m = CA.Motion(row.name, lambda x: pose_at(x * T), T, plant=True, speed=speed, dir=row.dir, face=row.face, note=note,
                  source='motionbricks' if any(gen) else 'authored', events={**{k: round(v / T, 4) for k, v in starts.items()}, 'hit': round(hit / T, 4)})
    m.speed_of = None; return m


# The brute (chars.rakshasa.HULK): his club stands up out of his right fist in K_GUARD.
BRUTE_GUARD = CA.rk_idle(0)
SLAM_WINDUP = Pose(pel=(-.5, 7.7, -.7), pelr=(-24, -8, -4), cher=(-14, -12, 0), hedr=(20, 14, 0),
                   rh=(-1.3, 16.0, -1.3), rel=(-.6, .5, .6), rhand='grip', **weapon((.15, .45, -.88), (.3, .9, .3)),
                   lh=(2.2, 11.6, 4.2), lel=(1, -.5, -.2), lhand='fist', lfing=(-.2, .1, 1), lpalm=(-1, 0, 0),
                   lf=(1.0, 2.8, .9), lkn=(.2, .2, 1), lft=(14, 24), rf=(-1.3, .75, -.9), rkn=(-.4, 0, 1), rft=(-44, 0))
SLAM_SWING = Pose(pel=(-.3, 7.0, .6), pelr=(-6, 10, 0), cher=(-4, 8, 0), hedr=(8, -12, 0),
                  rh=(-1.1, 14.6, 3.6), rel=(-1, -.2, .3), rhand='grip', **weapon((.05, .9, .45), (0, -.3, 1)),
                  lh=(2.6, 10.5, 1.5), lel=(1, -.4, -.4), lhand='fist', lfing=(-.1, -.4, 1), lpalm=(-1, 0, 0),
                  lf=(1.1, 1.9, 2.4), lkn=(.2, .1, 1), lft=(12, 14), rf=(-1.3, .75, -.9), rkn=(-.4, 0, 1), rft=(-44, 0))
SLAM_IMPACT = Pose(pel=(-.2, 5.9, 1.7), pelr=(6, 24, 0), cher=(4, 28, 0), hedr=(0, -36, 0),
                   rh=(-.7, 4.45, 7.6), rel=(-1, .3, -.2), rhand='grip', **weapon((.05, -1, -.05), (.1, -.5, .85)),
                   lh=(2.8, 8.0, -1.0), lel=(1, -.2, -.6), lhand='fist', lfing=(0, -1, -.2), lpalm=(-1, 0, 0),
                   lf=(1.1, .75, 3.6), lkn=(.2, 0, 1), lft=(10, 0), rf=(-1.3, .75, -.9), rkn=(-.4, 0, 1), rft=(-44, 0))
SLAM_HOLD = SLAM_IMPACT.set(pel=(-.2, 5.7, 1.7), cher=(4, 31, 0))
SLAM_GATHER = SLAM_IMPACT.set(pel=(-.3, 6.7, 2.1), pelr=(-4, 14, 0), cher=(0, 14, 0), hedr=(6, -20, 0),
                              rh=(-1.7, 6.6, 6.2), rel=(-1, -.3, -.3), **weapon((0, .1, 1), (.2, -.9, .2)),
                              lh=(2.4, 9.4, 2.0), lel=(1, -.4, -.4), lfing=(-.2, .1, 1),
                              rf=(-1.3, 1.9, .4), rkn=(-.4, 0, 1), rft=(-44, 12))
SLAM_STEP = SLAM_GATHER.set(pel=(-.1, 7.4, 2.5), pelr=(-10, 6, 0), cher=(-6, 6, 0), hedr=(14, -6, 0),
                            rh=(-2.5, 9.2, 4.2), rel=(-1, -.2, -.4), **weapon((0, .8, .6), (.1, -.3, 1)),
                            lh=(1.8, 10.6, 4.6), lel=(1, -.6, 0), rf=(-1.3, .75, 1.6), rft=(-44, 0))
SLAM = Attack('slam', 'overhead club slam: the club goes up behind his head and his front knee lifts, then he stamps forward and '
              'brings the club over the top into the ground in front of him, holds, steps the back foot up and settles into guard',
              BRUTE_GUARD, (Phase('windup', .7, SLAM_WINDUP), Phase('swing', .07, SLAM_SWING, ease='in'),
                            Phase('strike', .08, SLAM_IMPACT, ease='linear'), Phase('impact', .2, SLAM_HOLD),
                            Phase('gather', .2, SLAM_GATHER), Phase('step', .2, SLAM_STEP),
                            Phase('recover', .6, BRUTE_GUARD, move=(SLAM_IMPACT.lf[2] - BRUTE_GUARD.lf[2]) * RT.K)),
              hit='strike', face=Face(frown=.4, mouth=.6, teeth=.5))

ROWS = dict(rk_brute=(RK.HULK, [SLAM]))      # soldier id -> (the film figure his key poses are authored on, his attack rows)


if __name__ == '__main__':
    import sheet as SH
    cid, name = sys.argv[1:3]; fig, rows = ROWS[cid]; row = next(r for r in rows if r.name == name)
    if sys.argv[3:4] == ['clip']:
        m = motion(row, fig); P = {f'{x * m.period:.2f}s': (m.at(x), None) for x in np.linspace(0, 1, 12)}; tag = f'{cid}_{name}_clip'
    else: P = {'start': (row.start, None), **{ph.name: (ph.pose, None) for ph in row.phases}}; tag = f'{cid}_{name}'
    SH.sheet(P, os.path.join(HERE, '..', 'out', 'motion', f'sheet_{tag}.png'), ('front', 'right'), fig=fig, at=(0, 9.5, 2.), half=11.)
