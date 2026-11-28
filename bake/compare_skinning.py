"""The skinning design's evidence: each candidate's weights skin the baked bind mesh into film poses, and the film's own SDF says how far
every skinned vertex lies from the level the mesh was cut at (|d - ISO| in figure units; 1 unit = 11.3 cm).

    flock ~/Projects/Games/.gpu.lock ~/Projects/Movies/ramayana/.mm/env/bin/python bake/compare_skinning.py rama

Candidates: envelope (inverse distance to bone segments), measured (subtree turns in the film rig), measured + refit at clip frames.
The refit is fitted on all clips but sprint, kneel and bow_release, and scored on those three (held out) and on the rest."""
import sys, json
import numpy as np
from film import Probe, fig_uniforms, face_tex, Face, OUT
from make import chars, BIND, ISO
import skin as SK, anim as AN
from skeleton import Rig


def score(probe, rig, w, V, S, tx):
    E = np.concatenate([np.abs(probe.dist(U, SK.pose(rig, rig.globals(U), w, V), tx)[0] - ISO) for _, U in S])     # the mesh is cut at d = ISO
    return dict(mean=round(float(E.mean()), 4), p95=round(float(np.percentile(E, 95)), 3), p99=round(float(np.percentile(E, 99)), 3), max=round(float(E.max()), 2))


def main(cid, hold=('sprint', 'kneel', 'bow_release')):
    spec = chars()[cid]; fig = spec['fig']; U0 = fig_uniforms(fig, spec.get('bind', BIND)); tx = dict(tFace=face_tex(fig, Face())); probe = Probe(fig); rig = Rig(U0, fig.dim)
    Z = np.load(f'{OUT}/{cid}/bind.npz'); V = Z['V']; F = Z['F'][(Z['F'] < len(V)).all(1)]
    poses = [(m.name, fig_uniforms(fig, m.at(u))) for m in spec['motions'] for u in (np.linspace(0, 1, 13)[:-1] if m.loop else np.linspace(0, 1, 12))]
    fit = [x for x in poses if x[0] not in hold]; test = [x for x in poses if x[0] in hold]
    we = SK.envelope(rig, U0, V); wm = SK.weights_from_shares(rig, SK.subtree_shares(probe, rig, U0, V, tx), SK.adjacency(F, len(V)))
    wr = SK.refine(probe, rig, [U for _, U in fit], V, wm, tx, lam=.2, iters=4, level=ISO)
    out = {nm: dict(fitClips=score(probe, rig, w, V, fit, tx), heldOut=score(probe, rig, w, V, test, tx)) for nm, w in (('envelope', we), ('measured', wm), ('measured+refit', wr))}
    print(json.dumps(dict(id=cid, poses=len(poses), heldOut=list(hold), result=out), indent=1)); return out


if __name__ == '__main__': main(sys.argv[1])
