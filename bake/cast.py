"""The cast's motions as functions of time, copied from the archived game's bake/cast.py (~/Projects/Games/archive/aranya-mobile),
which built them from the film's pose library (lau.poses) and the film's characters.  A Motion is sampled at 60 fps by anim.py.

`period` is the clip's length in seconds.  The archive drew a run cycle as 8 drawings at 12 fps (.667 s, 180 steps a minute) and kept
that; the idle breath and the walk were slowed to read as breathing and walking at 60 fps.  `source` says where the poses come from:
'film' is a film pose function or a mix of the film's own poses, 'authored' is a new clip built in this bake from the film's rig and
poses (see the clip's note)."""
import math
import numpy as np
from dataclasses import dataclass, field
from typing import Callable
from film import PZ, Pose, Face
from lau.rig import solve, DIM
from chars import sita as SI, rakshasa as RK, ravana as RV

TAU = 2 * math.pi

# the bind pose: arms out and down, elbows a little bent, fingers open, feet apart, so no two limbs touch and the SDF's smooth unions
# never weld an arm to the body
BIND = Pose(lh=(4.87, 8.6, .13), rh=(-4.87, 8.6, .13), lel=(0, -.3, -1), rel=(0, -.3, -1), lhand='open', rhand='open', lf=(1.2, .75, .1), rf=(-1.2, .75, .1))


REGION = ((-14., -2, -10), (14., 22, 10))     # figure units searched for the surface: room for a spear, a club or a long arm held out


def fitted_bind(fig, stance=1., **hands):
    """BIND on another figure's proportions.  BIND's targets are absolute, so on a shorter leg the ankle cannot reach the floor (the
    spearman's hang .53 units up) and on a longer arm the elbow folds.  Here each leg is as straight as Ram's, the feet as far apart for
    the leg's length (times `stance`), and each hand at BIND's angle from its shoulder and the same fraction of the arm's reach.
    hands: hand shapes other than BIND's open ones, e.g. rhand='grip' for a hand that never lets go of its weapon."""
    D = {**DIM, **fig.dim}; leg = D['th'] + D['sh']; dx = (BIND.lf[0] - DIM['hipx']) * leg / (DIM['th'] + DIM['sh']) * stance; fx = D['hipx'] + dx
    py = BIND.lf[1] - D['hipy'] + math.sqrt(leg ** 2 * .9995 - dx ** 2 - BIND.lf[2] ** 2)
    p = BIND.set(pel=(0, py, 0), lf=(fx,) + BIND.lf[1:], rf=(-fx,) + BIND.rf[1:])
    a = np.asarray(BIND.lh) - solve(BIND, DIM)['J'][4]; frac = np.linalg.norm(a) / (DIM['up'] + DIM['fore'])
    lh = solve(p, D, fig.build)['J'][4] + a / np.linalg.norm(a) * frac * (D['up'] + D['fore'])
    return p.set(lh=tuple(float(x) for x in lh), rh=(-float(lh[0]), float(lh[1]), float(lh[2])), **hands)


@dataclass
class Motion:
    name: str
    at: Callable[[float], Pose]          # t in 0..1 over the clip
    period: float                        # seconds
    loop: bool = False
    source: str = 'film'
    note: str = ''
    face: Face = None                    # the expression the clip plays with
    events: dict = field(default_factory=dict)   # name -> t in 0..1 of the clip; the sidecar gets seconds (anim.event_seconds)
    yaw: Callable[[float], float] = None # authored turns: degrees the root turns by t
    turn: float = 0.                     # degrees the whole figure is turned by (the archer faces the bow along +x; -90 puts the arrow on +z)
    plant: bool = False                  # anim.plant rolls the planted feet without slipping
    speed: Callable[[float], float] = None   # with plant: root speed by t, as a fraction of the clip named in speed_of
    speed_of: str = 'run'
    link: dict = field(default_factory=dict)  # where the clip joins a cycle: {'exitClip': 'run', 'exitPhase': 0..1} or entry
    gear: Callable[[float], dict] = None   # what the props do by t: {'bow': 'hand' | 'drawn', 'arrow': bool, 'release': 0..1}
    curves: Callable[[float], dict] = None # film uniforms the runtime animates by t, written per frame to the sidecar: {'gild': 0..1}
    dir: float = 0.                      # with plant: degrees from forward (+z) toward the figure's left (+x) the clip travels in; a strafe left is 90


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


def evade(t, rest=None):
    a = PZ.run(.1, stride=3., lift=1.2, lean=30).set(pel=(0, 6.6, .4), lhand='grip')
    b = PZ.run(.3, stride=5.6, lift=3.4, lean=34).set(pel=(0, 9.4, 1.2), lhand='grip')
    c = PZ.run(.55, stride=5.2, lift=2.6, lean=24).set(pel=(0, 8.6, .8), lhand='grip')
    d = PZ.run(.85, stride=3.2, lift=.6, lean=26).set(pel=(0, 6.9, .2), lhand='grip')
    return keys(t, [(0, a), (.3, b), (.6, c), (.85, d), (1., rest or idle(0))])


STRUCK = Pose(pel=(0, 8.0, -.7), pelr=(0, -8, 0), cher=(4, -16, 3), hedr=(3, -12, 4), lh=(3.4, 9.8, -1.2), rh=(-3.4, 9.6, -1.4), lel=(.6, -.3, -.7), rel=(-.6, -.3, -.7),
              lhand='grip', rhand='open', lf=(1.2, .75, .6), rf=(-1.0, .9, -1.2), lkn=(.2, 0, 1), rkn=(-.2, 0, 1))


def hurt(t): return keys(t, [(0, idle(0)), (.4, STRUCK), (1, STRUCK.mix(idle(0), .5))])


STRUCK_PAST = STRUCK.set(pel=(0, 7.8, -.95), cher=(6, -22, 5), hedr=(5, -18, 6))


def hurt_heavy(t, rest=None): rest = rest or idle(0); return keys(t, [(0, rest), (.16, STRUCK_PAST), (.4, STRUCK), (1, rest)])


RUN_T = 8 / 12                                      # the run cycle's period
SPRINT_T, SPRINT_CF, SPRINT_R, SPRINT_OFF = .6, .27, 3.55, -.9     # cycle s, contact fraction, half the ground a foot covers, its centre (units)


def sprint(ph, lean=26, lift=3.4):
    """lau.poses.run's shape pushed to a sprint: the foot lands under the hip and drives back fast, the swing folds the heel up and
    brings the knee high, the arms pump hard with the elbows at a right angle.  The foot lands just ahead of the hip; the measured root speed is in the sidecar."""
    a = 2 * math.pi * ph; s_, c = math.sin(a), math.cos(a)

    def foot(p):
        p %= 1.
        if p < SPRINT_CF: q = p / SPRINT_CF; return SPRINT_R * (1 - 2 * q) + SPRINT_OFF, 0., -6 + 46 * q
        q = (p - SPRINT_CF) / (1 - SPRINT_CF); e = q * q * (3 - 2 * q)
        z = -SPRINT_R + SPRINT_OFF + 2 * SPRINT_R * e - 1.0 * math.sin(math.pi * min(1, q / .55)) * (1 - e)     # the heel folds up behind first
        y = lift * math.sin(math.pi * q) ** .7 + .8 * math.sin(math.pi * min(1, q / .5)) * (q < .5)
        return z, y, 40 * (1 - q) - 6 * q
    lz, ly, lp = foot(ph); rz, ry, rp = foot(ph + .5)
    return Pose(pel=(0, 7.3 + .35 * math.sin(2 * a + .6), .5), pelr=(14 * c, lean * .55, 0), cher=(-30 * c, lean * .5, 0), hedr=(14 * c, -lean * .75, 0),
                lf=(.5, .75 + ly, lz), rf=(-.5, .75 + ry, rz), lft=(4, lp), rft=(-4, rp), lkn=(.1, .2, 1), rkn=(-.1, .2, 1),
                lh=(1.7, 10.4 - 1.1 * c, 1.3 - 3.0 * c), rh=(-1.7, 10.4 + 1.1 * c, 1.3 + 3.0 * c), lel=(.4, -.5, -1), rel=(-.4, -.5, -1), lhand='grip', rhand='fist')
START_PH = .3                                       # run phase the start pushes off from: the left foot late in its contact


def _cadence(f): return .5 + .5 * f                # a starting or stopping runner keeps most of his cadence and shortens his stride


def _phase(F, t, n=40):
    """run phase covered by time t (0..1 of the clip) when the speed fraction is F(t): the integral of cadence / period"""
    us = np.linspace(0, t, n + 1); return float(np.trapezoid([_cadence(F(u)) for u in us], us))


def _stride_pose(f, ph, lean):
    k = f / _cadence(f); return PZ.run(ph, stride=max(.6, 4.2 * k), lift=.4 + 2.0 * k, lean=lean).set(lhand='grip')


START_S, STOP_S = .5, .6
START_F = lambda t: 1 - (1 - t) ** 2
STOP_F = lambda t: (1 - t) ** 2


def run_start(rest=None, stride=_stride_pose, period=RUN_T, lean0=16, ph0=START_PH):
    """stride(f, ph, lean): the run's pose at speed fraction f, run phase ph and lean; period: the run cycle's; lean0: the run's lean;
    ph0: the run phase the start pushes off from (another hero's run)"""
    rest = rest or idle(0)

    def at(t):
        f = START_F(t); ph = ph0 + _phase(START_F, t) * START_S / period
        lean = lean0 + 14 * math.sin(math.pi * min(1, t / .8))           # leans hard into the first strides, settles to the run's
        p = stride(f, ph, lean); dip = .35 * math.sin(math.pi * min(1, t / .3))
        p = p.set(pel=(p.pel[0], p.pel[1] - dip, p.pel[2]))
        return rest.mix(p, smooth01(t / .3))
    ph_end = (ph0 + _phase(START_F, 1.) * START_S / period) % 1
    return Motion('run_start', at, START_S, plant=True, speed=START_F, source='authored', link=dict(exitClip='run', exitPhase=round(ph_end, 4)),
                  note="idle (CONTRA) into lau.poses.run: speed eases out to the run's in .5 s, cadence from half to full, stride grows, a pelvis dip to push off and a lean that overshoots; feet planted")


STOP_PH = .0


def run_stop(rest=None, stride=_stride_pose, period=RUN_T, lean0=16):
    rest = rest or idle(0)

    def at(t):
        f = STOP_F(t); ph = STOP_PH + _phase(STOP_F, t) * STOP_S / period
        lean = lean0 - 26 * math.sin(math.pi * min(1, t / .75)) + 4 * math.sin(math.pi * max(0, (t - .6) / .4))   # brakes leaning back, settles forward
        p = stride(f, ph, lean).mix(rest, smooth01((t - .35) / .65))
        if GATHER[0] < t < GATHER[1]:                    # the trailing foot steps up into the idle stance
            k = rear(); v = getattr(p, k); p = p.set(**{k: (v[0], v[1] + .9 * math.sin(math.pi * (t - GATHER[0]) / (GATHER[1] - GATHER[0])), v[2])})
        return p

    def rear():
        a = stride(STOP_F(GATHER[0]), STOP_PH + _phase(STOP_F, GATHER[0]) * STOP_S / period, 0)
        return 'lf' if a.lf[2] < a.rf[2] else 'rf'
    return Motion('run_stop', at, STOP_S, plant=True, speed=STOP_F, source='authored', link=dict(entryClip='run', entryPhase=STOP_PH),
                  note="lau.poses.run decelerating to idle (CONTRA) in .6 s: stride shortens, the body leans back to brake and settles forward, the trailing foot steps up into the stance; feet planted")


GATHER = (.6, .92)


def smooth01(x): x = max(0., min(1., x)); return x * x * (3 - 2 * x)


TURN_S = .6


def turn(sg, rest=None):
    """sg 1 turns left 90 degrees in place, -1 right.  The root carries the turn; the head leads, the chest follows, the pelvis lags.
    The outside foot steps round to its new place, then the inside foot settles; between steps each foot stays where it stands on the
    ground (its figure-space target counter-turns with the root)."""
    def yaw(t): return 90 * sg * smooth01((t - .08) / .74)
    base = rest or idle(0)

    def foot(target, ft, t, a, b, lift):
        """a foot's world target: planted at the start stance before a, at the turned stance after b, an arc between"""
        y0, y1 = 0., 90 * sg; s = smooth01((t - a) / (b - a)); w = math.radians(y1 * s); c, sn = math.cos(w), math.sin(w)
        P = np.array(target, float); Pw = np.array([c * P[0] + sn * P[2], P[1] + lift * math.sin(math.pi * s), -sn * P[0] + c * P[2]])
        r = math.radians(-yaw(t)); c, sn = math.cos(r), math.sin(r)
        return (c * Pw[0] + sn * Pw[2], Pw[1], -sn * Pw[0] + c * Pw[2]), (ft[0] + y1 * s - yaw(t), ft[1])
    def at(t):
        out_f, in_f = ('rf', 'lf') if sg > 0 else ('lf', 'rf')
        p = base
        o, ot = foot(getattr(base, out_f), getattr(base, out_f[0] + 'ft'), t, .15, .55, 1.4)
        i, it = foot(getattr(base, in_f), getattr(base, in_f[0] + 'ft'), t, .5, .82, .7)
        lead = math.sin(math.pi * smooth01(t / .75)); lag = math.sin(math.pi * smooth01((t - .1) / .85))
        p = p.set(**{out_f: o, out_f[0] + 'ft': ot, in_f: i, in_f[0] + 'ft': it},
                  hedr=(base.hedr[0] + 28 * sg * lead, base.hedr[1], base.hedr[2]), cher=(base.cher[0] + 12 * sg * lead, base.cher[1], base.cher[2]),
                  pelr=(base.pelr[0] - 10 * sg * lag, base.pelr[1], base.pelr[2] + 3 * sg * lag))
        return p
    return Motion('turn_l' if sg > 0 else 'turn_r', at, TURN_S, yaw=yaw, source='authored',
                  note='idle (CONTRA) turned 90 degrees %s in place: head leads, chest follows, pelvis lags; outside foot steps .15-.55, inside foot settles .5-.82; the root carries the yaw (rootYawDeg)' % ('left' if sg > 0 else 'right'))


def fall(t): return keys(t, [(0, STRUCK), (.5, PZ.KNEEL.set(lhand='grip')), (1, PZ.KNEEL.set(cher=(0, 22, 0), hedr=(0, 18, 0), lhand='grip'))])


DRAW, AIM, LOOSE = Face(frown=.3, squint=.2), Face(frown=.45, squint=.35), Face(frown=.3)


def hero_motions(stand=None, grip=None):
    """the hero's clips with the film's poses: names as docs/FRAME.md asks.  stand: (pose function, note) of the idle that the starts,
    stops, turns, dash and hurt leave from and return to, Ram's cast.idle by default; grip: a change made to every pose (Laxman's
    sword hand)"""
    stand, note = stand or (idle, 'cast.idle: CONTRA with a breath'); rest = stand(0)
    ms = [
        Motion('idle', stand, 3.0, loop=True, note=note),
        Motion('walk', walk, 1.0, loop=True, plant=True, note='lau.poses.walk, feet planted'),
        Motion('run', run, 8 / 12, loop=True, plant=True, note='lau.poses.run(stride 4.2, lift 2.4, lean 16) as the archive ran it, feet planted'),
        Motion('sprint', sprint, SPRINT_T, loop=True, plant=True, source='authored',
               note="a sprint on the film's rig after lau.poses.run: contact 27% of a .6 s cycle (run 38% of .667 s), a foot lands 30 cm ahead of the hip and leaves 50 cm behind it, knee drive, arms pumping from the shoulder, 26 degrees of lean; feet planted"),
        Motion('dash', lambda t: evade(t, rest), 6 / 24, plant=True, note='cast.evade: a low burst forward, feet planted at its own speed', face=Face(frown=.3)),
        Motion('hurt', lambda t: hurt_heavy(t, rest), .6, plant=True, speed=lambda t: 0., source='authored', face=Face(frown=.5, squint=.5),
               note="the film's STRUCK pose (cast.hurt) retimed with weight: a .1 s snap past STRUCK, a hold, a .35 s recovery; feet planted"),
        run_start(rest), run_stop(rest), turn(1, rest), turn(-1, rest),
        Motion('fall', fall, 6 / 8, face=Face(sad=.5, lid=.6), note='cast.fall'),
        Motion('kneel', lambda t: PZ.KNEEL.set(lhand='grip'), .5, loop=True, face=Face(sad=.4, lid=.7), note='lau.poses.KNEEL'),
    ]
    for m in ms if grip else []: m.at = (lambda f: lambda t: grip(f(t)))(m.at)
    return ms


def archer_motions():
    """Ram's bow: the film's archer pose, bow toward the figure's +x"""
    return [
        Motion('bow_draw', lambda t: PZ.archer(t), 4 / 12, face=DRAW, turn=-90, gear=lambda t: dict(bow='drawn', arrow=True), note='lau.poses.archer(draw 0..1)'),
        Motion('bow_aim', lambda t: PZ.archer(1. + .03 * math.sin(TAU * t)), 1.0, loop=True, face=AIM, turn=-90, gear=lambda t: dict(bow='drawn', arrow=True), note='archer at full draw, a small tremble'),
        Motion('bow_release', lambda t: PZ.archer(1. - .7 * t), 4 / 12, face=LOOSE, turn=-90, events=dict(release=0.), gear=lambda t: dict(bow='drawn', release=min(1., .3 + t)), note='archer letting go: the string snaps back, the arrow is gone'),
    ]


def sword_blow(t):
    """Ravana's sword blow (chars.ravana.R_SWORD: 0 wound up over the shoulder, .45 the blow, 1 follow-through) with the ankles on the
    figure's own floor: Ravana stands them at .98 units, which leaves a figure of ordinary feet 2.6 cm in the air"""
    p = RV.R_SWORD(t); return p.set(lf=(p.lf[0], .75, p.lf[2]), rf=(p.rf[0], .75, p.rf[2]))


def laxman_idle(t): return idle(t).set(rhand='grip', rh=(-2.2, 8.4, 1.6), rel=(-.6, -.2, -1))


LAXMAN_FACES = dict(strike=Face(frown=.4, squint=.2), set=Face(frown=.3), bowed=Face(sad=.4, lid=.7))     # the archive's faces for his strikes, dash and kneel


def laxman_motions():
    """Laxman: the hero's set with his sword in the right hand in every clip (the archive's laxman_anims), and his three strikes"""
    F = LAXMAN_FACES['strike']; slash = lambda t: sword_blow(t).set(lhand='fist')
    return hero_motions(stand=(laxman_idle, "cast.idle with the sword hand low and forward (the archive's Laxman idle)"), grip=lambda p: p.set(rhand='grip')) + [
        Motion('slash', slash, 6 / 12, face=F, events=dict(hit=.4), **STILL, note="chars.ravana.R_SWORD as the archive's slash, the ankles on his floor; feet planted"),
        Motion('backslash', lambda t: slash(1 - t), 6 / 12, face=F, events=dict(hit=.6), **STILL, note="chars.ravana.R_SWORD played backward, the archive's backslash; feet planted"),
        Motion('spin', lambda t: slash(.45), 8 / 12, face=F, yaw=lambda t: -360 * t, events=dict(hit=round(2 / 7, 4)), source='authored',
               note="the archive's spin: R_SWORD at the blow (.45) held while the root turns a full circle clockwise (rootYawDeg)"),
    ]


SITA_POINT = SI.S_STAND.set(hedr=(-6, -6, 0), rh=(-2.4, 12.6, 4.6), rhand='point', rfing=(-.2, .25, 1), rpalm=(-1, 0, 0), rel=(-1, -.4, -.2))
SITA_FACES = dict(delight=Face(smile=.5, lid=1.1, pupil=1.1), gentle=Face(smile=.2), afraid=Face(sad=.7, brow=.6, lid=1.15))


def sway(p, t, deg=1.5):
    """the idle's breath on a held pose: the head nods `deg` degrees once a cycle"""
    return p.set(hedr=(p.hedr[0], p.hedr[1] + deg * math.sin(TAU * t), p.hedr[2]))


def sita_motions():
    """Sita in the forest (the archive's SITA_ANIMS), her own poses from chars.sita"""
    return [
        Motion('idle', lambda t: sway(SI.S_STAND, t), 3.0, loop=True, note="S_STAND with the archive's head sway, slowed from 1 s to 3 s to read as breathing"),
        Motion('walk', SI.S_WALK, 1.0, loop=True, plant=True, note="chars.sita.S_WALK, feet planted; the archive's .667 s cycle slowed to 1 s, as Ram's walk"),
        Motion('point', lambda t: sway(SITA_POINT, t), 3.0, loop=True, face=SITA_FACES['delight'], note="the archive's SITA_POINT (S_STAND pointing up and ahead at the deer) with the idle's breath"),
        Motion('lookup', lambda t: sway(SI.S_LOOKUP, t), 3.0, loop=True, face=SITA_FACES['gentle'], note='chars.sita.S_LOOKUP with the idle\'s breath'),
        Motion('afraid', lambda t: SI.S_HEART.set(cher=(-2, 3.5 - .5 * math.cos(TAU * t), -5)), .5, loop=True, face=SITA_FACES['afraid'],
               note="chars.sita.S_HEART, the hand on her heart; the archive's two drawings (chest 3 and 4 degrees at 4 fps) as one smooth .5 s tremble"),
    ]


def maricha_motions():
    """Maricha unmasked (the archive's MARICHA_ANIMS): his cry, the gold burning off him, his fall"""
    return [
        Motion('cry', lambda t: RK.M_CRY.set(hedr=(0, -16 - 4 * math.sin(TAU * t), 6)), 4 / 6, loop=True, face=RK.CRY, note="chars.rakshasa.M_CRY, the head tossing 4 degrees: the archive's cry"),
        Motion('reveal', lambda t: RK.M_CRY, 8 / 10, face=RK.CRY, curves=lambda t: dict(gild=1. - t),
               note="M_CRY while the golden deer's gold burns off him: gild 1 -> 0 per frame in this clip's gild (material.gild says how to draw it)"),
        Motion('fall', lambda t: keys(t, [(0, RK.M_CRY), (.4, RK.M_FALLING), (1, RK.K_DOWN)]), 6 / 8, face=RK.CRY, note="M_CRY, M_FALLING, K_DOWN: the archive's fall"),
    ]


RK_GUARD = RK.K_GUARD
RK_HURT = RK.K_GUARD.mix(RK.K_FALL, .35)
RK_HURT_PAST = RK.K_GUARD.mix(RK.K_FALL, .55)


def rk_idle(t): return RK_GUARD.set(cher=(-8, 5 + 1.5 * math.sin(TAU * t), 0))


STILL = dict(plant=True, speed=lambda t: 0.)      # a strike in place: the film slides the front foot .8 units (9 cm) on the ground; planted, it stays
STAB = lambda: Motion('attack', RK.K_STAB, 6 / 12, events=dict(hit=.6), **STILL, note="chars.rakshasa.K_STAB: drawn back, thrust home, recovered (the archive's STAB); feet planted")
CHOP = lambda: Motion('attack', sword_blow, 6 / 12, events=dict(hit=.6), **STILL, note="chars.ravana.R_SWORD with the ankles on the figure's floor (the archive's CHOP); feet planted")
SHOOT = lambda: Motion('attack', lambda t: PZ.archer(min(1., t * 1.6) if t < .8 else 1. - (t - .8) * 3), 6 / 12, turn=-90, events=dict(release=.8),
                       note="lau.poses.archer: draw to full by .62, hold, release at .8 (the archive's SHOOT); the bow faces +x, so the figure turns -90")


def rakshasa_motions(attack):
    """a rakshasa soldier (the archive's rk_anims): guard, charge, one attack, hurt, fall"""
    H = Face(frown=.5, squint=.5)
    return [
        Motion('idle', rk_idle, 2.0, loop=True, note="chars.rakshasa.K_GUARD with the archive's breath, slowed from 1 s to 2 s"),
        Motion('run', RK.K_RUN, 6 / 12, loop=True, plant=True, note='chars.rakshasa.K_RUN: the charge, weapon arm high; feet planted'),
        attack(),
        Motion('hurt', lambda t: keys(t, [(0, RK_GUARD), (.16, RK_HURT_PAST), (.4, RK_HURT), (1, RK_GUARD)]), .6, plant=True, speed=lambda t: 0., speed_of='run', source='authored', face=H,
               note="the archive's hurt (K_GUARD toward K_FALL by .35) retimed with weight as Ram's: a .1 s snap past it (.55), a hold, a .35 s recovery; feet planted"),
        Motion('fall', lambda t: keys(t, [(0, RK_HURT), (.45, RK.K_FALL), (1, RK.K_DOWN)]), .6, face=H, note="K_GUARD's hurt, K_FALL, K_DOWN: the archive's fall"),
    ]


def soldier(name, fig, attack, **hands):
    """A rakshasa soldier's spec.  His weapon is part of his own figure (the hold and shield uniforms), so it is meshed with him; he binds
    with the weapon hand already shut on it (`hands`), and his weights are fitted only on each vertex's own part, so the weapon stays
    rigid on the hand (skin.refine own on the weapon's steel 10, wood 11 and the shield 12: fitted on every part, the spear shaft's
    95th-percentile error fell from .157 to .054 units but the kilt's rose).  Textures are 512: on a
    phone a soldier stands at most about 300 px tall, and at 560 px the 512 and 1024 renders differ by more than 20/255 on 1.6% of pixels."""
    return dict(name=name, fig=fig, tris=11000, tex=512, motions=rakshasa_motions(attack), region=REGION, rigidParts=(10, 11, 12),
                bind=fitted_bind(fig, **hands), bindName='cast.fitted_bind(%s)' % ', '.join("%s='%s'" % kv for kv in hands.items()))
