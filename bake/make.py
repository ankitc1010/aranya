"""Bake a film character into a skinned, animated glTF for the game.

    flock ~/Projects/Games/.gpu.lock ~/Projects/Movies/ramayana/.mm/env/bin/python bake/make.py rama

writes assets/chars/<id>.glb and assets/chars/<id>.json (the sidecar the runtime plants feet and swaps faces with), and keeps the
intermediate pictures under bake/out/<id>/."""
import os, io, sys, json, time, struct, subprocess
import numpy as np
from PIL import Image
from film import OUT, HERE, Probe, fig_uniforms, face_texture, face_tex, Pose, Face     # first: it puts the film and bake/.pydeps on the path
from skimage.measure import marching_cubes
import fast_simplification
import skin as SK, look as LK, anim as AN, gltf as GL
from skeleton import Rig
import cast as CA

ROOT = os.path.dirname(HERE)
ASSETS = os.path.join(ROOT, 'assets', 'chars')
K = AN.K                              # metres per film unit
GRID = .03                            # figure units between SDF samples (3.4 mm)
# The film's ray-march stops when the field falls under .0008 x the ray's length, so it draws every figure a little fat: .07 units on
# average (.11 at p90) from a camera 130 units out (bake/proof.py, silhouettes against the film's G-buffer).  The game's surface is cut
# at the level a medium shot (about 85 units out) sees.
ISO = .05

BIND = CA.BIND

EXPRESSIONS = dict(neutral=Face(), blink=Face(lid=0.), determined=CA.DRAW, fierce=CA.AIM, hurt=Face(frown=.5, squint=.5), sad=Face(sad=.5, lid=.6),
                   smile=Face(smile=.55), shout=Face(frown=.4, mouth=.6, teeth=.5), surprise=Face(brow=.7, lid=1.15, mouth=.25), grief=Face(sad=.8, lid=.5, tear=.6))
CLASSES = {1: 'matte (skin, cloth, stone)', 2: 'gold leaf', 3: 'gem', 4: 'emissive', 5: 'hair or fur', 6: 'flat painted', 7: 'dark steel', 8: 'silk or wet'}


def hexs(c): return '#%02x%02x%02x' % tuple(int(round(max(0, min(1, x)) ** (1 / 2.2) * 255)) for x in c)


def png(a):
    b = io.BytesIO(); Image.fromarray(a).save(b, 'PNG', optimize=True); return b.getvalue()


def surface(probe, U, tx, tris, region=((-9., -1, -6), (9., 19, 6)), grid=GRID):
    lo = np.array(region[0], float); h0 = .1; dims = tuple(int(x) for x in np.ceil((np.array(region[1]) - lo) / h0))
    V0 = probe.grid(U, lo, h0, dims, tx); ix = np.argwhere(V0 < ISO + h0); bmin = lo + ix.min(0) * h0 - .3; bmax = lo + ix.max(0) * h0 + .3
    if (ix.min(0) == 0).any() or (ix.max(0) == np.array(dims) - 1).any(): raise SystemExit(f'the figure reaches the edge of its search region {region}: it would be cut open')
    dims = tuple(int(x) for x in np.ceil((bmax - bmin) / grid) + 1)
    Vg = probe.grid(U, bmin, grid, dims, tx); v, f, _, _ = marching_cubes(Vg, ISO, spacing=(grid,) * 3); v += bmin
    V, F = fast_simplification.simplify(v, f, target_count=tris)
    V = probe.project(U, V, tx, level=ISO).astype(np.float64)
    rng = np.random.default_rng(0); k = rng.integers(0, len(F), 100000); b = rng.dirichlet((1, 1, 1), 100000)
    e = np.abs(probe.dist(U, (V[F[k]] * b[:, :, None]).sum(1), tx)[0] - ISO)     # how far the decimated surface lies from the film's, sampled on its faces
    return V, F.astype(np.int64), dict(mcTriangles=len(f), grid=list(dims), surfaceErrorUnits=dict(mean=round(float(e.mean()), 5), p95=round(float(np.percentile(e, 95)), 5)))


def jaw_morph(probe, fig, bind, V, tx):
    """The film opens the mouth in the geometry too: a face with mouth > 0 sets the jaw uniform, which drops the chin and the lower
    lip (human.glsl headBase, headHuman).  The morph target is the head's surface at jaw 1, reached by moving each head vertex onto that
    level set; the runtime sets its weight to the expression's mouth."""
    Uj = fig_uniforms(fig, bind, Face(mouth=1.)); U0 = fig_uniforms(fig, bind)
    h = (V - U0['J'][3]) @ np.asarray(U0['Bh']).T; sel = np.nonzero((np.linalg.norm(h, axis=1) < 1.7) & (h[:, 1] < .2))[0]
    D = np.zeros_like(V); D[sel] = probe.project(Uj, V[sel], tx, level=ISO) - V[sel]
    D[np.linalg.norm(D, axis=1) < 2e-3] = 0; return D


def face_atlas(fig, expressions=EXPRESSIONS, cell=256, grid=4):
    A = np.zeros((cell * grid, cell * grid, 4), np.uint8); cells = {}
    for i, (nm, F) in enumerate(expressions.items()):
        a = face_texture(fig, F).astype(np.float32); al = a[..., 3:] / 255.
        rgb = np.where(al > 0, a[..., :3] / np.maximum(al, 1e-6), 0)          # cairo paints premultiplied; the atlas keeps straight alpha
        im = Image.fromarray(np.concatenate([np.clip(rgb, 0, 255), a[..., 3:]], -1).astype(np.uint8)).resize((cell, cell), Image.LANCZOS)
        r, c = divmod(i, grid); A[r * cell:(r + 1) * cell, c * cell:(c + 1) * cell] = np.asarray(im); cells[nm] = i
    return A, cells


GLTFPACK = os.path.join(HERE, 'node_modules', '.bin', 'gltfpack')
COMPRESSION = ('EXT_meshopt_compression + KHR_mesh_quantization (gltfpack); decode with three/addons/libs/meshopt_decoder.module.js (MIT); '
               'textures lossless WebP (EXT_texture_webp), decoded by the browser (libwebp, BSD)')


def pack(raw, path):
    """meshopt-compress the GLB (EXT_meshopt_compression, KHR_mesh_quantization; three.js decodes it with MeshoptDecoder, MIT).
    UVs stay float (-vtf) so no texture transform is needed; clips stay at 60 fps (-af 60).  The texture names in the material's
    extras are rewritten from the slots that carry them, as the packer renumbers textures, and `webp` re-encodes the textures last."""
    subprocess.run([GLTFPACK, '-i', raw, '-o', path, '-cc', '-kn', '-km', '-ke', '-af', '60', '-vtf'], check=True, capture_output=True)
    b = bytearray(open(path, 'rb').read()); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n])
    for m in j['materials']:
        fourth = [k for k in m['extras']['textures'] if k not in ('base', 'shade', 'face')]
        m['extras']['textures'] = dict(base=m['pbrMetallicRoughness']['baseColorTexture']['index'], shade=m['occlusionTexture']['index'])
        if 'emissiveTexture' in m: m['extras']['textures']['face'] = m['emissiveTexture']['index']
        if fourth: m['extras']['textures'][fourth[0]] = m['pbrMetallicRoughness']['metallicRoughnessTexture']['index']
    js = json.dumps(j, separators=(',', ':')).encode()
    while len(js) % 4: js += b' '
    rest = bytes(b[20 + n:]); out = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + len(rest)) + struct.pack('<II', len(js), 0x4E4F534A) + js + rest
    open(path, 'wb').write(webp(out))


WEBP = 'EXT_texture_webp'


def webp(glb):
    """The GLB with its PNG images re-encoded as lossless WebP (EXT_texture_webp, required, no PNG fallback), about 40% fewer image
    bytes.  The browser uploads the same texels: every pixel is kept, the colour under a clear one too (`exact`), and a grey PNG
    becomes RGB with three equal channels, as the browser decodes it anyway.  three's GLTFLoader reads the extension and the browser
    decodes it with its own libwebp (BSD).  The binary chunk is laid out again in the same order, so every other byte keeps its
    content and only moves.  A GLB with no PNG left comes back unchanged."""
    n = struct.unpack('<I', glb[12:16])[0]; j = json.loads(glb[20:20 + n]); data = glb[20 + n + 8:]
    pngs = {i for i, im in enumerate(j.get('images', [])) if im.get('mimeType') == 'image/png'}
    if not pngs: return glb
    views = {j['images'][i]['bufferView'] for i in pngs}
    spans = [bv for bv in j['bufferViews'] if bv.get('buffer', 0) == 0] + \
            [bv['extensions']['EXT_meshopt_compression'] for bv in j['bufferViews'] if bv.get('extensions', {}).get('EXT_meshopt_compression', {}).get('buffer') == 0]
    out = bytearray()
    for span in sorted(spans, key=lambda x: x.get('byteOffset', 0)):
        o = span.get('byteOffset', 0); chunk = bytes(data[o:o + span['byteLength']])
        if any(span is j['bufferViews'][v] for v in views):
            b = io.BytesIO(); Image.open(io.BytesIO(chunk)).save(b, 'WEBP', lossless=True, quality=100, method=6, exact=True); chunk = b.getvalue()
        while len(out) % 4: out.append(0)
        span['byteOffset'] = len(out); span['byteLength'] = len(chunk); out += chunk
    while len(out) % 4: out.append(0)
    j['buffers'][0]['byteLength'] = len(out)
    for i in pngs: j['images'][i]['mimeType'] = 'image/webp'
    for t in j['textures']:
        if t.get('source') in pngs: t.setdefault('extensions', {})[WEBP] = dict(source=t.pop('source'))
    for k in ('extensionsUsed', 'extensionsRequired'): j[k] = j.get(k, []) + [WEBP]
    js = json.dumps(j, separators=(',', ':')).encode()
    while len(js) % 4: js += b' '
    return struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(out)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(out), 0x004E4942) + bytes(out)


def build(cid, spec):
    t0 = time.time(); out = os.path.join(OUT, cid); os.makedirs(out, exist_ok=True); os.makedirs(ASSETS, exist_ok=True)
    fig = spec['fig']; gear = spec.get('gear'); bind = spec.get('bind', BIND); U0 = fig_uniforms(fig, bind); tx = dict(tFace=face_tex(fig, Face())); probe = Probe(fig)
    V, F, info = surface(probe, U0, tx, spec['tris'], *([spec['region']] if 'region' in spec else []))
    rig = Rig(U0, fig.dim, gear=(gear.bones, gear.place) if gear else None)
    W = SK.subtree_shares(probe, rig, U0, V, tx); w = SK.weights_from_shares(rig, W, SK.adjacency(F, len(V)))
    fit = [fig_uniforms(fig, m.at(u)) for m in spec.get('fitMotions', spec['motions']) if m.name in spec.get('fit', [m.name]) for u in (np.linspace(0, 1, 13)[:-1] if m.loop else np.linspace(0, 1, 12))]
    part = probe.dist(U0, V, tx)[1]; own = np.where(np.isin(np.round(part), spec['rigidParts']), part, np.nan) if 'rigidParts' in spec else None
    w = SK.refine(probe, rig, fit, V, w, tx, lam=.2, iters=4, level=ISO, own=own)
    S = probe.surf(U0, V, tx); mask, tint = LK.face_mask(probe, U0, V, fig.box)
    h = (V - U0['J'][3]) @ np.asarray(U0['Bh']).T; x0, y0, x1, y1 = fig.box
    uv1 = np.stack([(h[:, 0] - x0) / (x1 - x0), 1 - (h[:, 1] - y0) / (y1 - y0)], 1)
    ns, ink = S['ns'], S['ink']; parts = [dict(probe=probe, U=U0, texs=tx, M=np.eye(4), lo=0, hi=len(V))]; nbody = len(V)
    jaw = jaw_morph(probe, fig, bind, V, tx) if fig.human else None
    for part in (gear.parts() if gear else []):                  # each prop meshed in its own space, set on its bone's bind
        pp = Probe(part.fig); Up = fig_uniforms(part.fig, None, u=part.u); b = part.fig.u.get('bound', part.fig.bound); c = np.array(b[:3]); r = b[3] + .5     # arrow_of keeps its bound in u
        Vl, Fl, pinfo = surface(pp, Up, {}, spec['propTris'][part.name], (c - r, c + r))
        if part.drop_part >= 0:
            keep = ~(np.abs(pp.dist(Up, Vl)[1][Fl] - part.drop_part) < .5).any(1); Fl = Fl[keep]
            used = np.unique(Fl); remap = -np.ones(len(Vl), int); remap[used] = np.arange(len(used)); Vl, Fl = Vl[used], remap[Fl]
        G = rig.G0[rig.index[part.bone]]; Sp = pp.surf(Up, Vl, {}); lo = len(V)
        V = np.concatenate([V, Vl @ G[:3, :3].T + G[:3, 3]]); F = np.concatenate([F, Fl + lo])
        wp = np.zeros((len(Vl), w.shape[1]))
        for bn, x in gear.weights(part, Vl).items(): wp[:, rig.index[bn]] = x
        w = np.concatenate([w, wp]); ns = np.concatenate([ns, Sp['ns'] @ G[:3, :3].T]); ink = np.concatenate([ink, Sp['ink']])
        mask = np.concatenate([mask, np.zeros(len(Vl))]); uv1 = np.concatenate([uv1, np.full((len(Vl), 2), -1.)])
        parts.append(dict(probe=pp, U=Up, texs={}, M=np.linalg.inv(G), lo=lo, hi=len(V))); info[part.name + 'Triangles'] = len(Fl)
    vmap, F2, UV = LK.atlas(V, F, spec['tex'])
    rv = spec.get('reveal'); A, B, cover, *R = LK.bake(parts, V, F2, UV, vmap, spec['tex'], (rv['uniform'], rv['cls']) if rv else None)
    exprs = {**EXPRESSIONS, **spec.get('faces', {})}; FA, cells = face_atlas(fig, exprs)
    maps = [('base', A), ('shade', B), ('face', FA)] + ([(rv['uniform'], R[0])] if rv else [])
    for nm, im in maps: Image.fromarray(im).save(os.path.join(out, nm + '.png'))

    G0 = rig.G0; bind_t, bind_q, _ = AN.local(rig, G0, K)
    ibm = np.array([np.linalg.inv(np.block([[G0[i, :3, :3], G0[i, :3, 3:] * K], [np.zeros((1, 3)), np.ones((1, 1))]])) for i in range(len(G0))])
    clips, meta = [], {}; soles = AN.soles(rig, V, w, U0)
    for m in spec['motions']:
        ref = 1. if m.speed_of is None else meta.get(m.speed_of, {}).get('rootSpeed')      # no speed_of: m.speed is in m/s
        ts, Us, G, feet, _ = AN.sample(m, fig, rig, soles, ref=ref); c = AN.clip(m, rig, G, ts, K, bind_t); clips.append(c)
        prof = [m.speed(min(u, 1.)) * ref for u in AN.frames(m)[1]] if m.speed else None
        meta[m.name] = dict(seconds=round(float(ts[-1]), 4), loop=m.loop, fps=AN.FPS, source=m.source, note=m.note, frames=len(ts),
                            face=next((k for k, f in exprs.items() if f == (m.face or Face())), 'neutral'), events=AN.event_seconds(m, float(ts[-1])),
                            translatedBones=[rig.bones[b].name for b in c.trans], planted=m.plant, **AN.contacts(m, feet, ts, K, prof))
        meta[m.name].update(m.link)
        if m.dir: meta[m.name]['rootDirDeg'] = round(float(m.dir), 3)
        if m.yaw: meta[m.name]['rootYawDeg'] = [round(float(m.yaw(min(u, 1.))), 3) for u in AN.frames(m)[1]]
        for k in (m.curves(0.) if m.curves else {}): meta[m.name][k] = [round(float(m.curves(min(u, 1.))[k]), 4) for u in AN.frames(m)[1]]

    J4 = np.argsort(-w, 1)[:, :4]; W4 = np.take_along_axis(w, J4, 1); W4 /= W4.sum(1, keepdims=True); J4[W4 == 0] = 0     # unused slots point at joint 0 (the validator asks)
    C0 = np.stack([ink, mask, np.zeros(len(V)), np.ones(len(V))], 1)
    pal = {int(i): dict(base=hexs(fig.Pb[i]), shadow=hexs(fig.Ps[i]), cls=int(fig.Pc[i])) for i in range(len(fig.Pb)) if fig.Pc[i] > 0}
    height = float(V[:, 1].max() * K)
    side = dict(id=cid, film=dict(figure=spec['name'], bindPose=spec.get('bindName', 'bake/make.py BIND')), metresPerFilmUnit=K, heightM=round(height, 4), floorM=round(soles['floor'] * K, 4),
                skeleton=dict(bones=[b.name for b in rig.bones], parents=[int(p) for p in rig.parent], roles={b.role: b.name for b in rig.bones if b.role}),
                clips=meta,
                material=dict(base='texture "base": rgb film base colour (sRGB), alpha film ambient occlusion',
                              shade='texture "shade": rgb film shadow colour (sRGB), alpha film class/8: read it with texelFetch, classes do not blend',
                              color0='COLOR_0: r film ink weight (outline strength), g face decal mask', classes=CLASSES),
                face=dict(texture='face', grid=[4, 4], cellPx=256, cells=cells, box=list(fig.box), jawMorph='jaw', mouth={k: f.mouth for k, f in exprs.items()}, uv='TEXCOORD_1: 0..1 across the decal box, v down; outside it, no decal',
                          blend='base = mix(base, decal.rgb, decal.a * mask); shadow = mix(shadow, decal.rgb * shadowTint, decal.a * mask); flat painted (class 6) where decal.a * mask > flatAbove',
                          shadowTint=[round(float(x), 4) for x in tint], flatAbove=.93),
                palette=pal)
    if gear: side['gear'] = gear.side(K)
    if rv: side['material'][rv['uniform']] = dict(texture=rv['uniform'], **rv['rule'])
    path = os.path.join(ASSETS, cid + '.glb'); raw = os.path.join(out, cid + '_raw.glb')
    GL.write(raw, name=cid, P=V[vmap] * K, N=ns[vmap], UV0=UV, UV1=uv1[vmap], C0=np.round(C0[vmap] * 255), J=J4[vmap], W=W4[vmap], F=F2,
             names=[b.name for b in rig.bones], parents=rig.parent, local_t=bind_t, local_r=bind_q, ibm=ibm,
             textures=[(png(im), nm) for nm, im in maps], material_extras=dict(film=True), clips=clips, extras=dict(sidecar=cid + '.json'),
             morphs=None if jaw is None else dict(jaw=np.concatenate([jaw, np.zeros((len(V) - nbody, 3))])[vmap] * K))
    pack(raw, path)
    assert min(os.path.getmtime(raw), os.path.getmtime(path)) >= t0, 'the GLB was not rewritten'     # a stale file once passed validation
    side['budget'] = dict(triangles=int(len(F2)), vertices=int(len(vmap)), bones=len(rig.bones), textures=dict(base=[spec['tex']] * 2, shade=[spec['tex']] * 2, face=list(FA.shape[:2]), **{nm: list(im.shape[:2]) for nm, im in maps[3:]}),
                          atlasCoverage=round(float(cover), 3), glbBytes=os.path.getsize(path), unpackedBytes=os.path.getsize(raw), compression=COMPRESSION, **info)
    json.dump(side, open(os.path.join(ASSETS, cid + '.json'), 'w'), indent=1)
    np.savez(os.path.join(out, 'bind.npz'), V=V[:nbody], F=F, w=w[:nbody], vmap=vmap)
    print(cid, 'tris', len(F2), 'verts', len(vmap), 'glb', os.path.getsize(path), 'bytes', 's', round(time.time() - t0, 1))
    return side


def chars():
    """every character the bake knows: bake/roster/<id>.py, each with ID and spec()"""
    import roster
    return roster.specs()


if __name__ == '__main__':
    C = chars()
    for cid in sys.argv[1:] or list(C): C[cid].get('build', build)(cid, C[cid])
