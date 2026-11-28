"""Bridge to the LAU film engine at ~/Projects/Movies/ramayana (read only), and a GPU probe of one figure's signed distance field.

Run every bake script with the film's python:
    ~/Projects/Movies/ramayana/.mm/env/bin/python bake/make.py rama

A figure program evaluates map(p) -> (distance, part) and surf(p, n, part, Surf) in figure space.  The probe compiles the figure's own
GLSL with a main() of ours instead of fig_main.glsl, so it reads the distance and the film's surface (base, shadow, class, ink, shading
normal) at any list of points, or on a regular grid, under any set of rig uniforms."""
import os, sys, math
import numpy as np

FILM = os.environ.get('LAU_FILM', os.path.expanduser('~/Projects/Movies/ramayana'))
HERE = os.path.dirname(os.path.abspath(__file__))
os.environ.setdefault('__EGL_VENDOR_LIBRARY_DIRS', '/usr/share/glvnd/egl_vendor.d')
for p in (FILM, os.path.join(HERE, '.pydeps')):
    if p not in sys.path: sys.path.insert(0, p)

import moderngl as mgl                                  # noqa: E402
import lau.stage as ST                                  # noqa: E402
from lau.shot import *                                  # noqa: E402,F401  (Stage, Cam, Light, Face, Pose, PZ, PR, V, gl ...)
from lau import gl                                      # noqa: E402
from lau.rig import solve                               # noqa: E402

OUT = os.path.join(HERE, 'out')
TEXW = 2048                                             # points per row of the probe's point texture

MAIN = r'''
#ifdef GRID
uniform vec3 g0, gh; uniform float gz;
#else
uniform sampler2D tP;
#endif
layout(location=0) out vec4 o0;
layout(location=1) out vec4 o1;
layout(location=2) out vec4 o2;
layout(location=3) out vec4 o3;
vec3 nrm(vec3 p,float e){vec2 k=vec2(1,-1)*e;return normalize(k.xyy*map(p+k.xyy).x+k.yyx*map(p+k.yyx).x+k.yxy*map(p+k.yxy).x+k.xxx*map(p+k.xxx).x);}
void main(){
  ivec2 c=ivec2(gl_FragCoord.xy);
#ifdef GRID
  vec3 p=g0+gh*vec3(c.x,c.y,gz);
#else
  vec3 p=texelFetch(tP,c,0).xyz;
#endif
  initRig();
  vec2 m=map(p);
#ifdef SURF
  vec3 n=nrm(p,.0035);
  Surf f;f.base=Pb[int(m.y+.5)];f.sh=Ps[int(m.y+.5)];f.cls=Pc[int(m.y+.5)];f.ink=.9;f.part=m.y;f.ns=n;f.ao=1.;f.glow=0.;
  surf(p,n,int(m.y+.5),f);
  float ao=0.;for(int i=1;i<=4;i++){float q=float(i)*.085;ao+=max(0.,q-map(p+n*q).x)/q;}
  ao=clamp(1.-ao*.26,0.,1.)*f.ao;
  o0=vec4(f.base*(1.+f.glow),f.cls);o1=vec4(f.sh,f.ink);o2=vec4(normalize(f.ns),m.y);o3=vec4(n,ao);
#else
  o0=vec4(m,0,0);o1=o2=o3=vec4(0);
#endif
}
'''


def fig_uniforms(fig, pose=None, face=None, u=None):
    """the uniforms Stage.fig gives a figure program, without the camera: rig, palette, proportions, face box, per-call extras"""
    us = solve(pose or Pose(), fig.dim, fig.build) if fig.human else dict(J=np.zeros((20, 3)))
    fu = dict(Pb=fig.Pb, Ps=fig.Ps, Pc=fig.Pc, HS=np.array(fig.hs, 'f4'), faceBox=fig.box, Wind=(0, 0, 0), jaw=0., fT=0., **us)
    fu.update(fig.u); fu.update(u or {}); fu.pop('bound', None)
    if face is not None and hasattr(face, 'mouth'): fu['jaw'] = float(face.mouth)
    return fu


class Probe:
    """map() and surf() of one figure at figure-space points.  U is a uniform dict as fig_uniforms makes it; texs its textures."""

    def __init__(self, fig):
        self.fig = fig; head = 'fig_head.glsl' if fig.human else 'prop_head.glsl'
        src = '#include "%s"\n#include "%s"\n%s' % (head, fig.glsl, MAIN)
        self.p_dist = gl.program(src, defs=fig.defs); self.p_surf = gl.program(src, defs=fig.defs + '\n#define SURF')
        self.p_grid = gl.program(src, defs=fig.defs + '\n#define GRID')
        self._fb = {}

    def _target(self, w, h, n):
        k = (w, h, n)
        if k not in self._fb:
            c = gl.ctx(); tx = [c.texture((w, h), 4, dtype='f4') for _ in range(n)]
            for t in tx: t.filter = (mgl.NEAREST, mgl.NEAREST)
            self._fb[k] = (c.framebuffer(tx), tx)
        return self._fb[k]

    def _run(self, prog, U, texs, w, h, n):
        fb, tx = self._target(w, h, n); fb.use(); c = gl.ctx(); c.viewport = (0, 0, w, h); c.disable(mgl.BLEND); c.disable(mgl.DEPTH_TEST)
        gl.set_uniforms(prog, U)
        if texs: gl.bind(prog, texs, start=1)
        gl.quad(prog).render(mgl.TRIANGLE_STRIP)
        return [np.frombuffer(t.read(), 'f4').reshape(h, w, 4) for t in tx[:n]]

    def _points(self, prog, U, P, texs, n):
        P = np.asarray(P, np.float32).reshape(-1, 3); N = len(P); rows = max(1, -(-N // TEXW)); buf = np.zeros((rows * TEXW, 4), np.float32); buf[:N, :3] = P
        c = gl.ctx(); tp = c.texture((TEXW, rows), 4, buf.tobytes(), dtype='f4'); tp.filter = (mgl.NEAREST, mgl.NEAREST); tp.use(0)
        if 'tP' in prog: prog['tP'].value = 0
        out = self._run(prog, U, texs, TEXW, rows, n); tp.release()
        return [o.reshape(-1, 4)[:N] for o in out]

    def dist(self, U, P, texs=None, chunk=TEXW * 1024):
        """distance and part id at each point"""
        P = np.asarray(P, np.float32).reshape(-1, 3); D = np.empty(len(P), np.float32); M = np.empty(len(P), np.float32)
        for i in range(0, len(P), chunk):
            o, = self._points(self.p_dist, U, P[i:i + chunk], texs, 1); D[i:i + chunk] = o[:, 0]; M[i:i + chunk] = o[:, 1]
        return D, M

    def surf(self, U, P, texs=None, chunk=TEXW * 256):
        """the film's surface at each point (put the points on the surface first): base, shadow (linear rgb), class, ink, shading normal,
        part, geometric normal, ambient occlusion"""
        P = np.asarray(P, np.float32).reshape(-1, 3); parts = []
        for i in range(0, len(P), chunk): parts.append(np.concatenate(self._points(self.p_surf, U, P[i:i + chunk], texs, 4), 1))
        A = np.concatenate(parts, 0)
        return dict(base=A[:, 0:3], cls=A[:, 3], sh=A[:, 4:7], ink=A[:, 7], ns=A[:, 8:11], part=A[:, 11], n=A[:, 12:15], ao=A[:, 15])

    def grid(self, U, lo, h, dims, texs=None):
        """distance on a regular grid: lo the first point, h the spacing, dims (nx, ny, nz); returns float32 (nx, ny, nz)"""
        nx, ny, nz = dims; V_ = np.empty((nx, ny, nz), np.float32); prog = self.p_grid
        gl.set_uniforms(prog, dict(g0=tuple(float(x) for x in lo), gh=(float(h),) * 3))
        for z in range(nz):
            prog['gz'].value = float(z)
            o, = self._run(prog, U, texs, nx, ny, 1); V_[:, :, z] = o[:, :, 0].T
        return V_

    def project(self, U, P, texs=None, iters=6, level=0.):
        """move points onto the level set d = level along the field's gradient (Newton steps with the gradient's own length)"""
        P = np.asarray(P, np.float64).copy(); e = 2e-3
        for _ in range(iters):
            d, _m = self.dist(U, P, texs); d = d - level
            g = np.stack([(self.dist(U, P + e * np.eye(3)[k], texs)[0] - self.dist(U, P - e * np.eye(3)[k], texs)[0]) / (2 * e) for k in range(3)], 1)
            gl2 = np.maximum((g * g).sum(1), 1e-6); step = (d / gl2)[:, None] * g
            P -= np.clip(step, -.2, .2)
        return P.astype(np.float32)


def face_texture(fig, face):
    """the painted face decal as RGBA uint8, top row first, as Fig.facetex paints it (BGRA from cairo, swizzled)"""
    if fig.facefn is None: return None
    a = fig.facefn(face if face is not None else Face())
    return a[..., [2, 1, 0, 3]].copy()


def face_tex(fig, face):
    return fig.facetex(face if face is not None else Face()) if fig.facefn is not None else None
