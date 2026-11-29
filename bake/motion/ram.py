"""Ram's movement set from MotionBricks on the film's rig.  docs/DESIGN_MOTION.md says how each move is made and what the runtime
reads.  Every key pose is the film's own or authored on the film's rig here; no motion data from anywhere else goes in."""
import math
import numpy as np
import cast as CA
from film import Pose
import retarget as RT, moves as MV, ram_upper as UP
from chars import rakshasa as RK

FILM = [m.name for m in CA.hero_motions() + CA.archer_motions()]     # the clips the skin weights are fitted on, as before this set
IDLE = CA.idle(0)
HANDS = ('grip', 'relax')
DIRS = dict(f=0, fl=45, l=90, bl=135, b=180, br=-135, r=-90, fr=-45)  # degrees from forward toward Ram's left
WALK, RUN, CROUCH_SPEED = 1.4, 3.0, 1.2
CROUCH = Pose(pel=(0, 5.8, -.5), pelr=(0, 20, 0), cher=(0, 10, 0), hedr=(0, -16, 0), lf=(1.3, .75, 1.6), rf=(-1.4, .75, -1.2), lkn=(.4, 0, 1), rkn=(-.4, 0, 1),
              lft=(14, 0), rft=(-20, 0), lh=(2.6, 6.2, 3.0), rh=(-1.8, 6.4, 2.2), lhand='grip', rhand='relax')


SLIDE = Pose(pel=(0, 2.6, 0), pelr=(0, -38, 8), cher=(0, 26, 0), hedr=(0, 8, 0), lf=(.9, .8, 6.6), lkn=(.2, 1, .4), lft=(8, -40),
             rf=(-1.9, .75, 1.4), rkn=(-1, .7, .6), rft=(-70, 10), rh=(-3.2, 1.1, -1.2), rhand='open', rpalm=(0, -1, 0), rel=(-1, 0, -.3),
             lh=(3.0, 7.6, 3.2), lhand='grip')
ROLL_DIVE = Pose(pel=(0, 4.6, .6), pelr=(0, 62, 0), cher=(0, 24, 0), hedr=(0, 20, 0), lh=(1.3, 1.0, 5.0), rh=(-1.3, 1.0, 5.0), lel=(1, 0, -.3), rel=(-1, 0, -.3),
                 lhand='grip', rhand='open', lf=(.7, 1.8, -3.4), rf=(-.7, .75, -.6), lkn=(.2, -.3, 1), rkn=(-.2, .3, 1), lft=(6, 50), rft=(-6, 30))
ROLL_TUCK = Pose(pel=(0, 3.6, 0), pelr=(0, 140, 0), cher=(0, 40, 0), hedr=(0, 40, 0), lf=(.7, 6.2, 1.2), rf=(-.7, 6.0, 1.4), lkn=(.3, 0, 1), rkn=(-.3, 0, 1),
                 lft=(0, 60), rft=(0, 60), lh=(2.0, 3.0, 2.6), rh=(-2.0, 3.0, 2.6), lhand='grip', rhand='fist')
VAULT_PLANT = Pose(pel=(0, 8.2, .4), pelr=(-20, 34, -8), cher=(-10, 18, 0), hedr=(0, -20, 0), rh=(-.8, 9.0, 3.6), rhand='flat', rpalm=(0, -1, 0), rfing=(0, 0, 1),
                   rel=(-1, .3, -.3), lh=(3.4, 10.8, 1.4), lhand='grip', lf=(.7, 3.4, -2.6), rf=(-.6, .75, .4), lkn=(.2, 0, 1), rkn=(-.2, 0, 1), lft=(0, 40), rft=(-10, 20))
VAULT_OVER = Pose(pel=(-1.4, 11.2, 0), pelr=(-30, 14, -38), cher=(10, 6, 20), hedr=(10, -10, -10), rh=(-1.6, 8.9, 0), rhand='flat', rpalm=(0, -1, 0), rfing=(0, 0, 1),
                  rel=(-1, .5, 0), lh=(3.8, 13.0, 1.6), lhand='grip', lf=(4.4, 10.6, 1.0), rf=(3.6, 9.6, -.6), lkn=(1, .3, .4), rkn=(1, -.2, .4), lft=(60, 10), rft=(60, 20))
JUMP_AIR = Pose(pel=(0, 12.6, 0), pelr=(0, 8, 0), cher=(0, 6, 0), hedr=(0, -6, 0), lf=(.7, 9.6, 2.0), rf=(-.7, 8.4, -1.2), lkn=(.2, .3, 1), rkn=(-.2, 0, 1),
                lft=(6, 40), rft=(-6, 50), lh=(3.0, 13.6, 2.4), rh=(-2.6, 13.2, 1.6), lhand='grip', rhand='relax')
LAND = Pose(pel=(0, 6.2, .2), pelr=(0, 26, 0), cher=(0, 12, 0), hedr=(0, -14, 0), lf=(1.1, .75, 1.2), rf=(-1.1, .75, -.6), lkn=(.4, 0, 1), rkn=(-.4, 0, 1),
            lft=(12, 0), rft=(-14, 0), lh=(3.2, 6.6, 2.6), rh=(-2.8, 6.4, 1.8), lhand='grip', rhand='open')
DIVE_AIR_L = Pose(pel=(1.0, 7.4, 0), pelr=(0, -10, 78), cher=(0, -6, -20), hedr=(0, -10, -40), lf=(-4.4, 7.4, .6), rf=(-4.0, 6.6, -.6), lkn=(.2, 1, .6), rkn=(-.2, 1, .6),
                  lft=(0, -40), rft=(0, -40), lh=(3.2, 11.6, 4.8), rh=(-.6, 11.8, 2.4), lhand='grip', rhand='relax')
LAST_STAND = Pose(pel=(0, 1.5, 0), pelr=(0, -58, 0), cher=(0, 30, 0), hedr=(0, 10, 0), lf=(1.1, .8, 6.4), rf=(-.9, .8, 5.0), lkn=(.2, 1, .3), rkn=(-.2, 1, .3),
                  lft=(14, -40), rft=(-14, -30), rh=(-2.2, 1.0, -2.4), rhand='open', rpalm=(0, -1, 0), rel=(-1, 0, -.4), lh=(2.6, 7.2, 3.6), lhand='grip')
BALL = Pose(pel=(0, 3.0, -.6), pelr=(0, 30, 0), cher=(0, 46, 0), hedr=(0, 40, 0), lf=(.7, 2.6, 1.2), rf=(-.7, 2.6, 1.2), lkn=(.15, .9, .6), rkn=(-.15, .9, .6),
            lft=(0, 30), rft=(0, 30), lh=(1.1, 5.2, 3.0), rh=(-1.1, 5.0, 3.0), lel=(1, 0, -.3), rel=(-1, 0, -.3), lhand='grip', rhand='fist')
LEAP_AIR = Pose(pel=(0, 12.0, .3), pelr=(0, 12, 0), cher=(0, 6, 0), hedr=(0, -14, 0), lf=(.8, 9.6, 3.8), rf=(-.7, 7.4, -4.4), lkn=(.2, .5, 1), rkn=(-.2, -.4, 1),
                lft=(6, 20), rft=(-6, 75), lh=(1.9, 12.2, 3.4), lel=(1, -.5, -.4), lhand='grip', lfing=(-.6, .35, .7), lpalm=(-.3, -.3, -.9),
                rh=(-1.0, 12.6, 2.2), rel=(-1, -.5, -.3), rhand='relax')
POSES = dict(leap_air=LEAP_AIR, ball=BALL, ball_p90=RT.turned(BALL, RT.eul(0, 90, 0), np.array([0, 3.0, 0.])), ball_p180=RT.turned(BALL, RT.eul(0, 180, 0), np.array([0, 3.0, 0.])),
             ball_r90=RT.turned(BALL, RT.eul(0, 0, 90), np.array([0, 3.0, 0.])), slide=SLIDE, roll_dive=ROLL_DIVE, roll_tuck=ROLL_TUCK, vault_plant=VAULT_PLANT, vault_over=VAULT_OVER, jump_air=JUMP_AIR, land=LAND,
             dive_air_l=DIVE_AIR_L, last_stand=LAST_STAND, crouch=CROUCH)


def vel(deg, speed): a = math.radians(deg); return (speed * math.sin(a), speed * math.cos(a))


def locomotion(body):
    stand = MV.context(body, CA.idle, 0., 3.0); low = [RT.soma_of(body, CROUCH)] * 4; out = []
    for tier, speed in (('walk', WALK), ('run', RUN)):
        for d, deg in DIRS.items():
            out.append(MV.loop_motion(f'strafe_{tier}_{d}', body, stand, vel(deg, speed), 0., HANDS,
                                      f'strafe at a {tier}, facing forward, from idle: MotionBricks steered by root-only targets'))
    for d, deg in DIRS.items():
        out.append(MV.loop_motion(f'crouch_{d}', body, low, vel(deg, CROUCH_SPEED), 0., HANDS, stance=CROUCH,
                                  note='crouch walk, facing forward: every target carries the authored crouch body along the velocity'))
    out.append(MV.loop_motion('crouch_idle', body, low, (0., 0.), 0., HANDS, stance=CROUCH, note='crouched and still, breathing: the authored crouch held as the target'))
    return out


def motions():
    body = RT.Body()
    rolls = [roll(d) for d in 'fblr']
    for m in rolls: m.speed_of = None
    return locomotion(body) + rolls + oneshots(body) + UP.motions()


BODY = RT.Body()
AXES = dict(f=lambda a: RT.eul(0, a, 0), b=lambda a: RT.eul(0, -a, 0), l=lambda a: RT.eul(0, 0, a), r=lambda a: RT.eul(0, 0, -a))
ROLL_GO, ROLL_ROLL, ROLL_RISE = .1, .32, .18           # D1's kit phases (src/heroes/ram-combat.ts on combat-seam)


def ball_at(axis, deg, floor=.9):
    """the tucked ball turned `deg` about its own centre on `axis`, set down so its lowest joint is `floor` units up"""
    c = BODY.solve(BALL)['J'].mean(0); p = RT.turned(BALL, AXES[axis](deg), c)
    lift = floor - BODY.solve(p)['J'][:, 1].min()
    return p.set(pel=tuple(np.add(p.pel, (0, lift, 0))), lh=tuple(np.add(p.lh, (0, lift, 0))), rh=tuple(np.add(p.rh, (0, lift, 0))),
                 lf=tuple(np.add(p.lf, (0, lift, 0))), rf=tuple(np.add(p.rf, (0, lift, 0))))


def roll(d):
    """a combat roll toward d (f, b, l or r): crouch, tuck into a ball, one full turn about the axis across the travel, rise
    crouched with the bow ready.  Authored on the film's rig; MotionBricks' shortest generation (0.6 s) is longer than the whole roll."""
    T = ROLL_GO + ROLL_ROLL + ROLL_RISE; n = 12      # unpinned and in place: its speed is measured from the touching feet, as the film's falls are
    K = [(0., LAND), (ROLL_GO / T, ball_at(d, 0))] + [((ROLL_GO + ROLL_ROLL * k / n) / T, ball_at(d, 360 * k / n)) for k in range(1, n + 1)] + [(1., LAND)]
    return CA.Motion(f'roll_{d}', lambda t: CA.keys(t, K), T, source='authored', dir=DIRS[d],
                     events=dict(go=0., roll=ROLL_GO / T, rise=(ROLL_GO + ROLL_ROLL) / T),
                     note=f"combat roll {d}: LAND crouch, the tucked BALL turned a full circle about the axis across the travel in {ROLL_ROLL} s, rise to LAND; feet not pinned")


DIVE_AIR_B = Pose(pel=(0, 5.0, .5), pelr=(0, -80, 0), cher=(0, 22, 0), hedr=(0, 26, 0), lf=(.8, 5.6, 7.0), rf=(-.8, 4.9, 6.6), lkn=(.2, 1, .3), rkn=(-.2, 1, .3),
                  lft=(6, -50), rft=(-6, -40), lh=(2.4, 9.4, 3.2), rh=(-1.6, 9.6, 2.2), lhand='grip', rhand='relax')
DOWN = RK.K_DOWN.set(lhand='grip')
FALL = RK.K_FALL.set(lhand='grip')


def struck(d, k=1.):
    """the film's STRUCK pose turned to where the blow came from: f bends him back, b forward, l to his right, r to his left"""
    o = dict(f=(0, -16, 0), b=(0, 24, 0), l=(10, 0, -16), r=(-10, 0, 16))[d]
    return CA.STRUCK.set(pelr=tuple(np.multiply(o, .5 * k)), cher=tuple(np.add(CA.STRUCK.cher, np.multiply(o, k))), lhand='grip') if d != 'f' else CA.STRUCK_PAST.set(lhand='grip')


def snap(d, secs=.12, rest=IDLE):
    """idle to the struck pose in `secs`, eased out: the blow's first instant, authored on the film's rig"""
    to = struck(d); return lambda s: rest.mix(to, CA.smooth01(s / secs))


def run_at(s): return CA.run((s / CA.RUN_T) % 1.)


def sprint_at(s): return CA.sprint((s / CA.SPRINT_T) % 1.)


def away(d, m): a = math.radians(DIRS[d] + 180.); return (m * math.sin(a), m * math.cos(a))


RUN_V, SPRINT_V, SLIDE_DECEL = 3.06, 5.52, 6.      # the film run's and sprint's measured speeds; D1's slide friction, m/s^2


def oneshots(body):
    out = []
    S = lambda name, lead, steps, ev, **k: out.append(MV.oneshot(name, body, lead, steps, events=ev, **k))
    for d in 'fblr':
        S(f'hurt_{d}', (snap(d), .12), [(IDLE, away(d, .3), .6)], dict(hit=0., recover='lead'),
          note=f'flinch from {d}: an authored .12 s snap to STRUCK turned toward the blow, then MotionBricks settles him back to idle')
    for d in 'fb':
        S(f'stagger_{d}', (snap(d, .15), .15), [(IDLE, away(d, .9), .8)], dict(hit=0., recover='lead'),
          note=f'heavy stagger from {d}: snap, then MotionBricks takes the steps that catch him')
    S('knockdown', (snap('f', .12), .12), [(FALL, (0., -.6), .6), (DOWN, (0., -.5), .6)], dict(fall=0., ground=('step', 1)), plant=False,
      note='knocked flat: snap, MotionBricks into the film rakshasa fall (K_FALL) and onto his back (K_DOWN)')
    S('death', (snap('f', .12), .12), [(FALL, (0., -.7), .6), (DOWN, (0., -.5), .6)], dict(fall=0., dead=('step', 1)), plant=False,
      note='falls dead: as the knockdown, a longer stagger; the bow stays in his hand (gear cannot drop)')
    S('get_up', (lambda s: DOWN, 0.), [(CROUCH, (0., .4), .6), (IDLE, (0., .2), .6)], dict(rise=0.), plant=False,
      note='from his back (K_DOWN) to a crouch to idle, MotionBricks both ways')
    S('last_stand', (lambda s: DOWN, 0.), [(LAST_STAND, (0., .2), .6)], dict(down=0., hold=('step', 0)), plant=False,
      note='from his back up onto one elbow, bow raised: the upper track aims from here; the hold is the last frame')
    S('slide', (lambda s: sprint_at(s) if s < CA.SPRINT_T else SLIDE.mix(sprint_at(CA.SPRINT_T), max(0., 1 - (s - CA.SPRINT_T) / .12)), CA.SPRINT_T + .12 + .9,
                lambda s: SPRINT_V if s < CA.SPRINT_T else max(.3, SPRINT_V - SLIDE_DECEL * (s - CA.SPRINT_T))),
      [(run_at(.1), (0., 1.2), .6)], dict(drop=CA.SPRINT_T, slide=CA.SPRINT_T + .12, rise='lead'), plant=False, trim=CA.SPRINT_T,
      note='sprint context, a .12 s drop into the authored SLIDE held .9 s, then MotionBricks rises him into the run')
    S('vault', (run_at, .2, lambda s: RUN_V), [(VAULT_OVER, (0., 1.7), .6), (run_at(.4), (0., 1.8), .6)], dict(plant=.2, over=.5, land=('step', 0)),
      lift=True, plant=False, trim=.1, note='run, MotionBricks over the authored one-hand VAULT_OVER and back into the run; the hips rise is lifted out (rootRiseCurve)')
    out.append(leap(body))
    S('jump', (run_at, .15, lambda s: RUN_V), [(JUMP_AIR, (0., 1.7), .6), (LAND, (0., 1.4), .6)], dict(up=.1, fall=('step', 0), land=('step', 1)),
      lift=True, plant=False, trim=.1, note='running jump: MotionBricks up to the authored tuck (JUMP_AIR) and down to the LAND crouch; the rise is lifted out')
    S('cover_enter', (run_at, .1, lambda s: RUN_V), [(CROUCH, (0., 1.1), .6)], {'in': 0.}, trim=.1, note='from a run into the low-cover crouch, MotionBricks')
    S('cover_leave', (lambda s: CROUCH, 0.), [(run_at(.1), (0., 1.4), .6)], dict(out=0.), note='from the cover crouch pushing off into a run, MotionBricks')
    S('cover_rise', (lambda s: CROUCH, 0.), [(IDLE, (0., .1), .6)], dict(rise=0., up=('step', 0)), note='from the cover crouch up to stand and shoot over: the peek over cover')
    S('crouch_in', (lambda s: IDLE, 0.), [(CROUCH, (0., 0.), .6)], {}, note='standing still to the crouch, MotionBricks: the stance change while he is not moving')
    S('crouch_out', (lambda s: CROUCH, 0.), [(IDLE, (0., 0.), .6)], {}, note='crouched still to standing, MotionBricks')
    for d in 'blr':
        R = RT.eul(dict(b=0, l=-90, r=90)[d], 0, 0); air = RT.turned(DIVE_AIR_B, R, np.zeros(3)); down = RT.turned(DOWN, R, np.zeros(3))
        rest = LAND.mix(air, .25); deg = DIRS[d]
        S(f'dive_{d}', (lambda s, a=air, r=rest: r.mix(a, CA.smooth01(s / .12)) if s < .12 else a, .6, lambda s: 7.0 if s < .6 else 0.), [(down, away(d, -.8), .6)],
          dict(go=0., air=.12, land='lead'), plant=False, travel=deg,
          note=f'shoot-dodge {d}: an authored push into the body laid out flat in the air (DIVE_AIR_B turned {d}) for .48 s, MotionBricks lands him on his back')
    return out


def leap(body):
    """ram.leap: from the run, MotionBricks up over the authored stride leap (LEAP_AIR: lead knee high, trailing leg back, the bow held ready
    in front) and down onto the lead foot into the run.  The hips' rise is lifted out (rootRiseCurve), as the capsule carries the arc.  The
    move's phases are up from the take-off, fall from the top and land from the touchdown: the clip's first frame, the frame it reaches
    LEAP_AIR, and the first frame after that where the lifted rise is back under 3 cm."""
    lead, steps, k = (run_at, .15, lambda s: RUN_V), [(LEAP_AIR, (0., 2.0), .6), (run_at(.02), (0., 2.2), .6)], dict(lift=True, plant=False, trim=.1)
    note = 'running leap over a low obstacle: MotionBricks from the run over the authored stride leap (LEAP_AIR) and onto the lead foot running on; the rise is lifted out (rootRiseCurve)'
    m = MV.oneshot('leap', body, lead, steps, events=dict(up='lead', fall=('step', 0)), note=note, **k)
    rise = np.array(m.link['rootRiseCurve']); top = int(round(m.events['fall'] * m.period * 60))
    down = top + int(np.argmax(rise[top:] < .03)); land = (round(.15 * 30) + down / 2) / 30     # oneshot counts a number of seconds from the untrimmed start, at 30 Hz
    return MV.oneshot('leap', body, lead, steps, events=dict(up='lead', fall=('step', 0), land=land), note=note, **k)
