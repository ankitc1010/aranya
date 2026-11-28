"""Bone weights for a mesh cut from a film figure, and the skinning that poses it.

measured(): turn each bone's subtree a little in the film rig itself and read how far the figure's surface moves at every vertex.
The SDF answers along the surface normal only: d changes by -grad(d) . delta where delta is the rigid motion the vertex would make if
it rode on that subtree, so the least-squares ratio of the measured change to that prediction, over three axes and both signs, is the
share of the vertex that rides on the subtree (the sum of the weights of the subtree's bones).  Differences down the tree give each
bone's own weight.  Where the motion is tangent to the surface or the vertex sits on the pivot, the ratio says nothing; those vertices
take the harmonic average of their neighbours."""
import math
import numpy as np
import scipy.sparse as sp
import scipy.sparse.linalg as spl
from skeleton import rot_axis

STEP = .003          # figure units the far end of a subtree moves when it is turned: thin rings and fingers stay linear over it
LEVER = .12          # figure units: a vertex needs this much predicted normal motion per radian to be measured
FIT = .25            # a vertex whose three axes disagree by more than this (residual over signal) is not measured
OUTLIER = .15        # a share this far from the median of its neighbours is a lone mismeasure (a vertex on a crease between two parts)


def adjacency(F, n):
    i = np.concatenate([F[:, 0], F[:, 1], F[:, 2], F[:, 1], F[:, 2], F[:, 0]]); j = np.concatenate([F[:, 1], F[:, 2], F[:, 0], F[:, 0], F[:, 1], F[:, 2]])
    A = sp.coo_matrix((np.ones(len(i)), (i, j)), shape=(n, n)).tocsr(); A.data[:] = 1; return A


def harmonic_fill(A, x, known):
    """x on the unknown vertices made the average of their neighbours, the known ones held"""
    if known.all(): return x
    L = sp.diags(np.asarray(A.sum(1)).ravel()) - A; u = ~known
    if not known.any(): return np.zeros_like(x)
    Luu = L[u][:, u]; Luk = L[u][:, known]
    y = x.copy(); y[u] = spl.spsolve(Luu.tocsc() + sp.identity(u.sum()) * 1e-9, -Luk @ x[known]); return y


def grad(probe, U, V, texs, e=2e-3):
    return np.stack([(probe.dist(U, V + e * np.eye(3)[k], texs)[0] - probe.dist(U, V - e * np.eye(3)[k], texs)[0]) / (2 * e) for k in range(3)], 1)


def subtree_shares(probe, rig, U0, V, texs):
    """W[b, v]: share of vertex v that moves with bone b's subtree, NaN where unmeasured"""
    g = grad(probe, U0, V, texs); nb = len(rig.bones); W = np.full((nb, len(V)), np.nan); W[0] = 1; W[1] = 1
    G0 = rig.globals(U0)
    for b in range(2, nb):
        if rig.bones[b].rule == 'prop': continue
        o = G0[b, :3, 3]; reach = max(np.linalg.norm(G0[rig.subtree(b), :3, 3] - o, axis=1).max(), .3) + 1.
        t = STEP / reach; deg = math.degrees(t); num = np.zeros(len(V)); den = np.zeros(len(V)); dd2 = np.zeros(len(V)); fits = []
        for a in np.eye(3):
            dp, _ = probe.dist(rig.perturb(U0, b, rot_axis(a, deg)), V, texs); dm, _ = probe.dist(rig.perturb(U0, b, rot_axis(a, -deg)), V, texs)
            dd = (dp.astype(np.float64) - dm) / 2; pred = -(g * np.cross(a * t, V - o)).sum(1)
            num += dd * pred; den += pred * pred; dd2 += dd * dd; fits.append((dd, pred))
        ok = den > (LEVER * t) ** 2; w = np.where(ok, num / np.maximum(den, 1e-30), 0)
        res = sum((dd - w * pred) ** 2 for dd, pred in fits); ok &= res <= FIT * np.maximum(dd2, den * 1e-6)
        W[b, ok] = w[ok]
    return W


def ring_table(A, rings=2):
    """for each vertex, its neighbours within `rings` edges, padded with -1"""
    R = A.copy()
    for _ in range(rings - 1): R = R + R @ A
    R = R.tocsr(); R.setdiag(0); R.eliminate_zeros(); deg = np.diff(R.indptr); T = np.full((R.shape[0], deg.max()), -1)
    for i in range(R.shape[0]): T[i, :deg[i]] = R.indices[R.indptr[i]:R.indptr[i + 1]]
    return T


def drop_outliers(x, known, T, tol=OUTLIER):
    """a measured share that differs from the median of its two-ring by more than tol is not trusted"""
    nb = np.where(T >= 0, np.where(known[T], x[T], np.nan), np.nan); med = np.nanmedian(np.where(np.isnan(nb).all(1, keepdims=True), x[:, None], nb), 1)
    return known & ~(np.abs(x - med) > tol)


def weights_from_shares(rig, W, A, top=4):
    """per-bone weights (n_verts, n_bones) from subtree shares: drop lone outliers, fill the unmeasured, clamp, keep each share under its
    parent's, difference"""
    nb, nv = W.shape; S = np.zeros_like(W); T = ring_table(A)
    for b in range(nb):
        known = ~np.isnan(W[b]); x = np.where(known, np.clip(W[b], 0, 1), 0)
        if b > 1: known = drop_outliers(x, known, T)
        S[b] = np.clip(harmonic_fill(A, x, known), 0, 1)
    for b in range(1, nb): S[b] = np.minimum(S[b], S[rig.parent[b]])
    w = S.copy()
    for b in range(nb):
        for c in rig.children[b]: w[b] -= S[c]
    return limit(np.clip(w, 0, None).T, top)


def limit(w, top=4):
    """keep the top influences per vertex and renormalise"""
    idx = np.argsort(-w, 1)[:, :top]; out = np.zeros_like(w); r = np.arange(len(w))[:, None]; out[r, idx] = w[r, idx]
    s = out.sum(1, keepdims=True); s[s == 0] = 1; return out / s


def segments(rig, U0):
    G = rig.globals(U0); out = []
    for i, b in enumerate(rig.bones):
        a = G[i, :3, 3]; kids = [G[c, :3, 3] for c in rig.children[i]]
        if b.aim is not None: e = rig._pt(U0, b.aim)
        elif kids: e = np.mean(kids, 0)
        else: e = a + G[i, :3, 1] * 1.0
        out.append((a, e))
    return out


def envelope(rig, U0, V, power=6., top=4):
    """the geometric alternative: weight by inverse distance to each bone's segment"""
    D = []
    for a, e in segments(rig, U0):
        ab = e - a; t = np.clip(((V - a) @ ab) / max(ab @ ab, 1e-9), 0, 1); D.append(np.linalg.norm(V - (a + t[:, None] * ab), axis=1))
    D = np.array(D).T; D[:, 0] = np.inf                                      # the root carries nothing
    w = 1 / np.maximum(D, 1e-3) ** power; w /= w.sum(1, keepdims=True); return limit(w, top)


def pose(rig, G, w, V):
    """linear blend skinning of bind-space vertices V to the bone transforms G"""
    M = np.einsum('bij,bjk->bik', G, np.linalg.inv(rig.G0))
    Vh = np.concatenate([V, np.ones((len(V), 1))], 1); out = np.zeros((len(V), 3))
    for b in np.nonzero(w.any(0))[0]: out += w[:, b:b + 1] * (Vh @ M[b].T)[:, :3]
    return out


def refine(probe, rig, Us, V, w0, texs, lam=.05, iters=3, cand=6, level=0., own=None):
    """fit each vertex's weights so that, skinned into the poses Us (the clips' own frames), it lands on the film's surface there.
    Gauss-Newton on sum_k d_k(x_k(w))^2 + lam * K * |w - w0|^2 over the vertex's `cand` strongest bones, weights summing to one.
    This is where the dhoti learns how the film rebuilds it from both legs at full stride, which small turns cannot show.
    own: each vertex's part id in the bind, or NaN.  A frame counts for a vertex with a part id only where the film's nearest part there
    is still its own: a spear shaft that passes through the chest in a stab is not an error to fit away by pulling the shaft onto the
    chest.  Cloth is left NaN: a kilt does blend into the thigh it covers, and fitting it only on itself made it worse."""
    nv, nb = w0.shape; C = np.argsort(-w0, 1)[:, :cand]; r = np.arange(nv)[:, None]
    base = w0[r, C]; base = base / np.maximum(base.sum(1, keepdims=True), 1e-9); wc = base.copy()
    Vh = np.concatenate([V, np.ones((nv, 1))], 1); inv0 = np.linalg.inv(rig.G0); L = lam * len(Us)
    Pbs = [np.einsum('vcij,vj->vci', (G @ inv0)[C][:, :, :3, :], Vh) for G in (rig.globals(U) for U in Us)]
    for _ in range(iters):
        H = np.zeros((nv, cand, cand)); g_ = np.zeros((nv, cand))
        for U, Pb in zip(Us, Pbs):
            x = (wc[..., None] * Pb).sum(1); d, part = probe.dist(U, x, texs); d = d - level; gr = grad(probe, U, x, texs)
            a = (gr[:, None, :] * Pb).sum(-1)
            if own is not None: a = a * (np.isnan(own) | (np.abs(part - own) < .5))[:, None]
            H += a[:, :, None] * a[:, None, :]; g_ -= d[:, None] * a
        H += L * np.eye(cand); g_ += L * (base - wc)
        K = np.zeros((nv, cand + 1, cand + 1)); K[:, :cand, :cand] = H; K[:, :cand, cand] = 1; K[:, cand, :cand] = 1
        rhs = np.concatenate([g_, np.zeros((nv, 1))], 1); delta = np.linalg.solve(K, rhs[..., None])[:, :cand, 0]
        wc = np.clip(wc + delta, 0, None); wc /= np.maximum(wc.sum(1, keepdims=True), 1e-9)
    w = np.zeros_like(w0); w[r, C] = wc
    return limit(w)
