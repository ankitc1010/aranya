"""Bake a creature into a skinned, animated glTF and its sidecar, as make.build bakes a human.

    flock ~/Projects/Games/.gpu.lock ~/Projects/Movies/ramayana/.mm/env/bin/python bake/make.py deer

A creature's spec (bake/roster/<id>.py) gives its film figure, how to capture what its film draw function sends for a pose
(creatures.Capture), its bones, its clips, and how each film mesh it draws is kept (creatures.Grid)."""
import os, time, json
import numpy as np
from PIL import Image
import xatlas
from film import OUT, Probe
import make as MK, skin as SK, look as LK, anim as AN, gltf as GL
from creatures import Rig, shares, fit_mesh_weights, bake_atlas


def layers_of(spec, cap):
    """each film mesh the capture holds, as the game keeps it: kept film vertices, triangles, and what draws it"""
    out = {}
    for m in cap.meshes:
        L = spec['layers'](m['name'], m); ids, F, item, row = L['grid'].reduce(m)
        out[m['name']] = dict(ids=ids, F=F, item=item, row=row, P=m['pos'][ids], N=m['nrm'][ids], uv=m['uv'][ids], frag=m['frag'], u=m['u'], texs=m['texs'], ink=L.get('ink', 0.), cand=L['cand'])
    return out


def state_of(spec, cap, keep):
    """the rig's state for one captured pose: the SDF figure's model matrix and each kept film mesh's vertices"""
    return dict(M=cap.figs[0]['M'], mesh={m['name']: m['pos'][keep[m['name']]['ids']] for m in cap.meshes if m['name'] in keep})


def sample(spec, m, rig, keep, soles=None):
    """(times, captures, U per frame, bone transforms per frame) for a Motion at 60 fps, hooves planted when it asks"""
    ts, us = AN.frames(m); args = [m.at(u % 1. if m.loop else min(u, 1.)) for u in us]
    caps = [spec['capture'](a) for a in args]
    G = [rig.globals(c.figs[0]['U'], state_of(spec, c, keep)) for c in caps]
    if m.plant and spec.get('plant'):
        args = spec['plant'](m, args, G, rig, soles, 1 / AN.FPS); caps = [spec['capture'](a) for a in args]
        G = [rig.globals(c.figs[0]['U'], state_of(spec, c, keep)) for c in caps]
    return ts, caps, [c.figs[0]['U'] for c in caps], np.array(G), args


def unwrap(Vs, Fs, size, boost):
    """one atlas over several meshes (xatlas); boost scales a mesh's share of texels"""
    a = xatlas.Atlas()
    for V, F, b in zip(Vs, Fs, boost): a.add_mesh(np.asarray(V, np.float32) * b, np.asarray(F, np.uint32))
    po = xatlas.PackOptions(); po.resolution = size; po.padding = 4; po.bilinear = True; po.rotate_charts = True
    co = xatlas.ChartOptions(); co.max_iterations = 4; a.generate(co, po)
    return [tuple(x.astype(np.int64) if k < 2 else x.astype(np.float64) for k, x in enumerate(a[i])) for i in range(len(Vs))]


def build(cid, spec):
    t0 = time.time(); out = os.path.join(OUT, cid); os.makedirs(out, exist_ok=True); os.makedirs(MK.ASSETS, exist_ok=True); unit = spec['unit']
    fig = spec['fig']; cap0 = spec['bind_capture'](); U0 = cap0.figs[0]['U']; tx = spec['texs'](cap0); probe = Probe(fig)
    assert np.allclose(cap0.figs[0]['M'], np.eye(4)), 'the bind is drawn at the origin'
    V, F, info = MK.surface(probe, U0, tx, spec['tris'], spec['region'], spec.get('grid', MK.GRID)); nV = len(V)
    keep = layers_of(spec, cap0) if spec.get('layers') else {}
    rig = Rig(spec['bones'], U0, state_of(spec, cap0, keep)); nb = len(rig.bones); ns = rig.sdf(); srig = Rig(spec['bones'][:ns], U0)

    # weights: the SDF figure measured and fitted to the cut level at the clips' frames, the film meshes fitted to the film's own vertices
    W = shares(probe, srig, U0, V, tx); w = SK.weights_from_shares(srig, W, SK.adjacency(F, nV))
    fits = [(mm, u) for mm in spec['motions'] for u in (np.linspace(0, 1, 13)[:-1] if mm.loop else np.linspace(0, 1, 12))]
    fcaps = [spec['capture'](mm.at(u)) for mm, u in fits]
    if ns > 2: w = SK.refine(probe, srig, [c.figs[0]['U'] for c in fcaps], V, w, tx, lam=.2, iters=4, level=MK.ISO, cand=min(6, ns))
    w = np.c_[w, np.zeros((nV, nb - ns))]
    names = list(keep); Pm = np.concatenate([keep[n]['P'] for n in names]) if names else np.zeros((0, 3)); wm = np.zeros((len(Pm), nb)); resid = {}
    if names:
        Gf = np.array([rig.globals(c.figs[0]['U'], state_of(spec, c, keep)) for c in fcaps]); lo = 0
        for n in names:
            L = keep[n]; k = len(L['P']); have = [i for i, c in enumerate(fcaps) if any(m['name'] == n for m in c.meshes)]
            Xs = np.array([next(m for m in fcaps[i].meshes if m['name'] == n)['pos'][L['ids']] for i in have])
            pool = np.array([rig.index[b] for b in L['cand']])
            wl, r = fit_mesh_weights(Gf[have], rig.G0, Xs, L['P'], np.tile(pool, (k, 1))); wm[lo:lo + k] = wl; resid[n] = r; lo += k
    S = probe.surf(U0, V, tx)
    face = spec.get('face')
    if face:
        mask, tint = LK.face_mask(probe, U0, V, None); uv1 = np.where(mask[:, None] > 0, face['uv'](U0, V), -1.)
    else: mask, tint, uv1 = np.zeros(nV), np.ones(3), np.full((nV, 2), -1.)
    extra, extra_side = spec['vertex_extra'](probe, U0, V, tx) if spec.get('vertex_extra') else (np.zeros(nV), None)

    # one atlas: the SDF figure's charts beside the film meshes' charts
    Fm = np.concatenate([keep[n]['F'] + sum(len(keep[x]['P']) for x in names[:i]) for i, n in enumerate(names)]) if names else np.zeros((0, 3), int)
    layer_of = np.concatenate([np.full(len(keep[n]['F']), i) for i, n in enumerate(names)]) if names else np.zeros(0, int)
    charts = unwrap([V] + ([Pm] if names else []), [F] + ([Fm] if names else []), spec['tex'], [spec.get('sdfTexels', 1.)] + [1.] * bool(names))
    vmap, F2, UV = charts[0]; owner = np.full(len(F2), -1)
    if names:
        vm1, F21, UV1_ = charts[1]; base_n = len(vmap); vmap = np.concatenate([vmap, nV + vm1]); F2 = np.concatenate([F2, F21 + base_n]); UV = np.concatenate([UV, UV1_])
        tri_layer = layer_of[np.arange(len(F21))]                                     # xatlas keeps the input triangle order
        owner = np.concatenate([owner, tri_layer])
    Vall = np.concatenate([V, Pm]); src_uv = np.concatenate([np.zeros((nV, 2)), np.concatenate([keep[n]['uv'] for n in names]) if names else np.zeros((0, 2))])
    Nall = np.concatenate([S['ns'], np.concatenate([keep[n]['N'] for n in names]) if names else np.zeros((0, 3))])

    def atlases(cap):
        """base and shade for one look of the figure (a material variant is another capture)"""
        U = cap.figs[0]['U']; lay = layers_of(spec, cap) if names else {}; L = []
        for i, n in enumerate(names):
            t = owner == i; L.append(dict(frag=lay[n]['frag'], u=lay[n]['u'], texs=lay[n]['texs'], F=F2[t], UV=UV, P=Vall[vmap], N=Nall[vmap], uv=src_uv[vmap]))
        A, B, cover, cut = bake_atlas([dict(probe=probe, U=U, texs=spec['texs'](cap), M=np.eye(4), lo=0, hi=nV)], Vall, F2, UV, vmap, owner, L, spec['tex'], spec.get('emissiveScale', 1.))
        return A, B, cover, cut

    looks = spec.get('variants') or [('film', cap0)]; tex = []
    for vn, cap in looks:
        A, B, cover, cut = atlases(cap() if callable(cap) else cap); tex.append((vn, A, B))
        Image.fromarray(A).save(os.path.join(out, f'base_{vn}.png')); Image.fromarray(B).save(os.path.join(out, f'shade_{vn}.png'))
    if spec.get('variant_mid'):                      # how far the film's look halfway between two variants is from the runtime's mix of them
        Am, Bm, _, _ = atlases(spec['variant_mid']()); lin = lambda x: (x[..., :3] / 255.) ** 2.2; cov = LK.raster(F2, UV, spec['tex'])[0] >= 0
        lower = (spec.get('material') or {}).get('moodVariants', [tex[0][0]])[0]; (_, A0, B0), (_, A1, B1) = sorted(tex[:2], key=lambda x: x[0] != lower)
        err = lambda X0, X1, Xm: np.abs(np.clip((lin(X0) + lin(X1)) / 2, 0, 1) ** (1 / 2.2) * 255 - Xm[..., :3])[cov]
        cls = lambda B: np.round(B[..., 3] / 255. * LK.CLASS_SCALE)
        mid = dict(baseMeanAbs8bit=round(float(err(A0, A1, Am).mean()), 2), baseP95=round(float(np.percentile(err(A0, A1, Am).max(-1), 95)), 1),
                   shadeMeanAbs8bit=round(float(err(B0, B1, Bm).mean()), 2), classDiffers=round(float((cls(B0) != cls(Bm))[cov].mean()), 4))
    FA, cells = (MK.face_atlas(fig, face['exprs'], face['cell'], 4) if face else (None, {}))
    if face: Image.fromarray(FA).save(os.path.join(out, 'face.png'))

    # clips
    G0 = rig.G0; bind_t, bind_q, _ = AN.local(rig, G0, unit)
    ibm = np.array([np.linalg.inv(np.block([[G0[i, :3, :3], G0[i, :3, 3:] * unit], [np.zeros((1, 3)), np.ones((1, 1))]])) for i in range(nb)])
    wall = np.concatenate([w, wm]); soles = spec['soles'](rig, V, w) if spec.get('soles') else None
    clips, meta = [], {}
    for m in spec['motions']:
        ts, caps, Us, G, args = sample(spec, m, rig, keep, soles); c = AN.clip(m, rig, G, ts, unit, bind_t); clips.append(c)
        prof = spec['speed'](m) if spec.get('speed') else None; profile = [prof(min(u, 1.)) for u in AN.frames(m)[1]] if prof else None
        meta[m.name] = dict(seconds=round(float(ts[-1]), 4), loop=m.loop, fps=AN.FPS, source=m.source, note=m.note, frames=len(ts),
                            face=(face.get('clipFace', {}).get(m.name, 'neutral') if face else None), events=AN.event_seconds(m, float(ts[-1])), translatedBones=[rig.bones[b].name for b in c.trans], planted=m.plant)
        if soles is not None:
            feet = {sd: [spec['sole'](g, rig, soles, sd) - [0, soles['floor'], 0] for g in G] for sd in spec['feet']}
            ct = AN.contacts(m, feet, ts, unit, profile); a, b = spec['planted']
            ct['feet']['L'], ct['feet']['R'] = ct['feet'][a], ct['feet'][b]; meta[m.name].update(ct)
        elif prof: meta[m.name].update(rootSpeed=round(float(np.mean(profile)), 4), rootSpeedCurve=[round(float(x), 4) for x in profile])
        if spec.get('clip_extra'): meta[m.name].update(spec['clip_extra'](m, AN.frames(m)[1]))
        meta[m.name].update(m.link)
        # a figure that never touches the ground still gives the keys the runtime parses for every clip: no contacts, no stride
        for k, v in (('feet', dict(L=dict(intervals=[]), R=dict(intervals=[]))), ('rootSpeed', 0.), ('stride', None)): meta[m.name].setdefault(k, v)

    J4 = np.argsort(-wall, 1)[:, :4]; W4 = np.take_along_axis(wall, J4, 1); W4 /= W4.sum(1, keepdims=True); J4[W4 == 0] = 0
    ink = np.concatenate([S['ink'], np.concatenate([np.full(len(keep[n]['P']), keep[n]['ink']) for n in names]) if names else np.zeros(0)])
    C0 = np.stack([ink, np.r_[mask, np.zeros(len(Pm))], np.r_[extra, np.zeros(len(Pm))], np.ones(len(Vall))], 1)
    uv1 = np.concatenate([uv1, np.full((len(Pm), 2), -1.)])
    height = float(Vall[:, 1].max() * unit)
    side = dict(id=cid, film=dict(figure=spec['name'], bindPose=spec['bindName']), metresPerFilmUnit=unit, heightM=round(height, 4),
                floorM=round((soles['floor'] if soles else float(Vall[:, 1].min())) * unit, 4),
                skeleton=dict(bones=[b.name for b in rig.bones], parents=[int(p) for p in rig.parent], roles={b.role: b.name for b in rig.bones if b.role}),
                clips=meta,
                material=dict(base='texture "base": rgb film base colour (sRGB), alpha film ambient occlusion',
                              shade='texture "shade": rgb film shadow colour (sRGB), alpha film class/8: read it with texelFetch, classes do not blend',
                              color0='COLOR_0: r film ink weight (outline strength), g face decal mask, b ' + (extra_side['color0b'] if extra_side else 'unused'), classes=MK.CLASSES,
                              **(spec.get('material') or {}), **({'burn': extra_side['rule']} if extra_side else {})),
                face=(dict(texture='face', grid=[4, 4], cellPx=face['cell'], cells=cells, uv='TEXCOORD_1: 0..1 across the decal, v down; outside it (-1), no decal',
                           blend=face['blend'], shadowTint=[round(float(x), 4) for x in tint], flatAbove=face['flatAbove'], **({'alphaRamp': face['alphaRamp']} if 'alphaRamp' in face else {})) if face else None),
                palette={int(i): dict(base=MK.hexs(fig.Pb[i]), shadow=MK.hexs(fig.Ps[i]), cls=int(fig.Pc[i])) for i in range(len(fig.Pb)) if fig.Pc[i] > 0})
    if spec.get('side'): side.update(spec['side'])
    if spec.get('variant_mid'): side['material']['variantMidpoint'] = dict(note='the film drawn at the middle value against the mix of the two variants, in 8-bit sRGB over the covered texels; class compared with the lower variant, as the film keeps it at the middle', **mid)
    path = os.path.join(MK.ASSETS, cid + '.glb'); raw = os.path.join(out, cid + '_raw.glb')
    texs_of = lambda A, B: [(MK.png(A), 'base'), (MK.png(B), 'shade')] + ([(MK.png(FA), 'face')] if face else [])
    GL.write(raw, name=cid, P=Vall[vmap] * unit, N=Nall[vmap], UV0=UV, UV1=uv1[vmap], C0=np.round(C0[vmap] * 255), J=J4[vmap], W=W4[vmap], F=F2,
             names=[b.name for b in rig.bones], parents=rig.parent, local_t=bind_t, local_r=bind_q, ibm=ibm, textures=texs_of(*tex[0][1:]),
             material_extras=dict(film=True), clips=clips, extras=dict(sidecar=cid + '.json'),
             variants=[(vn, texs_of(A, B)) for vn, A, B in tex] if len(tex) > 1 else None)
    MK.pack(raw, path)
    assert min(os.path.getmtime(raw), os.path.getmtime(path)) >= t0, 'the GLB was not rewritten'
    side['budget'] = dict(triangles=int(len(F2)), vertices=int(len(vmap)), bones=nb, textures=dict(base=[spec['tex']] * 2, shade=[spec['tex']] * 2, **({'face': list(FA.shape[:2])} if face else {})),
                          materialVariants=[vn for vn, _, _ in tex] if len(tex) > 1 else None, atlasCoverage=round(float(cover), 3), glbBytes=os.path.getsize(path), unpackedBytes=os.path.getsize(raw),
                          compression='EXT_meshopt_compression + KHR_mesh_quantization (gltfpack); decode with three/addons/libs/meshopt_decoder.module.js (MIT)',
                          sdfTriangles=int(len(F)), meshTriangles={n: int(len(keep[n]['F'])) for n in names}, **info)
    if resid: side['budget']['meshFitRmsCm'] = {n: dict(mean=round(float(r.mean() * unit * 100), 2), p95=round(float(np.percentile(r, 95) * unit * 100), 2), max=round(float(r.max() * unit * 100), 2)) for n, r in resid.items()}
    json.dump(side, open(os.path.join(MK.ASSETS, cid + '.json'), 'w'), indent=1)
    np.savez(os.path.join(out, 'bind.npz'), V=V, F=F, w=w, vmap=vmap, Vall=Vall, wall=wall)
    print(cid, 'tris', len(F2), 'verts', len(vmap), 'bones', nb, 'glb', os.path.getsize(path), 'bytes', 's', round(time.time() - t0, 1))
    return side


_baked = {}


def baked(cid, spec, m):
    """the film arguments the bake gave each frame of a clip (the film's pose after the bake's planting), for the proof to draw"""
    if cid not in _baked:
        cap0 = spec['bind_capture'](); U0 = cap0.figs[0]['U']; keep = layers_of(spec, cap0) if spec.get('layers') else {}
        rig = Rig(spec['bones'], U0, state_of(spec, cap0, keep)); Z = np.load(os.path.join(OUT, cid, 'bind.npz'))
        _baked[cid] = (rig, keep, spec['soles'](rig, Z['V'], Z['w']) if spec.get('soles') else None)
    rig, keep, soles = _baked[cid]; return sample(spec, m, rig, keep, soles)[4]
