"""Moves made with MotionBricks on the film's rig.

A move starts from the film's own poses (the context), asks MotionBricks for the motion toward targets placed where the move
should go (root-only targets for locomotion, film key poses for one-shots), and retargets every generated frame back onto the film's
rig.  The result is a cast.Motion, so the bake samples, plants and writes it like any other clip.

Generations are cached under bake/out/motion/<name>.npz by a hash of their inputs: the model is deterministic (argmax token
sampling, one ONNX thread), so a rebake reuses them."""
import os, sys, math, hashlib, json
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(os.path.join(os.path.dirname(os.path.dirname(HERE)), '.motion', 'venv', 'lib', 'python3.12', 'site-packages'))   # onnxruntime only
import mb, retarget as RT
from cast import Motion

CACHE = os.path.join(os.path.dirname(HERE), 'out', 'motion')
DT = 1. / mb.FPS


def _session():
    import onnxruntime as ort
    if mb._SESSION is None:
        o = ort.SessionOptions(); o.intra_op_num_threads = 1; o.inter_op_num_threads = 1
        mb._SESSION = ort.InferenceSession(mb.ONNX, o, providers=['CPUExecutionProvider'])
    return mb._SESSION


def _key(*parts):
    h = hashlib.sha256()
    for p in parts: h.update(np.ascontiguousarray(np.asarray(p, float)).tobytes() if not isinstance(p, str) else p.encode())
    return h.hexdigest()[:16]


def generate(context, targets, tokens=range(8, 15), fix=True):
    """mb.generate, cached on disk"""
    flat = [np.concatenate([p.R.ravel(), p.hips]) for p in context]
    for t in targets: flat.append(np.concatenate([t.pose.R.ravel(), t.pose.hips, [t.body]]) if t.pose is not None else np.concatenate([t.root, [t.face]]))
    k = _key(*flat, list(tokens), [fix]); path = os.path.join(CACHE, 'gen', k + '.npz')
    if os.path.exists(path):
        d = np.load(path, allow_pickle=False); return mb.Clip(d['R'], d['hips'], d['contacts'], int(d['tokens']))
    c = mb.generate(context, targets, tokens, fix, sess=_session())
    os.makedirs(os.path.dirname(path), exist_ok=True); np.savez(path, R=c.R, hips=c.hips, contacts=c.contacts, tokens=c.tokens); return c


def context(body, at, t1, period, root=(0., 0., 0.)):
    """four SOMA poses of a film pose function at 30 Hz ending at t1 (seconds into a clip of `period` seconds, looped)"""
    return [RT.soma_of(body, at(((t1 - (3 - i) * DT) / period) % 1.), root) for i in range(4)]


def steady(body, ctx, vel, face, seconds, lead=.8, play=.4, height=None, stance=None):
    """continuous locomotion as Scene Preview runs it: each generation aims at four root-only targets `lead` seconds ahead along
    vel (m/s, world xz), facing `face` degrees, plays `play` seconds, and the last four poses played are the next context.
    height pins the targets' hips height (metres), else each takes the last context pose's: the model drifts up out of a crouch
    when every target copies the height it drifted to.  stance: a film Pose whose body every target takes, carried along the
    velocity (a crouch: root-only targets let the model stand up).  Returns (R, hips, contacts) at 30 Hz, the context's last
    frame first."""
    R, H, C = [ctx[-1].R], [ctx[-1].hips], [np.ones(4)]
    v = np.array([vel[0], 0., vel[1]]); n = round(play * mb.FPS)
    while len(H) * DT < seconds:
        h0 = ctx[-1].hips if height is None else ctx[-1].hips * [1, 0, 1] + [0, height, 0]
        if stance is None: tg = [mb.Slot(root=h0 + v * (lead + i * DT), face=math.radians(face)) for i in range(4)]
        else:
            at = [h0 + v * (lead + i * DT) for i in range(4)]
            tg = [mb.Slot(pose=RT.soma_of(body, stance, (a[0], a[2], face))) for a in at]
        c = generate(ctx, tg)
        R += list(c.R[1:n + 1]); H += list(c.hips[1:n + 1]); C += list(c.contacts[1:n + 1])
        ctx = [mb.Pose(R[-4 + i], H[-4 + i]) for i in range(4)]
    return np.array(R), np.array(H), np.array(C)


def _near(a, prev): return a + 360. * np.round((prev - a) / 360.)


def unwrap(poses):
    """Euler angles that do not jump between frames: each (yaw, pitch, roll) takes whichever of its two equivalent forms, and
    whichever turn, lies nearest the previous frame's, so interpolating neighbours never swings through a flip"""
    out = [poses[0]]
    for p in poses[1:]:
        q = out[-1]; k = {}
        for f in ('pelr', 'cher', 'hedr'):
            a, pv = np.asarray(getattr(p, f), float), np.asarray(getattr(q, f), float)
            c = [_near(a, pv), _near(a * [1, -1, 1] + [180, 180, 180], pv)]
            k[f] = tuple(min(c, key=lambda x: np.abs(x - pv).sum()))
        for f in ('lft', 'rft'): k[f] = tuple(_near(np.asarray(getattr(p, f), float), np.asarray(getattr(q, f), float)))
        out.append(p.set(**k))
    return out


def film_frames(body, R, H, roots, hands):
    """film Poses for SOMA frames, each in the figure frame at its root (x, z, heading)"""
    P = mb.fk(R, H); return unwrap([RT.film_of(body, P[i], R[i], roots[i], hands) for i in range(len(H))])


VEC = ('pel', 'pelr', 'cher', 'hedr', 'lh', 'rh', 'lel', 'rel', 'lfing', 'rfing', 'lpalm', 'rpalm', 'lf', 'rf', 'lkn', 'rkn', 'lft', 'rft', 'shrug')


def interp(poses, loop):
    """at(t), t in 0..1 over the frames: linear between neighbouring film Poses (frames are 1/30 s apart, so the step is small)"""
    n = len(poses)

    def at(t):
        x = t * (n if loop else n - 1); i = int(math.floor(x)); f = x - i
        a = poses[i % n] if loop else poses[min(i, n - 1)]; b = poses[(i + 1) % n] if loop else poses[min(i + 1, n - 1)]
        return a.mix(b, f) if f > 1e-9 else a
    return at


def vec(p): return np.concatenate([np.asarray(getattr(p, k), float).ravel() for k in VEC])


def unvec(p, x):
    k = {}; o = 0
    for f in VEC:
        n = len(getattr(p, f)); k[f] = tuple(x[o:o + n]); o += n
    return p.set(**k)


def cycle(poses, lo=.45, hi=1.3, skip=1.2):
    """the best loop in a steady run of film Poses: the frame pair (i, j), j - i between lo and hi seconds and i past `skip`, whose
    poses and pose velocities differ least; the residual is spread over the loop so frame j lands on frame i"""
    X = np.array([vec(p) for p in poses]); V = np.gradient(X, axis=0); s = X.std(0) + 1e-6
    best = None
    for i in range(round(skip / DT), len(X)):
        for j in range(i + round(lo / DT), min(len(X), i + round(hi / DT) + 1)):
            e = (((X[i] - X[j]) / s) ** 2).sum() + 4 * (((V[i] - V[j]) / s) ** 2).sum()
            if best is None or e < best[0]: best = (e, i, j)
    _, i, j = best; n = j - i; d = X[j] - X[i]
    out = [unvec(poses[i + k], X[i + k] - d * (k / n)) for k in range(n)]
    return out, (i, j, float(best[0]))


def loop_motion(name, body, ctx, vel, face, hands, note, seconds=4., height=None, stance=None, period=(.45, 1.3)):
    """a looping locomotion clip: steady motion at vel (m/s, figure frame xz) facing `face`, cut to one gait cycle of `period` seconds
    (shortest, longest)"""
    R, H, C = steady(body, ctx, vel, face, seconds, height=height, stance=stance)
    v = np.array(vel); w = round(.6 / DT); pad = np.pad(H[:, [0, 2]], ((w, w), (0, 0)), mode='edge')
    G = np.array([pad[i:i + 2 * w + 1].mean(0) for i in range(len(H))])      # the hips' path with the gait's sway averaged out
    roots = [(g[0], g[1], face) for g in G]
    poses = film_frames(body, R, H, roots, hands)
    loop, (i, j, e) = cycle(poses, *period)
    speed = float(np.hypot(*v)); d = math.degrees(math.atan2(v[0], v[1])) - face
    m = Motion(name, interp(loop, True), len(loop) * DT, loop=True, plant=True, source='motionbricks', dir=round(d, 3),
               note=note + f'; MotionBricks steady {speed:.2f} m/s at {d:.0f} deg, loop frames {i}..{j} of {len(H)} (residual {e:.2f})')
    m.speed_of = None; return m


def tokens_for(seconds):
    """the token count whose trimmed length is closest to `seconds` (a generation of n tokens plays 4n - 6 frames)"""
    n = int(round((seconds * mb.FPS + 2 * mb.BOUNDARY) / mb.PER_TOKEN)); return range(max(6, min(16, n)), max(6, min(16, n)) + 1)


def oneshot(name, body, lead, steps, face=0., hands=('grip', 'relax'), note='', smooth=.15, lift=False, plant=True, travel=0., trim=0., events=None, **kw):
    """A one-shot clip.  lead: (film pose function of seconds, seconds[, speed m/s of seconds]) played first as authored on the
    film's rig, travelling at that speed (its last four 30 Hz frames are MotionBricks' context), or (pose function, 0) for a context
    only.  steps: MotionBricks generations, each (film Pose target, (x, z) metres beyond where the lead ends, in the clip's own
    frame, seconds or None to let the model choose).
    The clip travels along its root path, which ends where the hips end.  A planted clip gives the bake that path as a speed curve
    along one direction (Motion.dir), and the feet are planted on it; an unplanted one (a fall, a slide, a dive) leaves the bake to
    measure its speed from the touching feet, as the film's own falls are, because a body sliding on the ground has no ground running
    back under it.  lift: the hips'
    rise above the first frame is taken out of the body and written as the sidecar's rootRiseCurve (metres per 60 Hz frame), for a
    move whose capsule carries the height (a jump, a vault): the body then tucks and reaches about a hip that stays level.
    travel: degrees from the facing that the lead travels in.  trim: seconds of the lead dropped from the clip (a run or a sprint
    that only gives the model its context).  events: name -> seconds, or 'lead' or ('step', k) for the end of the lead or of step
    k; times count from the trimmed start, in seconds here and fractions on the Motion."""
    at, lead_s, *lv = lead; lv = lv[0] if lv else (lambda s: 0.); f = face
    lead_n = int(round(lead_s * mb.FPS)); u0 = np.array([math.sin(math.radians(f + travel)), 0., math.cos(math.radians(f + travel))])
    Rs, Hs, z = [], [], 0.
    for i in range(-3, lead_n + 1):
        if i > -3: z += lv(i * DT) * DT / body.leg                       # the lead travels at its own speed (film m/s, so in SOMA metres)
        p = RT.soma_of(body, at(i * DT), (u0[0] * z, u0[2] * z, f)); Rs.append(p.R); Hs.append(p.hips)
    ctx = [mb.Pose(Rs[-4 + i], Hs[-4 + i]) for i in range(4)]
    R, H = Rs[3:], Hs[3:]; base = np.array([u0[0] * z, u0[2] * z]); ends = [len(R) - 1]
    for pose, (x, z2), secs in steps:
        tg = RT.soma_of(body, pose, (base[0] + x, base[1] + z2, f)); c = generate(ctx, [mb.Slot(pose=tg)], tokens_for(secs) if secs else range(6, 17))
        R += list(c.R[1:]); H += list(c.hips[1:]); ctx = [mb.Pose(R[-4 + i], H[-4 + i]) for i in range(4)]; ends.append(len(R) - 1)
    k0 = int(round(trim * mb.FPS)); R, H = np.array(R)[k0:], np.array(H)[k0:]; rise = np.zeros(len(H))
    if lift:
        y = H[:, 1] - H[0, 1]; w = max(1, round(.1 / DT)); yp = np.pad(y, w, mode='edge'); rise = np.maximum(0., np.array([yp[i:i + 2 * w + 1].mean() for i in range(len(y))]))
        H = H - rise[:, None] * [0, 1, 0]
    d = H[-1, [0, 2]] - H[0, [0, 2]]; ang = math.degrees(math.atan2(d[0], d[1])) if np.hypot(*d) > .05 else 0.
    u = np.array([math.sin(math.radians(ang)), math.cos(math.radians(ang))])
    s = (H[:, [0, 2]] - H[0, [0, 2]]) @ u; w = max(1, round(smooth / DT)); sp = np.pad(s, w, mode='edge')
    s = np.array([sp[i:i + 2 * w + 1].mean() for i in range(len(s))]); s -= s[0]
    s += (float(np.hypot(*d)) - s[-1]) * np.linspace(0., 1., len(s))     # the root ends where the hips end, so the clip's hips end where they start
    roots = np.array([(H[0, 0] + u[0] * si, H[0, 2] + u[1] * si) for si in s])
    film = lambda: [at(i * DT) for i in range(k0, lead_n)] + film_frames(body, R, H, [(x, z, f) for x, z in roots], hands)[max(0, lead_n - k0):]
    poses = film(); c, sn = math.cos(math.radians(f)), math.sin(math.radians(f))
    for _ in range(2):              # the film's pelvis, not SOMA's hips joint, is what must end where it starts: carry the rest on the root
        e = (np.array(poses[-1].pel)[[0, 2]] - np.array(poses[0].pel)[[0, 2]]) * RT.K / body.leg
        if np.hypot(*e) < .003: break
        roots = roots + np.outer(np.linspace(0., 1., len(roots)), [c * e[0] + sn * e[1], -sn * e[0] + c * e[1]]); poses = film()
    d = roots[-1] - roots[0]; ang = math.degrees(math.atan2(d[0], d[1])) if np.hypot(*d) > .05 else ang
    u = np.array([math.sin(math.radians(ang)), math.cos(math.radians(ang))]); s = (roots - roots[0]) @ u
    v = np.gradient(s) / DT * body.leg; n = len(poses)
    mark = lambda e: (ends[0] if e == 'lead' else ends[e[1] + 1]) - k0 if not isinstance(e, (int, float)) else e * mb.FPS - k0
    ev = {k: max(0., min(n - 1, mark(e))) / (n - 1) for k, e in (events or {}).items()}     # fractions of the clip, as cast.Motion.events are
    m = Motion(name, interp(poses, False), (n - 1) * DT, plant=plant, source='motionbricks', dir=round(ang - f, 3), events=ev,
               speed=(lambda t: float(np.interp(t * (n - 1), np.arange(n), v))) if plant else None, note=note, **kw)
    if lift:
        T = (n - 1) * DT; t60 = np.arange(int(round(T * 60)) + 1) / 60.
        m.link = {**m.link, 'rootRiseCurve': [round(float(x), 4) for x in np.interp(t60, np.arange(n) * DT, rise * body.leg)]}
    m.speed_of = None; return m
