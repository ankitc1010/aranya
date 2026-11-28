"""Quick looks at a mesh on the bake's own GL context: orthographic front and side views, flat light, per-vertex colour."""
import numpy as np
import moderngl as mgl
from PIL import Image
from film import gl

VS = '''#version 430
uniform mat4 M; in vec3 ip; in vec3 in_; in vec3 ic; out vec3 n; out vec3 c;
void main(){ gl_Position = M * vec4(ip, 1); n = in_; c = ic; }'''
FS = '''#version 430
in vec3 n; in vec3 c; out vec4 o; uniform vec3 L;
void main(){ float k = max(dot(normalize(n), L), 0.) * .75 + .25; o = vec4(pow(c * k, vec3(1./2.2)), 1); }'''


def normals(P, F):
    N = np.zeros_like(P); fn = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    for k in range(3): np.add.at(N, F[:, k], fn)
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)


def ortho(yaw, ctr, half, near=-50, far=50):
    """camera on the figure's front (yaw 0 looks along -z at the figure's face) turned by yaw degrees about y"""
    a = np.radians(yaw); R = np.array([[np.cos(a), 0, -np.sin(a)], [0, 1, 0], [np.sin(a), 0, np.cos(a)]])
    M = np.eye(4); M[:3, :3] = R / half; M[:3, 3] = -R @ np.asarray(ctr) / half; M[2] *= -half * 2 / (far - near); M[2, 3] = 0
    return M


def shot(P, F, C=None, yaws=(0, 90), size=(512, 640), ctr=(0, 8.2, 0), half=9.2, path=None):
    c = gl.ctx(); prog = c.program(vertex_shader=VS, fragment_shader=FS)
    P = np.asarray(P, np.float32); N = normals(P.astype(np.float64), F).astype(np.float32)
    C = np.full_like(P, .7) if C is None else np.asarray(C, np.float32)
    vb = c.buffer(np.hstack([P, N, C]).astype('f4').tobytes()); ib = c.buffer(np.asarray(F, 'i4').tobytes())
    vao = c.vertex_array(prog, [(vb, '3f 3f 3f', 'ip', 'in_', 'ic')], ib)
    w, h = size; fb = c.framebuffer([c.texture((w, h), 4)], c.depth_renderbuffer((w, h))); ims = []
    for y in yaws:
        fb.use(); c.viewport = (0, 0, w, h); fb.clear(.93, .91, .86, 1, depth=1.); c.enable(mgl.DEPTH_TEST)
        M = ortho(y, ctr, half); M[0] *= h / w
        prog['M'].write(M.T.astype('f4').tobytes()); prog['L'].value = (.4, .6, .7)
        vao.render(mgl.TRIANGLES)
        ims.append(np.frombuffer(fb.read(components=3), np.uint8).reshape(h, w, 3)[::-1])
    c.disable(mgl.DEPTH_TEST); vao.release(); vb.release(); ib.release(); fb.release()
    im = np.concatenate(ims, 1)
    if path: Image.fromarray(im).save(path)
    return im
