"""The golden deer (chars.deer.DEER): four hooves, ears that turn, the gold that burns away."""
import numpy as np
from film import gl, Face
import anim as AN
from creatures import deer as D, build as CB

ID = 'deer'
_CLEAR = []


def clear():
    """an empty decal: the atlas is baked without the eye, which the face atlas paints at run time"""
    if not _CLEAR: _CLEAR.append(gl.tex_from(np.zeros((8, 8, 4), np.uint8), mip=False))
    return _CLEAR[0]


def burn(probe, U, V, tx):
    th, miss = D.burn_threshold(probe, U, V, tx)
    return th, dict(color0b='film burn threshold nz (deer.glsl surf, 0..1 at the bind pose)', rule=dict(
        uniforms='burn 0..1, burnAt (xyz in metres, w 1 to burn from that point outward, 0 for all at once), dark 0..1',
        threshold='th = .93 * (burnAt.w > .5 ? mix(nz, clamp(|p - burnAt.xyz| / (7.5 * metresPerFilmUnit), 0, 1), .62) : nz) + .05, nz = COLOR_0.b',
        edge='e = th - 1.03 * burn; discard if e < 0; e < .035: class 4 (emissive), base = mix((3.2, 1.5, .35), (1.6, .28, .03), e / .035) linear, no ink; e < .10: k = smoothstep(.10, .035, e), base *= mix(1, (.22, .10, .06), k), shadow *= 1 - .8 k',
        dark='base = mix(base, (.04, .02, .03), dark); shadow = mix(shadow, (.02, .01, .015), dark); class 1 where dark > .5',
        note='the film evaluates its noise at the posed point, so its pattern slides over the moving body; here it is fixed to the body at the bind pose',
        unread=miss))


def draw(st, pose, m, u, look):
    """the film draws the deer as the clip has it: its face, and the struck clip's burn"""
    b = float(look[5:]) if look and look.startswith('burn=') else D.burn_of(u) if m.name == 'struck' else 0.
    D.DR.draw(st, pose, face=D.EXPRESSIONS[D.CLIP_FACE.get(m.name, 'neutral')], burn=b)


def spec():
    unit = AN.K
    return dict(name='chars.deer.DEER', fig=D.DR.DEER, unit=unit, build=CB.build, bindName='deer.STAND',
                bind_capture=lambda: D.capture(D.DR.STAND), capture=D.capture, texs=lambda cap: dict(tFace=clear()),
                bones=D.bones(), region=((-5., -1, -7), (5., 16, 9)), tris=11000, tex=1024, motions=D.motions(unit),
                face=dict(exprs=D.EXPRESSIONS, cell=128, uv=D.eye_uv, clipFace=D.CLIP_FACE, flatAbove=.35,
                          blend='deer.glsl: where decal.a * mask > .35 the decal replaces base (shadow = decal.rgb * shadowTint), flat painted (class 6), ink .25; elsewhere no decal'),
                feet=D.FOOT, planted=('HL', 'HR'), plant=D.plant, soles=D.soles, sole=D.sole,
                speed=lambda m: D.leap_speed(unit) if m.name == 'leap' else (lambda t: 0.) if m.name == 'struck' else None,
                vertex_extra=burn, clip_extra=lambda m, us: dict(burn=[round(D.burn_of(min(u, 1.)), 4) for u in us]) if m.name == 'struck' else {},
                proof=dict(at=(0, 7., 1.3), half=8.6, dist=130., w=480, h=480, stripW=300, stripH=300, draw=draw,
                           cfg=lambda look: dict(burn=float(look[5:])) if look and look.startswith('burn=') else {}),
                side=dict(feetNote='four hooves, each with its own key (FL FR HL HR); feet.L and feet.R are the hind pair (HL, HR), which carry the weight and the push and are what a camera behind the deer sees land'))
