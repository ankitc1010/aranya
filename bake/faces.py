"""Close-ups of the baked head in three.js with each expression from the face atlas swapped in, to check the swap and the projection.

    ~/Projects/Movies/ramayana/.mm/env/bin/python bake/faces.py rama          # bake/out/proof/<id>_faces.png"""
import os, sys, json
import numpy as np
from PIL import Image, ImageDraw
from film import OUT
import proof as PF


def faces(cid, w=200, h=240):
    side = json.load(open(os.path.join(PF.ROOT, 'assets', 'chars', cid + '.json'))); names = list(side['face']['cells'])
    eye_y = side['heightM'] / side['metresPerFilmUnit'] - 2.2
    shots = [dict(eye=(0, eye_y, 40), at=(0, eye_y, 0), fov=6.5, t=0., clip='idle', face=n) for n in names]
    d = os.path.join(OUT, 'proof'); rows = []; srv = PF.server()
    try:
        for k in range(0, len(shots), 5):                 # five to a page: one long canvas once dropped a column's shaded pass
            tag = f'{cid}_faces{k}'; cfg = dict(glb=f'/assets/chars/{cid}.glb?v={PF.stamp(cid)}', sidecar=f'/assets/chars/{cid}.json?v={PF.stamp(cid)}', clip='idle', w=w, h=h, light=PF.light(), shots=shots[k:k + 5])
            json.dump(cfg, open(os.path.join(d, tag + '.json'), 'w'))
            shot = PF.chrome(f'http://127.0.0.1:{PF.PORT}/bake/proof/index.html?cfg=/bake/out/proof/{tag}.json', os.path.join(d, tag + '_raw.png'))
            row = np.zeros((h, 5 * w, 4)); row[:, :shot.shape[1]] = shot[:h]; rows.append(row)
    finally:
        if srv: srv.terminate(); srv.wait()
    im = Image.fromarray((PF.over(np.concatenate(rows, 0)) * 255).astype(np.uint8)); dr = ImageDraw.Draw(im)
    for i, n in enumerate(names): dr.text(((i % 5) * w + 6, (i // 5) * h + 6), n, fill=(30, 20, 30))
    tag = f'{cid}_faces'
    path = os.path.join(d, tag + '.png'); im.save(path); print(path)


if __name__ == '__main__': faces(sys.argv[1])
