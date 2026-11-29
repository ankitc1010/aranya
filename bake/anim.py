"""Clips at 60 fps from the film's own poses, and what the runtime needs to plant feet: root speed, stride, foot contacts.

Every frame is the film's pose function at that instant, solved by the film's rig (lau.rig.solve), turned into bone transforms by
skeleton.Rig.globals.  Nothing is held on twos."""
import math
import numpy as np
from film import fig_uniforms
from skeleton import quat, rot_axis
from gltf import Clip

FPS = 60
FILM_HEIGHT = 15.5    # film units an adult stands (ENGINE.md)
ADULT_M = 1.75        # metres the game gives that adult
K = ADULT_M / FILM_HEIGHT   # metres per film unit
CONTACT_Y = .08       # figure units above the floor that still count as touching the ground (9 mm)
PATCH = .04           # sole points this close to the floor (4.5 mm) are touching it
STILL = .25           # m/s: a touching foot slower than this over the ground is planted (src/sim/character.ts auditGait STILL)


def event_seconds(m, seconds):
    """a Motion's events (fractions of the clip, cast.Motion.events) in seconds, as the sidecar carries them; an event outside its
    clip stops the bake, because the runtime refuses the character (parseCharacter's unknownEvent)"""
    bad = {k: t for k, t in m.events.items() if not 0. <= t <= 1.}
    if bad: raise ValueError(f'{m.name}: events {bad} lie outside the clip (cast.Motion.events are fractions 0..1)')
    return {k: round(float(t) * seconds, 4) for k, t in m.events.items()}


def frames(m):
    """sample times (seconds) and clip parameters t in 0..1; a loop ends on its first frame again so LINEAR playback wraps clean"""
    n = max(1, round(m.period * FPS)); ts = np.arange(n + 1) / FPS
    return ts, ts / (n / FPS)


def soles(rig, V, w, U0):
    """each foot's own vertices (weight on the foot over half) in that foot bone's frame, and the floor: their lowest point in the bind"""
    out = {}
    for sd in 'LR':
        f = rig.index['foot_' + sd]; P = V[w[:, f] > .5]; G = rig.G0[f]
        out[sd] = (P - G[:3, 3]) @ G[:3, :3]
    out['floor'] = float(min((out[sd] @ rig.G0[rig.index['foot_' + sd], :3, :3].T + rig.G0[rig.index['foot_' + sd], :3, 3])[:, 1].min() for sd in 'LR'))
    return out


def sole(G, rig, S, sd):
    """one foot's sole points under bone transforms G (figure units)"""
    f = G[rig.index['foot_' + sd]]; return S[sd] @ f[:3, :3].T + f[:3, 3]


def grounded(pose, fig, rig, S):
    """the film's run and walk pitch a planted foot about the ankle, which sinks its toe into the ground: raise a sunk foot's ankle
    target until its sole touches the floor (the foot then rolls over its toe or heel as a planted foot does)"""
    U = fig_uniforms(fig, pose); G = rig.globals(U); lift = {}
    for sd in 'LR':
        y = sole(G, rig, S, sd)[:, 1].min()
        if y < S['floor']: lift[sd.lower() + 'f'] = tuple(np.asarray(getattr(pose, sd.lower() + 'f')) + [0, S['floor'] - y, 0])
    if lift: pose = pose.set(**lift); U = fig_uniforms(fig, pose); G = rig.globals(U)
    return pose, U, G


def smooth(x): return x * x * (3 - 2 * x)


def plant(poses, Gs, rig, S, dt, loop=True, speed=None, u=(0., 0., 1.)):
    """Planted feet that roll without slipping.

    The film moves a planted ankle back at a constant speed while it pitches the foot about the ankle, so the sole points that touch the
    floor slip.  Here each contact keeps the film's foot angles, starts at the film's ankle, and moves the ankle so the sole point that
    touches the floor stays where it is while the ground runs back under it at the root speed (speed[i] figure units/s per frame, or the
    film's own measured speed when None).  The ankle's drift from the film path is eased away over the following swing, so a loop still
    loops.  A clip that ends in contact keeps its drift."""
    n = len(poses) - 1 if loop else len(poses); out = list(poses)
    v = np.full(n, root_speed(Gs[:n], rig, S, dt, u)) if speed is None else np.asarray(speed, float); u = np.asarray(u, float)
    nxt = (lambda i: (i + 1) % n) if loop else (lambda i: i + 1 if i + 1 < n else None)
    for sd in 'LR':
        f = rig.index['foot_' + sd]; A = np.array([g[f][:3, 3] for g in Gs[:n]]); R = [g[f][:3, :3] for g in Gs[:n]]
        on = np.array([(sole(g, rig, S, sd)[:, 1].min() - S['floor']) < CONTACT_Y for g in Gs[:n]])
        if (loop and on.all()) or not on.any(): continue
        corr = A.copy(); planted = np.zeros(n, bool)
        for a in [i for i in range(n) if on[i] and (not on[i - 1] if (loop or i) else True)]:
            i = a; planted[a] = True
            while (j := nxt(i)) is not None and on[j] and j != a:
                c = S[sd][np.argmin((S[sd] @ R[i].T)[:, 1])]
                q = corr[i] + R[i] @ c - u * v[i] * dt - R[j] @ c; corr[j, [0, 2]] = q[[0, 2]]; planted[j] = True; i = j
        e = corr - A
        for b in [i for i in range(n) if planted[i] and nxt(i) is not None and not planted[nxt(i)]]:
            k = 1; run = []
            while (j := (b + k) % n if loop else (b + k if b + k < n else None)) is not None and not planted[j]: run.append(j); k += 1
            gap = len(run) + 1 if j is not None else None
            for kk, jj in enumerate(run, 1): corr[jj] = A[jj] + e[b] * ((1 - smooth(kk / gap)) if gap else 1.)
        key = sd.lower() + 'f'
        for i in range(n): out[i] = out[i].set(**{key: tuple(corr[i])})
    if loop: out[n] = out[0]
    return out


def travel(m):
    """the unit ground direction a clip travels in, in the figure's frame: Motion.dir degrees from +z (forward) toward +x (its left)"""
    a = math.radians(m.dir); return np.array([math.sin(a), 0., math.cos(a)])


def root_speed(Gs, rig, S, dt, u=(0., 0., 1.)):
    """figure units per second the floor runs back under the touching sole points along u (the median over all contacts)"""
    vel = []
    for sd in 'LR':
        P = [sole(g, rig, S, sd) - [0, S['floor'], 0] for g in Gs]
        for i in range(len(P) - 1):
            t = (P[i][:, 1] < PATCH) & (P[i + 1][:, 1] < PATCH)
            if t.any(): vel.append((P[i + 1][t] - P[i][t]).mean(0) @ np.asarray(u) / dt)
    return -float(np.median(vel)) if vel else 0.


def sample(m, fig, rig, S, ref=None):
    """(times, U per frame, G (k, bones, 4, 4), feet, poses) for a Motion; feet[sd] = that foot's sole points per frame, y above the floor.
    ref: the root speed (m/s) of the clip the motion's speed is a fraction of"""
    ts, us = frames(m)
    poses, Us, Gs = map(list, zip(*[grounded(m.at(u % 1. if m.loop else min(u, 1.)), fig, rig, S) for u in us]))
    if m.plant:
        sp = None if m.speed is None else [m.speed(min(u, 1.)) * (ref or 0.) / K for u in us]
        poses, Us, Gs = map(list, zip(*[grounded(p, fig, rig, S) for p in plant(poses, Gs, rig, S, 1 / FPS, m.loop, sp, travel(m))]))
    feet = dict(L=[], R=[]); Gs = [rig.globals(U, m.gear(min(u, 1.)) if m.gear else {}) if rig.gear else G for U, G, u in zip(Us, Gs, us)]
    for G, u in zip(Gs, us):
        yaw = m.turn + (m.yaw(min(u, 1.)) if m.yaw else 0.)
        if yaw:
            T = np.eye(4); T[:3, :3] = rot_axis([0, 1, 0], yaw); G[1:] = T @ G[1:]
            if m.yaw: R = np.eye(4); R[:3, :3] = rot_axis([0, 1, 0], m.yaw(min(u, 1.))); G[0] = R     # an authored turn rides on the root
        for sd in 'LR': feet[sd].append(sole(G, rig, S, sd) - [0, S['floor'], 0])
    return ts, Us, np.array(Gs), feet, poses


def local(rig, G, k):
    """local (translation in metres, rotation quaternion, scale) of each bone; G (bones, 4, 4) in figure units.  Props carry scale
    (zero hides one, the arrow stretches along its shaft); a body bone's scale is one."""
    L = np.empty_like(G)
    for i, p in enumerate(rig.parent): L[i] = G[i] if p < 0 else np.linalg.inv(G[p]) @ G[i]
    S = np.linalg.norm(L[:, :3, :3], axis=1); R = L[:, :3, :3] / np.where(S > 1e-9, S, 1)[:, None, :]
    R[(S <= 1e-9).any(1)] = np.eye(3)
    return L[:, :3, 3] * k, np.array([quat(r) for r in R]), np.where(S > 1e-9, S, 0.)


def clip(m, rig, G, ts, k, bind_t, tol=1e-4):
    T, Q, S = map(np.array, zip(*[local(rig, g, k) for g in G]))
    trans = {b: T[:, b] for b in range(len(rig.bones)) if np.abs(T[:, b] - bind_t[b]).max() > tol}
    scale = {b: S[:, b] for b in range(len(rig.bones)) if np.abs(S[:, b] - 1).max() > tol}
    return Clip(m.name, ts, Q, trans, scale)


def contacts(m, feet, ts, k, profile=None):
    """contact intervals per foot (seconds); the root speed that keeps planted sole points still (m/s); the stride per cycle (m); and the
    slide: how far the sole points that touch the floor in two frames running move along it beyond the root's motion, added up over a
    contact (cm, the largest contact's).  A foot rolling from heel to toe moves its contact patch, not its touching points, so a roll is
    not a slide.

    A foot is in contact while its lowest sole point is within CONTACT_Y of the floor and it moves over the ground slower than STILL on
    one side of the frame or the other: the runtime's rule (src/sim/character.ts auditGait), so a foot sliding at floor level, as a
    toppling body's does, is not planted.  Ground motion adds the root's speed to the figure's, and the root speed is what planted feet
    give: without a speed profile it is the median the ground runs back under the touching sole points of every low frame pair, as
    the audit measures it, and the contacts are judged against it.  Speeds run along the clip's travel direction (Motion.dir)."""
    n = len(ts); dt = np.diff(ts); u = travel(m); low = {sd: np.array([p[:, 1].min() < CONTACT_Y for p in feet[sd]]) for sd in feet}

    def move(P, i):
        t = (P[i][:, 1] < PATCH) & (P[i + 1][:, 1] < PATCH); idx = t if t.any() else [int(np.argmin(P[i][:, 1]))]
        return (P[i + 1][idx] - P[i][idx]).mean(0) / dt[i], bool(t.any())
    M = {sd: [move(feet[sd], i) for i in range(n - 1)] for sd in feet}

    def measure(on):
        vel = [M[sd][i][0] @ u for sd in feet for i in range(n - 1) if on[sd][i] and on[sd][i + 1] and M[sd][i][1]]
        s = -float(np.median(vel)) * k if vel else 0.; return 0. if abs(s) < .05 else s

    def still(v):
        out = {}
        for sd in feet:
            g = [float(np.hypot(M[sd][i][0][0] * k + u[0] * v[i], M[sd][i][0][2] * k + u[2] * v[i])) for i in range(n - 1)]
            before = lambda f: g[f - 1] if f > 0 else (g[n - 2] if m.loop else np.inf)
            after = lambda f: g[f] if f < n - 1 else (g[0] if m.loop else np.inf)
            out[sd] = np.array([low[sd][f] and min(before(f), after(f)) < STILL for f in range(n)])
        return out
    if profile is None:
        speed = measure(low); v = np.full(n, speed)
    else: speed = None; v = np.asarray(profile, float)
    on = still(v)
    res = dict(feet={}); steps = {sd: [] for sd in feet}
    for sd in feet:
        iv = []; k0 = None
        for i, c in enumerate(on[sd]):
            if c and k0 is None: k0 = i
            if (not c or i == n - 1) and k0 is not None: iv.append((k0, i if c else i - 1)); k0 = None
        res['feet'][sd] = dict(intervals=[[round(float(ts[a]), 4), round(float(ts[b]), 4)] for a, b in iv])
        for a, b in iv:
            for i in range(a, b):
                if M[sd][i][1]: steps[sd].append((a, i, M[sd][i][0]))
    slide = {}
    for sd in feet:
        for a, i, d in steps[sd]: slide[(sd, a)] = slide.get((sd, a), 0.) + float(np.hypot(d[0] * k + u[0] * v[i], d[2] * k + u[2] * v[i])) * (ts[i + 1] - ts[i]) * 100
    res.update(rootSpeed=round(speed, 4) if profile is None else round(float(np.mean(v)), 4), stride=round(speed * m.period, 4) if m.loop else None, maxPlantedSlideCm=round(max(slide.values(), default=0.), 2))
    if profile is not None: res['rootSpeedCurve'] = [round(float(x), 4) for x in v]
    return res
