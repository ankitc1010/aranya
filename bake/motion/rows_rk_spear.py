"""The spearman's attack rows (bake/motion/attacks.py), keys from F1's src/foes/spear.ts: the spear in his right hand, the shield on his left forearm.
A foot that moves between two keys on the ground is lifted by a key between them, and a step the root takes is written as a root move with the
planted foot placed m / K units back (the module doc of attacks.py), so the planted foot never slides."""
from attacks import *

FIG = RK.SPEARMAN
G = CA.rk_idle(0)
FEET = dict(lf=G.lf, rf=G.rf, lft=G.lft, rft=G.rft)
FACE = Face(frown=.5, mouth=.5, teeth=.5)
SHIELD = dict(lh=G.lh, lel=G.lel, lhand='fist', lfing=G.lfing, lpalm=G.lpalm)


def sp(p, c, f=(0, -.3, 1), **kw): return p.set(**weapon(c, f), **kw)


def stab(t):
    """the film's K_STAB on the guard's feet: the film slides the front foot .8 units on the ground"""
    return RK.K_STAB(t).set(**FEET)


THRUST = Attack('thrust', "the film's own K_STAB: drawn back, thrust straight home at chest height, recovered; the spearhead glints as it draws back", G,
                (Phase('windup', .4, (Key(.8, stab(0)),)),
                 Phase('active', .12, (Key(.5, stab(.5), 'in'),)),
                 Phase('recover', .45, (Key(.7, stab(1)), Key(1, G)))), face=FACE)

D = 2.2                                                  # units the lunge advances the root
LUNGE_COIL = sp(G.set(pel=(0, 5.6, -.3), pelr=(0, 25, 0), cher=(0, 12, 0), hedr=(0, 6, 0), rh=(-2.2, 6.5, 0), rel=(-1, -.2, -.3),
                      lh=(1.2, 10.5, 3), lkn=(.4, .2, 1), rkn=(-.4, .2, 1)), (0, .1, 1))
LUNGE_REACH = sp(LUNGE_COIL.set(pel=(0, 6.0, 1.0), pelr=(0, 30, 0), cher=(4, 18, 0), rh=(-.8, 8, 6.5), rel=(-1, .1, 0), lf=(1.2, 2.2, 4.4)), (0, .05, 1))
LUNGE_LAND = sp(LUNGE_REACH.set(pel=(0, 5.8, 1.5), lf=(1.1, .75, 3.2), rf=(-1.3, .75, -.9 - D), lkn=(.4, .5, 1)), (0, .05, 1))
LUNGE_PULL = sp(LUNGE_LAND.set(pel=(0, 6.6, .8), pelr=(0, 10, 0), cher=(0, 6, 0), rh=(-1.6, 8.4, 3.0), lf=(1.1, 2.6, 3.0), rf=(-1.3, .75, -.9 - D / 2)), (0, .1, 1))
LUNGE = Attack('lunge', 'coils low behind the shield, then a long running lunge that carries the spear point five metres', G,
               (Phase('windup', .55, (Key(.8, LUNGE_COIL),)),
                Phase('active', .3, (Key(.3, LUNGE_REACH.set(rf=(-1.3, .75, -.9 - D)), 'in', move=D * RT.K), Key(1, LUNGE_LAND))),
                Phase('recover', .7, (Key(.35, LUNGE_PULL, move=-D / 2 * RT.K), Key(1, G, move=-D / 2 * RT.K)))),
               carried='the root steps 0.25 m and back; the capsule carries the five metres', face=FACE)

SWEEP_BACK = sp(G.set(pel=(0, 7.6, -.2), pelr=(-70, 4, 0), cher=(-30, 8, 0), hedr=(50, 0, 0), rh=(-3, 12, -2), rel=(-1, .3, -.5),
                      lh=(-1.5, 11.5, -1), lel=(.8, -.3, -.5)), (-.3, .6, -.8))
SWEEP_ACROSS = sp(SWEEP_BACK.set(pelr=(40, 4, 0), cher=(14, 6, 0), hedr=(-30, 0, 0), rh=(2.5, 9, 3), rel=(.8, -.2, .2), lh=(0.5, 9.5, 3), lel=(.5, -.4, .2)), (1, 0, .2), (0, 0, 1))
SWEEP_THROUGH = sp(SWEEP_ACROSS.set(pelr=(130, 4, 0), cher=(20, 6, 0), hedr=(-70, 0, 0), rh=(4, 9, -2), lh=(1.5, 9.5, -1.5)), (0, 0, -1), (1, 0, 0))
SWEEP = Attack('sweep', 'swings the spear back over the right shoulder and sweeps it round 270 degrees at the full length of the shaft; close to him the shaft passes overhead', G,
               (Phase('windup', .55, (Key(.8, SWEEP_BACK),)),
                Phase('active', .25, (Key(.5, SWEEP_ACROSS, 'in'), Key(1, SWEEP_THROUGH, 'linear'))),
                Phase('recover', .6, (Key(1, G),))), face=FACE)

THROW_ROAR = sp(G.set(pel=(0, 7.6, -.5), pelr=(-45, 4, 0), cher=(-16, -12, 0), hedr=(30, -22, 0), rh=(-3, 13.5, -3), rel=(-1, .4, -.5),
                      lh=(2, 12, 4), lel=(.7, .2, -.2)), (.05, .3, 1))
THROW_RELEASE = sp(THROW_ROAR.set(pel=(0, 7.2, .6), pelr=(20, 6, 0), cher=(14, 18, 0), hedr=(-10, 4, 0), rh=(-1, 12.5, 4), rel=(-1, .3, 0),
                                  lh=(3.4, 9.5, 2.6), lel=(1, -.4, 0)), (0, -.1, 1))
THROW = Attack('throw', 'roars and hurls a javelin overhand; the spear in his hand is part of his figure, so the thrown one reads as a second spear from his back', G,
               (Phase('windup', .75, (Key(.5, THROW_ROAR), Key(.95, THROW_ROAR))),
                Phase('active', .05, (Key(0, THROW_RELEASE, 'in'),)),
                Phase('recover', .9, (Key(1, G),))), face=Face(frown=.6, mouth=1., teeth=.8))

VAULT_PLANT = sp(G.set(pel=(0, 6.2, -.2), pelr=(0, 18, 0), cher=(0, 12, 0), hedr=(0, 4, 0), rh=(-1, 8, 2.5), rel=(-1, -.2, -.2),
                       lh=(.8, 8.5, 2.5), lel=(1, -.3, -.2), lkn=(.4, .2, 1), rkn=(-.4, .2, 1)), (0, .75, -.65))
VAULT_AIR = sp(G.set(pel=(0, 8.0, -.6), pelr=(0, 10, 0), cher=(0, 6, 0), rh=(-.8, 12.5, 2.4), rel=(-1, .3, -.2), lh=(.8, 12, 2.4), lel=(1, .3, -.2),
                     lf=(1.0, 4.4, 1.2), rf=(-1.0, 3.8, .2), lkn=(.4, 0, 1), rkn=(-.4, 0, 1)), (0, 1, -.2))
VAULT_DROP = sp(VAULT_AIR.set(pel=(0, 8.0, 0), pelr=(0, 0, 0), cher=(0, -6, 0), hedr=(0, -10, 0), rh=(-.5, 15, 1), lh=(.5, 15, 1), lf=(1.1, 1.4, 1.8), rf=(-1.3, 2.0, .6)), (0, -1, .2))
VAULT_LAND = sp(G.set(pel=(0, 6.0, .6), pelr=(0, 18, 0), cher=(0, 30, 0), hedr=(0, 10, 0), rh=(-.4, 3.4, 3.2), rel=(-1, -.2, .3), lh=(.5, 3.8, 3.2), lel=(1, -.2, .3),
                     lkn=(.4, .2, 1), rkn=(-.4, .2, 1)), (0, -1, .1))
VAULT = Attack('vault_strike', 'plants the spear butt with a thud, pole-vaults over whatever is between them and lands spear-first where the hero stood', G,
               (Phase('windup', .65, (Key(.6, VAULT_PLANT),)),
                Phase('active', .55, (Key(.3, VAULT_AIR, 'out'), Key(.7, VAULT_DROP, 'in'), Key(1, VAULT_LAND, 'linear'))),
                Phase('recover', .8, (Key(1, G),))),
               carried='the hips stay at their natural height and the legs tuck: the capsule carries the vault and the travel', face=Face(frown=.6, mouth=1., teeth=.7))
ROWS = [THRUST, LUNGE, SWEEP, THROW, VAULT]
