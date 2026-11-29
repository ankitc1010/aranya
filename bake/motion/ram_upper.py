"""Ram's upper-body bow set: poses and clips the runtime lays over any legs (strafing, crouching, sliding).

Each clip is a full-body clip on a fixed neutral stance facing +z (LEGS); the runtime keeps the arms, hands, fingers, gear bones and a
share of the spine and chest.  Unlike cast.archer_motions, the pelvis faces forward and the arrow flies along +z, because the legs
carry the facing.

The aim is the film's archer (lau.poses.archer) carried onto a forward-facing pelvis.  Everything the film places relative to the
arrow (the head, the string hand's anchor at the chin, both hands' frames, the elbow poles) is turned rigidly from the film's arrow
onto ours; only the chest is new, turned TWIST degrees toward side-on and bowed by a share of the pitch.  The bow hand then sits on
the arrow's line where the straight left arm reaches it, so the arrow (bow grip minus nock, as props.bow_frames reads it) points
exactly along the aim.

    flock ~/Projects/Games/.gpu.lock ~/Projects/Movies/ramayana/.mm/env/bin/python bake/motion/ram_upper.py <clip> [n] [front|side|both]

draws n frames of a clip with the film engine beside the film's own archer (bake/out/motion/upper_<clip>.png)."""
import os, sys, math
from dataclasses import dataclass, astuple, fields
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.dirname(HERE))
import cast as CA, props as PP
from film import PZ, Pose, Face
from skeleton import slerp
from lau.rig import solve, DIM, nz, Rx, Ry

Y = np.array([0., 1, 0])
LEGS = dict(pel=(0, 8.2, 0), pelr=(0, 0, 0), lf=(1.05, .75, .2), rf=(-1.05, .75, -.2), lkn=(.15, 0, 1), rkn=(-.15, 0, 1), lft=(12, 0), rft=(-12, 0))
TWIST = 55.                  # degrees the chest turns toward side-on against the pelvis at the aim
BOW_SHARE = .6               # share of the aim pitch the chest bows by; the arms and head take the rest
REACH = .998                 # the bow arm's reach at full draw, as a share of its length (the film's is straight, .9995)
HS = DIM['hand']


def euler(R):
    """(yaw, pitch, roll) in degrees with lau.rig.eul(yaw, pitch, roll) == R"""
    return (math.degrees(math.atan2(R[0, 2], R[2, 2])), math.degrees(math.asin(-max(-1., min(1., R[1, 2])))), -math.degrees(math.atan2(R[1, 0], R[1, 1])))


def frame(fwd):
    """columns: the arrow's right, up and forward"""
    f = nz(fwd); u = nz(Y - f * (Y @ f)); return np.stack([np.cross(u, f), u, f], 1)


def rebase(p, legs=LEGS):
    """p on the neutral legs, its upper body carried rigidly with the pelvis: every upper-body bone keeps its rotation against the
    pelvis, so the runtime's upper layer reads the same pose"""
    R0 = np.asarray(solve(p)['Bp']).T; R1 = np.asarray(solve(Pose(**legs))['Bp']).T; R = R1 @ R0.T
    o0, o1 = np.asarray(p.pel, float), np.asarray(legs['pel'], float)
    pt = lambda v: None if v is None else tuple(R @ (np.asarray(v, float) - o0) + o1)
    dr = lambda v: None if v is None else tuple(R @ np.asarray(v, float))
    return p.set(**legs, lh=pt(p.lh), rh=pt(p.rh), lel=dr(p.lel), rel=dr(p.rel), lfing=dr(p.lfing), rfing=dr(p.rfing), lpalm=dr(p.lpalm), rpalm=dr(p.rpalm))


REST = rebase(CA.idle(0))


def _quiver():
    """the quiver in the chest's frame as the idle wears it, so it turns with a twisted chest (props.quiver keeps it upright)"""
    U = solve(CA.idle(0)); return np.linalg.inv(PP.chest_frame(U)) @ PP.quiver(U)


QUIVER = _quiver()


def gear(**k): return dict(quiver=QUIVER, **k)


def _film():
    """the film's archer at full draw: its arrow frame, and what it places relative to the arrow"""
    p = PZ.archer(1.); U = solve(p); G = PP.palm_point(U, 'L', .0, .62, .30); N = PP.palm_point(U, 'R', .22, .95, .34)
    return dict(pose=p, A=frame(G - N), head=np.asarray(U['Bh']).T, nock=N - U['J'][3])


FILM = _film()


def offsets(p):
    """the bow grip (props.bow_frames) and the nock (string hand) points of a pose's hands, from their wrists"""
    yl = nz(p.lfing); zl = nz(np.asarray(p.lpalm) - yl * (yl @ p.lpalm))
    yr = nz(p.rfing); zr = nz(np.asarray(p.rpalm) - yr * (yr @ p.rpalm))
    return HS * (.62 * yl + .30 * zl), HS * (.22 * np.cross(yr, zr) + .95 * yr + .34 * zr)


@dataclass(frozen=True)
class Shot:
    """an arrow on the string: a point on its line, its pitch (degrees, up positive; it flies along +z), where the bow grip and the
    nock sit along the line from that point, and the chest's turn toward side-on"""
    at: tuple
    pitch: float
    grip: float
    nock: float
    twist: float

    def mix(self, o, u): return Shot(*[tuple((1 - u) * np.asarray(a) + u * np.asarray(b)) if isinstance(a, tuple) else (1 - u) * a + u * b for a, b in zip(astuple(self), astuple(o))])


def direction(pitch): r = math.radians(pitch); return np.array([0., math.sin(r), math.cos(r)])


def body(pitch, twist):
    """the film's archer's upper body turned onto an arrow at `pitch`: the chest turned `twist` toward side-on and bowed by a share of
    the pitch, the head and both hands' frames carried rigidly with the arrow, the elbow poles with the chest (hands unplaced)"""
    f = FILM; fp = f['pose']; Q = frame(direction(pitch)) @ f['A'].T; C = Rx(-BOW_SHARE * pitch); cr = C @ Ry(-twist); Qc = C @ frame((0, 0, 1)) @ f['A'].T
    q = lambda M, v: tuple(M @ np.asarray(v, float))
    return Pose(**LEGS, cher=euler(cr), hedr=euler(cr.T @ Q @ f['head']), shrug=fp.shrug, lhand=fp.lhand, rhand=fp.rhand, lfing=q(Q, fp.lfing), lpalm=q(Q, fp.lpalm),
                rfing=q(Q, fp.rfing), rpalm=q(Q, fp.rpalm), lel=q(Qc, fp.lel), rel=q(Qc, fp.rel)), Q


def shot_pose(s):
    """the pose that holds Shot s: the bow grip and the nock both on the arrow's line, so the arrow points exactly along it"""
    p, _ = body(s.pitch, s.twist); d = direction(s.pitch); ol, orr = offsets(p); at = np.asarray(s.at, float)
    return p.set(lh=tuple(at + d * s.grip - ol), rh=tuple(at + d * s.nock - orr))


def aim_shot(pitch, twist=TWIST):
    """full draw: the nock at the film's anchor (the string hand at the chin, carried with the head) and the bow where the left arm,
    REACH straight, meets the arrow's line"""
    p, Q = body(pitch, twist); U = solve(p); d = direction(pitch); ol, _ = offsets(p)
    nock = U['J'][3] + Q @ FILM['nock']; a = nock - ol - U['J'][4]; ad = a @ d; r = REACH * (DIM['up'] + DIM['fore'])
    return Shot(tuple(nock), pitch, -ad + math.sqrt(ad * ad - a @ a + r * r), 0., twist)


def aim(pitch): return shot_pose(aim_shot(pitch))


def arrow_of(pose):
    """the arrow's direction (figure space) as the bake places it"""
    return PP.bow_frames(solve(pose), dict(bow='drawn'))[3]


# ---------------------------------------------------------------- hands placed by what they hold

def explicit(p):
    """p with each hand's frame written out (fingers, palm), so blending toward another pose turns the hand rather than switching it"""
    U = solve(p); L, R = np.asarray(U['BL']), np.asarray(U['BR'])
    return p.set(lfing=tuple(L[1]), lpalm=tuple(L[2]), rfing=tuple(R[1]), rpalm=tuple(R[2]))


def hold_bow(p, grip, bow, G):
    """the left hand placed so the bow, gripped G (its rotation in the hand bone's frame), sits at `grip` turned by `bow` (3x3)"""
    H = np.asarray(bow, float) @ G.T; return p.set(lh=tuple(np.asarray(grip, float) - HS * (.62 * H[:, 1] + .30 * H[:, 2])), lfing=tuple(H[:, 1]), lpalm=tuple(H[:, 2]))


def hold_arrow(p, nock, aim, up):
    """the string hand placed so the arrow it holds (props.held_arrow) has its nock at `nock` and points along `aim`"""
    a, u = PP.HELD; L = np.stack([a, u, np.cross(a, u)], 1); aim = nz(aim); up = nz(np.asarray(up, float) - aim * (aim @ up))
    M = L @ np.stack([aim, up, np.cross(aim, up)], 1).T
    return p.set(rh=tuple(np.asarray(nock, float) - HS * (.22 * M[0] + .95 * M[1] + .34 * M[2])), rfing=tuple(M[1]), rpalm=tuple(M[2]))


def axes(y, z):
    """a rotation whose y and z axes point along y and z (z made square to y)"""
    y = nz(np.asarray(y, float)); z = np.asarray(z, float); z = nz(z - y * (y @ z)); return np.stack([np.cross(y, z), y, z], 1)


def grip_of(pose, state):
    """the bow's rotation in the left hand bone's frame, as props places it in that gear state"""
    U = solve(pose); return PP.hand_rot(U, 'L').T @ PP.bow_frames(U, state)[0][:3, :3]


QUIVER_TOP = 3.2             # film units up the quiver's axis from its origin to where the hand takes an arrow by the nock


def from_quiver(p):
    """p with the string hand at the quiver's mouth taking an arrow by its nock, the arrow still pointing down into the quiver"""
    F = PP.chest_frame(solve(p)) @ QUIVER
    return hold_arrow(p, F[:3, :3] @ (0, QUIVER_TOP, 0) + F[:3, 3], -F[:3, 1], F[:3, 2]).set(rel=(-1., .6, .2))


# ---------------------------------------------------------------- keys

def blend(ps, ws):
    """the weighted sum of poses (weights add to 1); a name or a missing value comes from the heaviest pose"""
    top = ps[int(np.argmax(ws))]; d = {}
    for f in fields(Pose):
        vs = [getattr(q, f.name) for q in ps]
        if f.name == 'ext': d['ext'] = getattr(top, 'ext'); continue
        if any(v is None or isinstance(v, str) for v in vs): d[f.name] = getattr(top, f.name); continue
        d[f.name] = tuple(sum(w * np.asarray(v, float) for w, v in zip(ws, vs)))
    return Pose(**d)


def smooth(x): x = max(0., min(1., x)); return x * x * (3 - 2 * x)


def spline(K, s):
    """the pose at s seconds through keys K = [(seconds, pose or fn[, 'stop'])].  Poses join by a Catmull-Rom spline that passes through
    each key; it stops at the ends, at a key marked 'stop', and next to a procedural stretch.  A key whose value is fn(u) is procedural:
    from the key before it to it, the pose is fn(u) with u easing from 0 to 1, and fn(1) is its pose."""
    ts = [k[0] for k in K]; fn = [callable(k[1]) for k in K]; P = [k[1](1.) if f else k[1] for k, f in zip(K, fn)]
    stop = [i == 0 or i == len(K) - 1 or 'stop' in k[2:] or fn[i] or fn[i + 1] for i, k in enumerate(K)]
    if s <= ts[0]: return P[0]
    i = next((j for j in range(len(K) - 1) if s <= ts[j + 1]), len(K) - 2); u = min(1., (s - ts[i]) / (ts[i + 1] - ts[i]))
    if fn[i + 1]: return K[i + 1][1](smooth(u))
    h00, h10, h01, h11 = 2 * u ** 3 - 3 * u ** 2 + 1, u ** 3 - 2 * u ** 2 + u, -2 * u ** 3 + 3 * u ** 2, u ** 3 - u ** 2
    h = ts[i + 1] - ts[i]; a = 0. if stop[i] else h / (ts[i + 1] - ts[i - 1]); b = 0. if stop[i + 1] else h / (ts[i + 2] - ts[i])
    ps = [P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, len(P) - 1)]]
    return blend(ps, [-h10 * a, h00 - h11 * b, h01 + h10 * a, h11 * b])


def steps(G, s):
    """the gear state at s seconds: G = [(from seconds, state or fn(s) -> state)], each holding until the next"""
    g = next(g for t, g in reversed(G) if s >= t - 1e-9) if s >= G[0][0] else G[0][1]; return g(s) if callable(g) else g


@dataclass(frozen=True)
class Clip:
    """one row of the set: its keys, gear and events in seconds (a Motion's events are fractions of the clip; the sidecar writes seconds)"""
    name: str
    seconds: float
    keys: list
    gear: list
    events: dict
    face: Face
    note: str

    def motion(self):
        T = self.seconds; K, G = self.keys, self.gear
        return CA.Motion(self.name, lambda t: spline(K, t * T), T, face=self.face, source='authored', events={k: v / T for k, v in self.events.items()}, note=self.note,
                         gear=lambda t: steps(G, t * T))


# ---------------------------------------------------------------- the set

NOCK_PULL = 1.3              # film units from the nock to the bow grip with the arrow just nocked
REST = explicit(REST)
G_IDLE = grip_of(CA.idle(0), dict(bow='hand'))        # the bow in the idle's hand: every clip starts and ends holding it so
FULL = aim_shot(0.)
G_FIST = grip_of(shot_pose(FULL), dict(bow='drawn'))  # the archer's fist round the grip, the bow along the line of the knuckles
NOCKED = Shot(tuple(np.asarray(FULL.at) + (.5, -.6, 0)), 0., 3.6, 3.6 - NOCK_PULL, 20.)     # bow drawn in to the chest, the arrow just on the string
LOW = Shot((-1.3, 10.6, .6), 0., 4.3, .3, 35.)       # the quick draw's hip shot: a short pull, the arrow at the waist
LOW_NOCK = Shot(LOW.at, 0., 3.6, 3.6 - NOCK_PULL, 25.)


def pull(a, b): return lambda u: shot_pose(a.mix(b, u))


def loosed(s, back=1.2):
    """the string let go: the string hand flies back `back` units along the arrow and opens"""
    return shot_pose(Shot(s.at, s.pitch, s.grip, s.nock - back, s.twist)).set(rhand='relax')


def bow_rot(pose, state): return PP.bow_frames(solve(pose), state)[0][:3, :3]


def turn_bow(K, R0, R1, t0, t1, **k):
    """the bow carried from rotation R0 to R1 (figure space) between t0 and t1 seconds, eased, however the hand turns on the way: the
    hand loosens round the grip as the idle's does, rather than wrenching the bow round with it"""
    return lambda s: gear(bow='rigid', grip=PP.hand_rot(solve(spline(K, s)), 'L').T @ slerp(R0, R1, smooth((s - t0) / (t1 - t0))), **k)


def two_hands(p, grip, bow, G, along=2.2):
    """both hands on the bow as on a staff: the left at `grip`, the right `along` units down the lower limb, its grip the left's mirror"""
    p = hold_bow(p, grip, bow, G); b = np.asarray(bow, float)[:, 1]; S = np.eye(3) - 2 * np.outer(b, b)
    f, m = S @ np.asarray(p.lfing), S @ np.asarray(p.lpalm); at = np.asarray(grip, float) - b * along
    return p.set(rh=tuple(at - HS * (.62 * f + .30 * m)), rfing=tuple(f), rpalm=tuple(m), rhand='grip')


def clips():
    nocked, full, low_nock, low = (shot_pose(x) for x in (NOCKED, FULL, LOW_NOCK, LOW))
    drawn, snap = (lambda **k: gear(bow='drawn', **k)), (lambda t0, t1: lambda s: gear(bow='drawn', release=smooth((s - t0) / (t1 - t0))))
    rigid = lambda G: lambda s: gear(bow='rigid', grip=G)
    R_REST = bow_rot(REST, dict(bow='rigid', grip=G_IDLE)); R_NOCK, R_LOW_NOCK = bow_rot(nocked, dict(bow='drawn')), bow_rot(low_nock, dict(bow='drawn'))
    loose_full, loose_low = loosed(FULL), loosed(LOW, .8)

    draw = [(0., REST), (.08, from_quiver(REST.mix(nocked, .45))), (.16, nocked), (.46, pull(NOCKED, FULL))]
    release = [(0., full), (.06, loose_full, 'stop'), (.2, from_quiver(loose_full.mix(nocked, .5))), (.34, nocked)]
    quick = [(0., REST), (.06, from_quiver(REST.mix(low_nock, .4))), (.11, low_nock), (.16, pull(LOW_NOCK, LOW)), (.22, loose_low, 'stop'),
             (.36, from_quiver(loose_low.mix(low_nock, .5))), (.5, low_nock)]
    R_LOOSE, R_LOW_LOOSE = bow_rot(loose_full, dict(bow='drawn')), bow_rot(loose_low, dict(bow='drawn'))

    G = G_FIST
    up = lambda y, z: axes(y, z)
    wind = hold_bow(REST.set(cher=(-35, 6, -3), hedr=(28, -4, 0), lel=(0, -.3, 1), rh=(-2.6, 9.5, -.6), rhand='fist'), (-1.9, 11.4, 1.9), up((-.25, 1, -.15), (1, 0, .25)), G)
    hit = hold_bow(REST.set(cher=(0, 2, 0), hedr=(0, 0, 0), lel=(.4, -1, 0), rh=(-2.4, 10., -1.), rhand='fist'), (.9, 12.3, 5.3), up((0, 1, 0), (1, 0, 0)), G)
    follow = hold_bow(REST.set(cher=(35, 0, 3), hedr=(-20, 0, 0), lel=(.3, -1, -.3), rh=(-2.2, 10.2, -.4), rhand='fist'), (4.8, 12.2, 2.0), up((.15, 1, 0), (.6, 0, -.8)), G)
    staff = [(0., REST), (.1, wind), (.16, hit), (.22, follow), (.47, REST)]
    low2 = two_hands(REST.set(cher=(-25, 18, -4), hedr=(20, -10, 0), lel=(.3, -.5, 1)), (-.6, 8.6, 3.2), up((1, 0, 0), (0, .2, 1)), G)
    mid2 = two_hands(REST.set(cher=(-5, -2, 0), hedr=(5, 0, 0), lel=(.6, -1, 0)), (.3, 12.6, 4.4), up((1, 0, 0), (0, .6, .8)), G)
    top2 = two_hands(REST.set(cher=(5, -14, 0), hedr=(0, -12, 0), lel=(1, -.2, 0)), (.6, 16.6, 2.0), up((1, 0, 0), (0, 1, -.3)), G)
    staff2 = [(0., REST), (.12, low2), (.18, mid2), (.24, top2), (.54, REST)]
    R = lambda q: bow_rot(q, dict(bow='rigid', grip=G))
    return [
        Clip('draw', .46, draw,
             [(0., turn_bow(draw, R_REST, R_NOCK, 0., .16)), (.08, turn_bow(draw, R_REST, R_NOCK, 0., .16, arrow='hand')), (.16, drawn(arrow=True))],
             {'raise': 0., 'pull': .16, 'full': .46}, CA.DRAW,
             'from the bow at the side: the string hand takes an arrow from the quiver and nocks it as the bow comes up (raise), then push-pull to full draw at pitch 0, the chest turning to %g degrees; ends on the aim sweep\'s pitch-0 pose' % TWIST),
        Clip('release', .34, release,
             [(0., snap(0., .06)), (.06, turn_bow(release, R_LOOSE, R_NOCK, .06, .34)), (.2, turn_bow(release, R_LOOSE, R_NOCK, .06, .34, arrow='hand')), (.34, drawn(arrow=True))],
             dict(loose=0., nock=.06, release=0.), CA.LOOSE,
             'from full draw at pitch 0: the string snaps forward and the arrow leaves (loose), then the string hand goes back to the quiver and nocks the next arrow as the bow comes in to the chest (nock); ends on draw at 0.16 s, the start of its pull'),
        Clip('quick_draw', .5, quick,
             [(0., turn_bow(quick, R_REST, R_LOW_NOCK, 0., .11)), (.06, turn_bow(quick, R_REST, R_LOW_NOCK, 0., .11, arrow='hand')), (.11, drawn(arrow=True)), (.16, snap(.16, .22)),
              (.22, turn_bow(quick, R_LOW_LOOSE, R_LOW_NOCK, .22, .5)), (.36, turn_bow(quick, R_LOW_LOOSE, R_LOW_NOCK, .22, .5, arrow='hand')), (.5, drawn(arrow=True))],
             dict(snap=0., loose=.16, nock=.22, release=.16), CA.AIM,
             'a hip shot: the bow snaps up to waist height as the string hand brings an arrow from the quiver and pulls it short (snap), lets go (loose) and nocks the next arrow at the waist (nock); the arrow flies along +z at pitch 0'),
        Clip('staff', .47, staff,
             [(0., turn_bow(staff, R_REST, R(wind), 0., .1)), (.1, rigid(G)), (.22, turn_bow(staff, R(follow), R_REST, .22, .47))],
             dict(windup=0., active=.1, recover=.22, hit=.1), CA.AIM,
             'the bow swung as a staff, a flat backhand: the bow hand cocks across the chest (windup), sweeps it upright through the front and out to the left at shoulder height (active), and lowers it to the side (recover); the bow in the archer\'s fist from windup to recover'),
        Clip('staff2', .54, staff2,
             [(0., turn_bow(staff2, R_REST, R(low2), 0., .12)), (.12, rigid(G)), (.24, turn_bow(staff2, R(top2), R_REST, .24, .54))],
             dict(windup=0., active=.12, recover=.24, hit=.12), Face(frown=.4, mouth=.6, teeth=.5),
             'the finisher: both hands take the bow like a staff low on the right (windup), swing it up through the front to overhead (active), and bring it down to the side (recover)'),
    ]


def motions():
    return [c.motion() for c in clips()] + [CA.Motion('aim', lambda t: aim(-60 + 120 * t), 24 / 60, face=CA.AIM, source='authored', gear=lambda t: gear(bow='drawn', arrow=True),
                      link=dict(aimPitchDeg=[-60, 60]),
                      note="a pose sweep, not a timed clip: frame k is the full-draw aim at pitch -60 + 5k degrees; the film's archer turned onto a forward pelvis, the chest %g degrees toward side-on" % TWIST)]


VIEWS = dict(front=(0, 0, 1), left=(1, 0, 0), shoulder=(-.35, .3, -1), top=(.05, 1, .3))   # shoulder: behind his right shoulder, as the game's camera


def film_strip(name, n=8, views=('left', 'shoulder'), s0=0., s1=None, w=220, h=300):
    """n frames of a clip from s0 to s1 seconds drawn by the film engine with its gear, one row per view, after the film's archer"""
    m = next(m for m in motions() if m.name == name); ts = np.linspace(s0, m.period if s1 is None else s1, n) / m.period
    return sheet({f'{name} {t * m.period:.3f}s': (m.at(t), m.gear(t)) for t in ts}, name, views, w, h, per_row=True)


def sheet(poses, name, views=('front', 'left', 'shoulder'), w=300, h=380, ref=True, per_row=False):
    """film renders of {label: (pose, gear)} from each view, after the film's own archer turned -90 degrees as the bake turns its bow
    clips (so its arrow also flies along +z); writes bake/out/motion/upper_<name>.png, one pose a row"""
    import proof as PF
    from PIL import Image, ImageDraw
    from film import Face
    from chars import rama as RA
    at, half, dist = np.array([0., 9.6, 1.]), 9.8, 130.; fov = math.degrees(2 * math.atan(half / dist))
    cs = [dict(name=v, eye=tuple(at + nz(np.array(VIEWS[v], float)) * dist), at=tuple(at), fov=fov) for v in views]
    rows = ([('film archer (turn -90)', PZ.archer(1.), dict(bow='drawn', arrow=True), -90.)] if ref else []) + [(k, p, g, 0.) for k, (p, g) in poses.items()]
    shape = (len(rows), len(cs)) if not per_row else (len(cs), len(rows))
    im = Image.new('RGB', (shape[1] * w, shape[0] * h), (237, 232, 219)); dr = ImageDraw.Draw(im)
    for r, (label, pose, g, yaw) in enumerate(rows):
        for c, ((rgba, _), cam) in enumerate(zip(PF.film(RA.EXILE, pose, yaw, Face(), cs, PF.light(), (PP.ARCHER, g), W=w, H=h), cs)):
            x, y = (c * w, r * h) if not per_row else (r * w, c * h)
            im.paste(Image.fromarray((PF.over(rgba) * 255).astype(np.uint8)), (x, y)); dr.text((x + 6, y + 6), f'{label}  {cam["name"]}', fill=(30, 20, 30))
    path = os.path.abspath(os.path.join(HERE, '..', 'out', 'motion', f'upper_{name}.png')); os.makedirs(os.path.dirname(path), exist_ok=True); im.save(path); print(path); return path


if __name__ == '__main__':
    a = sys.argv[1:]
    film_strip(a[0], int(a[1]) if len(a) > 1 else 8, tuple(a[2].split(',')) if len(a) > 2 else ('left', 'shoulder'), *map(float, a[3:5]))
