"""Laxman's sword moves as rows (bake/motion/attacks.py), from X1's keys in docs/laxman/motion-needs.json.

Each row takes its phases and their seconds from motion-needs.json, so a clip's events are always the kit's phases.  The key poses are
X1's words and film-rig numbers, authored on Laxman's own rig.  The root follows the move's drive in his kit (kit.draft.ts): a lunge
moves the capsule D (1 - (1 - t/T)^2) metres, fast at the start, so the clip's root does the same and its planted feet stay where
the capsule leaves them.  Feet that step are laid out on the ground (Plant): each foot is down where a plant says and swings between
plants, so a foot that is down stays down wherever the root goes.  A move too fast for feet to keep up (the evade, the lunge, the
evade strike) is not planted, and its feet are the key poses'.

    ~/Projects/Movies/ramayana/.mm/env/bin/python bake/motion/attacks.py laxman strike1_f         # the key poses on his figure
    ~/Projects/Movies/ramayana/.mm/env/bin/python bake/motion/attacks.py laxman strike1_f clip    # twelve frames of the clip"""
import json, math, os
from dataclasses import dataclass
import numpy as np
from attacks import *
from chars import rama as RA, rakshasa as RK

FIG = RA.LAKSHMANA
GEAR = None
K = RT.K
NEEDS = {m['clip']: m for m in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'docs', 'laxman', 'motion-needs.json')))['laxman']['moves']}
DIRS = dict(f=0, l=90, r=-90, b=180)
FACE = CA.LAXMAN_FACES['strike']
SET = CA.LAXMAN_FACES['set']
HURT = Face(frown=.5, squint=.5)


def blade(c, f=(0, -.3, 1)):
    """the right hand turned so the sword (it runs along the hand's thumb side, props.laxman_gear) points along c"""
    return weapon(c, f)


IDLE = CA.laxman_idle(0)
# LX_STANCE (DESIGN_LAXMAN section 7): his film idle lowered and pitched forward, the left shoulder leading, the sword forward at the
# waist with the blade up and forward, the left hand open and low, the feet staggered with the left forward.
STANCE = IDLE.set(pel=(.15, 7.7, .4), pelr=(-8, 14, 3), cher=(-7, 10, -3), hedr=(6, -16, 2), rh=(-2.4, 8.6, 3.6), rel=(-1, -.3, -.4), rhand='grip',
                  **blade((-.15, .55, 1)), lh=(2.2, 9.8, 2.8), lel=(.5, -1, -.4), lhand='open', lfing=None, lpalm=None,
                  lf=(1.2, .75, 1.8), rf=(-1.3, .75, -1.4), lft=(8, 0), rft=(-38, 0), lkn=(.3, 0, 1), rkn=(-.5, 0, 1))


def lunge_law(D, T):
    """metres a lunge drive has carried the capsule by t: v = 2D/T (1 - t/T), so D (1 - (1 - t/T)^2)"""
    return lambda t: D * (1 - (1 - min(max(t, 0.), T) / T) ** 2)


def ease_law(D, T, a=0., b=None):
    """metres along a smoothstep from a to b seconds (a reaction's catching steps on a rooted drive, as Ram's stagger travels)"""
    b = T if b is None else b; return lambda t: D * CA.smooth01((t - a) / (b - a))


# ---- footwork ---------------------------------------------------------------------------------------------------------------------

@dataclass(frozen=True)
class Plant:
    """a foot down from t0 to t1 seconds at `at` (x, z) figure units on the ground, in the clip's start frame; `yaw` its toes' turn on the
    ground; `y` the ankle's height (1.5 on the knee, as KNEEL's); `pitch` toes down; `turn` how much of the root's turn the foot
    pivots with (1: it turns on the spot as the body spins over it)"""
    t0: float
    t1: float
    at: tuple
    yaw: float
    y: float = .75
    pitch: float = 0.
    turn: float = 0.


def footwork(d, L, R, lift=1.2):
    """a row's `feet` from each foot's plants: down on a plant, between plants a swing over the ground (smoothstep) with the ankle
    lifted `lift` units at its middle; `d` the root's travel, degrees from forward toward his left"""
    a = math.radians(d); u = np.array([math.sin(a), 0., math.cos(a)])

    def one(plants, t, yaw):
        if t <= plants[0].t1: p = plants[0]; return np.array([p.at[0], p.y, p.at[1]]), p.yaw + p.turn * yaw, p.pitch
        for p, q in zip(plants, plants[1:]):
            if t < q.t0:
                x = (t - p.t1) / (q.t0 - p.t1); e = CA.smooth01(x); s = math.sin(math.pi * x)
                g = np.array([p.at[0], p.y, p.at[1]]) * (1 - e) + np.array([q.at[0], q.y, q.at[1]]) * e + [0, lift * s, 0]
                return g, (p.yaw + p.turn * yaw) * (1 - e) + (q.yaw + q.turn * yaw) * e, p.pitch * (1 - e) + q.pitch * e + 30 * s * (1 - x) - 8 * s * x
            if t <= q.t1: return np.array([q.at[0], q.y, q.at[1]]), q.yaw + q.turn * yaw, q.pitch
        p = plants[-1]; return np.array([p.at[0], p.y, p.at[1]]), p.yaw + p.turn * yaw, p.pitch

    def feet(t, root, yaw):
        out = {}
        for k, plants in (('l', L), ('r', R)):
            g, fy, fp = one(plants, t, yaw); g = g - u * root / K
            f = RT.ry(-yaw) @ g; out[k + 'f'] = tuple(float(x) for x in f); out[k + 'ft'] = (float(fy - yaw), float(fp))
        return out
    return feet


def xz(p, foot): v = getattr(p, foot); return (v[0], v[2])


def along(at, d, m):
    """a ground spot `m` metres from `at` toward d degrees"""
    a = math.radians(d); return (at[0] + math.sin(a) * m / K, at[1] + math.cos(a) * m / K)


def stepping(d, D, T, lead_t, trail_t, restep=None, lead_m=None, start=STANCE, end=STANCE):
    """a lunge's footwork toward d: the lead foot (the left going forward or left, the right going right or back) steps first and the
    trail foot follows, each landing where its end stance stands D metres on; lead_m lands the lead foot short (the lunge's capsule
    has not caught up when it lands) and `restep` = (lift, land) brings it the rest of the way"""
    lead, trail = ('lf', 'rf') if d in ('f', 'l') else ('rf', 'lf')
    s0 = {k: xz(start, k) for k in ('lf', 'rf')}; s1 = {k: along(xz(end, k), DIRS[d], D) for k in ('lf', 'rf')}
    yaw0 = {k: getattr(start, k[0] + 'ft')[0] for k in ('lf', 'rf')}; yaw1 = {k: getattr(end, k[0] + 'ft')[0] for k in ('lf', 'rf')}
    P = {}
    first = along(s0[lead], DIRS[d], lead_m) if lead_m is not None else s1[lead]
    P[lead] = [Plant(0, lead_t[0], s0[lead], yaw0[lead]), Plant(lead_t[1], restep[0] if restep else T, first, yaw1[lead])]
    if restep: P[lead].append(Plant(restep[1], T, s1[lead], yaw1[lead]))
    P[trail] = [Plant(0, trail_t[0], s0[trail], yaw0[trail]), Plant(trail_t[1], T, s1[trail], yaw1[trail])]
    return footwork(DIRS[d], P['lf'], P['rf'])


def standing(p=STANCE, T=10.):
    """footwork that keeps both feet where `p` stands them"""
    return footwork(0, [Plant(0, T, xz(p, 'lf'), p.lft[0])], [Plant(0, T, xz(p, 'rf'), p.rft[0])])


# ---- arms that move as arms do between keys ---------------------------------------------------------------------------------------

BODY = RT.Body(FIG.dim, FIG.build)
_solved = {}


def solved(p):
    k = id(p)
    if k not in _solved: _solved[k] = (p, BODY.solve(p))
    return _solved[k][1]


def slerp_v(a, b, t):
    a, b = RT.nz(a), RT.nz(b); w = math.acos(max(-1., min(1., float(a @ b))))
    if w < 1e-4: return RT.nz(a + (b - a) * t)
    if w > math.pi - 1e-3: b = RT.nz(b + np.cross(a, [0., 1, 0]) * 1e-2); w = math.acos(max(-1., min(1., float(a @ b))))
    return (math.sin((1 - t) * w) * a + math.sin(t * w) * b) / math.sin(w)


def quat(R):
    """unit quaternion (w, x, y, z) of a rotation matrix, stable at a half turn (Shepperd)"""
    t = np.trace(R)
    if t > 0: w = math.sqrt(1 + t) / 2; return np.array([w, (R[2, 1] - R[1, 2]) / (4 * w), (R[0, 2] - R[2, 0]) / (4 * w), (R[1, 0] - R[0, 1]) / (4 * w)])
    i = int(np.argmax(np.diag(R))); j, k = (i + 1) % 3, (i + 2) % 3; r = math.sqrt(max(1e-12, 1 + R[i, i] - R[j, j] - R[k, k])); q = np.zeros(4)
    q[1 + i] = r / 2; q[0] = (R[k, j] - R[j, k]) / (2 * r); q[1 + j] = (R[j, i] + R[i, j]) / (2 * r); q[1 + k] = (R[k, i] + R[i, k]) / (2 * r); return q


def rot(q):
    w, x, y, z = q / np.linalg.norm(q)
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
                     [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]])


def frame_slerp(A, B, t):
    """the hand frame turned from A toward B by the shortest rotation, t of the way (A and B may both be mirrored, as the film's left hand is)"""
    q = quat(A.T @ B); q = q if q[0] >= 0 else -q; w = math.acos(min(1., q[0]))
    if w < 1e-6: return A
    return A @ rot(np.concatenate([[math.cos(w * t)], q[1:] / np.linalg.norm(q[1:]) * math.sin(w * t)]))


def arc_mix(a, b, t):
    """Pose.mix with each arm moved as an arm moves: the wrist swings round the shoulder (its direction from the shoulder slerped and its
    reach eased), the elbow swings round the shoulder the same way, so the pole is where that elbow stands off the arm, the hand turns
    by the shortest rotation from one key's frame to the other's, and each knee swings round its hip as the elbows do.  Mixed straight, a hand crosses through the
    chest, and an elbow or knee pole or a hand frame passing through a degenerate direction turns a limb half a circle in one frame."""
    p = a.mix(b, t)
    if t <= 0 or t >= 1: return p
    Ua, Ub, Up = solved(a), solved(b), BODY.solve(p); k = {}
    perp = lambda U, j0, j1, v: (U['J'][j1] - U['J'][j0]) - RT.nz(v) * ((U['J'][j1] - U['J'][j0]) @ RT.nz(v))
    for s, (sh, el, wr), F in (('l', (4, 5, 6), 'BL'), ('r', (7, 8, 9), 'BR')):
        da, db = Ua['J'][wr] - Ua['J'][sh], Ub['J'][wr] - Ub['J'][sh]
        ra, rb = np.linalg.norm(da), np.linalg.norm(db); d = slerp_v(da, db, t)
        R = frame_slerp(np.asarray(Ua[F]).T, np.asarray(Ub[F]).T, t)
        k[s + 'h'] = tuple(float(x) for x in Up['J'][sh] + d * (ra + (rb - ra) * t))
        ea, eb = Ua['J'][el] - Ua['J'][sh], Ub['J'][el] - Ub['J'][sh]; e = slerp_v(ea, eb, t)
        k[s + 'el'] = tuple(float(x) for x in e - RT.nz(d) * (e @ RT.nz(d)))
        if any(getattr(q, s + f) is not None for q in (a, b) for f in ('fing', 'palm')):       # a free hand both keys leave to its forearm stays so
            k[s + 'fing'] = tuple(float(x) for x in R[:, 1]); k[s + 'palm'] = tuple(float(x) for x in R[:, 2])
    Pp = np.asarray(Up['Bp']).T
    for s, (hp, kn, an) in (('l', (10, 11, 12)), ('r', (14, 15, 16))):
        e = slerp_v(Ua['J'][kn] - Ua['J'][hp], Ub['J'][kn] - Ub['J'][hp], t); g = slerp_v(Ua['J'][an] - Ua['J'][hp], Ub['J'][an] - Ub['J'][hp], t)
        k[s + 'kn'] = tuple(float(x) for x in Pp.T @ (e - RT.nz(g) * (e @ RT.nz(g))))
    return p.set(**k)


ARM_DOWN = dict(l=np.array([.8, -.5, -1.]), r=np.array([-.8, -.5, -1.]))


def sane(p):
    """a key whose elbow pole lies along its arm, where the rig's elbow could fall on either side, gets the pole of an elbow that hangs
    out, down and back"""
    U = BODY.solve(p); k = {}
    for s, (sh, wr) in (('l', (4, 6)), ('r', (7, 9))):
        arm = RT.nz(np.asarray(getattr(p, s + 'h') or U['J'][wr]) - U['J'][sh]); pole = RT.nz(getattr(p, s + 'el'))
        if abs(arm @ pole) > .8: v = ARM_DOWN[s]; k[s + 'el'] = tuple(float(x) for x in RT.nz(v - arm * (arm @ v)))
    return p.set(**k) if k else p


def phases(clip, keys):
    """the kit's phases of `clip` (motion-needs.json), each with its keys: {phase: [(u, pose, ease)]}"""
    return tuple(Phase(n, s, tuple(Key(u, sane(p), e) for u, p, e in keys.get(n, ()))) for n, s in NEEDS[clip]['phases'].items())


def total(clip): return sum(NEEDS[clip]['phases'].values())


def at_(clip, phase, u):
    """seconds into the clip of (phase, u) by the kit's phases"""
    t = 0.
    for n, s in NEEDS[clip]['phases'].items():
        if n == phase: return t + u * s
        t += s
    raise KeyError(phase)


def row(clip, name, does, start, keys, hit=('active', 0.), **kw):
    measure = kw.get('feet') is None and not kw.get('spin')        # a dash or a fall: its speed is its touching feet's, as the film's falls are
    return Attack(name, does, sane(start), phases(clip, keys), hit=hit if 'active' in NEEDS[clip]['phases'] or hit is None else None, measure=measure, mix=arc_mix, **kw)


# ---- the light combo ---------------------------------------------------------------------------------------------------------------

S1_RISE = STANCE.set(rh=(-3.0, 13.0, 1.0), rel=(-1, .4, -.3), cher=(-20, 12, 0), hedr=(20, -16, 0), **blade((-.3, .5, -1)))
S1_COCK = STANCE.set(pel=(-.2, 7.5, 0), pelr=(-20, 10, 0), cher=(-35, 14, 0), hedr=(45, -12, 0), rh=(-3.4, 13.4, .2), rel=(-1, .5, -.2),
                     **blade((-.4, .8, -.5)), lh=(2.6, 10.6, 3.6))
S1_BLOW = STANCE.set(pel=(0, 7.3, 1.0), pelr=(5, 18, 0), cher=(8, 14, 0), hedr=(-12, -14, 0), rh=(.5, 9.5, 5.5), rel=(-1, .2, -.2),
                     **blade((.35, -.05, 1)), lh=(3.2, 9.5, 1.0))
S1_FOLLOW = STANCE.set(pel=(.1, 7.4, .8), pelr=(20, 16, 0), cher=(22, 16, 0), hedr=(-35, -12, 0), rh=(3.0, 7.5, 2.5), rel=(-.6, .4, .4),
                       **blade((.7, -.5, .3)), lh=(3.6, 10.0, -.8))

S2_PUSH = S1_FOLLOW.set(pel=(0, 7.0, .6), pelr=(15, 18, 0), cher=(15, 16, 0), lh=(2.0, 10.5, 4.5), **blade((.8, -.3, .4), (0, .3, 1)))
# The sword hand's fingers run along its forearm, so the wrist turns over with the arm as the blade comes up rather than against it, and
# the left hand pulls back to his waist with the elbow behind him: pulled to the armpit, its forearm folded far enough that a turn of
# the arm spun it half round in a frame.
S2_BLOW = STANCE.set(pel=(0, 6.9, 1.4), pelr=(-8, 22, 0), cher=(-15, 10, 0), hedr=(18, -16, 0), rh=(-2.5, 12.0, 6.0), rel=(-1, -.2, -.3),
                     **blade((-.8, .5, .4), (.6, .35, .7)), lh=(3.2, 8.8, 2.6), lel=(.3, -.3, -1))
S2_HIGH = STANCE.set(pel=(0, 7.5, .6), pelr=(-20, 14, 0), cher=(-25, 8, 0), hedr=(40, -12, 0), rh=(-4.0, 13.5, 2.0), rel=(-1, .3, -.3),
                     **blade((-.4, .9, -.2)), lh=(2.4, 10.4, 2.6))

S3_COIL = STANCE.set(pel=(0, 7.4, .3), pelr=(20, 14, 0), cher=(40, 10, 0), hedr=(-50, -12, 0), rh=(2.5, 9.5, -2.0), rel=(.2, .3, -1),
                     **blade((.4, 0, -1)), lh=(3.0, 10.4, 1.6))
S3_OUT = STANCE.set(pel=(0, 7.4, 0), pelr=(0, 12, 0), cher=(-10, 8, 0), hedr=(5, -10, 0), rh=(-5.5, 9.5, 0), rel=(0, 1, -.2),
                    **blade((-1, 0, .1)), lh=(3.6, 10.6, 0), lel=(1, -.4, 0))

S4_LOW = STANCE.set(pel=(0, 7.0, .5), pelr=(-10, 28, 0), cher=(-20, 10, 0), hedr=(25, -20, 0), rh=(-2.0, 5.0, 2.0), lh=(-1.5, 5.5, 2.0), lhand='grip',
                    rel=(-1, 0, -.3), lel=(1, 0, -.3), **blade((-.4, -.6, -.6)))
S4_UP = STANCE.set(pel=(0, 8.4, .8), pelr=(5, 6, 0), cher=(10, 0, 0), hedr=(-10, -6, 0), rh=(.5, 13.0, 4.0), lh=(.2, 12.4, 3.8), lhand='grip',
                   rel=(-1, -.3, -.2), lel=(1, -.3, -.2), **blade((.3, .9, .3)))
S4_TOP = STANCE.set(pel=(0, 8.8, .4), pelr=(10, -4, 0), cher=(10, -12, 0), hedr=(0, -10, 0), rh=(2.5, 16.0, 1.5), lh=(2.0, 15.4, 1.5), lhand='grip',
                    rel=(-1, -.2, -.3), lel=(1, -.5, -.3), **blade((.5, .7, -.4)))


def strike1(d):
    T, D = total('strike1'), 1.0
    return row('strike1', f'strike1_{d}', 'stepping forehand cut, right shoulder to left hip, the body travelling with the blade', STANCE,
               dict(windup=[(.5, S1_RISE, 'smooth'), (1, S1_COCK, 'smooth')], active=[(.5, S1_BLOW, 'linear')], recover=[(.3, S1_FOLLOW, 'out'), (1, STANCE, 'smooth')]),
               dir=DIRS[d], face=FACE, root=lunge_law(D, T), feet=stepping(d, D, T, (0., .1), (.05, .22), restep=(.3, .41), lead_m=.62))


def strike2(d):
    T, D = total('strike2'), 1.4
    return row('strike2', f'strike2_{d}', 'lunging backhand, left hip to right shoulder, a long front-foot lunge', S1_FOLLOW,
               dict(windup=[(1, S2_PUSH, 'smooth')], active=[(.5, S2_BLOW, 'linear')], recover=[(.3, S2_HIGH, 'out'), (1, STANCE, 'smooth')]),
               dir=DIRS[d], face=FACE, root=lunge_law(D, T), feet=stepping(d, D, T, (0., .12), (.04, .24), restep=(.3, .42), lead_m=.9, start=STANCE))


def strike3(d):
    """the travelling spin: the root turns a full circle clockwise over the active phase; he pivots on the lead foot through the windup,
    is in the air through the turn and lands square once the turn is done"""
    T, D = total('strike3'), 1.2; a = DIRS[d]
    L = [Plant(0, .1, xz(STANCE, 'lf'), STANCE.lft[0]), Plant(.42, T, along(xz(STANCE, 'lf'), a, D), STANCE.lft[0] - 360)]
    R = [Plant(0, .06, xz(STANCE, 'rf'), STANCE.rft[0]), Plant(.36, T, along(xz(STANCE, 'rf'), a, D), STANCE.rft[0] - 360)]
    return row('strike3', f'strike3_{d}', 'travelling spin cut: one full clockwise turn, the blade flat at the waist, clearing everyone round him', S2_HIGH,
               dict(windup=[(1, S3_COIL, 'smooth')], active=[(.25, S3_OUT, 'linear'), (.75, S3_OUT, 'linear')], recover=[(1, STANCE, 'smooth')]),
               hit=('active', .2), dir=a, face=FACE, spin=-360., root=lunge_law(D, T), feet=footwork(a, L, R, lift=1.6))


def strike4(d):
    T, D = total('strike4'), 1.0; a = DIRS[d]
    lead, trail = ('lf', 'rf') if d in ('f', 'l') else ('rf', 'lf')
    s1 = {k: along(xz(STANCE, k), a, D) for k in ('lf', 'rf')}
    P = {lead: [Plant(0, .02, xz(STANCE, lead), getattr(STANCE, lead[0] + 'ft')[0]), Plant(.14, T, s1[lead], getattr(STANCE, lead[0] + 'ft')[0])],
         trail: [Plant(0, .06, xz(STANCE, trail), getattr(STANCE, trail[0] + 'ft')[0]), Plant(.24, .3, along(xz(STANCE, trail), a, D * .8), getattr(STANCE, trail[0] + 'ft')[0], pitch=30),
                 Plant(.5, T, s1[trail], getattr(STANCE, trail[0] + 'ft')[0])]}
    return row('strike4', f'strike4_{d}', 'the combo ender: a two-handed rising diagonal cut from the right knee to above the left shoulder, rising onto the toes', STANCE,
               dict(windup=[(.5, S4_LOW, 'smooth')], active=[(.5, S4_UP, 'linear')], recover=[(.3, S4_TOP, 'out'), (1, STANCE, 'smooth')]),
               dir=a, face=FACE, root=lunge_law(D, T), feet=footwork(a, P['lf'], P['rf']))


# ---- the heavy ---------------------------------------------------------------------------------------------------------------------

C_GATHER = STANCE.set(pel=(0, 8.0, .2), pelr=(-10, 8, 0), cher=(-20, 4, 0), hedr=(25, -6, 0), rh=(-2.0, 14.5, -1.0), lh=(-1.4, 14.0, -.6), lhand='grip',
                      rel=(-1, .4, -.2), lel=(1, .4, -.2), **blade((0, .2, -1)))
C_BUILD = STANCE.set(pel=(0, 7.0, 0), pelr=(-15, 24, 0), cher=(-40, 18, 0), hedr=(45, -24, 0), rh=(-1.2, 14.6, -1.8), lh=(-.6, 14.2, -1.4), lhand='grip',
                     rel=(-1, .5, -.2), lel=(1, .5, -.2), **blade((.1, -.6, -1)))
CHARGE = row('charge', 'charge', 'two-handed charge: the sword drawn back and up behind the head, the body coiling lower as it builds, holding at full', STANCE,
             dict(gather=[(1, C_GATHER, 'smooth')], build=[(1, C_BUILD, 'out')]), hit=None, face=SET, feet=standing())

H_DOWN = STANCE.set(pel=(0, 7.2, .9), pelr=(0, 22, 0), cher=(0, 16, 0), hedr=(0, -10, 0), rh=(0, 12.0, 5.0), lh=(.1, 11.4, 4.6), lhand='grip',
                    rel=(-1, -.3, -.2), lel=(1, -.3, -.2), **blade((0, 1, .2)))
H_LOW = STANCE.set(pel=(0, 7.4, .8), pelr=(0, 26, 0), cher=(0, 6, 0), hedr=(0, 4, 0), rh=(0, 6.0, 5.5), lh=(.1, 6.6, 5.0), lhand='grip',
                   rel=(-1, -.2, -.2), lel=(1, -.2, -.2), **blade((0, -.55, 1)))


def heavy():
    T, D = total('heavy'), .6
    return row('heavy', 'heavy', 'two-handed overhead cleave straight down the centre line, one step in', C_BUILD,
               dict(active=[(.5, H_DOWN, 'linear')], recover=[(.3, H_LOW, 'out'), (1, STANCE, 'smooth')]),
               face=FACE, root=lunge_law(D, T), feet=stepping('f', D, T, (0., .14), (.08, .3), lead_m=.6))


# The left elbow forward: out and up, it swung the free left hand's forearm to within 7 degrees of pointing across his body, where the
# film rig's frame for a free hand (from the forearm, toward the body) has no direction, and the hand turned 122 degrees in a frame.
HF_HOP = C_GATHER.set(pel=(0, 9.6, .6), pelr=(-5, 10, 0), cher=(-10, 0, 0), hedr=(10, -4, 0), lel=(1, 0, .5))
HF_LAND = STANCE.set(pel=(0, 7.0, .8), pelr=(0, 24, 0), cher=(0, 20, 0), hedr=(0, -14, 0), rh=(0, 10.0, 5.0), lh=(.1, 9.4, 4.6), lhand='grip',
                     rel=(-1, -.3, -.2), lel=(1, -.3, -.2), **blade((0, .3, 1)))
HF_BURY = STANCE.set(pel=(0, 5.0, .6), pelr=(0, 20, 0), cher=(0, 26, 0), hedr=(0, -20, 0), rh=(0, 3.0, 6.0), lh=(.1, 3.6, 5.6), lhand='grip',
                     rel=(-1, .2, -.2), lel=(1, .2, -.2), **blade((0, -.8, .6)), lkn=(.15, .4, 1), rkn=(-.2, -.5, 1))
# The blade coming over his head as the windup ends (3 of the 7 frames from the hop to the landing), the elbows held out, down and back.
# Left to the mix, the right elbow rose over the shoulder, where the upper arm stands opposite its bind direction and the swing bone
# turned 164 degrees in a frame.
HF_OVER = arc_mix(HF_HOP, HF_LAND, 3 / 7).set(rel=(-.8, -.5, -1), lel=(.8, -.5, -1))


def heavy_full():
    T, D = total('heavy_full'), .6; a = 0.
    lf1, rf1 = along(xz(STANCE, 'lf'), a, D), along(xz(STANCE, 'rf'), a, D)
    L = [Plant(0, .01, xz(STANCE, 'lf'), STANCE.lft[0]), Plant(.16, T, lf1, STANCE.lft[0])]
    R = [Plant(0, .02, xz(STANCE, 'rf'), STANCE.rft[0]), Plant(.16, .2, along(xz(STANCE, 'rf'), a, D * .7), STANCE.rft[0]),
         Plant(.3, .44, along((-.8, -3.0), a, D * .7), 0., y=1.5, pitch=72), Plant(.62, T, rf1, STANCE.rft[0])]
    return row('heavy_full', 'heavy_full', 'the full charge: a leaping overhead cleave that drives the blade into the ground and splits it 4 m ahead', C_BUILD,
               dict(windup=[(.5, HF_HOP, 'out'), (1, HF_OVER, 'linear')], active=[(.5, HF_LAND, 'linear')], recover=[(.2, HF_BURY, 'out'), (.55, HF_BURY.mix(STANCE, .35), 'smooth'), (1, STANCE, 'smooth')]),
               face=FACE, root=lunge_law(D, T), feet=footwork(a, L, R, lift=1.6))


# ---- block, parry and the counter ---------------------------------------------------------------------------------------------------

G_MEET = STANCE.set(cher=(-12, 12, -3), rh=(-1.5, 10.5, 3.5), rel=(-1, -.5, -.4), **blade((.55, .8, .1)), lh=(1.0, 12.5, 3.8), lhand='flat',
                    lfing=(.2, 1, .1), lpalm=(-.2, 0, 1), lel=(1, -.6, -.3))
G_HOLD = STANCE.set(cher=(-12, 12, -3), rh=(-1.2, 10.8, 3.0), rel=(-.5, -1, -.2), **blade((.55, .8, .15)), lh=(.8, 12.2, 3.3), lhand='flat',
                    lfing=(.2, 1, .1), lpalm=(-.2, 0, 1), lel=(.5, -1, -.2))
GUARD = row('guard', 'guard', 'raise the sword across the body to meet a blow, held as a guard over any legs', STANCE,
            dict(parry=[(.5, G_MEET, 'linear')], hold=[(0, G_HOLD, 'smooth')], lower=[(1, STANCE, 'smooth')]), hit=None, face=SET, feet=standing())
BLOCK = row('block', 'block', 'the guard raised without the parry snap', STANCE,
            {'raise': [(1, G_HOLD, 'smooth')], 'lower': [(1, STANCE, 'smooth')]}, hit=None, face=SET, feet=standing())

GH_JOLT = G_HOLD.set(pel=(.15, 7.8, .1), cher=(-12, -8, -3), hedr=(6, 2, 2), rh=(-1.2, 10.6, 2.5), lh=(.8, 12.0, 2.8))
GUARD_HIT = row('guard_hit', 'guard_hit', 'a blow taken on the guard: arms driven back, feet slide back, guard held', G_HOLD,
                dict(jolt=[(.3, GH_JOLT, 'out'), (1, G_HOLD, 'smooth')]), hit=None, face=HURT,
                feet=footwork(0, [Plant(0, 10, xz(STANCE, 'lf'), STANCE.lft[0])],
                              [Plant(0, .02, xz(STANCE, 'rf'), STANCE.rft[0]), Plant(.1, 10, along(xz(STANCE, 'rf'), 180, K), STANCE.rft[0])], lift=.4))

GB_REEL = STANCE.set(pel=(0, 7.8, -.6), pelr=(0, -6, 0), cher=(0, -20, 0), hedr=(0, 8, 0), rh=(-6.0, 12.0, -1.0), rel=(-.6, -.4, -.8), **blade((-1, .5, -.3)),
                     lh=(5.0, 11.0, 0), lel=(.6, -.4, -.8))
GB_CATCH = STANCE.set(pel=(0, 7.3, .2), cher=(-5, 14, 0), rh=(-3.0, 9.0, 2.4), lh=(2.6, 9.6, 2.0))


def guard_break():
    T, D = total('guard_break'), .5
    L = [Plant(0, .3, xz(STANCE, 'lf'), STANCE.lft[0]), Plant(.5, T, along(xz(STANCE, 'lf'), 180, D), STANCE.lft[0])]
    R = [Plant(0, .03, xz(STANCE, 'rf'), STANCE.rft[0]), Plant(.16, .55, along(xz(STANCE, 'rf'), 180, .3), STANCE.rft[0]), Plant(.68, T, along(xz(STANCE, 'rf'), 180, D), STANCE.rft[0])]
    return row('guard_break', 'guard_break', 'the guard smashed open: sword arm flung out to the right, two staggering steps back', G_HOLD,
               dict(reel=[(.4, GB_REEL, 'out')], recover=[(.4, GB_CATCH, 'smooth'), (1, STANCE, 'smooth')]), hit=None, face=HURT,
               dir=180., root=ease_law(D, T, .02, .62), feet=footwork(180, L, R))


D_SWEEP = G_HOLD.set(cher=(15, 10, 0), hedr=(-10, -14, 2), rh=(2.5, 12.0, 4.0), rel=(-.5, .3, -.6), **blade((1, .6, .3)), lh=(1.2, 11.0, 2.6), lhand='open',
                     lfing=None, lpalm=None)
D_OPEN = STANCE.set(pelr=(-12, 14, 3), cher=(-20, 12, -3), hedr=(28, -16, 2), rh=(-2.0, 9.5, 1.0), rel=(-1, 0, -.6), **blade((0, .1, 1)), lh=(2.4, 10.4, 3.4))
DEFLECT = row('deflect', 'deflect', 'the perfect parry: the blow beaten aside to his left with a turn of the wrist, the body already turning in to counter', G_HOLD,
              dict(deflect=[(.5, D_SWEEP, 'linear')], open=[(1, D_OPEN, 'smooth')]), hit=None, face=FACE, feet=standing())

# The left hand pulls back to his waist with the elbow behind him, as in strike2's blow.  Pulled back past its elbow, the folded forearm
# swung round it in the thrust's two frames, and on the way back to the stance the mix's elbow pole passed through the arm and flipped
# the elbow over.
R_THRUST = STANCE.set(pel=(0, 7.0, 1.6), pelr=(-10, 22, 0), cher=(-5, 10, 0), hedr=(12, -16, 0), rh=(-.5, 11.0, 8.0), rel=(-1, -.2, -.2), **blade((0, .05, 1)),
                      lh=(3.2, 8.8, 2.6), lel=(.3, -.3, -1))


def riposte():
    T, D = total('riposte'), .6
    L = [Plant(0, .0, xz(STANCE, 'lf'), STANCE.lft[0]), Plant(.1, .24, along(xz(STANCE, 'lf'), 0, D + .25), STANCE.lft[0]), Plant(.34, T, along(xz(STANCE, 'lf'), 0, D), STANCE.lft[0])]
    R = [Plant(0, .16, xz(STANCE, 'rf'), STANCE.rft[0]), Plant(.3, T, along(xz(STANCE, 'rf'), 0, D), STANCE.rft[0])]
    return row('riposte', 'riposte', 'the counter: a straight thrust to the chest on a short lunge, the instant the parry opens', D_OPEN,
               dict(windup=[(1, D_OPEN.set(pel=(0, 7.5, .6)), 'smooth')], active=[(.5, R_THRUST, 'linear')], recover=[(1, STANCE, 'smooth')]),
               face=FACE, root=lunge_law(D, T), feet=footwork(0, L, R))


# ---- the evade and the dodge attack -------------------------------------------------------------------------------------------------

def ev(d, k):
    """the evade's body toward d at stage k (0 the push, 1 the stride, 2 the landing): low, leaning into the travel, the sword trailing
    low until he lands, where it is back in his stance's hold so the clip ends with the wrist still; the feet spread along the travel
    (the lead foot the one on that side)"""
    a = math.radians(DIRS[d]); u = np.array([math.sin(a), math.cos(a)]); lead = 'lf' if d in ('f', 'l') else 'rf'
    spread = (2.6, 4.2, 2.2)[k]; pel = (6.6, 6.4, 7.3)[k]
    lean = dict(f=(0, 30, 0), b=(0, 12, 0), l=(10, 16, -14), r=(-10, 16, 14))[d]
    front = np.array([u[0], u[1]]) * spread; back = -np.array([u[0], u[1]]) * spread * .9
    side = {'lf': 1.0, 'rf': -1.0}
    lf_, rf_ = (front, back) if lead == 'lf' else (back, front)
    lift = (0., 1.4, 0.)[k]
    return STANCE.set(pel=(u[0] * .6, pel, .4 + u[1] * .6), pelr=(-6 + lean[0], 10 + lean[1] * .6, lean[2]), cher=(-6, lean[1] * .4, lean[2] * .4), hedr=(4, -14 - lean[1] * .3, -lean[2] * .5),
                      **(dict(rh=(-3.0, 6.5, -2.5), rel=(-1, .2, .2), **blade((-.5, -.6, -.6))) if k < 2 else dict(rh=STANCE.rh, rel=STANCE.rel, rfing=STANCE.rfing, rpalm=STANCE.rpalm)),
                      lh=(2.8, 9.0, 3.0),
                      lf=(.9 * side['lf'] + lf_[0], .75 + (lift if lead == 'rf' else 0), lf_[1]), rf=(.9 * side['rf'] + rf_[0], .75 + (lift if lead == 'lf' else 0), rf_[1]),
                      lft=(8, 20 if k == 0 and lead == 'rf' else 0), rft=(-20, 20 if k == 0 and lead == 'lf' else 0))


def evade(d):
    return row('evade', f'evade_{d}', 'a low bursting dash in any of four directions, body near the ground, sword trailing; never a roll', STANCE,
               dict(go=[(1, ev(d, 0), 'linear')], dash=[(.5, ev(d, 1), 'linear')], settle=[(.6, ev(d, 2), 'out'), (1, STANCE, 'smooth')]),
               hit=None, dir=DIRS[d], face=SET, root=lunge_law(3.4, total('evade')), plant=False)


ES_WIND = ev('f', 2).set(pel=(0, 6.8, .3), pelr=(-25, 20, 0), cher=(-20, 10, 0), hedr=(40, -14, 0), rh=(-4.0, 8.0, -3.0), rel=(-1, .3, -.2), **blade((-.6, 0, -1)), lh=(2.8, 9.8, 2.6))
ES_SWEEP = ES_WIND.set(pel=(0, 7.0, .6), pelr=(15, 18, 0), cher=(20, 10, 0), hedr=(-30, -12, 0), rh=(0, 9.0, 6.0), rel=(-1, .1, -.2), **blade((.4, 0, 1)), lh=(3.0, 10.0, 1.0))
ES_THROUGH = ES_SWEEP.set(pelr=(30, 16, 0), cher=(30, 10, 0), rh=(4.4, 8.8, 2.0), **blade((1, -.1, -.2)))
EVADE_STRIKE = row('evade_strike', 'evade_strike', "out of the dash, a wide turning cut that carries the dash's momentum round the target's flank", ev('f', 2),
                   dict(windup=[(1, ES_WIND, 'smooth')], active=[(.5, ES_SWEEP, 'linear'), (1, ES_THROUGH, 'linear')], recover=[(1, STANCE, 'smooth')]),
                   face=FACE, root=lunge_law(2.6, total('evade_strike')), plant=False)


# ---- the slide sweep ---------------------------------------------------------------------------------------------------------------

SLIDE = Pose(pel=(0, 2.6, 0), pelr=(0, -38, 8), cher=(0, 62, 0), hedr=(0, -26, 0), lf=(.9, .8, 6.6), lkn=(.2, 1, .4), lft=(8, -40),
             rf=(-1.9, .75, 1.4), rkn=(-1, .7, .6), rft=(-70, 10), rh=(-4.0, 2.5, 1.0), rhand='grip', rel=(-1, 0, -.3), **blade((-1, -.1, .5)),
             lh=(2.4, 6.0, 3.6), lhand='open')
SS_COCK = SLIDE.set(rh=(-3.0, 2.0, -3.0), rel=(-1, .2, .3), **blade((-.5, 0, -1)), cher=(-20, 40, 0))
SS_SWEEP = SLIDE.set(pel=(0, 2.8, 0), pelr=(0, -20, 8), cher=(10, 30, 0), rh=(0, 2.5, 6.0), rel=(-1, .2, -.2), **blade((.3, 0, 1)), lh=(3.4, 6.4, -1.0))
KNEEL_SW = CA.PZ.KNEEL.set(pelr=(0, 10, 0), cher=(0, 12, 0), hedr=(0, -10, 0), rh=(-2.4, 6.0, 3.0), rhand='grip', rel=(-1, -.2, -.4), **blade((-.1, .3, 1)),
                          lh=(2.2, 6.0, 2.6), lhand='open')
SLIDE_SWEEP = row('slide_sweep', 'slide_sweep', 'out of the slide, the sword swept flat round at ankle height through 300 degrees, spinning on the hip, rising to one knee', SLIDE,
                  dict(windup=[(1, SS_COCK, 'smooth')], active=[(.5, SS_SWEEP, 'linear'), (1, SS_SWEEP, 'linear')], recover=[(.45, KNEEL_SW, 'smooth'), (1, STANCE, 'smooth')]),
                  face=FACE, spin=-360., plant=False)


# ---- the lunge --------------------------------------------------------------------------------------------------------------------

L_SPRING = STANCE.set(pel=(0, 6.4, .6), pelr=(0, 40, 0), cher=(0, 8, 0), hedr=(0, -36, 0), rh=(-1.5, 7.5, 3.0), rel=(-1, .2, -.3), **blade((0, .1, 1)),
                      lh=(2.6, 8.4, -1.4), lf=(1.0, .75, 2.8), rf=(-1.0, .75, -3.4), lft=(4, 0), rft=(-10, 30), lkn=(.2, 0, 1), rkn=(-.2, 0, 1))
L_FLAT = L_SPRING.set(pel=(0, 6.2, 1.0), pelr=(0, 45, 0), cher=(0, 12, 0), hedr=(0, -42, 0), rh=(0, 9.5, 9.0), rel=(-1, .3, -.2), **blade((0, .05, 1)),
                      lh=(2.6, 7.0, -2.4), lf=(1.0, 1.6, 3.6), rf=(-.8, 3.0, -6.0), lft=(4, -10), rft=(-6, 60), lkn=(.2, .2, 1), rkn=(-.2, -.6, 1))
L_CUT = L_FLAT.set(pelr=(25, 30, 0), cher=(25, 8, 0), hedr=(-40, -30, 0), rh=(4.0, 9.0, 3.0), rel=(-.6, .5, .4), **blade((.8, 0, -.5)))
L_SKID = STANCE.set(pel=(0, 6.8, -.4), pelr=(10, 6, 0), cher=(10, 8, 0), hedr=(-10, -8, 0), rh=(1.8, 8.2, 2.6), **blade((.5, -.2, .8)),
                    lf=(1.4, .75, 2.6), rf=(-1.4, .75, -.8), lft=(20, -10), rft=(-30, 0))
LUNGE = row('lunge', 'lunge', 'a 9 m blur: the body nearly horizontal, sword point leading, until he meets the first demon on the line', STANCE,
            dict(dash=[(.15, L_SPRING, 'smooth'), (.5, L_FLAT, 'out')], cut=[(1, L_CUT, 'linear')], recover=[(.5, L_SKID, 'out'), (1, STANCE, 'smooth')]),
            hit=None, face=FACE, root=lunge_law(9., total('lunge')), plant=False)


# ---- the Lakshman Rekha ------------------------------------------------------------------------------------------------------------

RK_LEFT = KNEEL_SW.set(cher=(10, 24, 0), hedr=(-20, 10, 0), rh=(2.5, 1.9, 3.4), rel=(-.8, .4, .2), **blade((.35, -.25, 1)), lh=(2.4, 5.6, 2.0))     # the tip on the ground
RK_RIGHT = RK_LEFT.set(cher=(-20, 24, 0), hedr=(30, 10, 0), rh=(-3.0, 1.9, 3.4), rel=(-1, .4, -.2), **blade((-.35, -.25, 1)))
RK_SEAL = STANCE.set(pel=(.1, 8.0, 0), pelr=(0, 2, 0), cher=(0, 2, 0), hedr=(0, 8, 0), rh=(0, 12.5, 2.5), lh=(0, 11.5, 2.5), lhand='grip',
                     rel=(-1, -.8, -.2), lel=(1, -.8, -.2), **blade((0, 1, 0)), lf=(1.0, .75, .6), rf=(-1.0, .75, -.2), lft=(12, 0), rft=(-14, 0))
REKHA = row('rekha', 'rekha', 'the Lakshman Rekha: kneeling, he draws a line on the ground with the sword tip, then raises the sword and the line flares', STANCE,
            dict(draw=[(.2, RK_LEFT, 'smooth'), (1, RK_RIGHT, 'smooth')], seal=[(1, RK_SEAL, 'smooth')], recover=[(1, STANCE, 'smooth')]), hit=None, face=SET,
            feet=footwork(0, [Plant(0, 10, xz(STANCE, 'lf'), STANCE.lft[0])],
                          [Plant(0, .01, xz(STANCE, 'rf'), STANCE.rft[0]), Plant(.09, .48, (-.8, -3.0), 0., y=1.5, pitch=72), Plant(.6, 10, xz(STANCE, 'rf'), STANCE.rft[0])], lift=.6))


# ---- the finisher -----------------------------------------------------------------------------------------------------------------

AWAY = 150.                                                     # degrees he has turned away from the demon when the disarm ends
PIVOT = .95                                                     # the ankle of a foot he turns on, 2 cm higher than standing: it turns over the floor
F_STEP = STANCE.set(pel=(0, 7.4, .8), pelr=(-10, 18, 0), cher=(-15, 14, 0), hedr=(20, -14, 0), rh=(-2.4, 8.0, 1.2), **blade((-.3, -.2, 1)))
F_CUT = F_STEP.set(pelr=(10, 10, 0), cher=(20, 6, 0), hedr=(-20, -10, 0), rh=(1.5, 12.0, 4.5), rel=(-1, -.2, -.3), **blade((.6, .8, .2)))
F_AWAY = STANCE.set(pel=(0, 7.6, .2), pelr=(10, 8, 0), cher=(10, 6, 0), hedr=(-40, -6, 0), rh=(2.0, 11.0, 1.0), rel=(-1, -.4, -.4), **blade((-.2, -.3, -1)),
                    lh=(2.8, 9.4, 2.4))


def finisher():
    T, D = total('finisher'), .8
    L = [Plant(0, .0, xz(STANCE, 'lf'), STANCE.lft[0]), Plant(.12, .15, along(xz(STANCE, 'lf'), 0, D), STANCE.lft[0]),
         Plant(.15, T, along(xz(STANCE, 'lf'), 0, D), STANCE.lft[0], y=PIVOT, turn=1.)]
    R = [Plant(0, .06, xz(STANCE, 'rf'), STANCE.rft[0]), Plant(T, T, turned_spot(along(xz(STANCE, 'rf'), 0, D), along(xz(STANCE, 'lf'), 0, D), AWAY), STANCE.rft[0] + AWAY)]
    return row('finisher', 'finisher', "the disarm: a step in and an upward cut across the demon's weapon arm that flings it wide, then a turn away", STANCE,
               dict(close=[(1, F_STEP, 'smooth')], disarm=[(.3, F_CUT, 'linear'), (1, F_AWAY, 'smooth')]), hit=('disarm', .3), face=FACE,
               spin=AWAY, turn=('disarm', None), root=lunge_law(D, T), feet=footwork(0, L, R))


def turned_spot(p, pivot, deg):
    """ground spot p turned `deg` about pivot"""
    a = math.radians(deg); x, z = p[0] - pivot[0], p[1] - pivot[1]
    return (pivot[0] + math.cos(a) * x + math.sin(a) * z, pivot[1] - math.sin(a) * x + math.cos(a) * z)


def turn_pose(p, deg): return RT.turned(p, RT.eul(deg, 0, 0), np.zeros(3))


FC_CUT = STANCE.set(pel=(0, 7.5, .5), pelr=(20, 10, 0), cher=(25, 6, 0), hedr=(-40, -8, 0), rh=(4.5, 13.5, 3.0), rel=(-.6, -.2, -.6), **blade((1, 0, .2)),
                    lh=(-1.4, 10.6, -1.6))
# The left hand's frame is the one the film rig gives a free hand there, written out, so the mix turns the hand from the cut's frame to it.
# Left free, the hand took its frame from the forearm all the way, and the forearm, coming from behind his back, passed through pointing
# straight across his body, where that frame has no direction: the hand turned 135 degrees in a frame.
FC_FLICK = FC_CUT.set(pelr=(0, 12, 0), cher=(-5, 10, 0), hedr=(5, -12, 0), rh=(-3.0, 7.5, 2.5), rel=(-1, .2, -.3), **blade((-.6, -.6, .4)), lh=(2.2, 9.8, 2.8),
                      lfing=(-.22, .2, .96), lpalm=(-.97, -.15, -.19))


def finisher_cut():
    """the killing cut, from where the disarm leaves him: turned AWAY degrees from the demon (the start is the disarm's last pose turned
    by it), spinning on round the same way to face it as he cuts; every later key is turned by AWAY too, so the spin's end, AWAY + (360 -
    AWAY), squares him to the demon"""
    T = total('finisher_cut'); back = 360. - AWAY; t = lambda p: turn_pose(p, AWAY)
    L0 = xz(STANCE, 'lf'); R0 = turned_spot(xz(STANCE, 'rf'), L0, AWAY)
    L = [Plant(0, .02, L0, STANCE.lft[0] + AWAY, y=PIVOT), Plant(.12, T, xz(STANCE, 'lf'), STANCE.lft[0] + 360.)]
    R = [Plant(0, .0, R0, STANCE.rft[0] + AWAY), Plant(.1, T, xz(STANCE, 'rf'), STANCE.rft[0] + 360.)]
    return row('finisher_cut', 'finisher_cut', "the killing cut: spinning back, a flat reverse cut at the demon's neck, held past it, then the blade flicked clean", t(F_AWAY),
               dict(cut=[(1, t(FC_CUT), 'linear')], recover=[(.4, t(FC_CUT), 'linear'), (.8, t(FC_FLICK), 'out'), (1, t(STANCE), 'smooth')]),
               hit=('cut', .5), face=FACE, spin=back, turn=('cut', 'recover'), feet=footwork(0, L, R, lift=.8))


# ---- the stagger ------------------------------------------------------------------------------------------------------------------

def struck(d):
    """the film's STRUCK turned to where the blow came from (f bends him back, b forward), the sword kept in hand"""
    o = dict(f=(0, -16, 0), b=(0, 24, 0))[d]; base = CA.STRUCK_PAST if d == 'f' else CA.STRUCK
    p = base.set(cher=tuple(np.add(base.cher, o if d == 'b' else (0, 0, 0))), pelr=tuple(np.multiply(o, .5)) if d == 'b' else base.pelr)
    return p.set(rh=(-3.6, 9.0, -.6), rhand='grip', rel=(-.6, -.3, -.7), **blade((-.6, .3, .6)), lh=(3.4, 9.8, -1.2), lhand='open', lf=STANCE.lf, rf=STANCE.rf, lft=STANCE.lft, rft=STANCE.rft)


def stagger(d):
    T, D = total('stagger'), .5; away = DIRS[d] + 180.; a = away
    L = [Plant(0, .12, xz(STANCE, 'lf'), STANCE.lft[0]), Plant(.3, T, along(xz(STANCE, 'lf'), a, D), STANCE.lft[0])]
    R = [Plant(0, .3, xz(STANCE, 'rf'), STANCE.rft[0]), Plant(.46, T, along(xz(STANCE, 'rf'), a, D), STANCE.rft[0])]
    if d == 'f': L, R = [Plant(0, .3, xz(STANCE, 'lf'), STANCE.lft[0]), Plant(.46, T, along(xz(STANCE, 'lf'), a, D), STANCE.lft[0])], \
                       [Plant(0, .12, xz(STANCE, 'rf'), STANCE.rft[0]), Plant(.3, T, along(xz(STANCE, 'rf'), a, D), STANCE.rft[0])]
    return row('stagger', f'stagger_{d}', 'a heavy blow from front or back: snap to STRUCK, one catching step, sword kept', STANCE,
               dict(hit=[(.6, struck(d), 'out')], recover=[(.4, struck(d).mix(STANCE, .5), 'smooth'), (1, STANCE, 'smooth')]), hit=None, face=HURT,
               dir=a % 360 if a % 360 <= 180 else a % 360 - 360, root=ease_law(D, T, .08, .5), feet=footwork(a, L, R, lift=.8))


# ---- reactions authored on the rig (MotionBricks cannot hang him from a fist or kip him up) ---------------------------------------

LX_DOWN = RK.K_DOWN.set(rh=(-2.6, 1.0, .5), rhand='grip', rel=(-.6, .6, 0), **blade((0, 0, 1)), lhand='open')
GR_LIFT = STANCE.set(pel=(0, 11.6, .2), pelr=(0, -4, 0), cher=(0, -8, 0), hedr=(0, -16, 0), lh=(.5, 14.2, 1.8), rh=(-.5, 14.2, 1.8), lhand='grip',
                     rel=(-1, -.6, -.2), lel=(1, -.6, -.2), **blade((0, -1, .1)), lf=(.7, 4.3, .4), rf=(-.7, 4.0, -.2), lft=(8, 50), rft=(-8, 55),
                     lkn=(.1, 0, 1), rkn=(-.1, 0, 1))
GR_KICK1 = GR_LIFT.set(pelr=(0, 6, 0), lf=(.8, 5.4, 2.0), rf=(-.7, 3.9, -.8), lft=(8, 20), rft=(-8, 60))
GR_KICK2 = GR_LIFT.set(pelr=(0, 2, 0), lf=(.7, 3.9, -.6), rf=(-.8, 5.2, 1.8), lft=(8, 60), rft=(-8, 20))
def forward(p, dz):
    """the pose moved dz units forward: the root carries what the hips travel, so a one-shot's hips end where they start"""
    m = lambda v: None if v is None else (v[0], v[1], v[2] + dz)
    return p.set(pel=m(p.pel), lh=m(p.lh), rh=m(p.rh), lf=m(p.lf), rf=m(p.rf))


GR_FLUNG = RK.K_FALL.set(rh=(-4.2, 11.6, -2.6), rhand='grip', **blade((-.6, .6, -.4)))
GR_BACK = (STANCE.pel[2] - GR_FLUNG.pel[2]) * K                # metres the throw carries his hips back
GRABBED = row('grabbed', 'grabbed', 'lifted by the throat and thrown by a brute', STANCE,
              dict(held=[(.15, GR_LIFT, 'out'), (.4, GR_KICK1, 'smooth'), (.65, GR_KICK2, 'smooth'), (.9, GR_KICK1, 'smooth'), (1, GR_LIFT, 'smooth')],
                   thrown=[(.4, forward(GR_LIFT.mix(GR_FLUNG, .5).set(pel=(0, 10.4, -.8)), .8), 'linear'), (1, forward(GR_FLUNG, GR_BACK / K), 'out')]),
              hit=None, face=HURT, plant=False, dir=180., root=ease_law(GR_BACK, total('grabbed'), at_('grabbed', 'thrown', 0)))

GU_ROLL = Pose(pel=(0, 3.0, -1.2), pelr=(0, -130, 0), cher=(0, 10, 0), hedr=(0, 40, 0), lf=(.8, 5.6, -1.0), rf=(-.8, 5.8, -.8), lkn=(.2, -.3, 1), rkn=(-.2, -.3, 1),
               lft=(8, 30), rft=(-8, 30), lh=(2.2, .9, -4.6), rh=(-2.2, 1.0, -4.6), lhand='flat', rhand='grip', lpalm=(0, -1, 0), **blade((-.3, 0, 1)))
GU_SPRING = STANCE.set(pel=(0, 6.4, .2), pelr=(0, 34, 0), cher=(0, 18, 0), hedr=(0, -24, 0), lf=(1.0, 1.6, 1.4), rf=(-1.0, 1.3, -.6), lft=(8, 20), rft=(-20, 20),
                       rh=(-2.6, 7.4, 2.6), lh=(2.6, 8.0, 2.4))


def tucked(a, b, t):
    """arc_mix(a, b, t) with each leg swung round its hip in the pelvis's frame: the ankle's and the knee's directions from the hip, as the
    pelvis sees them, slerped from a's to b's, and the ankle's reach eased.  arc_mix mixes the ankles straight and the knees' directions in
    the figure's frame, which holds while the pelvis keeps its pitch; as the kip turns it over, the ankles went through the hips and the
    knees folded shut and flipped."""
    p = arc_mix(a, b, t); Ua, Ub, Up = solved(a), solved(b), BODY.solve(p); Pa, Pb, Pp = (np.asarray(U['Bp']) for U in (Ua, Ub, Up)); k = {}
    for s, (hp, kn, an) in (('l', (10, 11, 12)), ('r', (14, 15, 16))):
        da, db = Pa @ (Ua['J'][an] - Ua['J'][hp]), Pb @ (Ub['J'][an] - Ub['J'][hp]); g = RT.nz(slerp_v(da, db, t))
        e = slerp_v(Pa @ (Ua['J'][kn] - Ua['J'][hp]), Pb @ (Ub['J'][kn] - Ub['J'][hp]), t); r = np.linalg.norm(da) + (np.linalg.norm(db) - np.linalg.norm(da)) * t
        k[s + 'f'] = tuple(float(x) for x in Up['J'][hp] + Pp.T @ (g * r)); k[s + 'kn'] = tuple(float(x) for x in e - g * (e @ g))
    return p.set(**k)


# The roll to the spring passes through two tucks, at the frames where the spring's ease had reached a third and seven tenths of the way.
GET_UP = row('get_up', 'get_up', 'a kip up: from the back, a roll onto the shoulders and a spring to the feet', LX_DOWN,
             dict(rise=[(.3, GU_ROLL, 'smooth'), (.37, tucked(GU_ROLL, GU_SPRING, .33), 'linear'), (.48, tucked(GU_ROLL, GU_SPRING, .7), 'linear'),
                        (.7, GU_SPRING, 'out'), (1, STANCE, 'smooth')]), hit=None, face=SET, plant=False)

LS_KNEEL = CA.PZ.KNEEL.set(pelr=(0, 8, 0), cher=(0, 20, 0), hedr=(0, -22, 0), rh=(-2.5, 4.0, 2.0), rhand='grip', rel=(-1, .2, -.3), **blade((0, -1, .15)),
                           lh=(1.8, .95, 2.6), lhand='flat', lpalm=(0, -1, 0), lfing=(0, 0, 1), lel=(1, .2, -.3))
LAST_STAND = row('last_stand', 'last_stand', 'dropped to one knee, the sword planted, his free hand on the ground: the guard rises from here', STANCE,
                 dict(down=[(1, LS_KNEEL, 'out')]), hit=None, face=HURT)


def rows():
    return ([f(d) for f in (strike1, strike2, strike3, strike4) for d in ('f', 'l', 'r', 'b')] + [CHARGE, heavy(), heavy_full(), GUARD, BLOCK, GUARD_HIT, guard_break(),
            DEFLECT, riposte()] + [evade(d) for d in ('f', 'b', 'l', 'r')] + [EVADE_STRIKE, SLIDE_SWEEP, LUNGE, REKHA, finisher(), finisher_cut()] + [stagger(d) for d in ('f', 'b')] + [GRABBED, GET_UP, LAST_STAND])


ROWS = rows()
