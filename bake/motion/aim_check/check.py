"""The arrow's direction in a baked aim sweep against the pitch each frame stands for, read twice: from the bake's own bone transforms
(anim.sample, as make.py writes them) and from the packed glb as three.js plays it in headless Chrome.

    PROOF_PORT=5310 ~/Projects/Movies/ramayana/.mm/env/bin/python bake/motion/aim_check/check.py [rama] [aim]

The sidecar's aimPitchDeg [lo, hi] says frame k of n stands for lo + (hi - lo) k / (n - 1) degrees, the arrow along +z."""
import os, sys, json, math, subprocess
HERE = os.path.dirname(os.path.abspath(__file__)); BAKE = os.path.dirname(os.path.dirname(HERE)); sys.path.insert(0, BAKE)
import numpy as np
from film import OUT, fig_uniforms
from make import chars, BIND
import anim as AN, proof as PF
from skeleton import Rig


def angles(d):
    d = np.asarray(d, float); d = d / np.linalg.norm(d, axis=-1, keepdims=True)
    return np.degrees(np.arcsin(d[..., 1])), np.degrees(np.arctan2(d[..., 0], d[..., 2]))


def baked(cid, clip):
    spec = chars()[cid]; fig = spec['fig']; g = spec['gear']; m = next(m for m in spec['motions'] if m.name == clip)
    U0 = fig_uniforms(fig, spec.get('bind', BIND)); rig = Rig(U0, fig.dim, gear=(g.bones, g.place)); Z = np.load(os.path.join(OUT, cid, 'bind.npz'))
    _, _, G, _, _ = AN.sample(m, fig, rig, AN.soles(rig, Z['V'], Z['w'], U0)); return G[:, rig.index['arrow'], :3, 2]


def played(cid, clip):
    srv = PF.server(); prof = os.path.join(OUT, 'chrome-profile'); os.makedirs(prof, exist_ok=True)
    url = f'http://127.0.0.1:{PF.PORT}/bake/motion/aim_check/index.html?glb=/assets/chars/{cid}.glb?v={PF.stamp(cid)}&sidecar=/assets/chars/{cid}.json?v={PF.stamp(cid)}&clip={clip}'
    try: r = subprocess.run(['node', os.path.join(HERE, 'read.mjs'), url, prof], capture_output=True, text=True, timeout=120)
    finally:
        if srv: srv.terminate(); srv.wait()
    if r.returncode: raise SystemExit('three.js read failed: ' + r.stderr)
    return np.array(json.loads(r.stdout)['dirs'])


def main(cid='rama', clip='aim'):
    c = json.load(open(os.path.join(PF.ROOT, 'assets', 'chars', cid + '.json')))['clips'][clip]; lo, hi = c['aimPitchDeg']; n = c['frames']
    want = lo + (hi - lo) * np.arange(n) / (n - 1)
    rows = dict(bake=angles(baked(cid, clip)), glb=angles(played(cid, clip)))
    print('frame  intended  bake pitch  bake yaw  glb pitch  glb yaw')
    for k in range(n): print(f'{k:5d} {want[k]:9.1f} {rows["bake"][0][k]:11.4f} {rows["bake"][1][k]:9.4f} {rows["glb"][0][k]:10.4f} {rows["glb"][1][k]:8.4f}')
    for nm, (p, y) in rows.items():
        print(f'{nm}: max |pitch residual| {np.abs(p - want).max():.4f} deg, max |yaw| {np.abs(y).max():.4f} deg')
    return rows


if __name__ == '__main__':
    main(*sys.argv[1:])
