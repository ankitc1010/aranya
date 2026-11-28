"""The golden deer of Maricha (chars.deer): its rig, its clips and its burn.

The film solves a QPose into joints J[40] and the pelvis, chest and head frames Bp Bc Bh; the ears turn by two scalars and the jaw by
one.  Bones, as skeleton.Rig does for a human:
  pelvis, chest, head  the film's own frames, at J0, J1 and the neck's top J4;
  spine                halfway (slerp) between pelvis and chest, where the trunk's capsule bends;
  neck, tail, legs     swing bones along the film's joints: two neck segments, two tail segments, four segments a leg
                       (shoulder or hip, elbow or stifle, carpus or hock, fetlock, hoof);
  ears                 rigid leaves in head space, turned about their pivot by the film's three ear angles of `ear`.
The film's Stage.fig sets jaw from the face's mouth, so the poses' jaw never reaches the figure; there is no jaw bone.

burn eats the gold away where the film's noise threshold falls under the burn level.  The threshold is read off the film's own
shader at every vertex (the burning edge's colour gives it exactly) and rides in COLOR_0.b; the runtime does the rest of the film's
burn with a uniform."""
import math
import numpy as np
from film import Face, Probe
from chars import deer as DR
from skeleton import slerp, nz
from cast import Motion, smooth01
from creatures import Bone, Capture
import anim as AN

TAU = 2 * math.pi
HK = 1.16                                    # deer.glsl: the head is drawn 1.16 times its modelled size
LEGS = DR.LEGS
NAMES = dict(fl=('humerus', 'radius', 'cannon', 'pastern'), fr=('humerus', 'radius', 'cannon', 'pastern'),
             hl=('femur', 'tibia', 'cannon', 'pastern'), hr=('femur', 'tibia', 'cannon', 'pastern'))
FOOT = {leg.upper(): 'pastern_' + leg.upper() for leg in LEGS}


def capture(pose, face=None, burn=0.):
    cap = Capture(); DR.draw(cap, pose, face=face or Face(), burn=burn); return cap


def spine(U, G):
    Rp, Rc = np.asarray(U['Bp']).T, np.asarray(U['Bc']).T; return slerp(Rp, Rc, .5), (U['J'][0] + U['J'][1]) / 2


PIV = np.array([.46, .36, -.22])             # deer.glsl headD: the ear's pivot in head space (its left; mirrored)


def _r2(a, i, j):
    """GLSL rot(a) (mat2(c,-s,s,c)) acting on the (i, j) pair of a vector"""
    M = np.eye(3); c, s = math.cos(a), math.sin(a); M[i, i] = c; M[i, j] = s; M[j, i] = -s; M[j, j] = c; return M


def ear_turn(e):
    """deer.glsl headD: r.xz = rot(-.35 + .55e) r.xz, then r.xy = rot(-1.12 + .14e) r.xy, then r.yz = rot(-.30 + .22e) r.yz:
    the ear's own coordinates from head space about the pivot"""
    return _r2(-.30 + .22 * e, 1, 2) @ _r2(-1.12 + .14 * e, 0, 1) @ _r2(-.35 + .55 * e, 0, 2)


def ear(k):
    sg = 1 if k == 0 else -1; S = np.diag([sg, 1., 1.])

    def fn(U, G):
        Rh = np.asarray(U['Bh']).T; e = float(np.asarray(U['ear'])[k])
        return Rh @ S @ ear_turn(e).T @ S, np.asarray(U['J'][5], float) + HK * Rh @ (S @ PIV)   # S A^T S: the right ear's mirror made a rotation
    return fn


def bones():
    B = [Bone('root', '', 'root', role='root'),
         Bone('pelvis', 'root', 'frame', ('J', 0), frame='Bp', own=(('J', 0), ('F', 'Bp')), role='hips'),
         Bone('spine', 'pelvis', 'fn', fn=spine, role='spine'),
         Bone('chest', 'spine', 'frame', ('J', 1), frame='Bc', own=(('J', 1), ('J', 29), ('F', 'Bc')), role='chest'),
         Bone('neck_1', 'chest', 'swing', ('J', 2), ('J', 3), own=(('J', 2),), role='neck'),
         Bone('neck_2', 'neck_1', 'swing', ('J', 3), ('J', 4), own=(('J', 3),)),
         Bone('head', 'neck_2', 'frame', ('J', 4), frame='Bh', own=(('J', 4), ('J', 5), ('F', 'Bh')), role='head'),
         Bone('ear_L', 'head', 'fn', fn=ear(0), nudge=(('ear', 0),), role='ear_L'),
         Bone('ear_R', 'head', 'fn', fn=ear(1), nudge=(('ear', 1),), role='ear_R'),
         Bone('tail_1', 'pelvis', 'swing', ('J', 26), ('J', 27), own=(('J', 26),), role='tail'),
         Bone('tail_2', 'tail_1', 'swing', ('J', 27), ('J', 28), own=(('J', 27), ('J', 28)))]
    for k, leg in enumerate(LEGS):
        b = 6 + 5 * k; sd = leg.upper(); parent = 'chest' if leg[0] == 'f' else 'pelvis'
        for i, nm in enumerate(NAMES[leg]):
            own = (('J', b + i),) + ((('J', b + 4),) if i == 3 else ())
            B.append(Bone(nm + '_' + sd, parent, 'swing', ('J', b + i), ('J', b + i + 1), own=own, role=nm + '_' + sd)); parent = nm + '_' + sd
    return B


# ------------------------------------------------------------------ clips
def idle(t): return DR.STAND.mix(DR.ALERT, .5 + .5 * math.sin(TAU * t))
def graze(t): return DR.graze(.6 + .4 * math.sin(TAU * t))


WALK_T = 18 / 24 / (7.6 / DR.STEP_DIST)      # shots/c1.py walks the deer 7.6 units in 18 frames: 2.05 cycles of step() in .75 s
RUN_T, LEAP_T, STRUCK_T = 8 / 12, 10 / 12, 8 / 10     # the archive's DEER_ANIMS: run 8 drawings at 12 fps, leap 10 at 12, struck 8 at 10


def leap_at(t): return DR.leap(t).set(travel=0.)


def leap_speed(unit):
    """metres per second the leap travels by its t, from the film's travel track (the clip itself stays in place)"""
    return lambda t: (DR.leap(min(1., t + 1e-3)).travel - DR.leap(max(0., t - 1e-3)).travel) / ((min(1., t + 1e-3) - max(0., t - 1e-3)) * LEAP_T) * unit


def burn_of(t): return min(1., 1.3 * t)


def motions(unit):
    return [
        Motion('idle', idle, 4.0, loop=True, note="the archive's idle: STAND to ALERT and back by QPose.mix; its 4 drawings at 3 fps (1.33 s) slowed to 4 s"),
        Motion('alert', lambda t: DR.STAND.mix(DR.ALERT, smooth01(t)), .4, note='STAND to ALERT by QPose.mix (the archive held ALERT as one drawing)'),
        Motion('graze', graze, 4.0, loop=True, note="the archive's graze: graze(.6 + .4 sin), its 4 drawings at 3 fps slowed to 4 s"),
        Motion('walk', DR.step, WALK_T, loop=True, plant=True, note="deer.step, the four-beat walk, at shots/c1.py's rate (2.05 cycles in 18 frames at 24 fps); hooves planted"),
        Motion('run', DR.run, RUN_T, loop=True, plant=True, note="deer.run, the bounding gallop, at the archive's rate (8 drawings at 12 fps); hooves planted"),
        Motion('leap', leap_at, LEAP_T, plant=True, note="deer.leap at the archive's rate (10 drawings at 12 fps), kept in place: its 26 units of travel are in rootSpeedCurve; hooves planted against that travel"),
        Motion('struck', DR.struck, STRUCK_T, note="deer.struck at the archive's rate (8 drawings at 10 fps), burning as the archive burnt it: burn = min(1, 1.3 t)"),
        Motion('look_l', lambda t: DR.look(1, smooth01(t)), .6, note='deer.look(1): STAND to the head turned to the watcher on its left'),
        Motion('look_r', lambda t: DR.look(-1, smooth01(t)), .6, note='deer.look(-1): STAND to the head turned to the watcher on its right'),
    ]


EXPRESSIONS = dict(neutral=Face(), blink=Face(lid=0.), half=Face(lid=.45), wide=Face(lid=1.15, pupil=.8), glow=Face(glow=1.), look_fwd=Face(gx=1.), look_back=Face(gx=-1.))
CLIP_FACE = dict(struck='wide', leap='wide', alert='wide')


# ------------------------------------------------------------------ hooves planted
def plant(m, poses, Gs, rig, S, dt):
    """anim.plant for four hooves: each contact keeps the film's hoof angles, starts where the film puts the hoof, and moves the hoof
    target so the sole point touching the floor stays still while the ground runs back under it at the root speed (the film's own
    measured speed, or the leap's travel); the hoof's drift from the film path is eased away over the next swing, so a loop still loops"""
    loop = m.loop; n = len(poses) - 1 if loop else len(poses); out = list(poses)
    v = np.full(n, root_speed(Gs[:n], rig, S, dt)) if m.name != 'leap' else np.array([leap_speed(1.)(min(u, 1.)) for u in AN.frames(m)[1][:n]])
    nxt = (lambda i: (i + 1) % n) if loop else (lambda i: i + 1 if i + 1 < n else None)
    for leg in LEGS:
        sd = leg.upper(); f = rig.index[FOOT[sd]]; A = np.array([g[f][:3, 3] for g in Gs[:n]]); R = [g[f][:3, :3] for g in Gs[:n]]
        on = np.array([(sole(g, rig, S, sd)[:, 1].min() - S['floor']) < AN.CONTACT_Y for g in Gs[:n]])
        if (loop and on.all()) or not on.any(): continue
        corr = A.copy(); planted = np.zeros(n, bool)
        for a in [i for i in range(n) if on[i] and (not on[i - 1] if (loop or i) else True)]:
            i = a; planted[a] = True
            while (j := nxt(i)) is not None and on[j] and j != a:
                c = S[sd][np.argmin((S[sd] @ R[i].T)[:, 1])]
                q = corr[i] + R[i] @ c - [0, 0, v[i] * dt] - R[j] @ c; corr[j, [0, 2]] = q[[0, 2]]; planted[j] = True; i = j
        e = corr - A
        for b in [i for i in range(n) if planted[i] and nxt(i) is not None and not planted[nxt(i)]]:
            k = 1; run = []
            while (j := (b + k) % n if loop else (b + k if b + k < n else None)) is not None and not planted[j]: run.append(j); k += 1
            gap = len(run) + 1 if j is not None else None
            for kk, jj in enumerate(run, 1): corr[jj] = A[jj] + e[b] * ((1 - AN.smooth(kk / gap)) if gap else 1.)
        for i in range(n): out[i] = out[i].set(**{leg: tuple(np.asarray(getattr(out[i], leg), float) + (corr[i] - A[i]))})
    if loop: out[n] = out[0]
    return out


def sole(G, rig, S, sd):
    f = G[rig.index[FOOT[sd]]]; return S[sd] @ f[:3, :3].T + f[:3, 3]


def root_speed(Gs, rig, S, dt):
    vel = []
    for sd in FOOT:
        P = [sole(g, rig, S, sd) - [0, S['floor'], 0] for g in Gs]
        for i in range(len(P) - 1):
            t = (P[i][:, 1] < AN.PATCH) & (P[i + 1][:, 1] < AN.PATCH)
            if t.any(): vel.append((P[i + 1][t] - P[i][t]).mean(0)[2] / dt)
    return -float(np.median(vel)) if vel else 0.


def soles(rig, V, w):
    """each hoof's own vertices (weight on its pastern over half, the lowest third of them) in that bone's frame, and the floor"""
    out = {}
    for sd, bn in FOOT.items():
        f = rig.index[bn]; P = V[w[:, f] > .5]; P = P[P[:, 1] <= np.percentile(P[:, 1], 33)]; G = rig.G0[f]; out[sd] = (P - G[:3, 3]) @ G[:3, :3]
    out['floor'] = float(min((out[sd] @ rig.G0[rig.index[bn], :3, :3].T + rig.G0[rig.index[bn], :3, 3])[:, 1].min() for sd, bn in FOOT.items()))
    return out


# ------------------------------------------------------------------ the eye decal and the burn, per vertex
EC = np.array([.405, .07, .42])
_d = nz(np.array([.84, .14, .46])); _ex = nz(np.array([-.46, .02, .84])); _ey = nz(np.cross(_d, _ex)); _ey *= np.sign(_ey[1])


def eye_uv(U, V):
    """deer.glsl surf: the eye decal's texture coordinate, the same for both eyes (the right one mirrored); glTF v runs down, the film's up"""
    h = (V - U['J'][5]) @ np.asarray(U['Bh']).T / HK; q = np.c_[np.abs(h[:, 0]), h[:, 1:]] - EC; e = np.stack([q @ _ex, q @ _ey], 1) / .40
    s = e / 1.25 * .5 + .5; return np.stack([s[:, 0], 1 - s[:, 1]], 1)


EDGE = .035


def burn_threshold(probe, U, V, texs):
    """the film's burn threshold nz in 0..1 at each vertex, read from deer.glsl's own surf(): at burn b a point is gone where
    th - 1.03 b < 0 and glows where that is under .035, its base green then 1.5 - 1.22 e / .035 (e = th - 1.03 b).  Burn levels
    .03 apart put every point in the glowing band at least once.  th = .93 nz + .05 with no burn point."""
    th = np.full(len(V), np.nan); fb, _ = probe._target(2048, max(1, -(-len(V) // 2048)), 1)
    for b in np.arange(.002, 1.0, .03):
        fb.clear(0, 0, 0, -1.)
        o0, = probe._points(probe.p_surf, dict(U, burn=float(b)), V, texs, 1)
        e = (1.5 - o0[:, 1]) / 1.22 * EDGE; glow = (np.abs(o0[:, 3] - 4.) < .1) & (e >= -1e-4) & (e < EDGE + 1e-4)
        th = np.where(np.isnan(th) & glow, e + 1.03 * b, th)
    nzv = np.clip((th - .05) / .93, 0, 1); return np.nan_to_num(nzv, nan=1.), int(np.isnan(th).sum())
