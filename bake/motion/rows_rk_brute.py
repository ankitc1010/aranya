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

ROWS = [SLAM]
