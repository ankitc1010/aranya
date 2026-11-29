"""The baked character in three.js beside the film engine's own render of the same pose, from the same cameras, under the same light.

    flock ~/Projects/Games/.gpu.lock ~/Projects/Movies/ramayana/.mm/env/bin/python bake/proof.py rama run 0.1667 idle 1.5

For each (clip, time) it writes bake/out/proof/<id>_<clip>_<t>.png: film front, three.js front, film side, three.js side, and prints the
silhouette IoU per view (film G-buffer coverage against the three.js silhouette, ink left out of both) and the mean colour difference
where both cover.  Neither picture is graded (linear light to display gamma), so the comparison is of shape and shading only."""
import os, sys, json, math, subprocess, time, socket
import numpy as np
from PIL import Image, ImageDraw
from film import OUT, HERE, Stage, Cam, Light, Face, fig_uniforms
import lau.cam
from make import chars, BIND
import anim as AN
from skeleton import Rig

ROOT = os.path.dirname(HERE); PORT = int(os.environ.get('PROOF_PORT', 5310)); W, H = 420, 560; DIST = 130.; HALF = 9.4; AT = (0, 8.2, 0)
LIGHTS = json.load(open(os.path.join(HERE, 'lights.json')))


def cams(view=None):
    """front and side cameras: a human's, or a creature's own framing (its spec's proof: at, half, dist)"""
    at, half, dist = (view['at'], view['half'], view['dist']) if view else (AT, HALF, DIST); fov = math.degrees(2 * math.atan(half / dist))
    return [dict(name='front', eye=(at[0], at[1], at[2] + dist), at=at, fov=fov), dict(name='side', eye=(at[0] + dist, at[1], at[2]), at=at, fov=fov)]


def light(name='morning'):
    L = dict(LIGHTS[name]['light']); L.update(pts=[], fog=(0, 0, 0, 0), fogCol=(0, 0, 0)); return L


def film(fig, pose, yaw, face, cs, L, gear=None, u=None, W=W, H=H, draw=None):
    """the film's own render from each camera; draw(st) draws a creature with its film draw function in place of st.fig; u carries a
    clip's per-call uniforms (Maricha's gild)"""
    lau.cam.W, lau.cam.H = W, H; st = Stage(ss=2, w=W, h=H); out = []
    for c in cs:
        cam = Cam(c['eye'], c['at'], c['fov']); st.clear('#000000'); st.cam = cam; st.open(cam, Light(**L))
        if draw: draw(st)
        else: S = st.fig(fig, pose, yaw=yaw, face=face, u=u)
        if gear is not None: gear[0].draw(st, S, gear[1])
        st.close()
        A = np.frombuffer(st.L.color_attachments[0].read(), np.float16).reshape(H, W, 4)[::-1].astype(np.float32)
        a = np.clip(A[..., 3:], 0, 1); rgb = np.where(a > 1e-4, A[..., :3] / np.maximum(a, 1e-4), 0) ** (1 / 2.2)
        g1 = np.frombuffer(st.gt[1].read(), np.float16).reshape(st.sh, st.sw, 4)[::-1].astype(np.float32)
        cov = (np.floor(g1[..., 3]) >= 1).reshape(H, 2, W, 2).mean((1, 3)) >= .5
        out.append((np.concatenate([np.clip(rgb, 0, 1), a], -1), cov))
    return out


_rigs = {}


def baked_pose(cid, spec, m, t):
    """the pose the bake gave this clip at time t (the film's pose with the bake's ground and foot-plant passes), for the film to draw"""
    if cid not in _rigs:
        fig = spec['fig']; Z = np.load(os.path.join(OUT, cid, 'bind.npz')); U0 = fig_uniforms(fig, spec.get('bind', BIND)); rig = Rig(U0, fig.dim)
        _rigs[cid] = (rig, AN.soles(rig, Z['V'], Z['w'], U0), {})
    rig, S, speeds = _rigs[cid]
    for mm in spec['motions']:
        if mm.name not in speeds:
            ts, _, _, feet, poses = AN.sample(mm, spec['fig'], rig, S, ref=speeds.get(mm.speed_of, (None,))[0])
            speeds[mm.name] = ((AN.contacts(mm, feet, ts, AN.K)['rootSpeed']), poses)
        if mm.name == m.name: break
    poses = speeds[m.name][1]; return poses[min(len(poses) - 1, int(round(t * AN.FPS)))]


def server():
    s = socket.socket()
    if s.connect_ex(('127.0.0.1', PORT)) == 0: s.close(); return None
    s.close(); p = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '--bind', '127.0.0.1'], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(.6); return p


def chrome(url, path):
    prof = os.path.join(OUT, 'chrome-profile'); os.makedirs(prof, exist_ok=True)
    r = subprocess.run(['node', os.path.join(HERE, 'proof', 'shoot.mjs'), url, path, prof], capture_output=True, text=True, timeout=120)
    if r.stdout.strip(): print(r.stdout.strip())
    if r.returncode: raise SystemExit('shoot failed: ' + url)
    return np.asarray(Image.open(path).convert('RGBA')).astype(np.float32) / 255


def stamp(cid):
    """the glb's mtime, put in its URL so a Chrome profile never serves a stale bake"""
    return int(os.path.getmtime(os.path.join(ROOT, 'assets', 'chars', cid + '.glb')))


def over(rgba, bg=(.93, .91, .86)):
    return (rgba[..., :3] * rgba[..., 3:] + np.array(bg) * (1 - rgba[..., 3:]))


def run(cid, pairs, look=None):
    """look: a creature's material state for its film draw and the page (the Pushpaka's mood), named in the still's file name"""
    spec = chars()[cid]; fig = spec['fig']; M = {m.name: m for m in spec['motions']}; P = spec.get('proof'); cs = cams(P); L = light(); srv = server()
    W, H = (P['w'], P['h']) if P else (globals()['W'], globals()['H'])
    d = os.path.join(OUT, 'proof'); os.makedirs(d, exist_ok=True); report = []
    try:
        for clip, t in pairs:
            m = M[clip]; u = t / m.period; face = m.face or Face(); yaw = m.turn + (m.yaw(min(u, 1)) if m.yaw else 0)
            if P:
                from creatures.build import baked
                args = baked(cid, spec, m); arg = args[min(len(args) - 1, int(round(t * AN.FPS)))]
                F = film(fig, None, 0, face, cs, L, W=W, H=H, draw=lambda st: P['draw'](st, arg, m, min(u, 1.), look))
            else:
                pose = baked_pose(cid, spec, m, t)
                F = film(fig, pose, yaw, face, cs, L, (spec['gear'], m.gear(min(u, 1)) if m.gear else {}) if spec.get('gear') else None,
                         m.curves(min(u, 1)) if m.curves else None)
            cfg = dict(glb=f'/assets/chars/{cid}.glb?v={stamp(cid)}', sidecar=f'/assets/chars/{cid}.json?v={stamp(cid)}', clip=clip, t=t, w=W, h=H, light=L,
                       cams=[dict(eye=c['eye'], at=c['at'], fov=c['fov']) for c in cs], **(P['cfg'](look) if P and P.get('cfg') else {}))
            tag = f'{cid}_{clip}_{t:g}' + (f'_{look}' if look else ''); json.dump(cfg, open(os.path.join(d, tag + '.json'), 'w'))
            shot = chrome(f'http://127.0.0.1:{PORT}/bake/proof/index.html?cfg=/bake/out/proof/{tag}.json', os.path.join(d, tag + '_three.png'))
            tiles, row = [], dict(clip=clip, t=t)
            for i, c in enumerate(cs):
                th = shot[:H, i * W:(i + 1) * W]; tm = shot[H:, i * W:(i + 1) * W, 0] > .5; fr, fm = F[i]
                iou = (tm & fm).sum() / max((tm | fm).sum(), 1); both = tm & fm
                de = float(np.abs(over(th)[both] - fr[..., :3][both]).mean() * 255) if both.any() else float('nan')
                row[c['name']] = dict(iou=round(float(iou), 4), meanAbsRgb=round(de, 1), filmPx=int(fm.sum()), threePx=int(tm.sum()))
                tiles += [(over(fr), f'film {c["name"]}'), (over(th), f'three.js {c["name"]}  IoU {iou:.3f}')]
            im = Image.fromarray((np.concatenate([a for a, _ in tiles], 1) * 255).astype(np.uint8)); dr = ImageDraw.Draw(im)
            for i, (_, s) in enumerate(tiles): dr.text((i * W + 8, 8), f'{cid} {clip} t={t:g}s  ' + s, fill=(30, 20, 30))
            im.save(os.path.join(d, tag + '.png')); report.append(row); print(json.dumps(row))
    finally:
        if srv: srv.terminate(); srv.wait()
    return report


if __name__ == '__main__':
    a = sys.argv[1:]; look = None
    if a[-1].startswith('look='): look = a.pop()[5:]
    run(a[0], [(a[i], float(a[i + 1])) for i in range(1, len(a), 2)], look)
