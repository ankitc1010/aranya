"""Laxman's movement set, from X1's motion needs (docs/laxman/motion-needs.json, DESIGN_LAXMAN section 7), on his film rig.

He leans forward and moves aggressively, so his locomotion is his own:
  walk, run, sprint  authored on the film's rig at his kit's speeds (1.8, 5.9 and 8.2 m/s, kit.locomotion), so the runtime anchors each
                     gait at its own speed and plays it at its own cadence: the walk lau.poses.walk with a longer, lower stride and the
                     pelvis pitched 6 degrees more; the run and sprint a stride on the film's rig whose foot is down 27 and 22% of a 0.60
                     and 0.50 s cycle, leaning 23 and 30 degrees, the sword low at the hip, the sword hand turned as his idle turns it, so a
                     blend with the idle never turns the wrist;
  run_start, run_stop, turn_l, turn_r  cast's, from his idle into his own run, and the turns dipping into LX_STANCE;
  strafe_walk_<d>, strafe_run_<d>  MotionBricks, every target carrying LX_STANCE along the velocity, as Ram's crouch carries CROUCH.
His sword moves are rows (rows_laxman.py, attacks.py).  The falls, the slide and the jump are MotionBricks from an authored snap or lead,
as Ram's are.  Five of his film clips stay: idle, hurt, fall, kneel and dash."""
import math
import numpy as np
import cast as CA
from film import Pose
import retarget as RT, moves as MV, attacks as AT
import rows_laxman as RL
from rows_laxman import STANCE, IDLE, blade, LX_DOWN

FIG = RL.FIG
K = RT.K
TAU = 2 * math.pi
KEEP = ('idle', 'hurt', 'fall', 'kneel', 'dash')
HANDS = ('open', 'grip')
DIRS = dict(f=0, fl=45, l=90, bl=135, b=180, br=-135, r=-90, fr=-45)
STRAFE_WALK, STRAFE_RUN = 1.5, 3.2                     # m/s; Ram's are 1.4 and 3.0
WALK_V, RUN_V, SPRINT_V = 1.8, 5.9, 8.2                # kit.locomotion


def body(): return RT.Body(FIG.dim, FIG.build)


# ---- his gaits --------------------------------------------------------------------------------------------------------------------

# v: the ankle's speed back along the ground while the foot is down.  The sole rolls from heel to toe as it goes, which carries the
# ground 7 to 9% faster than the ankle, and that is the speed the bake measures (laxman_check.py): 5.48 gives 5.9 m/s, 7.56 gives 8.2.
RUN = dict(T=.6, cf=.27, v=5.48, off=-.45, lift=3.0, lean=23., pel=7.45, bounce=.3, fold=1.2, arm=2.4)
SPRINT = dict(T=.5, cf=.22, v=7.56, off=-.7, lift=3.6, lean=30., pel=7.15, bounce=.25, fold=1.4, arm=3.0)


def stride(ph, g, k=1., lean=None):
    """one cycle of his run on the film's rig, ph 0..1: the left foot is down for the first g['cf'] of it, travelling back 2R units at
    the gait's speed (R = v cf T / 2K), and lands again at ph 1; the right foot half a cycle later.  The swing folds the heel up, then
    drives the knee.  The pelvis is lowest as a foot passes under it.  k scales the stride and lift (a start or a stop); lean: degrees"""
    cf, T = g['cf'], g['T']; R = g['v'] * cf * T / (2 * K) * k; lean = g['lean'] if lean is None else lean; a = TAU * ph; c = math.cos(a)

    def foot(p):
        p %= 1.
        if p < cf: q = p / cf; return R * (1 - 2 * q) + g['off'], 0., -6 + 40 * q
        q = (p - cf) / (1 - cf); e = CA.smooth01(q)
        z = -R + g['off'] + 2 * R * e - g['fold'] * math.sin(math.pi * min(1, q / .55)) * (1 - e)
        y = g['lift'] * k * math.sin(math.pi * q) ** .7 + .8 * k * math.sin(math.pi * min(1, q / .5)) * (q < .5)
        return z, y, 40 * (1 - q) - 6 * q
    lz, ly, lp = foot(ph); rz, ry, rp = foot(ph + .5)
    low = -g['bounce'] * math.cos(2 * TAU * (ph - cf / 2))
    sw = g['arm'] * c
    return Pose(pel=(0, g['pel'] + low, .5), pelr=(14 * c, lean * .6, 0), cher=(-26 * c, lean * .5, 0), hedr=(12 * c, -lean * .75, 0),
                lf=(.55, .75 + ly, lz), rf=(-.55, .75 + ry, rz), lft=(4, lp), rft=(-4, rp), lkn=(.1, .2, 1), rkn=(-.1, .2, 1),
                lh=(1.8, 10.2 - .9 * c, 1.0 - sw), lel=(.3, -.1 + .7 * c, -.8), lhand='fist',
                rh=(-2.2, 8.4 + .5 * c, .9 + sw * .8), rel=(-.3, -.1 - .7 * c, -.8), rhand='grip', **GRIP)


GRIP = dict(zip(('rfing', 'rpalm'), (tuple(float(x) for x in r) for r in np.asarray(RT.Body(FIG.dim, FIG.build).solve(IDLE)['BR'])[1:])))   # his idle's sword hand


def run(ph): return stride(ph, RUN)


def sprint(ph): return stride(ph, SPRINT)


def walk(ph):
    """lau.poses.walk with a longer stride (3.2 units against 1.7) over a 0.8 s cycle, the pelvis 0.55 lower so the leg reaches it and
    pitched 6 degrees more, the chest with it, the sword low and forward as in his idle"""
    p = CA.PZ.walk(ph, stride=3.2, lift=1.1, bounce=.25, swing=1.7); a = TAU * ph; c = math.cos(a)
    return p.set(pel=(p.pel[0], p.pel[1] - .55, .25), pelr=(p.pelr[0], p.pelr[1] + 6, p.pelr[2]), cher=(p.cher[0], p.cher[1] + 4, p.cher[2]),
                 hedr=(p.hedr[0], p.hedr[1] - 8, p.hedr[2]), lhand='open', rh=(-2.3, 8.3, 1.8 + .6 * c), rel=(-.6, -.2, -1), rhand='grip', **GRIP)


def stride_at(f, ph, lean):
    """his run at speed fraction f for cast's start and stop: the stride shrinks as the cadence does, so speed scales with f"""
    k = f / (.5 + .5 * f); return stride(ph, RUN, max(.15, k), lean)


def dip(m):
    """an idle turn that sinks into LX_STANCE as it turns: the pelvis lower and the body pitched forward at the middle of the turn"""
    at = m.at

    def f(t):
        p = at(t); w = math.sin(math.pi * CA.smooth01(t))
        return p.set(pel=(p.pel[0], p.pel[1] - .5 * w, p.pel[2] + .3 * w), pelr=(p.pelr[0], p.pelr[1] + 12 * w, p.pelr[2]), cher=(p.cher[0], p.cher[1] + 8 * w, p.cher[2]),
                     hedr=(p.hedr[0], p.hedr[1] - 14 * w, p.hedr[2]))
    m.at = f; m.note += '; it sinks into LX_STANCE (pelvis 0.5 units lower, 20 degrees more pitch) at the middle of the turn'; return m


def gaits():
    g = lambda p: p.set(rhand='grip')
    out = [CA.Motion('walk', walk, .8, loop=True, plant=True, source='authored',
                     note='lau.poses.walk(stride 3.2, lift 1.1) over 0.8 s, the pelvis 0.55 units lower and pitched 6 degrees more: 1.8 m/s; feet planted'),
           CA.Motion('run', run, RUN['T'], loop=True, plant=True, source='authored',
                     note="his run on the film's rig: a foot down 27% of a 0.6 s cycle, travelling at 5.9 m/s, lean 23, the sword low at the hip; feet planted"),
           CA.Motion('sprint', sprint, SPRINT['T'], loop=True, plant=True, source='authored',
                     note="his sprint on the film's rig: a foot down 22% of a 0.5 s cycle, travelling at 8.2 m/s, lean 30, the sword hand pumping low at the hip; feet planted")]
    start = CA.run_start(IDLE, stride_at, RUN['T'], RUN['lean'], ph0=.8 * RUN['cf']); stop = CA.run_stop(IDLE, stride_at, RUN['T'], RUN['lean'])
    for m in (start, stop):
        m.note = m.note.replace('lau.poses.run', 'his run').replace("idle (CONTRA)", 'his idle') + ' (cast.run_start and run_stop on his own run)'
    turns = [dip(CA.turn(s, IDLE)) for s in (1, -1)]
    for m in turns: m.at = (lambda f: lambda t: g(f(t)))(m.at)
    return out + [start, stop] + turns


def chest_tilt(p, b):
    """degrees the chest's up axis leans from vertical, as DESIGN_MOTION measures chest pitch"""
    cr = np.asarray(b.solve(p)['Bc']).T @ [0, 1., 0]; return math.degrees(math.atan2(math.hypot(cr[0], cr[2]), cr[1]))


def strafes(b):
    """MotionBricks carries LX_STANCE along each strafe; the film's rig then keeps the stance where the model lets it go: the chest's
    mean lean is set back to the stance's (the model straightens a running trunk by 2 to 10 degrees), with the head turned back as much
    so the eyes stay where they were, and the sword hand is held as the stance holds it, forward at the waist, moving with the pelvis.
    A run strafe's loop is one gait cycle (0.45 to 0.9 s) cut from six seconds of steady running."""
    ctx = [RT.soma_of(b, STANCE)] * 4; out = []; lean = chest_tilt(STANCE, b)
    for tier, speed in (('walk', STRAFE_WALK), ('run', STRAFE_RUN)):
        for d, deg in DIRS.items():
            a = math.radians(deg)
            m = MV.loop_motion(f'strafe_{tier}_{d}', b, ctx, (speed * math.sin(a), speed * math.cos(a)), 0., HANDS, stance=STANCE, seconds=6.,
                               period=(.45, .9 if tier == 'run' else 1.3),
                               note=f'strafe at a {tier} in LX_STANCE, facing forward: MotionBricks, every target carrying the stance along the velocity')
            off = lean - float(np.mean([chest_tilt(m.at(u), b) for u in np.linspace(0, 1, 13)[:-1]]))
            m.at = (lambda f, o: lambda u: held(f(u), o))(m.at, off)
            m.note += f'; the chest leaned {off:+.1f} degrees to the stance\'s {lean:.1f}, the sword hand held as the stance holds it'
            out.append(m)
    return out


def held(p, off):
    """a strafe frame with the chest pitched `off` degrees more (the head back as much) and the sword hand where LX_STANCE holds it,
    moved with the pelvis"""
    d = np.subtract(p.pel, STANCE.pel)
    return p.set(cher=(p.cher[0], p.cher[1] + off, p.cher[2]), hedr=(p.hedr[0], p.hedr[1] - off, p.hedr[2]), rh=tuple(np.add(STANCE.rh, d)), rel=STANCE.rel,
                 rfing=STANCE.rfing, rpalm=STANCE.rpalm, rhand='grip')


# ---- MotionBricks one-shots -------------------------------------------------------------------------------------------------------

JUMP_AIR = Pose(pel=(0, 12.6, 0), pelr=(0, 12, 0), cher=(0, 8, 0), hedr=(0, -14, 0), lf=(.7, 10.6, 2.4), rf=(-.7, 9.4, -1.0), lkn=(.2, .3, 1), rkn=(-.2, 0, 1),
                lft=(6, 40), rft=(-6, 50), lh=(3.0, 13.2, 2.8), lhand='open', rh=(-3.5, 11.0, 1.5), rel=(-1, -.2, -.3), rhand='grip', **blade((-.6, -.3, .8)))
LAND = Pose(pel=(0, 6.2, .5), pelr=(0, 34, 0), cher=(0, 14, 0), hedr=(0, -22, 0), lf=(1.1, .75, 1.6), rf=(-1.1, .75, -.6), lkn=(.4, 0, 1), rkn=(-.4, 0, 1),
            lft=(12, 0), rft=(-14, 0), lh=(3.2, 6.8, 2.8), lhand='open', rh=(-3.0, 6.4, 2.2), rel=(-1, 0, -.3), rhand='grip', **blade((-.5, -.2, 1)))
FALL = CA.RK.K_FALL.set(rh=(-4.2, 11.6, -2.6), rhand='grip', **blade((-.6, .6, -.4)), lhand='open')


def side_down():
    """K_DOWN rolled onto his left side, the right hand at his chest"""
    p = RT.turned(LX_DOWN, RT.eul(0, 0, 80), np.array([0, 1.25, 0.])); b = body(); J = b.solve(p)['J']
    p = p.set(pel=tuple(np.add(p.pel, (0, .9 - J[:, 1].min(), 0))))
    J = b.solve(p)['J']; chest = (J[1] + J[2]) / 2
    return p.set(rh=tuple(chest + (0, .8, .9)), rel=(-.2, 1, 0), **blade((0, -.2, 1)))


def snap(to, secs=.12): return lambda s: IDLE.mix(to, CA.smooth01(s / secs))


def oneshots(b):
    out = []
    def S(name, lead, steps, ev, expr=None, **k):
        m = MV.oneshot(name, b, lead, steps, events=ev, hands=('open', 'grip'), **k); m.face = expr; out.append(m)
    struck = RL.struck('f')
    S('knockdown', (snap(struck), .12), [(FALL, (0., -.6), .6), (LX_DOWN, (0., -.5), .6)], dict(fall=0., ground=('step', 0)), plant=False, expr=RL.HURT,
      note='knocked flat: an authored .12 s snap to STRUCK, MotionBricks into the rakshasa fall (K_FALL) and onto his back, the sword along his right side')
    S('death', (snap(struck), .12), [(FALL, (0., -.7), .6), (LX_DOWN, (0., -.5), .6)], dict(fall=0., dead=('step', 1)), plant=False, expr=RL.HURT,
      note='falls dead: as the knockdown; the sword stays in his hand (gear cannot drop)')
    S('downed', (snap(struck), .12), [(FALL, (0., -.5), .6), (side_down(), (0., -.4), .6)], dict(fall=0., hold=('step', 1)), plant=False, expr=RL.HURT,
      note='down and waiting for his brother: a snap, MotionBricks into K_FALL and onto his left side, the right hand at his chest; the hold is the last frame')
    sp = lambda s: sprint((s / SPRINT['T']) % 1.); T = SPRINT['T']; LS = RL.SLIDE
    S('slide', (lambda s: sp(s) if s < T else LS.mix(sp(T), max(0., 1 - (s - T) / .1)), T + .1 + .7, lambda s: SPRINT_V if s < T else max(.3, SPRINT_V - 6. * (s - T))),
      [(sprint(.1), (0., 1.6), .6)], dict(drop=T, slide=T + .1, rise='lead'), plant=False, trim=T,
      note='sprint context, a .1 s drop into the authored slide on the left hip (chest pitched into it, the sword low to the right) held .7 s, then MotionBricks rises him into the sprint')
    S('jump', (lambda s: run((s / RUN['T']) % 1.), .15, lambda s: RUN_V), [(JUMP_AIR, (0., 2.4), .6), (LAND, (0., 2.0), .6)], dict(up=.1, fall=('step', 0), land=('step', 1)),
      lift=True, plant=False, trim=.1, note="running jump: MotionBricks up to the authored tuck (Ram's JUMP_AIR, knees higher, the sword out low to the right) and down to a deeper LAND; the rise is lifted out")
    return out


def film():
    """his film clips: the five kept, and all fifteen, on which his skin weights stay fitted"""
    every = CA.laxman_motions(); return [m for m in every if m.name in KEEP], every


def motions():
    b = body(); kept, _ = film()
    rows = [AT.motion(r, FIG) for r in RL.ROWS]
    return kept[:1] + gaits() + kept[1:] + strafes(b) + rows + oneshots(b)


SHEETS = dict(
    combo=('q', [f'strike{i}_f' for i in (1, 2, 3, 4)]),
    combo_dirs=('q', [f'strike{i}_{d}' for i in (1, 2, 3, 4) for d in 'lrb']),
    heavy=('q', ['charge', 'heavy', 'heavy_full']),
    parry=('q', ['guard', 'block', 'guard_hit', 'guard_break', 'deflect', 'riposte']),
    evade=('q', ['evade_f', 'evade_b', 'evade_l', 'evade_r', 'evade_strike']),
    sweep=('side', ['slide', 'slide_sweep', 'jump']),
    lunge=('side', ['lunge']),
    rekha=('q', ['rekha']),
    finisher=('q', ['finisher', 'finisher_cut']),
    locomotion=('side', ['walk', 'run', 'sprint', 'run_start', 'run_stop', 'turn_l', 'turn_r']),
    strafes=('q', [f'strafe_{t}_{d}' for t in ('walk', 'run') for d in DIRS]),
    down=('q', ['stagger_f', 'stagger_b', 'knockdown', 'get_up', 'grabbed', 'last_stand', 'downed', 'death', 'hurt', 'fall', 'kneel']),
)
