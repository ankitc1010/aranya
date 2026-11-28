"""Jatayu (chars.jatayu): the body is an SDF figure, the wings, tail, ruff and back are feather meshes the film builds for each pose.

Body bones read the film's solve(): the neck curve NK[6] (five swing bones), the head frame Bh, the legs LG (thigh, shank, tarsus and
four toes of three joints each, all swing bones).  The body itself is rigid; heave lifts the whole figure on its model matrix.

The feathers are triangle meshes whose topology does not change with the pose (jatayu.feathers lays each out as n feathers of nl by nv
vertices), so the film's own vertices say where every kept vertex is at every frame.  Each wing rides a chain of station bones read
off its first covert row (one bone per few feathers along the arm and hand: the feathers of every row at a station share the film's
direction there) and two bones per fourth primary (root and tip, for the primaries' bend); the tail fan rides six of its own feathers;
the ruff rides the neck, the back the body.  Weights are fitted to the film's vertices at the clips' frames.

The film draws a lost wing as a stub with another topology (wing_geo(stub=True)).  Both are kept: the full left wing and the stub each
have their own bones, and the one the pose does not draw has every bone scaled to zero at the shoulder."""
import math
import numpy as np
from film import Face
from chars import jatayu as JT
from cast import Motion, smooth01
from creatures import Bone, Capture, Grid, feather_grid, keep, nz

ROWS = ('prim', 'sec', 'cov0', 'cov1', 'cov2', 'cov3', 'cov4', 'und0', 'und1', 'und2', 'und3')
STUB = ('cov0', 'cov1', 'cov2', 'und0')
BODY_MESHES = ('ruff', 'back', 'tail', 'tcov')
SH = np.array(JT.SH)                                   # the left shoulder, where a hidden wing folds away to nothing


def rows_kept(nl):
    """how many of a feather's nl rows the game keeps: four for the long, bending primaries, two for the shortest coverts"""
    return 4 if nl >= 10 else 3 if nl >= 5 else 2


def capture(pose, face=None):
    """the film's Jatayu in three draws (body and tail, left wing, right wing), so each mesh is one wing's and can be named"""
    cap = Capture(); face = face or Face(frown=.3)
    JT.draw(cap, pose, face=face, parts=('body', 'tail')); n0 = len(cap.meshes)
    for m, nm in zip(cap.meshes, BODY_MESHES): m['name'] = nm
    for sd, part, stub in (('L', 'wingL', pose.lost > 0), ('R', 'wingR', pose.lost < 0)):
        JT.draw(cap, pose, face=face, parts=(part,)); new = cap.meshes[n0:]; n0 = len(cap.meshes)
        for m, nm in zip(new, (STUB if stub else ROWS) + ('tube',)): m['name'] = '%s%s.%s' % (sd, 'stub' if stub else '', nm)
    return cap


BIND = JT.GLIDE.set(legs=(.5, .5), claw=(.6, .6))      # glide, legs half down and talons open, so no toe touches another


def bind_capture():
    """the bind: the glide with both wings whole, and the left stub taken from the same pose with that wing lost"""
    cap = capture(BIND); cap.meshes += [m for m in capture(BIND.set(lost=1)).meshes if m['name'].startswith('Lstub.')]; return cap


def body(U, G): return np.eye(3), np.zeros(3)


ALL_COLS = ('prim', 'sec')                              # the long feathers keep the curl across the vane, which shows when they are seen edge on


def feather_rows(grid):
    """reduced vertex ids of a feather layer: (feather, kept row, first or last kept column) -> id"""
    nr, nc = len(grid.keep_rows), len(grid.keep_cols)
    return lambda f, r, c: (f * nr + r) * nc + (nc - 1 if c else 0)


def feather_bone(name, parent, layer, ix, f, r0, r1, hide):
    """a bone on feather f of a layer, from its kept row r0 (origin, and the side direction) toward row r1"""
    return Bone(name, parent, 'mesh', mesh=(layer, (ix(f, r0, 0), ix(f, r0, 1)), (ix(f, r1, 0), ix(f, r1, 1)), (ix(f, r0, 0),), (ix(f, r0, 1),)), hide=hide)


STATIONS = (0, 4, 8, 12, 16, 21, 24, 27, 30)           # covert-row feathers (of 31) the wing's station bones sit on
PRIMS = (0, 3, 6, 9)
TAILS = (0, 2, 5, 6, 9, 11)


def bones():
    B = [Bone('root', '', 'root', role='root'), Bone('body', 'root', 'fn', fn=body, role='hips')]
    parent = 'body'
    for i in range(5):
        B.append(Bone('neck_%d' % (i + 1), parent, 'swing', ('NK', i), ('NK', i + 1), own=(('NK', i),), role='neck' if i == 0 else '')); parent = 'neck_%d' % (i + 1)
    B.append(Bone('head', parent, 'frame', ('NK', 5), frame='Bh', own=(('NK', 5), ('HD', None), ('F', 'Bh')), role='head'))
    for k, sd in enumerate('LR'):
        b = 20 * k
        B += [Bone('thigh_' + sd, 'body', 'swing', ('LG', b), ('LG', b + 1), own=(('LG', b),), role='thigh_' + sd),
              Bone('shank_' + sd, 'thigh_' + sd, 'swing', ('LG', b + 1), ('LG', b + 2), own=(('LG', b + 1),), role='shin_' + sd),
              Bone('tarsus_' + sd, 'shank_' + sd, 'swing', ('LG', b + 2), ('LG', b + 3), own=(('LG', b + 2), ('LG', b + 3)), role='foot_' + sd)]
        for t in range(4):
            q = b + 4 + 4 * t; parent = 'tarsus_' + sd
            for j in range(3):
                own = (('LG', q + j),) + ((('LG', q + 3),) if j == 2 else ())
                B.append(Bone('toe%d_%d_%s' % (t + 1, j + 1, sd), parent, 'swing', ('LG', q + j), ('LG', q + j + 1), own=own)); parent = 'toe%d_%d_%s' % (t + 1, j + 1, sd)
    # the feather meshes' bones come after every SDF bone
    cov = feather_rows(Grid(31, 6, 4, keep(6, rows_kept(6)), (0, 3))); prim = feather_rows(Grid(10, 12, 4, keep(12, rows_kept(12)), (0, 1, 2, 3)))
    # every mesh bone hangs from the body: a hidden wing scales its bones to nothing, and a bone under a hidden parent could not be posed
    for sd, sg in (('L', 1), ('R', -1)):
        hide = tuple(SH * [sg, 1, 1])
        B += [feather_bone('wing%d_%s' % (j, sd), 'body', sd + '.cov0', cov, f, 0, 2, hide) for j, f in enumerate(STATIONS)]
        for f in PRIMS:
            B += [feather_bone('prim%d_%s' % (f, sd), 'body', sd + '.prim', prim, f, 0, 1, hide), feather_bone('prim%d_tip_%s' % (f, sd), 'body', sd + '.prim', prim, f, 2, 3, hide)]
    stub = feather_rows(Grid(7, 6, 4, keep(6, rows_kept(6)), (0, 3)))
    B += [feather_bone('stub%d_L' % j, 'body', 'Lstub.cov0', stub, f, 0, 2, tuple(SH)) for j, f in enumerate((0, 3, 6))]
    tail = feather_rows(Grid(12, 8, 4, keep(8, rows_kept(8)), (0, 3)))
    B += [feather_bone('tail%d' % j, 'body', 'tail', tail, f, 0, 2, None) for j, f in enumerate(TAILS)]
    return B


def layer(name, m):
    side, row = name.split('.') if '.' in name else ('', name)
    names = [b.name for b in bones()]
    if row == 'tube':
        k, c = int(round(len(m['uv']) / (14 if side in 'LR' else 12))), 14 if side in 'LR' else 12
        grid = Grid(1, k, c, keep(k, min(k, 14)), tuple(range(0, c - 1, 2)) + (c - 1,))
    else: grid = feather_grid(m, rows_kept, side in ('L', 'R') and row in ALL_COLS)
    if side in ('L', 'R'): cand = [n for n in names if (n.startswith('wing') or n.startswith('prim')) and n.endswith('_' + side)]
    elif side == 'Lstub': cand = [n for n in names if n.startswith('stub')]
    elif row in ('tail', 'tcov'): cand = ['body'] + [n for n in names if n.startswith('tail')]
    elif row == 'ruff': cand = ['body', 'neck_1', 'neck_2']
    else: cand = ['body']
    return dict(grid=grid, cand=cand, ink=.8 if row == 'tube' else 0.)


# ------------------------------------------------------------------ clips
GLIDE_T, FLAP_T = 4., .5


def glide_loop(u):
    """glide(t) over 4 s, made a loop by mixing in glide(t - 4) as the clip runs, so its end is its start"""
    t = u * GLIDE_T; return JT.glide(t).mix(JT.glide(t - GLIDE_T), u)


def motions():
    return [
        Motion('glide', glide_loop, GLIDE_T, loop=True, note="jatayu.glide(t), its restless hand and head, over 4 s; a loop by mixing glide(t) toward glide(t - 4) along the clip"),
        Motion('flap', JT.flap, FLAP_T, loop=True, note="jatayu.flap(ph), one stroke a cycle, at about shots/c6.py's rate (.94 strokes in 11 frames at 24 fps)"),
        Motion('dive', lambda t: JT.dive(smooth01(t)), .5, note='jatayu.dive(t): the glide closing into the stoop, eased over .5 s'),
        Motion('brake', lambda t: JT.brake(smooth01(t)), .25, note="jatayu.brake(t): from the stoop, wings thrown forward and talons out, eased over .25 s (shots/c6.py opens it in 5 frames)"),
        Motion('strike', JT.strike, .6, note="jatayu.strike(t): brake, talons close (.35), the wings beat down and forward (.6), recover to the glide (1), over .6 s (shots/c6.py strikes in 12 frames)"),
        Motion('wing_lost', lambda u: JT.wing_lost(u * 2 * math.pi / 9, 1), 2 * math.pi / 9, loop=True, note='jatayu.wing_lost(t, side 1): falling, the left wing gone, the right beating at 9 rad/s; one beat'),
        Motion('lying', lambda u: JT.lying(u * 2 * math.pi / 1.6, lost=1), 2 * math.pi / 1.6, loop=True, note='jatayu.lying(t, lost 1), the archive\'s lying: one breath (1.6 rad/s)'),
    ]


EXPRESSIONS = dict(neutral=Face(frown=.3), blink=Face(frown=.3, lid=0.), fierce=Face(frown=.8, spark=.8), pained=Face(frown=.2, sad=.5), weary=Face(frown=.1, sad=.4, lid=.55))
CLIP_FACE = dict(dive='fierce', brake='fierce', strike='fierce', wing_lost='pained', lying='weary')


EC = np.array([.80, .22, .62])
_d = nz(np.array([.86, .04, .50])); _ex = nz(np.array([-.50, .0, .86])); _ey = nz(np.cross(_d, _ex)); _ey *= np.sign(_ey[1])


def eye_uv(U, V):
    """jatayu.glsl surf: the eye decal's texture coordinate, the same for both eyes; glTF v runs down"""
    h = (V - U['HD']) @ np.asarray(U['Bh']).T; q = np.c_[np.abs(h[:, 0]), h[:, 1:]] - EC; e = np.stack([q @ _ex, q @ _ey], 1) / .46
    s = e / 1.5 * .5 + .5; return np.stack([s[:, 0], 1 - s[:, 1]], 1)
