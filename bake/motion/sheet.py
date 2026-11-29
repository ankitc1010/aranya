"""A contact sheet of film poses, drawn by the film engine itself, to author key poses on the film's rig.

    flock ~/Projects/Games/.gpu.lock ~/Projects/Movies/ramayana/.mm/env/bin/python bake/motion/sheet.py <name> [front|side|both]

<name> is a key of POSES in bake/motion/ram.py (or `all`).  Writes bake/out/motion/sheet_<name>.png.  Another figure's poses go
through sheet(..., fig=...): bake/motion/attacks.py sheets an attack row on its own soldier."""
import os, sys, math
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.dirname(HERE)); sys.path.insert(0, HERE)
import numpy as np
from PIL import Image, ImageDraw
import proof as PF
from film import Face


def cams(at=PF.AT, half=PF.HALF, dist=PF.DIST):
    """PF.cams's front and side (from the figure's left, +x), and `right`, from his right (-x): a soldier's weapon hand"""
    fov = math.degrees(2 * math.atan(half / dist))
    return PF.cams(dict(at=at, half=half, dist=dist)) + [dict(name='right', eye=(at[0] - dist, at[1], at[2]), at=at, fov=fov)]


def sheet(poses, path, views=('side', 'front'), w=260, h=360, fig=None, props=None, at=PF.AT, half=PF.HALF):
    """poses: name -> (Pose, gear state or None).  fig: the figure drawn (Ram, chars.rama.EXILE, by default) and props the
    props.Gear his gear state draws (Ram's bow and quiver by default).  at, half: the framing (figure units), centre and half height"""
    if fig is None:
        from chars import rama as RA
        import props as PP
        fig, props = RA.EXILE, PP.ARCHER
    cs = [c for c in cams(at, half) if c['name'] in views]; L = PF.light(); tiles = []
    for name, (pose, gear) in poses.items():
        F = PF.film(fig, pose, 0, Face(), cs, L, (props, gear) if props is not None and gear is not None else None, W=w, H=h)
        for (rgba, _), c in zip(F, cs): tiles.append((PF.over(rgba), f'{name} {c["name"]}'))
    im = Image.fromarray((np.concatenate([t for t, _ in tiles], 1) * 255).astype(np.uint8)); dr = ImageDraw.Draw(im)
    for i, (_, s) in enumerate(tiles): dr.text((i * w + 6, 6), s, fill=(30, 20, 30))
    gy = h / 2 + at[1] * h / (2 * half)                       # the floor, y = 0
    for i in range(len(tiles)): dr.line([(i * w, gy), ((i + 1) * w, gy)], fill=(120, 90, 60))
    os.makedirs(os.path.dirname(path), exist_ok=True); im.save(path); print(path); return path


if __name__ == '__main__':
    import ram as RM
    name = sys.argv[1]; views = ('side', 'front') if len(sys.argv) < 3 or sys.argv[2] == 'both' else (sys.argv[2],)
    P = RM.POSES if name == 'all' else {k: v for k, v in RM.POSES.items() if k.startswith(name)}
    sheet({k: (p, {}) for k, p in P.items()}, os.path.join(HERE, '..', 'out', 'motion', f'sheet_{name}.png'), views)
