"""The Pushpaka (chars.vehicles.PUSH and its flags), Ravana's or benign by a material variant."""
import math
from cast import Motion
import anim as AN
from chars import vehicles as VH
from creatures import pushpaka as P, build as CB

ID = 'pushpaka'


def draw(st, t, m, u, look):
    VH.pushpaka(st, at=(0, P.BOB * math.sin(t), 0), scale=1., mood=float(look or 0.), lamps=1., glow=0., t=t, flags=True)


def spec():
    return dict(name='chars.vehicles.pushpaka (PUSH and its flags)', fig=VH.PUSH, unit=AN.K * P.SCALE, build=CB.build, bindName='pushpaka(t=0)',
                bind_capture=lambda: P.capture(0.), capture=P.capture, texs=lambda cap: {},
                bones=P.bones(), layers=P.layer, region=((-6.5, -6.5, -12.5), (6.5, 11.5, 11.5)), grid=.06, tris=23372, tex=1024, emissiveScale=4.,
                variants=[('ravana', lambda: P.capture(0., 1.)), ('benign', lambda: P.capture(0., 0.))], variant_mid=lambda: P.capture(0., .5),
                motions=[Motion('fly', lambda u: u * P.PERIOD, P.PERIOD, loop=True,
                                note="the film's flags (vehicles.pennon and the stern streamers of pushpaka(), as functions of t) over their common period, 2 pi s, and shots/c6.py's bob, 2 units at scale 4.2 by sin(t)")],
                material=dict(moodVariants=['benign', 'ravana'],
                              mood='two material variants (KHR_materials_variants): benign baked at mood 0, ravana at mood 1 (the default: the vessel of the abduction and the chase); the film recolours almost everything linearly in mood, so the runtime mixes the two (base and shade) by a uniform and takes the class from the nearer one; the flags switch colours at mood .5 in the film',
                              lamps='baked at lamps 1, glow 0; class 4 (the lamps and lit windows) are the emissive texels: their base is stored divided by emissiveScale',
                              emissiveScale=4.),
                proof=dict(at=(0, 2.5, -.5), half=12.5, dist=130., w=520, h=520, stripW=360, stripH=360, draw=draw,
                           cfg=lambda look: dict(mood=float(look or 0.))),
                side=dict(scale=dict(vehicleUnitsToFilmUnits=P.SCALE, note='the vessel is modelled in its own units (pushpaka at scale 1) and baked at 4.8, where shots/g2.py has people stand on its deck at their own size; metresPerFilmUnit is per vessel unit')))
