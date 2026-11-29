# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
#
# The encode, decode and endpoint-correction steps re-implement motionbricks/model/soma/kernels.py and
# motionbricks/utils/pose_utils.py (NVlabs/motionbricks 54fc563, Apache 2.0) in NumPy, so the model runs under
# ONNX Runtime without TensorRT or Warp.  The rest of this file is the game's.
"""MotionBricks SOMA under ONNX Runtime: give it four context poses and one to four targets, get the motion between.

    .motion/venv/bin/python bake/motion/mb.py smoke

A pose is SOMA's 30 joints as global rotations from the T pose in `soma_joints.npy` (identity there, so forward kinematics
adds world-axis rest offsets) and the hips' position in metres, y the height above the ground.  The ONNX interface wants
each joint's own frame instead, the rotation times its `standard_offsets` (`soma_model_rig.npz` of the exporter): encode
multiplies it in and decode takes it out.
SOMA model space is y up, +z forward, +x the body's left: the film's figure space, in metres instead of film units.
The model runs at 30 Hz."""
import os, sys, time, json
from dataclasses import dataclass, field
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
MOTION = os.path.join(os.path.dirname(os.path.dirname(HERE)), '.motion')
ONNX = os.path.join(MOTION, 'onnx', 'mmm_v6_soma_fp32.onnx')
JOINTS = os.path.join(MOTION, 'soma_joints.npy')
RIG = os.path.join(MOTION, 'soma_model_rig.npz')
FPS = 30
PER_TOKEN, BOUNDARY = 4, 3

NAMES = ['Hips', 'Spine1', 'Spine2', 'Chest', 'Neck1', 'Neck2', 'Head', 'Jaw', 'LeftEye', 'RightEye',
         'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'LeftHandThumbEnd', 'LeftHandMiddleEnd',
         'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand', 'RightHandThumbEnd', 'RightHandMiddleEnd',
         'LeftLeg', 'LeftShin', 'LeftFoot', 'LeftToeBase', 'RightLeg', 'RightShin', 'RightFoot', 'RightToeBase']
PARENT = [-1, 0, 1, 2, 3, 4, 5, 6, 6, 6, 3, 10, 11, 12, 13, 13, 3, 16, 17, 18, 19, 19, 0, 22, 23, 24, 0, 26, 27, 28]
IX = {n: i for i, n in enumerate(NAMES)}
RLEG, LLEG = IX['RightLeg'], IX['LeftLeg']
REST = np.load(JOINTS, allow_pickle=False) if os.path.exists(JOINTS) else None    # (30, 3) T pose, hips at the origin
STD = np.load(RIG, allow_pickle=False)['standard_offsets'].astype(float) if os.path.exists(RIG) else None
OFFSET = None if REST is None else np.array([REST[j] - REST[p] if p >= 0 else np.zeros(3) for j, p in enumerate(PARENT)])


def ry(a):
    c, s = np.cos(a), np.sin(a); return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


def fk(R, hips):
    """joint positions (..., 30, 3) from global rotations (..., 30, 3, 3) and the hips (..., 3)"""
    P = np.zeros(R.shape[:-2] + (3,)); P[..., 0, :] = hips
    for j in range(1, 30): P[..., j, :] = P[..., PARENT[j], :] + np.einsum('...ab,b->...a', R[..., PARENT[j], :, :], OFFSET[j])
    return P


def heading(P):
    """the training representation's heading from the hip joints: 0 faces +z, pi/2 faces +x"""
    a = P[..., RLEG, :] - P[..., LLEG, :]; a = a * [1, 0, 1]; a /= np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-9)
    f = np.cross([0., 1, 0], a); return np.arctan2(f[..., 0], f[..., 2])


def to_local(R):
    L = R.copy()
    for j in range(1, 30): L[..., j, :, :] = np.swapaxes(R[..., PARENT[j], :, :], -1, -2) @ R[..., j, :, :]
    return L


def to_global(L):
    R = L.copy()
    for j in range(1, 30): R[..., j, :, :] = R[..., PARENT[j], :, :] @ L[..., j, :, :]
    return R


def from6d(x, y):
    x = x / np.linalg.norm(x, axis=-1, keepdims=True); z = np.cross(x, y); z /= np.linalg.norm(z, axis=-1, keepdims=True)
    return np.stack([x, np.cross(z, x), z], -1)


def log_rot(R):
    c = np.clip((np.trace(R, axis1=-2, axis2=-1) - 1) / 2, -1, 1); a = np.arccos(c)
    w = np.stack([R[..., 2, 1] - R[..., 1, 2], R[..., 0, 2] - R[..., 2, 0], R[..., 1, 0] - R[..., 0, 1]], -1)
    s = np.sin(a); k = np.where(s[..., None] > 1e-6, w / (2 * np.maximum(s[..., None], 1e-9)), w / 2)
    return k * np.where(s[..., None] > 1e-6, a[..., None], 1.)


def exp_rot(v):
    a = np.linalg.norm(v, axis=-1, keepdims=True); k = v / np.maximum(a, 1e-12); a = a[..., 0]
    K = np.zeros(v.shape[:-1] + (3, 3)); K[..., 0, 1], K[..., 0, 2], K[..., 1, 2] = -k[..., 2], k[..., 1], -k[..., 0]
    K = K - np.swapaxes(K, -1, -2)
    return np.eye(3) + np.sin(a)[..., None, None] * K + (1 - np.cos(a))[..., None, None] * (K @ K)


def frac(R, w):
    """slerp(I, R, w) for rotation matrices"""
    return exp_rot(log_rot(R) * np.asarray(w)[..., None])


@dataclass
class Pose:
    R: np.ndarray            # (30, 3, 3) global rotations
    hips: np.ndarray         # (3,) metres


@dataclass
class Slot:
    """one target: a body pose, or only where the root should be and which way it faces (radians, 0 = +z)"""
    pose: Pose = None
    root: np.ndarray = None  # (3,) hips position when no pose is given
    face: float = None       # heading when no pose is given
    body: bool = True        # False keeps the pose's root and heading but leaves the body to the model


@dataclass
class Clip:
    R: np.ndarray            # (T, 30, 3, 3)
    hips: np.ndarray         # (T, 3)
    contacts: np.ndarray     # (T, 4): left heel, left toe, right heel, right toe, 0..1
    tokens: int
    ms: float = 0.
    meta: dict = field(default_factory=dict)

    def pose(self, i): return Pose(self.R[i], self.hips[i])


_SESSION = None


def session(path=ONNX, threads=0):
    global _SESSION
    if _SESSION is None:
        import onnxruntime as ort
        o = ort.SessionOptions(); o.intra_op_num_threads = threads
        _SESSION = ort.InferenceSession(path, o, providers=['CPUExecutionProvider'])
    return _SESSION


def encode(context, targets, tokens=range(8, 15), face_x=True):
    """the seven ONNX inputs for four context poses and one to four Slots, aligned so the last context pose stands at the
    origin facing +x as the SOMA engine does; returns (inputs, alignment rotation, alignment offset)"""
    assert len(context) == 4 and 1 <= len(targets) <= 4
    slots = list(targets) + [targets[-1]] * (4 - len(targets)); n = len(targets)
    Rw, Hw, Fw, Pw = [], [], [], []
    for k, s in enumerate(list(context) + slots):
        if k < 4 or s.pose is not None:
            p = s.pose if k >= 4 else s; P = fk(p.R, p.hips); Rw.append(p.R); Hw.append(p.hips); Pw.append(P); Fw.append(heading(P))
        else:                       # the graph turns every slot's 6D into a matrix, masked or not: a root-only slot carries the last context body, turned to its heading
            c = context[-1]; T = ry(float(s.face) - heading(fk(c.R, c.hips))); R = T @ c.R; h = np.asarray(s.root, float)
            Rw.append(R); Hw.append(h); Pw.append(fk(R, h)); Fw.append(float(s.face))
    h0 = Fw[3]; want = np.pi / 2 if face_x else h0; A = ry(h0 - want); a0 = Hw[3] * [1, 0, 1]
    inv = A.T
    hips = np.array([inv @ (h - a0) for h in Hw]); face = np.array([f - (h0 - want) for f in Fw])
    g = np.zeros((1, 8, 5), np.float32); l = np.zeros((1, 8, 4), np.float32); lp = np.zeros((1, 8, 267), np.float32)
    for k in range(8):
        nx = k if k == 3 else min(k + 1, 7)
        g[0, k] = [*hips[k], np.cos(face[k]), np.sin(face[k])]
        dh = np.arctan2(np.sin(face[nx] - face[k]), np.cos(face[nx] - face[k]))
        l[0, k] = [dh * FPS, (hips[nx][0] - hips[k][0]) * FPS, (hips[nx][2] - hips[k][2]) * FPS, hips[k][1]]
        if Pw[k] is not None:
            P = np.einsum('ab,jb->ja', inv, Pw[k] - a0) - hips[k] * [1, 0, 1]; R = inv @ Rw[k] @ STD
            lp[0, k, :87] = P[1:].reshape(-1); lp[0, k, 87:] = np.concatenate([R[:, :, 0], R[:, :, 1]], -1).reshape(-1)
    given = np.array([1] * 4 + [1 if k < n else 0 for k in range(4)], np.int32)
    body = np.array([1] * 4 + [1 if (k < n and slots[k].pose is not None and slots[k].body) else 0 for k in range(4)], np.int32)
    loc = given.copy(); loc[3] = 0; loc[3 + n] = 0
    allow = np.array([[1 if 6 + i in tokens else 0 for i in range(11)]], np.int32)
    return dict(global_root_values=g, has_global_root_values=given[None], local_root_values=l, has_local_root_values=loc[None],
                local_poses=lp, has_local_poses=body[None], allowed_pred_num_tokens=allow), A, a0


def decode(out, A, a0):
    m, tok = out[0][0], int(out[1][0]); n = tok * PER_TOKEN - 2 * BOUNDARY; f = m[BOUNDARY:BOUNDARY + n]
    R = from6d(f[:, 92:272].reshape(n, 30, 6)[..., :3], f[:, 92:272].reshape(n, 30, 6)[..., 3:]) @ np.swapaxes(STD, -1, -2)
    hips = np.einsum('ab,tb->ta', A, f[:, :3]) + a0; R = np.einsum('ab,tjbc->tjac', A, R)
    return Clip(R, hips, np.clip(f[:, -4:], 0, 1), tok)


def correct(c, start, end):
    """the engine's endpoint correction: the first frame lands on the last context pose and the last on the first target
    pose, the start delta fading out as the end delta fades in (local rotations; the root's position blends linearly)"""
    n = len(c.hips); w = np.linspace(0, 1, n); L = to_local(c.R)
    for p, wt, i in ((start, 1 - w, 0), (end, w, n - 1)):
        if p is None: continue
        Lp = to_local(p.R[None])[0]; D = np.swapaxes(L[i], -1, -2) @ Lp            # delta from generated to guide, per joint
        c.hips = c.hips + (p.hips - c.hips[i])[None] * wt[:, None]
        L = L @ frac(D[None].repeat(n, 0), wt[:, None].repeat(30, 1))
    c.R = to_global(L); return c


def generate(context, targets, tokens=range(8, 15), fix=True, sess=None):
    """one generation: Clip at 30 Hz from the last context pose to the first target pose"""
    s = sess or session(); x, A, a0 = encode(context, targets, tokens)
    t0 = time.perf_counter(); out = s.run(None, x); ms = (time.perf_counter() - t0) * 1000
    c = decode(out, A, a0); c.ms = ms
    t = targets[0]
    return correct(c, context[-1], t.pose if (t.pose is not None and t.body) else None) if fix else c


def rest(height=None):
    """SOMA's T pose standing on the ground"""
    h = height if height is not None else -REST[IX['LeftToeBase'], 1] + .02
    return Pose(np.tile(np.eye(3), (30, 1, 1)), np.array([0., h, 0.]))


if __name__ == '__main__' and sys.argv[1:2] == ['smoke']:
    p = rest(); ctx = [p] * 4
    for th in (0, 1, 4, 12):
        s = None
        import onnxruntime as ort
        o = ort.SessionOptions(); o.intra_op_num_threads = th; s = ort.InferenceSession(ONNX, o, providers=['CPUExecutionProvider'])
        tgt = [Slot(root=np.array([0., p.hips[1], 2.]), face=0.)]
        ts = []
        for k in range(4): c = generate(ctx, tgt, sess=s); ts.append(c.ms)
        print('threads', th or 'auto', 'tokens', c.tokens, 'frames', len(c.hips), 'ms per generation', [round(t) for t in ts])
    P = fk(c.R, c.hips)
    print('hips start', c.hips[0].round(3), 'end', c.hips[-1].round(3), 'feet y min', P[:, [24, 25, 28, 29], 1].min(0).round(3))
