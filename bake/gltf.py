"""A small glTF 2.0 binary writer: one skinned mesh, its skeleton, images, one material, animation clips."""
import json, struct
from dataclasses import dataclass, field
import numpy as np

FLOAT, UBYTE, USHORT, UINT = 5126, 5121, 5123, 5125
ARRAY, ELEMENT = 34962, 34963
COMP = {FLOAT: np.float32, UBYTE: np.uint8, USHORT: np.uint16, UINT: np.uint32}
TYPE = {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4', 16: 'MAT4'}


@dataclass
class Clip:
    name: str
    times: np.ndarray                    # (k,) seconds
    rot: np.ndarray                      # (k, bones, 4) local quaternions x y z w
    trans: dict = field(default_factory=dict)   # bone index -> (k, 3) local translations, only for bones that move
    scale: dict = field(default_factory=dict)   # bone index -> (k, 3) local scale, only for bones that scale (props)


class Writer:
    def __init__(self):
        self.bin = bytearray(); self.j = dict(asset=dict(version='2.0', generator='aranya-chars bake'), buffers=[], bufferViews=[], accessors=[])

    def view(self, data, target=None):
        while len(self.bin) % 4: self.bin.append(0)
        v = dict(buffer=0, byteOffset=len(self.bin), byteLength=len(data))
        if target: v['target'] = target
        self.bin += data; self.j['bufferViews'].append(v); return len(self.j['bufferViews']) - 1

    def accessor(self, a, comp, target=None, normalized=False, minmax=False):
        a = np.ascontiguousarray(np.asarray(a).astype(COMP[comp])); n = a.shape[1] if a.ndim == 2 else 1
        if a.ndim == 3: n = a.shape[1] * a.shape[2]; a = a.reshape(len(a), -1)
        acc = dict(bufferView=self.view(a.tobytes(), target), componentType=comp, count=len(a), type=TYPE[n])
        if normalized: acc['normalized'] = True
        if minmax:
            r = a.reshape(len(a), -1); acc['min'] = [float(x) if comp == FLOAT else int(x) for x in r.min(0)]; acc['max'] = [float(x) if comp == FLOAT else int(x) for x in r.max(0)]
        self.j['accessors'].append(acc); return len(self.j['accessors']) - 1

    def image(self, png, name):
        self.j.setdefault('images', []).append(dict(bufferView=self.view(png), mimeType='image/png', name=name))
        self.j.setdefault('samplers', [dict(magFilter=9729, minFilter=9987, wrapS=33071, wrapT=33071)])
        self.j.setdefault('textures', []).append(dict(sampler=0, source=len(self.j['images']) - 1, name=name)); return len(self.j['textures']) - 1

    def glb(self):
        while len(self.bin) % 4: self.bin.append(0)
        self.j['buffers'] = [dict(byteLength=len(self.bin))]
        js = json.dumps(self.j, separators=(',', ':')).encode()
        while len(js) % 4: js += b' '
        total = 12 + 8 + len(js) + 8 + len(self.bin)
        return struct.pack('<III', 0x46546C67, 2, total) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(self.bin), 0x004E4942) + bytes(self.bin)


def continuous(q):
    """flip quaternion signs along time so each step takes the short way"""
    q = q.copy()
    for k in range(1, len(q)):
        s = np.sign((q[k] * q[k - 1]).sum(-1)); s[s == 0] = 1; q[k] *= s[..., None]
    return q


def material(w, name, textures, extras):
    """textures: (png, name) for base, shade and, when there are, face and a fourth map.  The shade atlas rides in the occlusion slot at strength 0 and
    the face atlas in the emissive slot on TEXCOORD_1 at factor 0: a standard viewer ignores both, and packers keep a texture (and its UV
    set) only when a material slot uses it"""
    tex = [w.image(png, nm) for png, nm in textures]
    mx = dict(extras); mx['textures'] = {nm: t for (_, nm), t in zip(textures, tex)}
    m = dict(name=name, pbrMetallicRoughness=dict(baseColorTexture=dict(index=tex[0]), metallicFactor=0., roughnessFactor=1.), occlusionTexture=dict(index=tex[1], strength=0.))
    if len(tex) > 2: m.update(emissiveTexture=dict(index=tex[2], texCoord=1), emissiveFactor=[0., 0., 0.])
    # a fourth map (Maricha's gild) rides in the metallic-roughness slot for the same reason; metallic 0 leaves a standard viewer's metal alone
    if len(tex) > 3: m['pbrMetallicRoughness']['metallicRoughnessTexture'] = dict(index=tex[3])
    m['extras'] = mx; return m


def write(path, *, name, P, N, UV0, UV1, C0, J, W, F, names, parents, local_t, local_r, ibm, textures, material_extras, clips, extras, morphs=None, variants=None):
    """P/N/UV0/UV1 float, C0 uint8 (n,4), J uint8 (n,4), W float (n,4), F (m,3).  local_t/local_r: bind local TRS per bone.
    textures: list of (png bytes, name); the first is the base colour.  ibm: (bones, 4, 4) inverse bind matrices.
    morphs: {name: (n, 3) position offsets} as morph targets at weight 0.
    variants: [(variant name, textures)] for a figure whose colours change by a uniform (KHR_materials_variants); the first is the
    default and is the material the primitive uses"""
    w = Writer(); j = w.j
    attrs = dict(POSITION=w.accessor(P, FLOAT, ARRAY, minmax=True), NORMAL=w.accessor(N, FLOAT, ARRAY), TEXCOORD_0=w.accessor(UV0, FLOAT, ARRAY),
                 TEXCOORD_1=w.accessor(UV1, FLOAT, ARRAY), COLOR_0=w.accessor(C0, UBYTE, ARRAY, normalized=True),
                 JOINTS_0=w.accessor(J, UBYTE, ARRAY), WEIGHTS_0=w.accessor(W, FLOAT, ARRAY))
    idx = w.accessor(np.asarray(F).reshape(-1), USHORT if len(P) < 65536 else UINT, ELEMENT)
    prim = dict(attributes=attrs, indices=idx, material=0); mesh = dict(name=name, primitives=[prim])
    if variants:
        j['materials'] = [material(w, '%s_film_%s' % (name, vn), tx, dict(material_extras, variant=vn)) for vn, tx in variants]
        j['extensionsUsed'] = ['KHR_materials_variants']; j['extensions'] = dict(KHR_materials_variants=dict(variants=[dict(name=vn) for vn, _ in variants]))
        prim['extensions'] = dict(KHR_materials_variants=dict(mappings=[dict(material=i, variants=[i]) for i in range(len(variants))]))
    else: j['materials'] = [material(w, name + '_film', textures, material_extras)]
    if morphs:
        prim['targets'] = [dict(POSITION=w.accessor(d, FLOAT, minmax=True)) for d in morphs.values()]
        mesh['weights'] = [0.] * len(morphs); mesh['extras'] = dict(targetNames=list(morphs))
    j['meshes'] = [mesh]
    nb = len(names); j['nodes'] = []
    for i in range(nb):
        nd = dict(name=names[i], translation=[float(x) for x in local_t[i]], rotation=[float(x) for x in local_r[i]])
        kids = [k for k in range(nb) if parents[k] == i]
        if kids: nd['children'] = kids
        j['nodes'].append(nd)
    j['skins'] = [dict(name=name + '_skin', joints=list(range(nb)), skeleton=0, inverseBindMatrices=w.accessor(np.transpose(ibm, (0, 2, 1)).reshape(nb, 16), FLOAT))]
    j['nodes'].append(dict(name=name, mesh=0, skin=0)); mesh_node = nb
    j['scenes'] = [dict(name=name, nodes=[0, mesh_node])]; j['scene'] = 0
    j['animations'] = []
    for c in clips:
        tin = w.accessor(np.asarray(c.times, np.float32)[:, None], FLOAT, minmax=True); ch = []; sm = []
        q = continuous(np.asarray(c.rot, np.float64))
        for b in range(nb):
            sm.append(dict(input=tin, output=w.accessor(q[:, b], FLOAT), interpolation='LINEAR')); ch.append(dict(sampler=len(sm) - 1, target=dict(node=b, path='rotation')))
        for kind, d in (('translation', c.trans), ('scale', c.scale)):
            for b, t in sorted(d.items()):
                sm.append(dict(input=tin, output=w.accessor(t, FLOAT), interpolation='LINEAR')); ch.append(dict(sampler=len(sm) - 1, target=dict(node=b, path=kind)))
        j['animations'].append(dict(name=c.name, samplers=sm, channels=ch))
    j['extras'] = extras
    open(path, 'wb').write(w.glb())
