"""The game skeleton of a film human, and the map from the film rig's solved uniforms to bone transforms.

lau.rig.solve(pose) gives joint positions J[20], the frames of pelvis, chest, head and both hands (Bp Bc Bh BL BR, figure -> local),
and the finger joints HF[40].  Each bone takes its transform from those numbers:
  frame  the film's own frame for that body part (pelvis, chest, head, hands, feet), so the parts the SDF builds in those frames ride
         on them exactly;
  swing  a limb or finger segment: the smallest rotation that takes the bone's bind direction (seen from its parent) to its direction
         now, so neighbouring bones never twist against each other and skin blends between them stay clean;
  half   halfway (slerp) between two film frames: the spine between pelvis and chest, the neck between chest and head.
Positions are always the film's own joints, so a pose rebuilt from bones puts every joint where the film puts it."""
import math
from dataclasses import dataclass
import numpy as np
from lau.rig import DIM

Y = np.array([0., 1, 0])
FLIP_X = np.diag([-1., 1, 1])          # the film's left hand frame is mirrored (x = -(y cross z)); the bone frame flips it back


def nz(v):
    n = np.linalg.norm(v); return v / n if n > 1e-12 else v


def rot_axis(a, deg):
    a = nz(np.asarray(a, float)); t = math.radians(deg); K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + math.sin(t) * K + (1 - math.cos(t)) * K @ K


def swing(a, b):
    """smallest rotation taking unit a to unit b"""
    a, b = nz(a), nz(b); v = np.cross(a, b); c = float(a @ b)
    if c < -.999999:
        p = nz(np.cross(a, [1, 0, 0] if abs(a[0]) < .9 else [0, 1, 0])); return rot_axis(p, 180)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K / (1 + c)


def quat(R):
    """rotation matrix -> quaternion (x, y, z, w)"""
    m = R; t = m[0, 0] + m[1, 1] + m[2, 2]
    if t > 0: s = math.sqrt(t + 1) * 2; q = [(m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s, .25 * s]
    elif m[0, 0] > m[1, 1] and m[0, 0] > m[2, 2]: s = math.sqrt(1 + m[0, 0] - m[1, 1] - m[2, 2]) * 2; q = [.25 * s, (m[0, 1] + m[1, 0]) / s, (m[0, 2] + m[2, 0]) / s, (m[2, 1] - m[1, 2]) / s]
    elif m[1, 1] > m[2, 2]: s = math.sqrt(1 + m[1, 1] - m[0, 0] - m[2, 2]) * 2; q = [(m[0, 1] + m[1, 0]) / s, .25 * s, (m[1, 2] + m[2, 1]) / s, (m[0, 2] - m[2, 0]) / s]
    else: s = math.sqrt(1 + m[2, 2] - m[0, 0] - m[1, 1]) * 2; q = [(m[0, 2] + m[2, 0]) / s, (m[1, 2] + m[2, 1]) / s, .25 * s, (m[1, 0] - m[0, 1]) / s]
    q = np.array(q); return q / np.linalg.norm(q)


def mat(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def slerp(A, B, t):
    a, b = quat(A), quat(B)
    if a @ b < 0: b = -b
    d = min(1., float(a @ b)); th = math.acos(d)
    if th < 1e-6: return A.copy()
    q = (math.sin((1 - t) * th) * a + math.sin(t * th) * b) / math.sin(th); return mat(q)


def foot_frame(an, toe, heel, s):
    """the film's foot rotation Rf from ankle, toe and heel: toe - an = Rf (0, -.52s, 1.42s), heel - an = Rf (0, -.50s, -.34s)"""
    A = np.array([[0, -.52 * s, 1.42 * s], [0, -.50 * s, -.34 * s]]); B = np.array([toe - an, heel - an])
    H = A.T @ B; U_, _, Vt = np.linalg.svd(H); D = np.diag([1, 1, np.sign(np.linalg.det(Vt.T @ U_.T))])
    return Vt.T @ D @ U_.T


@dataclass(frozen=True)
class Bone:
    name: str
    parent: str        # '' for the root
    rule: str          # root | frame | swing | half | spine | chest
    origin: object     # ('J', i) | ('HF', i) | None (computed by the rule)
    aim: object = None # swing: the point the bone points at
    own: tuple = ()    # uniform entries that move rigidly with this bone: ('J', i) ('HF', i) ('F', 'Bc')
    role: str = ''     # what the runtime looks the bone up by


def human_bones():
    B = [Bone('root', '', 'root', None, role='root'),
         Bone('hips', 'root', 'frame', ('J', 0), own=(('J', 0), ('F', 'Bp')), role='hips'),
         Bone('spine', 'hips', 'spine', None, role='spine'),
         Bone('chest', 'spine', 'chest', None, own=(('J', 1), ('F', 'Bc')), role='chest'),
         Bone('neck', 'chest', 'half', ('J', 2), own=(('J', 2),), role='neck'),
         Bone('head', 'neck', 'frame', ('J', 3), own=(('J', 3), ('F', 'Bh')), role='head')]
    for k, s in enumerate('LR'):
        o = 3 * k; h = 20 * k; g = 4 * k
        B += [Bone('upperarm_' + s, 'chest', 'swing', ('J', 4 + o), ('J', 5 + o), (('J', 4 + o),), role='upperarm_' + s),
              Bone('forearm_' + s, 'upperarm_' + s, 'swing', ('J', 5 + o), ('J', 6 + o), (('J', 5 + o),), role='forearm_' + s),
              Bone('hand_' + s, 'forearm_' + s, 'frame', ('J', 6 + o), own=(('J', 6 + o), ('F', 'B' + s)), role='hand_' + s)]
        for f, fn in enumerate(('thumb', 'index', 'middle', 'ring', 'little')):
            for j in range(3):
                i = h + 4 * f + j; own = (('HF', i),) + ((('HF', i + 1),) if j == 2 else ())
                B.append(Bone('%s%d_%s' % (fn, j + 1, s), 'hand_' + s if j == 0 else '%s%d_%s' % (fn, j, s), 'swing', ('HF', i), ('HF', i + 1), own))
        B += [Bone('thigh_' + s, 'hips', 'swing', ('J', 10 + g), ('J', 11 + g), (('J', 10 + g),), role='thigh_' + s),
              Bone('shin_' + s, 'thigh_' + s, 'swing', ('J', 11 + g), ('J', 12 + g), (('J', 11 + g),), role='shin_' + s),
              Bone('foot_' + s, 'shin_' + s, 'frame', ('J', 12 + g), own=(('J', 12 + g), ('J', 13 + g), ('J', 18 + k)), role='foot_' + s)]
    return B


class Rig:
    """bones of a film human, bound in the pose whose solved uniforms are U0"""

    def __init__(self, U0, dim=None, bones=None, gear=None):
        """gear: (bones, fn(U, state) -> {bone: 4x4 figure-space transform}) for props carried on the skeleton (props.py)"""
        self.gear = gear[1] if gear else None
        self.D = {**DIM, **(dim or {})}; self.bones = (bones or human_bones()) + (gear[0] if gear else []); self.index = {b.name: i for i, b in enumerate(self.bones)}
        self.parent = np.array([self.index[b.parent] if b.parent else -1 for b in self.bones])
        self.children = [[j for j, p in enumerate(self.parent) if p == i] for i in range(len(self.bones))]
        self.G0 = None; self.G0 = self.globals(U0, dict(bind=True))

    def subtree(self, i):
        out = [i]
        for c in self.children[i]: out += self.subtree(c)
        return out

    def _pt(self, U, ref):
        k, i = ref; return np.asarray(U['J'][i] if k == 'J' else U['HF'][i][:3], float)

    def globals(self, U, state=None):
        """(n, 4, 4) bone -> figure transforms for one set of solved uniforms; state says what the gear is doing (props.py)"""
        n = len(self.bones); G = np.zeros((n, 4, 4)); G[:, 3, 3] = 1; C = self.D['chest']
        pr, cr, hr = np.asarray(U['Bp']).T, np.asarray(U['Bc']).T, np.asarray(U['Bh']).T
        for i, b in enumerate(self.bones):
            P = G[self.parent[i], :3, :3] if self.parent[i] >= 0 else np.eye(3)
            if b.rule == 'prop': continue
            if b.rule == 'root': R, o = np.eye(3), np.zeros(3)
            elif b.rule == 'spine': R, o = slerp(pr, cr, .5), self._pt(U, ('J', 0)) + pr @ Y * C * .42
            elif b.rule == 'chest':
                R = cr; o = self._pt(U, ('J', 0)) + pr @ Y * C * .42 + nz(pr @ Y + cr @ Y) * C * .20
            elif b.rule == 'half': R, o = slerp(cr, hr, .5), self._pt(U, b.origin)
            elif b.rule == 'frame':
                o = self._pt(U, b.origin)
                if b.name == 'hips': R = pr
                elif b.name == 'head': R = hr
                elif b.name.startswith('hand_'): R = np.asarray(U['B' + b.name[-1]]).T @ (FLIP_X if b.name.endswith('L') else np.eye(3))
                elif b.name.startswith('foot_'):
                    g = 4 * (b.name[-1] == 'R'); R = foot_frame(o, self._pt(U, ('J', 13 + g)), self._pt(U, ('J', 18 + g // 4)), self.D['foot'])
                else: raise ValueError(b.name)
            elif b.rule == 'swing':
                o = self._pt(U, b.origin); d = nz(self._pt(U, b.aim) - o)
                if self.G0 is None:                                       # binding: y along the bone, x as close to the parent's x as it can be
                    x = P[:, 0] - d * (P[:, 0] @ d)
                    if np.linalg.norm(x) < .3: x = P[:, 2] - d * (P[:, 2] @ d)
                    x = nz(x); R = np.stack([x, d, np.cross(x, d)], 1)
                else:
                    p0 = self.parent[i]; P0 = self.G0[p0, :3, :3]; B0 = self.G0[i, :3, :3]
                    e0 = P0.T @ B0[:, 1]; e = P.T @ d; R = P @ swing(e0, e) @ (P0.T @ B0)
            else: raise ValueError(b.rule)
            G[i, :3, :3] = R; G[i, :3, 3] = o
        if self.gear:
            for k, M in self.gear(U, state or {}).items(): G[self.index[k]] = M
        return G

    def perturb(self, U, i, R):
        """U with bone i's subtree turned rigidly by R about bone i's origin"""
        o = self.globals(U)[i, :3, 3]; U2 = dict(U); U2['J'] = np.array(U['J'], float).copy(); U2['HF'] = np.array(U['HF'], float).copy()
        for j in self.subtree(i):
            for k, e in self.bones[j].own:
                if k == 'J': U2['J'][e] = o + R @ (U2['J'][e] - o)
                elif k == 'HF': U2['HF'][e, :3] = o + R @ (U2['HF'][e, :3] - o)
                else: U2[e] = np.asarray(U[e]) @ R.T
        return U2
