"""The cast's motions as functions of time, copied from the archived game's bake/cast.py (~/Projects/Games/archive/aranya-mobile),
which built them from the film's pose library (lau.poses) and the film's characters.  A Motion is sampled at 60 fps by anim.py.

`period` is the clip's length in seconds.  The archive drew a run cycle as 8 drawings at 12 fps (.667 s, 180 steps a minute) and kept
that; the idle breath and the walk were slowed to read as breathing and walking at 60 fps.  `source` says where the poses come from:
'film' is a film pose function or a mix of the film's own poses, 'authored' is a new clip built in this bake from the film's rig and
poses (see the clip's note)."""
import math
from dataclasses import dataclass, field
from typing import Callable
from film import PZ, Pose, Face

TAU = 2 * math.pi


@dataclass
class Motion:
    name: str
    at: Callable[[float], Pose]          # t in 0..1 over the clip
    period: float                        # seconds
    loop: bool = False
    source: str = 'film'
    note: str = ''
    face: Face = None                    # the expression the clip plays with
    events: dict = field(default_factory=dict)   # name -> t in 0..1
    yaw: Callable[[float], float] = None # authored turns: degrees the root turns by t
    turn: float = 0.                     # degrees the whole figure is turned by (the archer faces the bow along +x; -90 puts the arrow on +z)


def keys(t, K):
    """piecewise mix of [(t, Pose)] with smoothstep easing between keys (the archive's keys)"""
    for (a, A), (b, B) in zip(K, K[1:]):
        if t <= b:
            u = max(0., min(1., (t - a) / max(b - a, 1e-6))); return A.mix(B, u * u * (3 - 2 * u))
    return K[-1][1]


def idle(t):
    s = math.sin(TAU * t)
    return PZ.CONTRA.set(cher=(-6, .8 * s, -7), hedr=(-6, 2 + .8 * s, 4), lhand='grip', lh=(2.3, 7.9 + .08 * s, .9))


def run(t, stride=4.2, lift=2.4, lean=16):
    return PZ.run(t, stride=stride, lift=lift, lean=lean).set(lhand='grip')


def walk(t): return PZ.walk(t).set(lhand='grip')


def evade(t):
    a = PZ.run(.1, stride=3., lift=1.2, lean=30).set(pel=(0, 6.6, .4), lhand='grip')
    b = PZ.run(.3, stride=5.6, lift=3.4, lean=34).set(pel=(0, 9.4, 1.2), lhand='grip')
    c = PZ.run(.55, stride=5.2, lift=2.6, lean=24).set(pel=(0, 8.6, .8), lhand='grip')
    d = PZ.run(.85, stride=3.2, lift=.6, lean=26).set(pel=(0, 6.9, .2), lhand='grip')
    return keys(t, [(0, a), (.3, b), (.6, c), (.85, d), (1., idle(0))])


STRUCK = Pose(pel=(0, 8.0, -.7), pelr=(0, -8, 0), cher=(4, -16, 3), hedr=(3, -12, 4), lh=(3.4, 9.8, -1.2), rh=(-3.4, 9.6, -1.4), lel=(.6, -.3, -.7), rel=(-.6, -.3, -.7),
              lhand='grip', rhand='open', lf=(1.2, .75, .6), rf=(-1.0, .9, -1.2), lkn=(.2, 0, 1), rkn=(-.2, 0, 1))


def hurt(t): return keys(t, [(0, idle(0)), (.4, STRUCK), (1, STRUCK.mix(idle(0), .5))])


def fall(t): return keys(t, [(0, STRUCK), (.5, PZ.KNEEL.set(lhand='grip')), (1, PZ.KNEEL.set(cher=(0, 22, 0), hedr=(0, 18, 0), lhand='grip'))])


DRAW, AIM, LOOSE = Face(frown=.3, squint=.2), Face(frown=.45, squint=.35), Face(frown=.3)


def hero_motions():
    """the hero's clips with the film's poses: names as docs/FRAME.md asks"""
    return [
        Motion('idle', idle, 3.0, loop=True, note='cast.idle: CONTRA with a breath'),
        Motion('walk', walk, 1.0, loop=True, note='lau.poses.walk'),
        Motion('run', run, 8 / 12, loop=True, note='lau.poses.run(stride 4.2, lift 2.4, lean 16) as the archive ran it'),
        Motion('sprint', lambda t: run(t, stride=5.4, lift=3.0, lean=24), .6, loop=True, note='lau.poses.run with a longer stride and more lean'),
        Motion('dash', evade, 6 / 24, note='cast.evade: a low burst forward', face=Face(frown=.3)),
        Motion('hurt', hurt, 3 / 12, face=Face(frown=.5, squint=.5), note='cast.hurt'),
        Motion('fall', fall, 6 / 8, face=Face(sad=.5, lid=.6), note='cast.fall'),
        Motion('kneel', lambda t: PZ.KNEEL.set(lhand='grip'), .5, loop=True, face=Face(sad=.4, lid=.7), note='lau.poses.KNEEL'),
    ]


def archer_motions():
    """Ram's bow: the film's archer pose, bow toward the figure's +x"""
    return [
        Motion('bow_draw', lambda t: PZ.archer(t), 4 / 12, face=DRAW, turn=-90, note='lau.poses.archer(draw 0..1)'),
        Motion('bow_aim', lambda t: PZ.archer(1. + .03 * math.sin(TAU * t)), 1.0, loop=True, face=AIM, turn=-90, note='archer at full draw, a small tremble'),
        Motion('bow_release', lambda t: PZ.archer(1. - .7 * t), 4 / 12, face=LOOSE, turn=-90, events=dict(release=0.), note='archer letting go'),
    ]
