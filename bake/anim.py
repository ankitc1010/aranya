"""Clips at 60 fps from the film's own poses, and what the runtime needs to plant feet: root speed, stride, foot contacts.

Every frame is the film's pose function at that instant, solved by the film's rig (lau.rig.solve), turned into bone transforms by
skeleton.Rig.globals.  Nothing is held on twos."""
import math
import numpy as np
from film import fig_uniforms
from skeleton import quat, rot_axis
from gltf import Clip

FPS = 60
CONTACT_Y = .06       # figure units above the sole's rest height that still counts as touching the ground (7 mm)


def frames(m):
    """sample times (seconds) and clip parameters t in 0..1; a loop ends on its first frame again so LINEAR playback wraps clean"""
    n = max(1, round(m.period * FPS)); ts = np.arange(n + 1) / FPS
    return ts, ts / (n / FPS)


def sample(m, fig, rig):
    """(times, U per frame, G (k, bones, 4, 4)) for a Motion"""
    ts, us = frames(m); Us, Gs = [], []
    for t, u in zip(ts, us):
        U = fig_uniforms(fig, m.at(u % 1. if m.loop else min(u, 1.)))
        G = rig.globals(U)
        yaw = m.turn + (m.yaw(min(u, 1.)) if m.yaw else 0.)
        if yaw:
            T = np.eye(4); T[:3, :3] = rot_axis([0, 1, 0], yaw); G[1:] = T @ G[1:]
            if m.yaw: R = np.eye(4); R[:3, :3] = rot_axis([0, 1, 0], m.yaw(min(u, 1.))); G[0] = R     # an authored turn rides on the root
        Us.append(U); Gs.append(G)
    return ts, Us, np.array(Gs)


def local(rig, G, k):
    """local (translation in metres, rotation quaternion) of each bone; G (bones, 4, 4) in figure units"""
    L = np.empty_like(G)
    for i, p in enumerate(rig.parent): L[i] = G[i] if p < 0 else np.linalg.inv(G[p]) @ G[i]
    return L[:, :3, 3] * k, np.array([quat(L[i, :3, :3]) for i in range(len(L))])


def clip(m, rig, G, ts, k, bind_t, tol=1e-4):
    T, Q = zip(*[local(rig, g, k) for g in G]); T = np.array(T); Q = np.array(Q)
    trans = {b: T[:, b] for b in range(len(rig.bones)) if np.abs(T[:, b] - bind_t[b]).max() > tol}
    return Clip(m.name, ts, Q, trans)


def feet(Us, G):
    """per frame, per foot: the lowest of heel and toe (figure units) and that point's position, turned as the clip turns the body"""
    out = []
    for heel_i, toe_i in ((18, 13), (19, 17)):
        T = G[:, 1] @ np.linalg.inv(np.array([fig_hips(U) for U in Us]))           # the clip's turn of the whole body, per frame
        heel = np.einsum('kij,kj->ki', T, np.array([np.append(U['J'][heel_i], 1) for U in Us]))[:, :3]
        toe = np.einsum('kij,kj->ki', T, np.array([np.append(U['J'][toe_i], 1) for U in Us]))[:, :3]
        low = np.minimum(heel[:, 1], toe[:, 1]); ball = np.where((heel[:, 1] < toe[:, 1])[:, None], heel, toe)
        out.append((low, ball))
    return out


def fig_hips(U):
    M = np.eye(4); M[:3, :3] = np.asarray(U['Bp']).T; M[:3, 3] = U['J'][0]; return M


def contacts(m, Us, G, ts, k):
    """contact intervals per foot (seconds), the root speed that keeps a planted foot still (m/s), the stride per cycle (m), and the
    largest slide of a planted foot left after moving at that speed (cm)"""
    F = feet(Us, G); rest = min(low.min() for low, _ in F); res = dict(feet={})
    v_all = []
    for s, (low, ball) in zip('LR', F):
        on = low - rest < CONTACT_Y; iv = []; k0 = None
        for i, c in enumerate(on):
            if c and k0 is None: k0 = i
            if (not c or i == len(on) - 1) and k0 is not None: iv.append((k0, i if c else i - 1)); k0 = None
        res['feet'][s] = dict(intervals=[[round(float(ts[a]), 4), round(float(ts[b]), 4)] for a, b in iv], frames=iv)
        for a, b in iv:
            if b > a: v_all.append((ball[b, 2] - ball[a, 2]) / (ts[b] - ts[a]))
    speed = -float(np.median(v_all)) * k if v_all else 0.
    slide = 0.
    for s, (low, ball) in zip('LR', F):
        for a, b in res['feet'][s]['frames']:
            if b <= a: continue
            p = ball[a:b + 1, [0, 2]] * k + np.outer(ts[a:b + 1] - ts[a], [0, speed])
            slide = max(slide, float(np.linalg.norm(p - p[0], axis=1).max()) * 100)
    res.update(rootSpeed=round(speed, 4), stride=round(speed * m.period, 4) if m.loop else None, maxPlantedSlideCm=round(slide, 2))
    for s in 'LR': res['feet'][s].pop('frames')
    return res
