"""A contact sheet of film poses, drawn by the film engine itself, to author key poses on the film's rig.

    flock ~/Projects/Games/.gpu.lock ~/Projects/Movies/ramayana/.mm/env/bin/python bake/motion/sheet.py <name> [front|side|both]

<name> is a key of POSES in bake/motion/ram.py (or `all`).  Writes bake/out/motion/sheet_<name>.png."""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.dirname(HERE)); sys.path.insert(0, HERE)
import numpy as np
from PIL import Image, ImageDraw
import proof as PF
from film import Face


def sheet(poses, path, views=('side', 'front'), w=260, h=360):
    from chars import rama as RA
    import props as PP
    fig = RA.EXILE; cs = [c for c in PF.cams() if c['name'] in views]; L = PF.light(); tiles = []
    for name, (pose, gear) in poses.items():
        F = PF.film(fig, pose, 0, Face(), cs, L, (PP.ARCHER, gear) if gear is not None else None, W=w, H=h)
        for (rgba, _), c in zip(F, cs): tiles.append((PF.over(rgba), f'{name} {c["name"]}'))
    im = Image.fromarray((np.concatenate([t for t, _ in tiles], 1) * 255).astype(np.uint8)); dr = ImageDraw.Draw(im)
    for i, (_, s) in enumerate(tiles): dr.text((i * w + 6, 6), s, fill=(30, 20, 30))
    for i in range(len(tiles)): dr.line([(i * w, h - 1 - int(h / 2 - (PF.AT[1] - 0) * h / (2 * PF.HALF))), ((i + 1) * w, h - 1 - int(h / 2 - (PF.AT[1] - 0) * h / (2 * PF.HALF)))], fill=(120, 90, 60))
    os.makedirs(os.path.dirname(path), exist_ok=True); im.save(path); print(path); return path


if __name__ == '__main__':
    import ram as RM
    name = sys.argv[1]; views = ('side', 'front') if len(sys.argv) < 3 or sys.argv[2] == 'both' else (sys.argv[2],)
    P = RM.POSES if name == 'all' else {k: v for k, v in RM.POSES.items() if k.startswith(name)}
    sheet({k: (p, {}) for k, p in P.items()}, os.path.join(HERE, '..', 'out', 'motion', f'sheet_{name}.png'), views)
