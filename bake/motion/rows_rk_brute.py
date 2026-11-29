"""The brute's attack rows (bake/motion/attacks.py), keys from F1's src/foes/brute.ts: the club stands up out of his right fist in K_GUARD."""
from attacks import *

FIG = RK.HULK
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
              BRUTE_GUARD, (Phase('windup', .85, (Key(.7, SLAM_WINDUP), Key(.9, SLAM_SWING, 'in'))),
                            Phase('active', .1, (Key(0, SLAM_IMPACT, 'linear'), Key(1, SLAM_HOLD))),
                            Phase('recover', .9, (Key(.4, SLAM_HOLD.set(pel=(-.2, 6.8, 1.7))), Key(.6, SLAM_GATHER), Key(.75, SLAM_STEP),
                                                  Key(1, BRUTE_GUARD, move=(SLAM_IMPACT.lf[2] - BRUTE_GUARD.lf[2]) * RT.K)))),
              face=Face(frown=.4, mouth=.6, teeth=.5))

G = BRUTE_GUARD
FIST = dict(lhand='fist', lfing=(-.2, .1, 1), lpalm=(-1, 0, 0))

SWEEP_WOUND = G.set(pel=(.2, 5.2, -.4), pelr=(-60, 20, 0), cher=(-14, 14, 0), hedr=(40, 6, 0),
                    rh=(-3.5, 3.0, -2.0), rel=(-1, -.3, -.3), **weapon((-.15, -.1, -1), (0, -1, 0)),
                    lh=(2.4, 4.2, 1.2), lel=(1, -.2, -.3), lhand='open', lfing=(-.3, .1, 1), lpalm=(0, -1, .1),
                    lkn=(.6, .3, 1), rkn=(-.6, .3, 1))
SWEEP_AHEAD = SWEEP_WOUND.set(pel=(0, 5.4, .4), pelr=(20, 14, 0), cher=(14, 12, 0), hedr=(-18, 6, 0),
                              rh=(-.5, 2.4, 4.5), rel=(-1, -.1, .3), **weapon((.05, -.1, 1), (0, -1, 0)),
                              lh=(3.4, 6.0, 0.4), lel=(1, .1, -.3), lhand='fist', **{'lfing': (-.2, .1, 1), 'lpalm': (-1, 0, 0)},
                              )
SWEEP_THROUGH = SWEEP_AHEAD.set(pelr=(90, 12, 0), cher=(40, 12, 0), hedr=(-60, 6, 0), rh=(4.0, 2.6, 1.5), rel=(-1, -.1, .5),
                                **weapon((1, -.1, .35), (0, -1, 0)), lh=(-1.2, 7.6, 1.0), lel=(.8, -.4, -.3))
SWEEP = Attack('sweep', 'low crouching club sweep at ankle height, a full half turn from his right to his left',
               G, (Phase('windup', .5, (Key(.8, SWEEP_WOUND),)),
                   Phase('active', .2, (Key(.5, SWEEP_AHEAD, 'in'), Key(1, SWEEP_THROUGH, 'linear'))),
                   Phase('recover', .6, (Key(1, G),))), face=Face(frown=.5, mouth=.5, teeth=.4))

ROAR = G.set(pel=(0, 7.9, -.3), pelr=(0, -4, 0), cher=(0, -20, 0), hedr=(0, -25, 0),
             rh=(-4.5, 12, 0), rel=(-1, .2, -.4), **weapon((-.15, 1, .1), (0, 0, 1)), lh=(4.5, 12, 0), lel=(1, .3, -.4), **FIST,
             lf=(1.4, .75, .6), rf=(-1.5, .75, -.9))


def charge_stride(ph):
    """K_RUN with the trunk held at pitch 35, the left shoulder leading, the club tucked to the chest"""
    return RK.K_RUN(ph).set(pelr=(25, 6, 0), cher=(12, 35, 0), hedr=(0, -10, 0), rh=(-1.5, 10, 2), rel=(-1, -.2, -.3),
                            **weapon((0, .5, .85), (0, -1, .3)), lh=(2.2, 9.6, 3.0), lel=(.9, -.5, -.3), **FIST)


RUN_SPEED = 2.93     # m/s the clip root moves: the archive run clip's
CHARGE_KEYS = tuple(Key(i / 8, charge_stride((.45 * i) % 1), 'linear' if i else 'in', move=RUN_SPEED * .9 / 8) for i in range(9))
CHARGE = Attack('charge', 'roar then a straight shoulder charge, head down, cannot turn once running',
                G, (Phase('windup', .75, (Key(.5, ROAR),)),
                    Phase('active', .9, CHARGE_KEYS),
                    Phase('recover', .8, (Key(.3, G.set(pel=(0, 7.4, -.4), pelr=(-10, -10, 0), cher=(0, -10, 0), hedr=(0, 4, 0),
                                                       rh=(-4.2, 9.5, 2.0), rel=(-1, -.2, -.3), **weapon((-.2, .8, .6), (0, -1, .3)),
                                                       lh=(4.0, 9.5, 2.0), lel=(1, -.2, -.3), **FIST,
                                                       lf=(2.0, .75, 1.5), rf=(-1.9, .75, -1.2), lkn=(.4, 0, 1), rkn=(-.4, 0, 1)), 'out'),
                                          Key(1, G)))),
                carried='the clip keeps the hips at running height and its root moves at the archive run speed; the capsule carries the 10 m; the feet are sampled at eight keys, so a planted foot may slide a few cm',
                face=Face(frown=.6, mouth=1., teeth=.8))

CLAW = dict(lhand='claw', lfing=(0, .2, 1), lpalm=(0, -1, .2))
GRAB_BACK = G.set(pel=(.1, 7.6, -.4), pelr=(-8, 4, 0), cher=(-20, 5, 0), hedr=(14, -4, 0),
                  rh=(-3.0, 6.5, 1.0), rel=(-1, -.3, -.2), **weapon((-.15, -1, .3), (0, 0, 1)),
                  lh=(2.2, 10.5, -1.0), lel=(1, -.2, -.6), **CLAW)
GRAB_REACH = GRAB_BACK.set(pel=(.2, 7.4, 1.0), pelr=(8, 6, 0), cher=(6, 15, 0), hedr=(-6, -8, 0),
                           lh=(.5, 12.5, 6.5), lel=(1, .1, -.1), lf=(1.1, .75, 3.0))
GRAB_LIFT = GRAB_REACH.set(pel=(.2, 7.7, .9), cher=(6, -10, 0), lh=(.5, 14.5, 5.0), lel=(1, .5, -.2))
GRAB_THROW = GRAB_LIFT.set(pelr=(-30, 4, 0), cher=(-34, 2, 0), lh=(-4.0, 11.0, 3.0), lel=(.2, .5, .6), lhand='open')
GRAB = Attack('grab', 'one-handed throat grab with the free left hand, lift and throw; the reaching hand is open and glowing in the windup',
              G, (Phase('windup', .55, (Key(.8, GRAB_BACK),)),
                  Phase('active', .15, (Key(.5, GRAB_REACH, 'in'),)),
                  Phase('recover', 1., (Key(.3, GRAB_LIFT), Key(.7, GRAB_THROW), Key(1, G)))), face=Face(frown=.6, mouth=.4, teeth=.6))

STAMP_KNEE = G.set(pel=(.4, 8.1, -.2), pelr=(0, -4, 0), cher=(0, -10, 0), hedr=(0, -6, 0),
                   rh=(-5, 11, .5), rel=(-1, .2, -.4), **weapon((-.2, 1, .1), (0, 0, 1)),
                   lh=(5, 11.5, .5), lel=(1, .2, -.4), lhand='open', lfing=(.3, .2, 1), lpalm=(0, 1, 0),
                   rf=(-1.2, 5.5, 1), rkn=(-.2, .2, 1), rft=(-20, 20))
STAMP_DOWN = STAMP_KNEE.set(pel=(.2, 6.8, .3), cher=(0, 20, 0), hedr=(0, 10, 0),
                            rh=(-3.3, 7.0, 2.4), rel=(-1, -.2, -.3), **weapon((-.1, -.8, .6), (0, 0, 1)),
                            lh=(3.3, 7.6, 2.0), lel=(1, -.2, -.3), rf=(-1.2, .75, .8), rkn=(-.4, 0, 1), rft=(-44, 0))
STAMP = Attack('stamp', 'raises one knee high and stamps: a shockwave ring that leaves the ground at his feet safe',
               G, (Phase('windup', .6, (Key(.7, STAMP_KNEE),)),
                   Phase('active', .12, (Key(0, STAMP_DOWN, 'in'),)),
                   Phase('recover', .7, (Key(1, G),))), face=Face(frown=.5, mouth=.8, teeth=.7))
ROWS = [SLAM, SWEEP, CHARGE, GRAB, STAMP]
