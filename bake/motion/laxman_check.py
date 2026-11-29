"""Laxman's bake-side gates, on the clips as the bake samples them (before the glb), against X1's numbers (DESIGN_LAXMAN section 7).

    ~/Projects/Movies/ramayana/.mm/env/bin/python bake/motion/laxman_check.py [clip ...]

For every clip: its root speed and largest planted slide as the bake will write them, the worst reach miss (how far an ankle stays
from its target because the leg cannot reach it, film units), and the mean posture as DESIGN_MOTION measured Ram's (spine lean, chest
pitch, head pitch, hands above the hips).  Then the gates: walk, run and sprint at the kit's speeds within 3%; the run's spine lean at
least 17 and chest pitch at least 23 degrees; the walk's spine lean at least 7; the sprint leaning further than the run; every run strafe's
chest pitch at least 21; every planted slide at most 2 cm.  Needs bake/out/laxman/bind.npz (any bake of laxman writes it).  Exit 1 on a
failed gate."""
import os, sys, math
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.dirname(HERE)); sys.path.insert(0, HERE)
import numpy as np
from film import OUT, fig_uniforms
import anim as AN, cast as CA, retarget as RT
from skeleton import Rig
import laxman as LX

B = LX.body()


def posture(m, n=30):
    out = []
    for u in np.linspace(0, 1, n + 1)[:-1] if m.loop else np.linspace(0, 1, n):
        p = m.at(u); U = B.solve(p); J = U['J']; hr = np.asarray(U['Bh']).T; cr = np.asarray(U['Bc']).T
        up = J[2] - J[0]; lean = math.degrees(math.atan2(math.hypot(up[0], up[2]), up[1]))
        chest = math.degrees(math.atan2(math.hypot(*(cr @ [0, 1., 0])[[0, 2]]), (cr @ [0, 1., 0])[1]))
        head = math.degrees(math.asin(-(hr @ [0, 0, 1.])[1])); hands = ((J[6, 1] + J[9, 1]) / 2 - J[0, 1]) * RT.K * 100
        out.append((lean, chest, head, hands))
    return np.array(out).mean(0)


def reach(poses):
    """the farthest an ankle ends from its target, figure units: a leg asked to reach further than it can"""
    worst = 0.
    for p in poses:
        J = B.solve(p)['J']; worst = max(worst, float(np.linalg.norm(J[12] - p.lf)), float(np.linalg.norm(J[16] - p.rf)))
    return worst


def main(names):
    Z = np.load(os.path.join(OUT, 'laxman', 'bind.npz')); fig = LX.FIG; U0 = fig_uniforms(fig, CA.BIND); rig = Rig(U0, fig.dim); S = AN.soles(rig, Z['V'], Z['w'], U0)
    ms = LX.motions(); meta = {}; rows = []
    for m in ms:
        ref = 1. if m.speed_of is None else meta.get(m.speed_of, {}).get('rootSpeed')
        if names and m.name not in names and m.name not in ('run',): continue
        ts, Us, G, feet, poses = AN.sample(m, fig, rig, S, ref=ref)
        prof = [m.speed(min(u, 1.)) * ref for u in AN.frames(m)[1]] if m.speed else None
        c = AN.contacts(m, feet, ts, AN.K, prof); meta[m.name] = c
        if names and m.name not in names: continue
        lean, chest, head, hands = posture(m)
        rows.append((m.name, c['rootSpeed'], c['maxPlantedSlideCm'], m.plant, reach(poses), lean, chest, head, hands))
    print(f"{'clip':16s} {'speed':>6s} {'slide':>6s} plant {'reach':>6s} {'lean':>6s} {'chest':>6s} {'head':>6s} {'hands':>6s}")
    for r in rows: print(f'{r[0]:16s} {r[1]:6.2f} {r[2]:6.2f} {str(r[3]):5s} {r[4]:6.2f} {r[5]:6.1f} {r[6]:6.1f} {r[7]:6.1f} {r[8]:6.1f}')
    R = {r[0]: r for r in rows}; bad = []
    gate = lambda ok, what: (print(('pass ' if ok else 'FAIL ') + what), None if ok else bad.append(what))
    for n, v in (('walk', LX.WALK_V), ('run', LX.RUN_V), ('sprint', LX.SPRINT_V)):
        if n in R: gate(abs(R[n][1] - v) <= .03 * v, f'{n} speed {R[n][1]:.2f} m/s against the kit\'s {v}')
    if 'run' in R: gate(R['run'][5] >= 17 and R['run'][6] >= 23, f"run spine lean {R['run'][5]:.1f} (>= 17), chest pitch {R['run'][6]:.1f} (>= 23)")
    if 'walk' in R: gate(R['walk'][5] >= 7, f"walk spine lean {R['walk'][5]:.1f} (>= 7)")
    if 'sprint' in R and 'run' in R: gate(R['sprint'][5] > R['run'][5], f"sprint spine lean {R['sprint'][5]:.1f} beyond the run's {R['run'][5]:.1f}")
    for n, r in R.items():
        if n.startswith('strafe_run_'): gate(r[6] >= 21, f'{n} chest pitch {r[6]:.1f} (>= 21)')
        if r[3]: gate(r[2] <= 2, f'{n} planted slide {r[2]:.2f} cm (<= 2)')
    print(f'{len(bad)} failed'); return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
