"""The film's Pose and SOMA's pose, each into the other.

The film's rig is the target.  A SOMA frame becomes a film Pose (pelvis place and turn, chest and head turns, wrist and ankle
targets with their elbow and knee poles, foot yaw and pitch, hand directions), and lau.rig.solve then builds the body from the
film's own limb lengths, hip width and IK.  So every retargeted frame has the film's proportions by construction.  The other way,
a film Pose becomes SOMA rotations so the film's own poses can be MotionBricks' context and targets.

Both skeletons share axes: y up, +z forward, +x the body's left.  The film counts in figure units (K metres each), SOMA in metres.
Lengths map through the leg: a SOMA position is scaled by the ratio of the two legs about the ankle's standing height, so a stride,
a crouch and a jump keep their proportion to the body that makes them."""
import math
import numpy as np
from lau.rig import solve, DIM, BUILD, Pose, eul
import mb

K = 1.75 / 15.5                         # metres per figure unit (bake/anim.py)
R_ = mb.REST; IX = mb.IX


def nz(v):
    v = np.asarray(v, float); n = np.linalg.norm(v); return v / n if n > 1e-9 else v


def slerp(A, B, t): return A @ mb.frac(A.T @ B, t)


def ry(deg): return mb.ry(math.radians(deg))


SOMA_LEG = np.linalg.norm(R_[IX['LeftShin']] - R_[IX['LeftLeg']]) + np.linalg.norm(R_[IX['LeftFoot']] - R_[IX['LeftShin']])
SOMA_ARM = np.linalg.norm(R_[IX['LeftForeArm']] - R_[IX['LeftArm']]) + np.linalg.norm(R_[IX['LeftHand']] - R_[IX['LeftForeArm']])
SOMA_HIPMID = (R_[IX['LeftLeg']] + R_[IX['RightLeg']]) / 2 - R_[IX['Hips']]
SOMA_ANKLE_Y = .071                      # SOMA's ankle (LeftFoot) above the ground when the model stands it on its soles
FILM_ANKLE_Y = .75                       # Pose.lf's standing height, figure units
SOMA_TOE = nz(R_[IX['LeftToeBase']] - R_[IX['LeftFoot']])
FILM_TOE = nz([0, -.52, 1.42])           # lau.rig.solve: toe - ankle = Rf (0, -.52, 1.42) * foot
SIDES = dict(L=(1, 'Left'), R=(-1, 'Right'))


class Body:
    """one figure's measurements: the film dims and build of the character, and the scale between it and SOMA"""

    def __init__(self, dim=None, build=None):
        self.D = {**DIM, **(dim or {})}; self.build = {**BUILD, **(build or {})}
        self.leg = (self.D['th'] + self.D['sh']) * K / SOMA_LEG              # metres of film leg per metre of SOMA leg
        self.arm = (self.D['up'] + self.D['fore']) * K / SOMA_ARM

    def to_fig(self, p):
        """a SOMA position (metres, root frame) in figure units"""
        p = np.asarray(p, float); return np.array([p[0] * self.leg, (p[1] - SOMA_ANKLE_Y) * self.leg + FILM_ANKLE_Y * K, p[2] * self.leg]) / K

    def to_soma(self, q):
        q = np.asarray(q, float) * K; return np.array([q[0] / self.leg, (q[1] - FILM_ANKLE_Y * K) / self.leg + SOMA_ANKLE_Y, q[2] / self.leg])

    def solve(self, pose): return solve(pose, self.D, self.build)


def euler(R):
    """(yaw, pitch, roll) degrees with R = eul(yaw, pitch, roll) = Ry(yaw) Rx(pitch) Rz(-roll)"""
    z = R[:, 2]; pitch = math.degrees(math.asin(max(-1., min(1., -z[1])))); yaw = math.degrees(math.atan2(z[0], z[2]))
    M = eul(0, pitch, 0).T @ eul(yaw, 0, 0).T @ R; roll = math.degrees(math.atan2(M[0, 1], M[0, 0]))
    return (yaw, pitch, roll)


def frame(a, b):
    a = nz(a); b = nz(b - a * (a @ b)); return np.stack([a, b, np.cross(a, b)], 1)


# rest frames of SOMA's limbs in its T pose: (bone axis, bend normal).  An elbow folds the forearm forward, a knee folds the shin back.
def _bone(a, b): return R_[IX[b]] - R_[IX[a]]


REST_FRAME = {}
for _s, _n in (('Left', [0, -1, 0]), ('Right', [0, 1, 0])):
    REST_FRAME[_s + 'Arm'] = frame(_bone(_s + 'Arm', _s + 'ForeArm'), _n); REST_FRAME[_s + 'ForeArm'] = frame(_bone(_s + 'ForeArm', _s + 'Hand'), _n)
    REST_FRAME[_s + 'Leg'] = frame(_bone(_s + 'Leg', _s + 'Shin'), [1, 0, 0]); REST_FRAME[_s + 'Shin'] = frame(_bone(_s + 'Shin', _s + 'Foot'), [1, 0, 0])
    REST_FRAME[_s + 'Foot'] = frame(SOMA_TOE, [1, 0, 0])


def bend(u, f, pole):
    """the hinge's normal: across the limb's two segments, or from the pole when the limb is almost straight"""
    n = np.cross(u, f)
    if np.linalg.norm(n) < .05 * np.linalg.norm(u) * np.linalg.norm(f):
        p = np.asarray(pole, float); p = p - nz(u) * (p @ nz(u)); n = np.cross(p, u) if np.linalg.norm(p) > 1e-6 else np.cross([0, 0, 1], u)
    return nz(n)


def soma_of(body, pose, root=(0., 0., 0.)):
    """film Pose -> mb.Pose (SOMA rotations from its T pose and the hips in metres).  root: (x, z, heading degrees) of the figure's
    origin in SOMA's world, heading 0 facing +z"""
    U = body.solve(pose); J = U['J']; pr, cr, hr = np.asarray(U['Bp']).T, np.asarray(U['Bc']).T, np.asarray(U['Bh']).T
    D = np.tile(np.eye(3), (30, 1, 1))
    D[IX['Hips']] = pr; D[IX['Spine1']] = slerp(pr, cr, 1 / 3); D[IX['Spine2']] = slerp(pr, cr, 2 / 3); D[IX['Chest']] = cr
    D[IX['Neck1']] = slerp(cr, hr, 1 / 3); D[IX['Neck2']] = slerp(cr, hr, 2 / 3)
    for n in ('Head', 'Jaw', 'LeftEye', 'RightEye'): D[IX[n]] = hr
    for s, (sg, nm) in SIDES.items():
        o = 3 * (s == 'R'); sh, el, wr = J[4 + o], J[5 + o], J[6 + o]; pole = pose.lel if s == 'L' else pose.rel
        b = bend(el - sh, wr - el, pole); Fr = REST_FRAME[nm + 'Arm']
        D[IX[nm + 'Shoulder']] = cr
        D[IX[nm + 'Arm']] = frame(el - sh, b) @ Fr.T
        D[IX[nm + 'ForeArm']] = frame(wr - el, b) @ REST_FRAME[nm + 'ForeArm'].T
        M = np.asarray(U['B' + s]); x, y, z = M[0], M[1], M[2]                # film hand axes: thumb side, fingers, palm normal
        H = np.stack([y, -z, x], 1) if s == 'L' else np.stack([-y, -z, x], 1)
        for k in ('Hand', 'HandThumbEnd', 'HandMiddleEnd'): D[IX[nm + k]] = H
        g = 4 * (s == 'R'); hp, kn, an = J[10 + g], J[11 + g], J[12 + g]; kp = pr @ np.asarray(pose.lkn if s == 'L' else pose.rkn, float)
        b = bend(kn - hp, an - kn, kp)
        D[IX[nm + 'Leg']] = frame(kn - hp, b) @ REST_FRAME[nm + 'Leg'].T
        D[IX[nm + 'Shin']] = frame(an - kn, b) @ REST_FRAME[nm + 'Shin'].T
        fy, fp = pose.lft if s == 'L' else pose.rft; Rf = eul(fy, 0, 0) @ eul(0, fp, 0)
        F = frame(Rf @ FILM_TOE, Rf @ [1., 0, 0]) @ REST_FRAME[nm + 'Foot'].T
        D[IX[nm + 'Foot']] = F; D[IX[nm + 'ToeBase']] = F
    mid = (J[10] + J[14]) / 2; hips = body.to_soma(mid) - pr @ SOMA_HIPMID
    T = ry(root[2]); D = T @ D; hips = T @ hips + [root[0], 0, root[1]]
    return mb.Pose(D, hips)


def film_of(body, P, D, root=(0., 0., 0.), hands=('grip', 'relax'), shrug=(0., 0.)):
    """one SOMA frame (positions P (30, 3) and rotations D (30, 3, 3), world metres) -> film Pose in the figure frame at root
    (x, z, heading degrees).  hands: the film hand shapes, left and right"""
    T = ry(-root[2]); P = (np.asarray(P) - [root[0], 0, root[1]]) @ T.T; D = T @ D
    pr = D[IX['Hips']]; cr = D[IX['Chest']]; hr = D[IX['Head']]
    mid = body.to_fig((P[IX['LeftLeg']] + P[IX['RightLeg']]) / 2); pel = mid - pr @ [0, body.D['hipy'], 0]
    pelr = euler(pr); cher = euler(pr.T @ cr); hedr = euler(cr.T @ hr)
    base = Pose(pel=tuple(pel), pelr=pelr, cher=cher, hedr=hedr, shrug=shrug); U = body.solve(base); J = U['J']
    k = dict(pel=tuple(pel), pelr=pelr, cher=cher, hedr=hedr, shrug=shrug, lhand=hands[0], rhand=hands[1])
    for s, (sg, nm) in SIDES.items():
        o = 3 * (s == 'R'); l = s.lower()
        a, e, w = P[IX[nm + 'Arm']], P[IX[nm + 'ForeArm']], P[IX[nm + 'Hand']]
        tgt = J[4 + o] + (w - a) * body.arm / K
        d = nz(w - a); pole = (e - a) - d * ((e - a) @ d)
        H = D[IX[nm + 'Hand']]; fing = H @ ([1., 0, 0] if s == 'L' else [-1., 0, 0]); palm = H @ [0, -1., 0]
        k.update({l + 'h': tuple(tgt), l + 'el': tuple(nz(pole)), l + 'fing': tuple(fing), l + 'palm': tuple(palm)})
        hp, kn, an = P[IX[nm + 'Leg']], P[IX[nm + 'Shin']], P[IX[nm + 'Foot']]
        d = nz(an - hp); pole = (kn - hp) - d * ((kn - hp) @ d)
        lat = D[IX[nm + 'Foot']] @ [1., 0, 0]; fy = math.degrees(math.atan2(-lat[2], lat[0]))    # yaw from the foot's own axis, so a foot on its toes keeps it
        v = ry(-fy) @ D[IX[nm + 'Foot']] @ SOMA_TOE; fp = math.degrees(math.atan2(-v[1], v[2]) - math.atan2(-FILM_TOE[1], FILM_TOE[2]))
        f = J[10 + 4 * (s == 'R')] + (body.to_fig(an) - body.to_fig(hp))          # the ankle from the film's own hip: its pelvis is narrower than SOMA's
        k.update({l + 'f': tuple(f), l + 'kn': tuple(pr.T @ nz(pole)), l + 'ft': (fy, fp)})
    return Pose(**k)


def turned(p, R, pivot):
    """the same body turned rigidly by R (figure frame) about pivot (figure units): what a tumble or a roll does to a held pose"""
    T = lambda x: tuple(pivot + R @ (np.asarray(x, float) - pivot)); D = lambda v: None if v is None else tuple(R @ np.asarray(v, float))
    k = dict(pel=T(p.pel), pelr=euler(R @ eul(*p.pelr)), lel=D(p.lel), rel=D(p.rel), lfing=D(p.lfing), rfing=D(p.rfing), lpalm=D(p.lpalm), rpalm=D(p.rpalm))
    for s in 'lr':
        if getattr(p, s + 'h') is not None: k[s + 'h'] = T(getattr(p, s + 'h'))
        k[s + 'f'] = T(getattr(p, s + 'f')); fy, fp = getattr(p, s + 'ft'); F = R @ eul(fy, 0, 0) @ eul(0, fp, 0)
        lat = F @ [1., 0, 0]; y = math.degrees(math.atan2(-lat[2], lat[0])); v = eul(-y, 0, 0) @ F @ [0, 0, 1.]
        k[s + 'ft'] = (y, math.degrees(math.atan2(-v[1], v[2])))
    return p.set(**k)
