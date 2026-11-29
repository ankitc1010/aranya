"""The archer's attack rows (bake/motion/attacks.py), keys from F1's src/foes/archer.ts: the bow in his left hand, his legs on the guard.
The film's archer (lau.poses.archer) shoots along +x, so the figure is turned -90 in the archive's SHOOT.  Here only its upper body is turned
(side_on): the hands, elbow poles and finger frames rotate with the arrow onto +z, the chest goes side-on to the target and the pelvis half way, and the
legs stay on the guard, so every attack is a full-body clip on the soldier's guard stance.  A foot that moves between keys is lifted by a key between."""
import math
from attacks import *
from lau import poses as PZ

FIG = RK.ARCHER
G = CA.rk_idle(0)
FACE = Face(frown=.5, mouth=.5, teeth=.5)
PELVIS_YAW = -50.


def rot(v): return (-v[2], v[1], v[0])                       # the film's +x (the arrow) onto +z


def side_on(draw=1., low=0.):
    """the film's archer at `draw` (0..1+, past 1 is an over-draw) turned onto +z from the pelvis up, on the guard's legs"""
    a = PZ.archer(draw, low); s = {k: rot(getattr(a, k)) for k in ('pel', 'lh', 'rh', 'lel', 'rel', 'lfing', 'lpalm', 'rfing', 'rpalm')}
    return G.set(**s, pelr=(PELVIS_YAW, a.pelr[1], a.pelr[2]), cher=(a.pelr[0] + a.cher[0] - 90 - PELVIS_YAW, a.cher[1], a.cher[2]), hedr=a.hedr,
                 lhand=a.lhand, rhand=a.rhand, shrug=a.shrug)


def lift(p, foot, h=1.6, to=None):
    """p with `foot` ('lf' or 'rf') up h units, optionally moved to (x, z)"""
    x, y, z = getattr(p, foot); return p.set(**{foot: (to[0] if to else x, y + h, to[1] if to else z)})


def loose(p, draw=1.4): return p.set(rh=rot(PZ.archer(draw, 0).rh), rhand='open')


AIM = side_on(1.)
AIMED = Attack('aimed_shot', 'upper body over any legs: raise, draw to the chin and loose one straight arrow; the arrowhead glints at full draw', G,
               (Phase('windup', .7, (Key(.3, side_on(0)), Key(.6, AIM), Key(.95, side_on(1.03)))),
                Phase('active', .05, (Key(0, loose(AIM), 'in'),)),
                Phase('recover', .45, (Key(1, G),))), face=Face(frown=.3, squint=.5))

W = dict(lf=(2, .75, 1), rf=(-2, .75, -.5))
VOLLEY_NOCK = side_on(0).set(rh=(-1.5, 14, -1.5), rhand='grip', rel=(-1, .3, -.5), lh=(2.2, 11, 3), **W)
VOLLEY_UP = side_on(1.).set(pel=(0, 7.6, -.5), cher=(-42, -35, 1), hedr=(74, -40, 0), lh=(-1, 15.5, 5), rh=(-1.3, 12.6, -.2), **W)
VOLLEY = Attack('volley', 'plants his feet, nocks three arrows and looses them high so they fall around the hero, behind his cover', G,
                (Phase('windup', 1.1, (Key(.1, lift(G, 'lf', 1.6, (1.6, 1.0))), Key(.2, G.set(lf=W['lf'])), Key(.25, lift(G.set(lf=W['lf']), 'rf', 1.4, (-1.6, -.3))),
                                       Key(.3, VOLLEY_NOCK), Key(.9, VOLLEY_UP))),
                 Phase('active', .05, (Key(0, VOLLEY_UP.set(rh=(-1.3, 12.6, -1.1), rhand='open'), 'in'),)),
                 Phase('recover', .7, (Key(.3, VOLLEY_UP.set(rhand='open', cher=(-42, -10, 1), hedr=(74, -10, 0), lh=(-1, 12, 4), rh=(-1.5, 11.5, 0))),
                                       Key(.5, lift(G.set(rf=W['rf']), 'lf', 1.6, (1.4, 1.0))), Key(.7, lift(G.set(lf=G.lf), 'rf', 1.4, (-1.3, -.5))), Key(1, G)))),
                face=FACE)

FIRE_CHANT = G.set(pel=(0, 7.75, 0), pelr=(-8, 2, 0), cher=(-8, 8, 0), hedr=(0, 15, 0), rh=(-.5, 13.2, 2.5), rel=(-1, .2, -.3), rhand='draw',
                   rfing=(.2, .3, 1), rpalm=(-1, 0, .2), lh=(1.2, 10, 2.5), lel=(1, -.5, -.2))
FIRE = Attack('fire_arrow', 'upper body over any legs: chants over the arrowhead until it burns, then draws and looses it ahead of where the hero is running', G,
              (Phase('windup', .8, (Key(.2, FIRE_CHANT), Key(.7, AIM), Key(.95, side_on(1.03)))),
               Phase('active', .05, (Key(0, loose(AIM), 'in'),)),
               Phase('recover', .5, (Key(1, G),))), face=Face(frown=.3, squint=.5, mouth=.4))

KN = dict(rf=(-1.2, .75, -3.6), rkn=(-.2, -.5, 1), lf=(1.1, .75, 1.6), lkn=(.2, .2, 1))
KNEEL = lambda d, low=2.75: side_on(d, low).set(pel=(0, 5.0, -.1), **KN)
PIN_OVER = side_on(1. + 1.6 / 2.35, 2.75).set(pel=(0, 5.0, -.1), **KN)
PIN_UP = lambda p: p.set(lh=(p.lh[0], p.lh[1] + 1., p.lh[2]))
PIN = Attack('pin_shot', 'drops to one knee and over-draws a heavy arrow that punches through cover; he holds dead still with his head exposed for the whole draw', G,
             (Phase('windup', 1.3, (Key(.12, lift(G.set(pel=(0, 6.8, 0)), 'rf', 1.8, (-1.2, -1.4))), Key(.3, KNEEL(0).set(lh=(1.2, 8.2, 3), lhand='grip')), Key(.8, PIN_OVER), Key(.97, PIN_OVER))),
              Phase('active', .05, (Key(0, PIN_UP(PIN_OVER).set(rhand='open'), 'in'),)),
              Phase('recover', .8, (Key(.35, lift(KNEEL(0).set(pel=(0, 6.2, 0)), 'rf', 1.8, (-1.2, -1.4))), Key(.6, G.set(pel=(0, 7.4, 0))), Key(1, G)))),
             face=Face(frown=.4, squint=.7))

KICK_CHAMBER = G.set(pel=(.2, 7.7, -.1), pelr=(0, -12, 0), cher=(-8, -12, 0), hedr=(18, -4, 0), rf=(-.8, 6.5, 1.5), rkn=(-.2, .2, 1), rft=(-44, 20),
                     lh=(3.5, 11, -1.5), lel=(1, -.3, -.5), rh=(-2.7, 10, 1.4), rel=(-1, -.2, -.4))
KICK_OUT = KICK_CHAMBER.set(pel=(.2, 7.7, .2), pelr=(0, -20, 0), cher=(-8, -16, 0), rf=(-.8, 6, 6), rkn=(0, .3, 1), rft=(-30, 40))
KICK_SET = G.set(rf=(-1.3, 2.4, -.3), rft=(-44, 10), pel=(0, 7.75, .1))
KICK = Attack('kick', 'a front push-kick that shoves a hero who got close, then a step back to make room for the bow', G,
              (Phase('windup', .35, (Key(.8, KICK_CHAMBER),)),
               Phase('active', .12, (Key(.5, KICK_OUT, 'in'), Key(1, KICK_OUT))),
               Phase('recover', .4, (Key(.45, KICK_SET), Key(1, G)))), face=FACE)

ROWS = [AIMED, VOLLEY, FIRE, PIN, KICK]
