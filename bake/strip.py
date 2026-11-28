"""A strip of one baked clip in three.js: n frames side by side from one camera, with the ground line, to look for pops and sliding.

    ~/Projects/Movies/ramayana/.mm/env/bin/python bake/strip.py rama turn_l side 8      # bake/out/proof/rama_turn_l_side_strip.png"""
import os, sys, json
import numpy as np
from PIL import Image, ImageDraw
from film import OUT
import proof as PF


def strip(cid, clip, view='side', n=8, w=260, h=420):
    P = PF.chars()[cid].get('proof'); w, h = (P['stripW'], P['stripH']) if P else (w, h)
    side = json.load(open(os.path.join(PF.ROOT, 'assets', 'chars', cid + '.json'))); c = side['clips'][clip]; cam = {x['name']: x for x in PF.cams(P)}[view]
    ts = np.linspace(0, c['seconds'], n) if not c['loop'] else np.linspace(0, c['seconds'], n + 1)[:-1]
    d = os.path.join(OUT, 'proof'); os.makedirs(d, exist_ok=True); tag = f'{cid}_{clip}_{view}_strip'
    cfg = dict(glb=f'/assets/chars/{cid}.glb?v={PF.stamp(cid)}', sidecar=f'/assets/chars/{cid}.json?v={PF.stamp(cid)}', clip=clip, w=w, h=h, light=PF.light(), **(P['cfg'](None) if P and P.get('cfg') else {}),
               shots=[dict(eye=cam['eye'], at=cam['at'], fov=cam['fov'], t=float(t)) for t in ts])
    json.dump(cfg, open(os.path.join(d, tag + '.json'), 'w')); srv = PF.server()
    try: shot = PF.chrome(f'http://127.0.0.1:{PF.PORT}/bake/proof/index.html?cfg=/bake/out/proof/{tag}.json', os.path.join(d, tag + '_raw.png'))
    finally:
        if srv: srv.terminate(); srv.wait()
    im = Image.fromarray((PF.over(shot[:h]) * 255).astype(np.uint8)); dr = ImageDraw.Draw(im)
    at, half = (P['at'], P['half']) if P else (PF.AT, PF.HALF); gy = h / 2 + (at[1] - side['floorM'] / side['metresPerFilmUnit']) * h / (2 * half)
    dr.line([(0, gy), (im.width, gy)], fill=(120, 90, 60))
    for i, t in enumerate(ts): dr.text((i * w + 6, 6), f'{clip} {t:.3f}s', fill=(30, 20, 30))
    path = os.path.join(d, tag + '.png'); im.save(path); print(path); return path


if __name__ == '__main__':
    a = sys.argv[1:]; strip(a[0], a[1], a[2] if len(a) > 2 else 'side', int(a[3]) if len(a) > 3 else 8)
