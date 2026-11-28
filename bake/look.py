"""Colour for a mesh cut from a film figure.

The mesh is unwrapped into one atlas (xatlas).  Every texel is traced back to its point on the mesh, moved onto the film's own surface
along the field's gradient, and the film's surf() is read there, so the atlas holds exactly what the film's G-buffer would hold for that
point: base colour and ambient occlusion in one texture, shadow colour and shading class in the other.  The painted face is not baked:
it is projected onto the head through TEXCOORD_1 (the film's own front projection in head space) so the runtime can swap expressions."""
import numpy as np
import moderngl as mgl
import xatlas
from film import gl

CLASS_SCALE = 8.     # the shade texture's alpha holds class / 8, read with texelFetch (classes do not blend)

VS = '#version 430\nin vec2 uv; in vec3 bc; out vec3 b; void main(){ b = bc; gl_Position = vec4(uv * 2. - 1., 0, 1); }'
FS = '#version 430\nin vec3 b; out vec4 o; void main(){ o = vec4(b, float(gl_PrimitiveID + 1)); }'


def atlas(V, F, size, padding=4):
    """(vmap, F2, UV): vmap[i] is the source vertex of atlas vertex i; UV in 0..1 with v down (glTF)"""
    a = xatlas.Atlas(); a.add_mesh(np.asarray(V, np.float32), np.asarray(F, np.uint32))
    po = xatlas.PackOptions(); po.resolution = size; po.padding = padding; po.bilinear = True; po.rotate_charts = True
    co = xatlas.ChartOptions(); co.max_iterations = 4
    a.generate(co, po); vmap, F2, UV = a[0]
    return vmap.astype(np.int64), F2.astype(np.int64), UV.astype(np.float64)


def raster(F2, UV, size):
    """per texel (row 0 = v 0): triangle index (-1 empty) and barycentrics"""
    c = gl.ctx(); prog = c.program(vertex_shader=VS, fragment_shader=FS)
    uv = UV[F2].reshape(-1, 2).astype('f4')                                         # GL row 0 is v 0: read back unflipped, row 0 is the image's top
    bc = np.tile(np.eye(3, dtype='f4'), (len(F2), 1))
    vb = c.buffer(np.hstack([uv, bc]).tobytes()); vao = c.vertex_array(prog, [(vb, '2f 3f', 'uv', 'bc')])
    t = c.texture((size, size), 4, dtype='f4'); fb = c.framebuffer([t]); fb.use(); fb.clear(0, 0, 0, 0); c.viewport = (0, 0, size, size)
    c.disable(mgl.DEPTH_TEST); c.disable(mgl.BLEND); vao.render(mgl.TRIANGLES)
    A = np.frombuffer(t.read(), 'f4').reshape(size, size, 4).copy(); vao.release(); vb.release(); fb.release(); t.release()
    return A[..., 3].astype(np.int64) - 1, A[..., :3]


def dilate(img, filled, n=12):
    """grow the filled texels outward n rings, each empty texel taking the mean of its filled neighbours (keeps mips seam free)"""
    img = img.copy(); filled = filled.copy()
    for _ in range(n):
        acc = np.zeros_like(img, dtype=np.float64); cnt = np.zeros(filled.shape)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            s = np.roll(np.roll(filled, dy, 0), dx, 1); acc += np.where(s[..., None], np.roll(np.roll(img, dy, 0), dx, 1), 0); cnt += s
        new = (~filled) & (cnt > 0)
        img[new] = (acc[new] / cnt[new][:, None]).astype(img.dtype); filled = filled | new
    return img, filled


def srgb8(x): return np.clip(np.round(np.clip(x, 0, 1) ** (1 / 2.2) * 255), 0, 255).astype(np.uint8)


def bake(parts, V, F2, UV, vmap, size, reveal=None):
    """the two atlases: base rgb + ao, shade rgb + class/8.  parts: dicts of probe, U, texs, M (figure -> the part's own space) and the
    range [lo, hi) of source vertices it owns; each texel is read from the part its triangle belongs to.  F2/UV/vmap from atlas()
    reveal: (uniform, class): a third map for the body (parts[0]), threshold() of each texel as grey 0..255 (0 where it never changes)"""
    tri, bc = raster(F2, UV, size); m = tri >= 0
    f = tri[m]; b = bc[m]; corners = vmap[F2[f]]; P = (V[corners] * b[..., None]).sum(1); owner = corners[:, 0]
    base = np.zeros((size, size, 4), np.float32); shade = np.zeros((size, size, 4), np.float32); ix = np.argwhere(m); R = np.zeros((size, size, 1), np.float32)
    for i, pt in enumerate(parts):
        k = (owner >= pt['lo']) & (owner < pt['hi'])
        if not k.any(): continue
        Q = P[k] @ pt['M'][:3, :3].T + pt['M'][:3, 3]; Q = pt['probe'].project(pt['U'], Q, pt['texs']); S = pt['probe'].surf(pt['U'], Q, pt['texs'])
        r, c = ix[k, 0], ix[k, 1]
        base[r, c, :3] = S['base']; base[r, c, 3] = S['ao']; shade[r, c, :3] = S['sh']; shade[r, c, 3] = S['cls']
        if reveal and i == 0: R[r, c, 0] = threshold(pt['probe'], pt['U'], Q, pt['texs'], *reveal)
    base, _ = dilate(base, m); shade, _ = dilate(shade, m)
    A = np.concatenate([srgb8(base[..., :3]), np.round(np.clip(base[..., 3:], 0, 1) * 255).astype(np.uint8)], -1)
    B = np.concatenate([srgb8(shade[..., :3]), np.round(np.clip(shade[..., 3:] / CLASS_SCALE, 0, 1) * 255).astype(np.uint8)], -1)
    if reveal: return A, B, m.mean(), np.round(dilate(R, m)[0][..., 0] * 255).astype(np.uint8)
    return A, B, m.mean()


def face_mask(probe, U, V, face_box):
    """how much of the painted face each point takes, read from the film's own surf(): an opaque white decal against an empty one.
    Also the tint the film gives the decal in shadow."""
    size = 8; white = gl.tex_from(np.full((size, size, 4), 255, np.uint8), mip=False); clear = gl.tex_from(np.zeros((size, size, 4), np.uint8), mip=False)
    S1 = probe.surf(U, V, dict(tFace=white)); S0 = probe.surf(U, V, dict(tFace=clear)); white.release(); clear.release()
    room = 1 - S0['base']; v = np.where(room > .05, (S1['base'] - S0['base']) / np.maximum(room, 1e-6), np.nan)
    mask = np.nan_to_num(np.nanmean(v, 1) if np.isfinite(v).any() else np.zeros(len(V)), nan=0.)
    k = mask > .5; tint = np.median((S1['sh'][k] - S0['sh'][k] * (1 - mask[k, None])) / mask[k, None], 0) if k.any() else np.ones(3)
    return np.clip(mask, 0, 1), tint


def threshold(probe, U, P, texs, key, cls, levels=128):
    """For each point, the least value of the figure's uniform `key` (in steps of 1/levels up to 1) at which the film's surf() draws it
    in class `cls`, read by sweeping `key`; 0 where it never does, and where it already does at key 0 (those points `key` leaves alone).
    Maricha's gild: the film gilds a skin point once gild passes a noise threshold (rakshasa.glsl surf), so this one number per point
    is the whole reveal."""
    at0 = np.round(probe.surf({**U, key: 0.}, P, texs)['cls']) == cls; out = np.zeros(len(P))
    for i in range(levels, 0, -1):
        k = np.round(probe.surf({**U, key: i / levels}, P, texs)['cls']) == cls; out[k & ~at0] = i / levels
    return out
