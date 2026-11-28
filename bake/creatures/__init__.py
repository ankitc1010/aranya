"""Creatures: film figures that do not use the human rig (the golden deer, Jatayu, the Pushpaka).

A creature is what its film draw function sends to the stage, taken by Capture: ray-marched SDF figures with their uniforms, and the
triangle meshes the draw function builds for each pose (Jatayu's feathers, the Pushpaka's flags).  Its Rig, a table of Bones, maps that
to bone transforms.  SDF bones read the film solver's uniforms (joint points, frames, scalars); mesh bones read their frames off the
film's own mesh vertices, whose topology does not change with the pose.

Weights.  An SDF vertex is measured as skin.py measures a human: each bone's subtree is turned a little in the film's uniforms (or its
scalar nudged) and the field's response says how much of the vertex rides on it; skin.refine then fits the weights at the clips' frames.
A mesh vertex is fitted by least squares to where the film puts that very vertex at the clips' frames."""
import math
from dataclasses import dataclass
from typing import Callable
import numpy as np
from scipy.optimize import nnls
import moderngl as mgl
from film import gl, fig_uniforms
from lau.stage import model, Solved, hexc
from skeleton import nz, swing, rot_axis
import skin as SK
import look as LK

Y = np.array([0., 1, 0])


class Capture:
    """a stand-in for lau.stage.Stage that keeps what a film draw function sends instead of drawing it"""

    def __init__(self, t=0.):
        self.t = t; self.figs = []; self.meshes = []

    def fig(self, fig, pose=None, at=(0, 0, 0), yaw=0., pitch=0., roll=0., scale=1., face=None, M=None, u=None, texs=None, shadow=True, draw=True):
        assert not fig.human, 'a human figure goes through bake/make.py'
        Mf = model(at, yaw, pitch, roll, scale) if M is None else np.asarray(M, float); us = dict(J=np.zeros((20, 3)))
        if draw: self.figs.append(dict(fig=fig, M=Mf, U=fig_uniforms(fig, None, face, u), face=face))
        return Solved(us, Mf, float(np.linalg.norm(Mf[:3, 0])))

    def mesh(self, pos, nrm, uv, idx, kind=0, col=('#c03020', '#601010', '#e0b040'), cls=1., ink=.9, u=None, texs=None, part=1., frag='mesh.frag', twosided=True):
        uu = dict(kind=int(kind), cA=hexc(col[0]), cB=hexc(col[1]), cC=hexc(col[2]), cls=float(cls), inkw=float(ink), part=float(part), **(u or {}))
        self.meshes.append(dict(pos=np.asarray(pos, float), nrm=np.asarray(nrm, float), uv=np.asarray(uv, float), idx=np.asarray(idx, int), u=uu, texs=texs or {}, frag=frag))


@dataclass(frozen=True)
class Bone:
    name: str
    parent: str             # '' for the root
    rule: str               # root | frame | swing | fn | mesh
    origin: tuple = None    # (uniform array, index or None): the point the bone sits on
    aim: tuple = None       # swing: the point the bone points at
    frame: str = None       # frame: the uniform holding the figure -> local rotation (the bone turns by its transpose)
    own: tuple = ()         # uniform entries that move rigidly with the bone, (array, index) or ('F', frame)
    fn: Callable = None     # fn: (U, G so far) -> (R, o)
    nudge: tuple = ()       # fn bones: (uniform, index or None) scalars whose change turns the bone (to measure its weights)
    mesh: tuple = None      # mesh: (layer, (origin vertices), (aim vertices), (side vertices from), (side vertices to))
    hide: tuple = None      # mesh: the figure-space point the bone folds to, scaled to nothing, in a pose that does not draw its layer
    role: str = ''


def pt(U, ref):
    a, i = ref; x = np.asarray(U[a], float); return x if i is None else x[i]


class Rig:
    """the bones of a creature, bound where its uniforms are U0 and its meshes state0.  The interface the bake uses is skeleton.Rig's:
    bones, parent, children, index, G0, globals(U, state), perturb(U, i, R), subtree(i)."""

    def __init__(self, bones, U0, state0=None):
        self.bones = list(bones); self.index = {b.name: i for i, b in enumerate(self.bones)}; self.gear = None
        self.parent = np.array([self.index[b.parent] if b.parent else -1 for b in self.bones])
        assert all(p < i for i, p in enumerate(self.parent)), 'a parent comes before its children'
        self.children = [[j for j, p in enumerate(self.parent) if p == i] for i in range(len(self.bones))]
        self.G0 = None; self.G0 = self.globals(U0, state0)

    def subtree(self, i):
        out = [i]
        for c in self.children[i]: out += self.subtree(c)
        return out

    def sdf(self):
        """the bones the SDF figure moves: every bone before the first mesh bone"""
        return next((i for i, b in enumerate(self.bones) if b.rule == 'mesh'), len(self.bones))

    def globals(self, U, state=None):
        """(n, 4, 4) bone -> world transforms.  state: dict(M=the figure's model matrix, mesh={layer: vertices}) for one pose; without
        it the SDF bones are in figure space and the mesh bones keep their bind"""
        n = len(self.bones); G = np.zeros((n, 4, 4)); G[:, 3, 3] = 1; state = state or {}
        for i, b in enumerate(self.bones):
            P = G[self.parent[i], :3, :3] if self.parent[i] >= 0 else np.eye(3)
            if b.rule == 'root': R, o = np.eye(3), np.zeros(3)
            elif b.rule == 'frame': R, o = np.asarray(U[b.frame], float).T, pt(U, b.origin)
            elif b.rule == 'fn': R, o = b.fn(U, G)
            elif b.rule == 'swing':
                o = pt(U, b.origin); d = nz(pt(U, b.aim) - o)
                if self.G0 is None:                                       # binding: y along the bone, x as close to the parent's x as it can be
                    x = P[:, 0] - d * (P[:, 0] @ d)
                    if np.linalg.norm(x) < .3: x = P[:, 2] - d * (P[:, 2] @ d)
                    x = nz(x); R = np.stack([x, d, np.cross(x, d)], 1)
                else:
                    P0 = self.G0[self.parent[i], :3, :3]; B0 = self.G0[i, :3, :3]
                    R = P @ swing(P0.T @ B0[:, 1], P.T @ d) @ (P0.T @ B0)
            elif b.rule == 'mesh':
                if 'mesh' not in state: G[i] = self.G0[i]; continue
                if b.mesh[0] not in state['mesh']:
                    G[i] = 0; G[i, 3, 3] = 1; G[i, :3, 3] = (state.get('M', np.eye(4)) @ np.append(b.hide, 1.))[:3]; continue
                R, o = mesh_frame(state['mesh'][b.mesh[0]], *b.mesh[1:])
            else: raise ValueError(b.rule)
            G[i, :3, :3] = R; G[i, :3, 3] = o
        M = state.get('M')
        if M is not None:
            k = np.array([b.rule not in ('root', 'mesh') for b in self.bones]); G[k] = M @ G[k]
        return G

    def perturb(self, U, i, R):
        """U with bone i's subtree turned rigidly by R about bone i's origin"""
        o = self.globals(U)[i, :3, 3]; U2 = dict(U)
        for j in self.subtree(i):
            for k, e in self.bones[j].own:
                if k == 'F': U2[e] = np.asarray(U2[e]) @ R.T; continue
                if U2[k] is U[k]: U2[k] = np.array(U[k], float).copy()
                if e is None: U2[k] = o + R @ (U2[k] - o)
                else: U2[k][e] = o + R @ (U2[k][e] - o)
        return U2


def mesh_frame(P, a, b, c0, c1):
    """a frame from mesh vertices: origin at the mean of a, z toward the mean of b, x along the mean of c1 minus the mean of c0"""
    o = P[list(a)].mean(0); z = nz(P[list(b)].mean(0) - o); x = P[list(c1)].mean(0) - P[list(c0)].mean(0); x = nz(x - z * (x @ z))
    return np.stack([x, np.cross(z, x), z], 1), o



def shares(probe, rig, U0, V, texs):
    """W[b, v]: the share of SDF vertex v that moves with bone b's subtree (NaN where unmeasured), for the SDF bones; as
    skin.subtree_shares, with scalar-driven bones (fn bones with a nudge) turned by nudging their scalar"""
    nb = rig.sdf(); g = SK.grad(probe, U0, V, texs); W = np.full((nb, len(V)), np.nan); W[0] = 1; W[1] = 1; G0 = rig.globals(U0)
    for b in range(2, nb):
        bone = rig.bones[b]; o = G0[b, :3, 3]; reach = max(np.linalg.norm(G0[rig.subtree(b), :3, 3] - o, axis=1).max(), .3) + 1.; t = SK.STEP / reach
        moves = []; Vh = np.c_[V, np.ones(len(V))]
        if not bone.nudge and any(rig.bones[j].own for j in rig.subtree(b)):          # the subtree turned rigidly about the bone
            for a in np.eye(3):
                R = rot_axis(a, math.degrees(t)); moves.append((rig.perturb(U0, b, R), rig.perturb(U0, b, R.T), (V - o) @ ((R - R.T) / 2).T))
        for key, i in bone.nudge:
            def nudged(dv):
                U = dict(U0); x = np.array(U0[key], float).copy()
                if i is None: x = x + dv
                else: x[i] += dv
                U[key] = x if np.ndim(x) else float(x); return U
            Gn = rig.globals(nudged(1e-3)); dR = Gn[b, :3, :3] @ G0[b, :3, :3].T; ang = math.acos(min(1., (np.trace(dR) - 1) / 2))
            if ang < 1e-9: continue
            dv = 1e-3 * t / ang; Up, Um = nudged(dv), nudged(-dv); I0 = np.linalg.inv(G0[b])            # the bone itself turns by its scalar
            moves.append((Up, Um, (Vh @ (rig.globals(Up)[b] @ I0).T - Vh @ (rig.globals(Um)[b] @ I0).T)[:, :3] / 2))
        if not moves: continue
        num = np.zeros(len(V)); den = np.zeros(len(V)); dd2 = np.zeros(len(V)); fits = []
        for Up, Um, mv in moves:
            dp, _ = probe.dist(Up, V, texs); dm, _ = probe.dist(Um, V, texs)
            dd = (dp.astype(np.float64) - dm) / 2; pred = -(g * mv).sum(1)
            num += dd * pred; den += pred * pred; dd2 += dd * dd; fits.append((dd, pred))
        ok = den > (SK.LEVER * t) ** 2 * len(moves) / 3; w = np.where(ok, num / np.maximum(den, 1e-30), 0)
        res = sum((dd - w * pred) ** 2 for dd, pred in fits); ok &= res <= SK.FIT * np.maximum(dd2, den * 1e-6)
        W[b, ok] = w[ok]
    return W


# ------------------------------------------------------------------ meshes the film builds per pose
@dataclass
class Grid:
    """one film mesh laid out as items x rows x cols (feathers along u by v, a strip along its length by its width, a tube's rings by
    their points), and the rows and cols the game keeps"""
    items: int
    rows: int
    cols: int
    keep_rows: tuple
    keep_cols: tuple
    item_major: bool = True          # vertex index = (item * rows + row) * cols + col; False: a CL.strip, rows of points by cols

    def index(self, it, r, c): return (it * self.rows + r) * self.cols + c

    def reduce(self, m):
        """(kept vertex ids into the film mesh, the game's triangles over them, the item and row each kept vertex belongs to)"""
        ids, item, row = [], [], []
        for it in range(self.items):
            for r in self.keep_rows:
                for c in self.keep_cols: ids.append(self.index(it, r, c)); item.append(it); row.append(r)
        nr, nc = len(self.keep_rows), len(self.keep_cols); F = []
        for it in range(self.items):
            for r in range(nr - 1):
                for c in range(nc - 1):
                    a = (it * nr + r) * nc + c; F += [[a, a + 1, a + nc], [a + 1, a + nc + 1, a + nc]]
        F = np.array(F, int)
        P = m['pos'][ids]; n0 = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]).sum(0); ref = m['nrm'][ids].sum(0)
        if n0 @ ref < 0: F = F[:, ::-1]                                        # wind as the film's normals face
        return np.array(ids), F, np.array(item), np.array(row)


def keep(n, k):
    """k rows of n, evenly spread, both ends kept"""
    return tuple(sorted({int(round(x)) for x in np.linspace(0, n - 1, k)}))


def feather_grid(m, rows_kept, all_cols=False):
    """a FEATHER mesh (jatayu.feathers): uv.x = feather id + u * .98, uv.y = side; the layout read off its uv.  The game keeps the
    two edges of each feather, or every column (the curl across the vane) with all_cols"""
    uv = m['uv']; nv = int(np.argmax(np.abs(uv[1:, 0] - uv[0, 0]) > 1e-9)) + 1; it0 = np.floor(uv[:, 0] + 1e-6) == np.floor(uv[0, 0] + 1e-6)
    nl = int(np.argmax(~it0)) // nv if not it0.all() else len(uv) // nv
    assert len(uv) % (nl * nv) == 0
    return Grid(len(uv) // (nl * nv), nl, nv, keep(nl, rows_kept(nl)), tuple(range(nv)) if all_cols else (0, nv - 1))


def strip_grid(k, m, keep_rows=None, keep_cols=None):
    return Grid(1, k, m, keep_rows or tuple(range(k)), keep_cols or tuple(range(m)))


def fit_mesh_weights(Gs, G0, Xs, X0, cand, top=4, mu=30.):
    """least-squares skinning weights for mesh vertices: Gs (k, bones, 4, 4) bone transforms and Xs (k, n, 3) the film's own vertex
    positions at k fitting frames; X0 (n, 3) bind positions, cand (n, c) the bones each vertex may ride.  Non-negative, summing to one
    (a heavy row), the top four kept and fitted again.  Returns (n, bones) weights and the per-vertex rms residual."""
    k, nb = Gs.shape[:2]; n = len(X0); inv0 = np.linalg.inv(G0); Xh = np.c_[X0, np.ones(n)]; w = np.zeros((n, nb)); res = np.zeros(n)
    M = np.einsum('kbij,bjl->kbil', Gs, inv0)[:, :, :3]                       # (k, bones, 3, 4)
    for v in range(n):
        c = cand[v]; A = np.einsum('kcij,j->kic', M[:, c], Xh[v]).reshape(3 * k, len(c)); y = Xs[:, v].reshape(-1)
        A1 = np.vstack([A, np.full((1, len(c)), mu)]); y1 = np.append(y, mu)
        x, _ = nnls(A1, y1)
        if (x > 0).sum() > top:
            s = np.argsort(-x)[:top]; x2, _ = nnls(A1[:, s], y1); x = np.zeros(len(c)); x[s] = x2
        x = x / max(x.sum(), 1e-9); w[v, c] = x; res[v] = math.sqrt(((A @ x - y) ** 2).sum() / k)
    return w, res


# ------------------------------------------------------------------ the atlas: SDF texels from surf(), mesh texels from the film's own fragment shader
UV_VS = '''#version 430
in vec2 iat; in vec3 ip; in vec3 in_; in vec2 iuv; out vec3 vp, vn_; out vec2 vuv;
void main(){ vp = ip; vn_ = in_; vuv = iuv; gl_Position = vec4(iat * 2. - 1., 0, 1); }'''


def frag_texels(layers, size):
    """render each mesh layer's own film fragment shader over the atlas: layers are dicts of frag, u, texs, P, N, film uv, atlas UV
    and F.  Returns base rgb, class + ink (alpha of g1), shadow rgb, per texel; class 0 where nothing drew (the shader discarded)"""
    c = gl.ctx(); tx = [c.texture((size, size), 4, dtype='f4') for _ in range(4)]; fb = c.framebuffer(tx); fb.use(); fb.clear(0, 0, 0, 0)
    c.viewport = (0, 0, size, size); c.disable(mgl.DEPTH_TEST); c.disable(mgl.BLEND)
    for L in layers:
        prog = gl.program(L['frag'], vs=UV_VS); F = L['F']
        data = np.hstack([L['UV'], L['P'], L['N'], L['uv']]).astype('f4'); vb = c.buffer(data.tobytes()); ib = c.buffer(np.asarray(F, 'i4').tobytes())
        vao = c.vertex_array(prog, [(vb, '2f 3f 3f 2f', 'iat', 'ip', 'in_', 'iuv')], ib)
        u = dict(ro=(0., 0., 1e4), CamR=np.eye(3), far=1e6, objId=1., ortho=0., fT=0., **L['u'])
        if 'rep' in u and 'rep' in prog: u['rep'] = tuple(list(u['rep']) + [0] * 4)[:prog['rep'].dimension]      # as Stage.mesh pads it
        gl.set_uniforms(prog, u)
        if L['texs']: gl.bind(prog, L['texs'])
        fb.use(); vao.render(mgl.TRIANGLES); vao.release(); vb.release(); ib.release()
    out = [np.frombuffer(t.read(), 'f4').reshape(size, size, 4).copy() for t in tx]; fb.release()
    for t in tx: t.release()
    return out[1], out[2]


def bake_atlas(sdf_parts, V, F2, UV, vmap, owner_layer, layers, size, emissive_scale=1.):
    """the two atlases, as look.bake makes them, for a mesh that mixes SDF triangles (owner_layer -1) and film mesh triangles (the
    layer they came from).  Texels a mesh layer's shader discarded keep class 0: the runtime discards them.  Emissive texels (class
    4) are stored divided by emissive_scale, so lamps brighter than white keep their hue.  Returns base, shade, coverage and the
    cut-out mask"""
    tri, bc = LK.raster(F2, UV, size); m = tri >= 0; base = np.zeros((size, size, 4), np.float32); shade = np.zeros((size, size, 4), np.float32)
    lay = np.where(m, owner_layer[np.maximum(tri, 0)], -2); sd = lay == -1
    if sd.any():
        f = tri[sd]; b = bc[sd]; corners = vmap[F2[f]]; P = (V[corners] * b[..., None]).sum(1); owner = corners[:, 0]; ix = np.argwhere(sd)
        for pt_ in sdf_parts:
            k = (owner >= pt_['lo']) & (owner < pt_['hi'])
            if not k.any(): continue
            Q = P[k] @ pt_['M'][:3, :3].T + pt_['M'][:3, 3]; Q = pt_['probe'].project(pt_['U'], Q, pt_['texs']); S = pt_['probe'].surf(pt_['U'], Q, pt_['texs'])
            r, cc = ix[k, 0], ix[k, 1]; base[r, cc, :3] = S['base']; base[r, cc, 3] = S['ao']; shade[r, cc, :3] = S['sh']; shade[r, cc, 3] = S['cls']
    kept = sd.copy()
    if layers:
        g1, g2 = frag_texels(layers, size); mk = (lay >= 0) & (g1[..., 3] >= 1.)
        base[mk, :3] = g1[mk, :3]; base[mk, 3] = 1.; shade[mk, :3] = g2[mk, :3]; shade[mk, 3] = np.floor(g1[mk, 3]); kept |= mk
    cut = m & ~kept; base[np.round(shade[..., 3]) == 4, :3] /= emissive_scale
    base, _ = LK.dilate(base, kept, 16); shade, _ = LK.dilate(shade, kept, 16); shade[cut, 3] = 0.
    A = np.concatenate([LK.srgb8(base[..., :3]), np.round(np.clip(base[..., 3:], 0, 1) * 255).astype(np.uint8)], -1)
    B = np.concatenate([LK.srgb8(shade[..., :3]), np.round(np.clip(shade[..., 3:] / LK.CLASS_SCALE, 0, 1) * 255).astype(np.uint8)], -1)
    return A, B, m.mean(), cut
