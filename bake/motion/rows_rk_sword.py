"""The swordsman's attack rows (bake/motion/attacks.py), keys from F1's src/foes/sword.ts: the sword in his right hand, the shield on his left forearm.
Where a foot moves between two keys on the ground a key between them lifts it, so the planted foot never slides."""
from attacks import *
from chars import ravana as RV

FIG = RK.HORN.variant(u=dict(hold=2, shield=1))
G = CA.rk_idle(0)
FEET = dict(lf=G.lf, rf=G.rf, lft=G.lft, rft=G.rft)
SHIELD = dict(lh=G.lh, lel=G.lel, lhand='fist', lfing=G.lfing, lpalm=G.lpalm)


def blow(t):
    """the film's R_SWORD (Ravana's blow, ankles on the floor as the archive's CHOP) on the soldier's guard feet, his shield arm on the shield"""
    return CA.sword_blow(t).set(**FEET, **SHIELD)


def sw(p, c, f=(0, -.3, 1), **kw): return p.set(**weapon(c, f), **kw)


FACE = Face(frown=.5, mouth=.5, teeth=.5)

SLASH_FAR = blow(1).set(rh=(3.5, 10, 2))
SLASH_BACK = sw(blow(1), (-1, 0, .6), rh=(-3, 9.5, 3), rel=(-1, .1, -.2), pelr=(-20, 6, 0), cher=(-24, 8, 0), hedr=(14, 0, 0))
SLASH = Attack('slash', "R_SWORD's blow as a forehand then a backhand: two quick cuts at the waist, right to left and back", G,
               (Phase('windup', .35, (Key(.9, blow(0)),)),
                Phase('active', .3, (Key(.2, blow(.45), 'in'), Key(.5, SLASH_FAR, 'linear'), Key(.8, SLASH_BACK, 'linear'))),
                Phase('recover', .4, (Key(1, G),))), face=FACE)

STAB_BACK = sw(G.set(pel=(-.1, 7.1, -.4), pelr=(-16, 2, 0), cher=(-12, 6, 0), hedr=(14, -2, 0), rh=(-2.2, 8.5, -1), rel=(-1, -.1, -.3),
                     lh=(1.5, 11, 3.5)), (0, .05, 1))
STAB_STEP = STAB_BACK.set(pel=(0, 7.3, .4), pelr=(0, 4, 0), cher=(4, 8, 0), lf=(1.2, 2.3, 2.2), lft=(10, 14))
STAB_THRUST = sw(STAB_STEP.set(pel=(0, 7.0, 1.2), pelr=(10, 8, 0), cher=(16, 10, 0), hedr=(-18, -4, 0), rh=(-.8, 10.5, 6), rel=(-1, .2, 0),
                               lf=(1.1, .75, 3.5), lft=(10, 0)), (0, 0, 1))
STAB_BACKSTEP = STAB_THRUST.set(pel=(0, 7.4, .6), pelr=(0, 4, 0), cher=(0, 4, 0), hedr=(0, -2, 0), rh=(-1.8, 9.8, 2.4), lf=(1.1, 1.9, 2.4))
STAB = Attack('stab', 'a lunging point-first stab behind the shield; the point glints as he sets it', G,
              (Phase('windup', .45, (Key(.8, STAB_BACK),)),
               Phase('active', .2, (Key(0, STAB_STEP), Key(.5, STAB_THRUST, 'in'))),
               Phase('recover', .5, (Key(.35, STAB_BACKSTEP), Key(1, G)))), face=FACE)

SPIN_WOUND = sw(G.set(pel=(0, 7.5, -.2), pelr=(-100, 4, 0), cher=(-20, -14, 0), hedr=(60, -20, 0), rh=(2.5, 10, 1), rel=(-.5, .2, -.5),
                      lh=(1.0, 10, 2), lel=(1, -.3, -.3)), (.7, .2, .7))
SPIN_OUT = sw(G.set(pel=(0, 7.6, 0), pelr=(0, 4, 0), cher=(0, 6, 0), hedr=(0, -4, 0), rh=(-5.5, 11, 0), rel=(-1, .1, -.2),
                    lh=(1.0, 10, 2), lel=(1, -.3, -.3)), (-1, 0, .15), (0, 1, 0))
SPIN_DIZZY = G.set(pel=(0, 7.5, 0), pelr=(8, 4, 8), cher=(10, 4, 8), hedr=(-10, -4, 6), rh=(-3.5, 9.5, 2), rel=(-1, -.1, -.3), **weapon((-.3, .6, .5), (0, 0, 1)))
SPIN = Attack('spin', 'roars, winds tight and spins twice with the sword arm straight out: a whirling circle that lasts longer than a roll', G,
              (Phase('windup', .55, (Key(.8, SPIN_WOUND),)),
               Phase('active', .6, (Key(.25, SPIN_OUT, 'in'), Key(1, SPIN_OUT, 'linear'))),
               Phase('recover', .6, (Key(.3, SPIN_DIZZY), Key(1, G)))), spin=720., face=Face(frown=.6, mouth=1., teeth=.8))

CLEAVE_UP = sw(G.set(pel=(0, 7.75, -.4), pelr=(0, 0, 0), cher=(0, -20, 0), hedr=(0, -26, 0), rh=(-.5, 15, 0), rel=(-1, .5, -.3),
                     lh=(.6, 15, 0), lel=(1, .5, -.3), lhand='fist'), (0, 1, 0))
CLEAVE_ARCH = sw(CLEAVE_UP.set(pel=(0, 7.75, -.7), cher=(0, -30, 0), hedr=(0, -30, 0), rh=(-.4, 14.5, -2), lh=(.5, 14.5, -2)), (0, .7, -.7))
CLEAVE_CHOP = sw(CLEAVE_UP.set(pel=(0, 6.5, .8), pelr=(0, 14, 0), cher=(0, 40, 0), hedr=(0, 14, 0), rh=(-.4, 4, 4), rel=(-1, -.2, .3),
                               lh=(.5, 4, 4), lel=(1, -.2, .3)), (0, -.9, .4))
CLEAVE = Attack('cleave', 'chants with the sword raised two-handed overhead, open and off balance, then chops straight down', G,
                (Phase('windup', .8, (Key(.3, CLEAVE_UP), Key(.9, CLEAVE_ARCH))),
                 Phase('active', .1, (Key(.5, CLEAVE_CHOP, 'in'),)),
                 Phase('recover', .8, (Key(.4, CLEAVE_CHOP.set(pel=(0, 6.7, .8), cher=(0, 36, 0))), Key(1, G)))), face=Face(frown=.3, mouth=.7, teeth=.3))

LEAP_CROUCH = sw(G.set(pel=(0, 5.8, -.3), pelr=(-10, 14, 0), cher=(-10, 10, 0), rh=(-2.2, 6, -1.2), rel=(-1, -.3, -.3), lh=(1.5, 9.5, 2.6),
                       lkn=(.5, .3, 1), rkn=(-.5, .3, 1)), (0, -.3, -1))
LEAP_AIR = sw(G.set(pel=(0, 8.0, 0), pelr=(0, -6, 0), cher=(0, -14, 0), hedr=(0, -10, 0), rh=(-.5, 15, 0), rel=(-1, .5, -.3), lh=(.5, 15, 0), lel=(1, .5, -.3),
                    lf=(1.1, 4.4, 1.8), rf=(-1.3, 4.0, 1.0), lkn=(.4, 0, 1), rkn=(-.4, 0, 1)), (0, 1, 0))
LEAP_DIVE = sw(LEAP_AIR.set(pelr=(0, 14, 0), cher=(0, 20, 0), hedr=(0, 6, 0), rh=(-.5, 6.5, 2.5), rel=(-1, -.2, .2), lh=(.5, 7, 2.5), lel=(1, -.2, .2),
                            lf=(1.1, 1.6, 1.8), rf=(-1.3, 2.2, 0)), (0, -1, .1))
LEAP_LAND = sw(G.set(pel=(0, 5.4, .8), pelr=(0, 18, 0), cher=(0, 30, 0), hedr=(0, 10, 0), rh=(-.4, 3.2, 3), rel=(-1, -.2, .3), lh=(.5, 3.6, 3), lel=(1, -.2, .3),
                     lkn=(.5, .3, 1), rkn=(-.5, .3, 1)), (0, -1, .1))
LEAP = Attack('leap', 'crouches, then a high leap over cover that lands sword-first; in the air he is open to a headshot', G,
              (Phase('windup', .55, (Key(.8, LEAP_CROUCH),)),
               Phase('active', .6, (Key(.3, LEAP_AIR, 'out'), Key(.8, LEAP_DIVE, 'in'), Key(1, LEAP_LAND, 'linear'))),
               Phase('recover', .7, (Key(1, G),))),
              carried='the hips stay at their natural height and the legs tuck: the capsule carries the arc and the travel', face=Face(frown=.6, mouth=1., teeth=.7))

ROWS = [SLASH, STAB, SPIN, CLEAVE, LEAP]
