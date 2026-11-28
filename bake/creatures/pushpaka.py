"""The Pushpaka (chars.vehicles.pushpaka): the flower chariot, its pennons and its stern streamers.

The vessel is one rigid SDF figure (PUSH) on one bone, the hull.  Its five pennons and four streamers are cloth strips the film builds
from the time (vehicles.pennon, the streamers in pushpaka()); each keeps the film's own vertices and rides a chain of bones whose
frames are read off the film's strip at stations along it.  The fly clip is a loop of the film's flags and of the bob the film gives
the vessel in shots/c6.py.

mood (0 benign .. 1 Ravana's) recolours the vessel and swaps the flags' colours: it is carried as two material variants, baked at
mood 0 and 1, which the runtime mixes."""
import math
import numpy as np
from chars import vehicles as VH
from creatures import Bone, Capture, strip_grid

SCALE = 4.8              # shots/g2.py stands Ram, Sita, Laxman and Hanuman on the deck at 1.25 for a vessel at 6: at 4.8 they stand at their own size
BOB = 2. / 4.2           # shots/c6.py bobs the vessel 2 world units (at scale 4.2) by sin(t): vehicle units
PERIOD = 2 * math.pi     # the flags wave at 9, 4 and 5 radians a second and the bob at 1: all of them repeat in 2 pi seconds
LAYERS = [('pennon_%d' % i, 12, 3) for i in range(5)] + [('streamer_%d' % i, 18, 4) for i in range(4)]
STATIONS = dict(pennon=(0, 3, 6, 9), streamer=(0, 3, 6, 9, 12, 15))


def capture(t, mood=0.):
    """the film's vessel at time t: the bob on its model matrix, the flags as the film waves them"""
    cap = Capture(); VH.pushpaka(cap, at=(0, BOB * math.sin(t), 0), scale=1., mood=mood, lamps=1., glow=0., t=t, flags=True)
    for m, (nm, _, _) in zip(cap.meshes, LAYERS): m['name'] = nm
    return cap


def hull(U, G): return np.eye(3), np.zeros(3)


def bones():
    B = [Bone('root', '', 'root', role='root'), Bone('hull', 'root', 'fn', fn=hull, role='hips')]
    for nm, k, m in LAYERS:
        st = STATIONS[nm.split('_')[0]]; parent = 'hull'
        for j, r in enumerate(st):
            r2 = st[j + 1] if j + 1 < len(st) else k - 1; row = lambda r: tuple(r * m + c for c in range(m))
            B.append(Bone('%s_%d' % (nm, j), parent, 'mesh', mesh=(nm, row(r), row(r2), (r * m,), (r * m + m - 1,)))); parent = '%s_%d' % (nm, j)
    return B


def layer(name, m):
    k, c = next((k, c) for nm, k, c in LAYERS if nm == name)
    return dict(grid=strip_grid(k, c), cand=['hull'] + [b.name for b in bones() if b.name.startswith(name + '_')], ink=0.)
