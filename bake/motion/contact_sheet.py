"""Contact sheets of baked clips, to look at: a few key frames of each clip, drawn from the glb in three.js with the film's toon shading
(bake/proof), one row per clip.

    ~/Projects/Movies/ramayana/.mm/env/bin/python bake/motion/contact_sheet.py laxman combo           # a group of laxman.SHEETS
    ~/Projects/Movies/ramayana/.mm/env/bin/python bake/motion/contact_sheet.py rama leap - leap       # named clips, the default view
    ~/Projects/Movies/ramayana/.mm/env/bin/python bake/motion/contact_sheet.py laxman snaps front strike2_f@0.1,0.117,0.133   # frames at those seconds

writes docs/motion/<id>_<group>.jpg.  A clip's frames are its phase starts (the sidecar's events), its end, and the middle of its longest
phase while there are fewer than four, at most five; a loop shows four even steps.  Each frame is labelled with its time, the phase
starting there, and for a clip whose capsule carries the height (rootRiseCurve), that height, which the picture leaves out."""
import os, sys, json, math
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.dirname(HERE)); sys.path.insert(0, HERE)
import numpy as np
from PIL import Image, ImageDraw
import proof as PF

W, H, PAGE = 230, 330, 15            # one frame's pixels; frames per page load
VIEWS = dict(q=-50, side=-90, front=0, back=180, rq=50)   # degrees the camera stands from his front toward his left


def frames(c, n=5):
    """a loop's four even steps; a one-shot's phase starts and phase middles, thinned to n by dropping whichever inner frame is closest to
    its neighbours, but never the blow (the middle of an active phase)"""
    T = c['seconds']
    if c['loop']: return [(T * i / 4, '') for i in range(4)]
    ev = sorted((round(v, 4), k) for k, v in (c.get('events') or {}).items() if k not in ('hit', 'release', 'loose'))
    ts = {0.: ''}
    for (a, k), (b, _) in zip(ev, ev[1:] + [(round(T, 4), 'end')]):
        ts[a] = k
        if b - a > 2 / 60: ts[round((a + b) / 2, 4)] = 'blow' if k == 'active' else ts.get(round((a + b) / 2, 4), '')
    ts[round(T, 4)] = 'end'
    keep = sorted(ts)
    while len(keep) > n:
        d = np.diff(keep); score = d[:-1] + d[1:]; score[[ts[t] == 'blow' for t in keep[1:-1]]] = np.inf
        keep.pop(int(np.argmin(score)) + 1)
    return [(t, ts[t]) for t in keep]


def camera(view, at=PF.AT, dist=PF.DIST, half=PF.HALF):
    a = math.radians(VIEWS[view]); fov = math.degrees(2 * math.atan(half / dist))
    return dict(eye=(at[0] - dist * math.sin(a), at[1], at[2] + dist * math.cos(a)), at=at, fov=fov)


def sheet(cid, clips, out, view='q', title=''):
    side = json.load(open(os.path.join(PF.ROOT, 'assets', 'chars', cid + '.json'))); cam = camera(view)
    rows = [(n, [(float(t), '') for t in at.split(',')] if at else frames(side['clips'][n])) for n, _, at in (c.partition('@') for c in clips)]
    shots = [(c, t, k) for c, fr in rows for t, k in fr]
    d = os.path.join(PF.OUT, 'proof'); os.makedirs(d, exist_ok=True); tiles = []; srv = PF.server()
    try:
        for p in range(0, len(shots), PAGE):
            part = shots[p:p + PAGE]; tag = f'{cid}_sheet_{p // PAGE}'
            cfg = dict(glb=f'/assets/chars/{cid}.glb?v={PF.stamp(cid)}', sidecar=f'/assets/chars/{cid}.json?v={PF.stamp(cid)}', clip=part[0][0], w=W, h=H, light=PF.light(),
                       shots=[dict(cam, clip=c, t=float(t)) for c, t, _ in part])
            json.dump(cfg, open(os.path.join(d, tag + '.json'), 'w'))
            im = PF.chrome(f'http://127.0.0.1:{PF.PORT}/bake/proof/index.html?cfg=/bake/out/proof/{tag}.json', os.path.join(d, tag + '_raw.png'))
            tiles += [PF.over(im[:H, i * W:(i + 1) * W]) for i in range(len(part))]
    finally:
        if srv: srv.terminate(); srv.wait()
    cols = max(len(fr) for _, fr in rows); top = 22
    sheet = Image.new('RGB', (cols * W, top + len(rows) * H), (237, 232, 222)); dr = ImageDraw.Draw(sheet)
    dr.text((6, 5), f'{cid} {title}  ({view} view, three.js toon render of assets/chars/{cid}.glb)', fill=(30, 20, 30)); i = 0
    gy = H / 2 + (PF.AT[1] - side['floorM'] / side['metresPerFilmUnit']) * H / (2 * PF.HALF)
    for r, (c, fr) in enumerate(rows):
        rise = side['clips'][c].get('rootRiseCurve')
        for j, (t, k) in enumerate(fr):
            x, y = j * W, top + r * H; sheet.paste(Image.fromarray((tiles[i] * 255).astype(np.uint8)), (x, y)); i += 1
            dr.line([(x, y + gy), (x + W, y + gy)], fill=(150, 120, 90))
            lab = f'{c}  {t:.2f}s' + (f' {k}' if k else '') + (f'  +{rise[min(len(rise) - 1, round(t * 60))]:.2f}m' if rise else '')
            dr.text((x + 5, y + 4), lab, fill=(30, 20, 30))
        dr.line([(0, top + r * H), (cols * W, top + r * H)], fill=(190, 180, 165))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    for q in range(85, 40, -5):
        sheet.save(out, quality=q, optimize=True)
        if os.path.getsize(out) < 350_000: break
    print(out, sheet.size, os.path.getsize(out), 'bytes')
    return out


if __name__ == '__main__':
    cid, group, *rest = sys.argv[1:]
    if rest: view, clips = rest[0] if rest[0] != '-' else 'q', rest[1:]
    else:
        import importlib; view, clips = importlib.import_module({'laxman': 'laxman', 'rama': 'ram'}[cid]).SHEETS[group]
    sheet(cid, clips, os.path.join(PF.ROOT, 'docs', 'motion', f'{cid}_{group}.jpg'), view, group)
