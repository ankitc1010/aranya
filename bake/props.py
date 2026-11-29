"""Gear a hero carries, as bones of his skeleton: the quiver on his back, the bow in his left hand (grip, two limbs that bend, the nock
the string is drawn to) and the arrow on the string.  Each frame places them exactly as the archived game drew them with the film's
props (archive bake/cast.py hero(): quiver, held_bow, PR.bow_and_arrow with half length 5.2), so the bake reads the film's own
placement rather than a copy of it.  A hidden prop has its bone scaled to zero.

The film's bow bends with the pull, but the bend saturates (props.glsl: pl = clamp((pull - 1) / 3, 0, 1.2)) at a pull of 4.6, and
the archer's hands are already 5.0 apart at draw 0: a bow is either straight (held) or fully bent (drawn), and only a release passes
between.  So the bake meshes both bows and shows one, swapping halfway through a release.  The string is not meshed (it is .028 units
thick): its ends ride on two tip bones placed on the film's tipP() every frame and its middle on the nock, and the runtime draws it as
two lines."""
import math
from dataclasses import dataclass
from typing import Callable
import numpy as np
from film import PR, V
from lau.rig import palm_point, nz
from skeleton import Bone, FLIP_X

HALF = 5.2                   # the archive's bow: half length 5.2 units (the film's default is 4.6)
STRING_PART = 13             # the bow program's material id for the string
UP = V(0, 1, 0)


def place(o, y, z, s=1.):
    M = PR.place(o, y, z, 1.); M[:3, :3] *= s; return M


def tip(pull):
    """props.glsl tipP(): the upper limb's tip in bow space for a pull"""
    pl = min(max((pull - 1.) / 3., 0.), 1.2)
    return V(0, HALF * (1 - .10 * pl), -(.95 + .95 * pl) + .62 * math.sin(math.pi * .98) * (.65 - .35 * pl) + .40)


def rot_x(a): c, s = math.cos(a), math.sin(a); return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


def hand_rot(U, side):
    """the hand bone's rotation (figure space), as skeleton.Rig takes it: the film's hand frame, the left one flipped back"""
    R = np.asarray(U['B' + side]).T; return R @ FLIP_X if side == 'L' else R


def chest_frame(U):
    """the film's chest frame as a 4x4 (figure space): the chest joint and the chest's axes"""
    F = np.eye(4); F[:3, :3] = np.asarray(U['Bc']).T; F[:3, 3] = U['J'][1]; return F


def bow_frames(U, gear):
    """bow grip frame (4x4, figure space), pull, nock (figure space), aim.  bow='hand' holds the straight bow upright whatever the hand
    does; bow='rigid' turns it with the hand, gear['grip'] being its rotation in the left hand bone's frame (a staff swing)"""
    g = palm_point(U, 'L', .0, .62, .30)
    if gear.get('bow') == 'rigid':
        M = np.eye(4); M[:3, :3] = hand_rot(U, 'L') @ gear['grip']; M[:3, 3] = g; return M, 1.0, None, None
    if gear.get('bow') == 'drawn':
        nk = palm_point(U, 'R', .22, .95, .34); aim = nz(g - nk); pull = float(np.linalg.norm(g - nk))
        rel = gear.get('release', 0.)
        if rel > 0: pull = 1. + (pull - 1.) * max(0, 1 - rel)
        return place(g, UP - aim * (UP @ aim), aim), pull, nk, aim
    M = place(g, V(0, 1, .12), V(.25, 0, 1)); return M, 1.0, None, None


DRAWN_PULL = 7.4             # the pull at full draw (PZ.archer(1)); any pull over 4.6 bends the bow the same


def bend(pull): return min(max((pull - 1.) / 3., 0.), 1.2)


def at(B, p, s=1.):
    M = B.copy(); M[:3, 3] = (B @ np.append(p, 1))[:3]; M[:3, :3] *= s; return M


ARROW_L = 8.9                # the arrow is meshed at its full-draw length, max(5, pull + 1.5), and scaled along its shaft


def chest(U, p): return U['J'][1] + np.asarray(U['Bc']).T @ V(*p)        # Solved.chest


def quiver(U): return place(chest(U, (.5, .5, -1.2)), V(-.35, 1, -.12), V(0, 0, -1))


def _held():
    """the arrow's aim and up in the string hand's frame at the film's full draw (lau.poses.archer(1))"""
    from film import PZ
    from lau.rig import solve
    U = solve(PZ.archer(1.)); _, _, _, aim = bow_frames(U, dict(bow='drawn')); M = np.asarray(U['BR'])
    return M @ aim, M @ nz(UP - aim * (UP @ aim))


HELD = _held()
HELD_L = 5.                  # the shortest arrow the film draws on a string (bow_and_arrow: max(5, pull + 1.5))


def held_arrow(U):
    """an arrow pinched at its nock in the string hand, sitting in the hand as it will on the string at full draw"""
    M = np.asarray(U['BR']).T; a, u = HELD; A = place(palm_point(U, 'R', .22, .95, .34), M @ u, M @ a); A[:3, 2] *= HELD_L / ARROW_L; return A


def hero_gear(U, gear):
    """figure-space transforms of the gear bones, given the body's transforms G"""
    out = {}
    out['quiver'] = quiver(U) if 'quiver' not in gear else chest_frame(U) @ gear['quiver']     # gear['quiver']: its 4x4 in chest_frame, to ride on the chest
    B, pull, nk, aim = bow_frames(U, gear); drawn = bend(pull) >= .6; bind = gear.get('bind')
    out['bow'] = at(B, V(0, 0, 0), 1. if bind or not drawn else 0.); out['bow_drawn'] = at(B, V(0, 0, 0), 1. if bind or drawn else 0.)
    t = tip(pull); out['bow_tip_upper'] = at(B, t); out['bow_tip_lower'] = at(B, t * [1, -1, 1]); out['bow_nock'] = at(B, V(0, 0, -pull)); N = out['bow_nock']
    if gear.get('arrow') == 'hand': out['arrow'] = held_arrow(U)
    elif gear.get('arrow') and nk is not None:
        L = max(5., pull + 1.5); A = place(nk, UP - aim * (UP @ aim), aim); A[:3, 2] *= L / ARROW_L; out['arrow'] = A
    else: out['arrow'] = place(N[:3, 3], B[:3, 1], B[:3, 2], 1. if gear.get('bind') else 0.)     # hidden; bound at unit scale
    return out


GEAR_BONES = [Bone('quiver', 'chest', 'prop', None), Bone('bow', 'hand_L', 'prop', None), Bone('bow_drawn', 'hand_L', 'prop', None),
              Bone('bow_tip_upper', 'hand_L', 'prop', None), Bone('bow_tip_lower', 'hand_L', 'prop', None), Bone('bow_nock', 'hand_L', 'prop', None),
              Bone('arrow', 'hand_R', 'prop', None)]


@dataclass
class Part:
    """a prop meshed in its own space and skinned to its bones: weights(Vlocal) -> {bone: weight array}"""
    name: str
    fig: object
    u: dict
    bone: str
    drop_part: int = -1


def parts():
    return [Part('quiver', PR.QUIVER, {}, 'quiver'),
            Part('bow', PR.BOW, dict(pr=np.array([1.0, HALF] + [0] * 14, 'f4')), 'bow', STRING_PART),
            Part('bow_drawn', PR.BOW, dict(pr=np.array([DRAWN_PULL, HALF] + [0] * 14, 'f4')), 'bow_drawn', STRING_PART),
            Part('arrow', PR.arrow_of(ARROW_L), {}, 'arrow')]


def part_weights(part, Vl): return {part.bone: np.ones(len(Vl))}


def string(K):
    """the string runs from the upper tip bone through the nock bone to the lower tip bone"""
    return dict(bones=['bow_tip_upper', 'bow_nock', 'bow_tip_lower'], points=[[0., 0., 0.]] * 3, radiusM=.028 * K, colour='#f2e6c8',
                note='draw two lines: upper tip -> nock -> lower tip, at the three bones\' origins')


def draw_gear(st, S, gear):
    """the archive's hero draw: quiver, then the bow held or drawn (with the arrow), with the film's props; the states the archive did
    not have (a quiver on the chest, a bow turning with the hand, an arrow in the hand) are drawn where hero_gear puts their bones"""
    if 'quiver' in gear: st.fig(PR.QUIVER, M=S.Mf @ hero_gear(S.u, gear)['quiver'])
    else: st.fig(PR.QUIVER, M=PR.place(S.chest((.5, .5, -1.2)), S.d((-.35, 1, -.12)), S.d((0, 0, -1)), 1.))
    if gear.get('arrow') == 'hand':
        A = held_arrow(S.u); A[:3, 2] *= ARROW_L / HELD_L; st.fig(PR.arrow_of(HELD_L), M=S.Mf @ A)
    if gear.get('bow') == 'drawn': PR.bow_and_arrow(st, S, half=HALF, arrow=gear.get('arrow') is True, release=gear.get('release', 0.))
    elif gear.get('bow') == 'rigid': st.fig(PR.BOW.variant(u=dict(pr=np.array([1.0, HALF] + [0] * 14, 'f4'))), M=S.Mf @ bow_frames(S.u, gear)[0])
    else:
        g = S.palm('L', .0, .62, .30); b = PR.BOW.variant(u=dict(pr=np.array([1.0, HALF] + [0] * 14, 'f4')))
        st.fig(b, M=PR.place(g, S.d((0, 1, .12)), S.d((.25, 0, 1)), S.Sc))


@dataclass
class Gear:
    """what a character carries: its bones, their placement each frame, the parts to mesh and skin, the film's way of drawing it (for
    the proof), and what the sidecar says about it"""
    bones: list
    place: Callable              # (U, state) -> {bone: 4x4 figure-space transform}
    parts: Callable              # () -> [Part]
    draw: Callable               # (st, S, state): the film draws it
    side: Callable               # (K) -> sidecar entry
    weights: Callable = part_weights


ARCHER = Gear(GEAR_BONES, hero_gear, parts, draw_gear, lambda K: dict(
    bones=[b.name for b in GEAR_BONES], string=string(K),
    note='quiver on the chest; in the left hand the straight bow (bow) or the drawn bow (bow_drawn), whichever is not scaled to zero; the string ends on bow_tip_upper and bow_tip_lower and is drawn to bow_nock; the arrow on the string; a bone scaled to zero is hidden'))


def laxman_gear(U, state):
    """the archive's Laxman (cast.hero with bow='back', sword='hand'): the quiver as Ram's, the bow slung across his back
    (slung_bow) and the sword in his right hand (sword)"""
    BR = np.asarray(U['BR'])
    return dict(quiver=quiver(U), bow_slung=place(chest(U, (-.2, -.6, -1.55)), V(.55, 1, 0), V(0, 0, -1)),
                sword=place(palm_point(U, 'R', .0, .62, .28), V(1, 0, 0) @ BR, V(0, 1, 0) @ BR))


LAXMAN_BONES = [Bone('quiver', 'chest', 'prop', None), Bone('bow_slung', 'chest', 'prop', None), Bone('sword', 'hand_R', 'prop', None)]


def laxman_parts():
    return [Part('quiver', PR.QUIVER, {}, 'quiver'), Part('bow_slung', PR.BOW, dict(pr=np.array([1.0, HALF] + [0] * 14, 'f4')), 'bow_slung', STRING_PART),
            Part('sword', PR.SWORD, {}, 'sword')]


def draw_laxman(st, S, state):
    """the archive's draw: quiver, slung_bow, sword"""
    st.fig(PR.QUIVER, M=PR.place(S.chest((.5, .5, -1.2)), S.d((-.35, 1, -.12)), S.d((0, 0, -1)), 1.))
    st.fig(PR.BOW.variant(u=dict(pr=np.array([1.0, HALF] + [0] * 14, 'f4'))), M=PR.place(S.chest((-.2, -.6, -1.55)), S.d((.55, 1, 0)), S.d((0, 0, -1)), S.Sc))
    st.fig(PR.SWORD, M=PR.place(S.palm('R', .0, .62, .28), S.hand('R', (1, 0, 0)), S.hand('R', (0, 1, 0)), S.Sc))


def slung_string(K):
    """the slung bow's string, at rest: from the upper tip to the nock point and down to the lower tip, all on the bow's bone"""
    t = tip(1.); pts = [t, V(0, 0, -1.), t * [1, -1, 1]]
    return dict(bones=['bow_slung'] * 3, points=[[round(float(x) * K, 5) for x in p] for p in pts], radiusM=.028 * K, colour='#f2e6c8',
                note="draw two lines through the three points, each in its bone's space (metres)")


LAXMAN = Gear(LAXMAN_BONES, laxman_gear, laxman_parts, draw_laxman, lambda K: dict(
    bones=[b.name for b in LAXMAN_BONES], string=slung_string(K),
    note='quiver on the chest, the bow slung across the back (its string drawn as lines), the sword in the right hand; none is ever hidden'))


SWORD_BONES = [Bone('sword', 'hand_R', 'prop', None)]


def sword_gear(U, state): return dict(sword=laxman_gear(U, state)['sword'])


def draw_sword(st, S, state): st.fig(PR.SWORD, M=PR.place(S.palm('R', .0, .62, .28), S.hand('R', (1, 0, 0)), S.hand('R', (0, 1, 0)), S.Sc))


SWORD = Gear(SWORD_BONES, sword_gear, lambda: [p for p in laxman_parts() if p.name == 'sword'], draw_sword,
             lambda K: dict(bones=['sword'], note='the sword in the right hand, placed as Laxman\'s'))
