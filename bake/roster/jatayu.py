"""Jatayu (chars.jatayu): an SDF body with feather meshes for wings, tail, ruff and back."""
import numpy as np
from film import gl
import anim as AN
from chars import jatayu as JT
from creatures import jatayu as J, build as CB

ID = 'jatayu'
_CLEAR = []


def clear():
    """an empty decal: the atlas is baked without the eye, which the face atlas paints at run time"""
    if not _CLEAR: _CLEAR.append(gl.tex_from(np.zeros((8, 8, 4), np.uint8), mip=False))
    return _CLEAR[0]


def draw(st, pose, m, u, look):
    JT.draw(st, pose, face=J.EXPRESSIONS[J.CLIP_FACE.get(m.name, 'neutral')])


def spec():
    return dict(name='chars.jatayu (BODY and its feathers)', fig=JT.BODY, unit=AN.K, build=CB.build, bindName='jatayu.GLIDE, legs .5, talons .6',
                bind_capture=J.bind_capture, capture=J.capture, texs=lambda cap: dict(tFace=clear()),
                clip_extra=lambda m, us: dict(groundM=round(-2.3 * AN.K, 4), groundNote='jatayu.lying: the film puts his origin about 2.3 units above the ground') if m.name == 'lying' else {},
                bones=J.bones(), layers=J.layer, region=((-5., -12.5, -8.), (5., 8., 14.5)), tris=7100, tex=1024, sdfTexels=1.6, motions=J.motions(),
                face=dict(exprs=J.EXPRESSIONS, cell=128, uv=J.eye_uv, clipFace=J.CLIP_FACE, flatAbove=.6, alphaRamp=[.2, .5],
                          blend='jatayu.glsl: k = smoothstep(.2, .5, decal.a) * mask; base = mix(base, decal.rgb, k); shadow = mix(shadow, decal.rgb * shadowTint, k); flat painted (class 6), ink .3, where k > .6'),
                material=dict(cutout='class 0 in the shade atlas: no surface (the feathers\' cut-out vanes, as jatayu.FEATHER discards them); discard it, in every pass',
                              feathers='the feathers are single-sided sheets drawn from both sides; their COLOR_0.r ink is 0, as an inverted hull cannot outline a sheet (the film inks them by edges on its G-buffer)'),
                proof=dict(at=(0, -1., 2.), half=19., dist=170., w=900, h=450, stripW=480, stripH=240, draw=draw))
