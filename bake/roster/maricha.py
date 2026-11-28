"""Maricha (chars.rakshasa.MARICHA), the demon under the golden deer: his cry, the gold burning off him, his fall.

The reveal is a change of material, not of shape.  The film gilds a skin point once `gild` passes a noise threshold of that point
(rakshasa.glsl surf, KIND 4), with a burning band just short of it.  The bake reads that threshold per texel from the film's own surf()
(look.threshold, 128 steps of gild) into a fourth texture, so the runtime redraws the film's reveal from one number per texel: against
the film's own class at gild .25 .5 .75 .95, it disagrees on .1 to 2.5% of the skin (the step near the burning band); one number per
vertex disagreed on 4 to 11%, and a second base and shade pair could only crossfade, not burn."""
import cast as CA

ID = 'maricha'

GILD = dict(
    uniform='gild: 1 is the golden deer\'s gold all over him, 0 is Maricha; clips.reveal.gild gives it per frame, every other clip is at 0',
    read='t = texelFetch(gild).r (0..1); t == 0 is never gilded',
    rule='q = 1.15 * (gild - t).  q > 0 and gild > 0: gilded, base #ffe0a8, shadow #805030, class 2 (gold leaf), ink .8, ao * .9, no face decal.  '
         'Otherwise 0 < gild < 1 and q > -.035: the burning edge, class 4 (emissive, no ink), colour mix(#ff5a10, #ffe080, smoothstep(-.035, 0, q)) '
         '* (1.3 + .6 sin(13 time + 5 y)), y the bind-space height in film units (position.y / metresPerFilmUnit).  Otherwise the baked flesh.',
    source='chars/rakshasa.glsl surf, KIND 4: q = g - (1.12 - 1.15 gild), g the noise less the face term; the bake stores t = (1.12 - g) / 1.15')


def spec():
    from chars import rakshasa as RK
    return dict(name='chars.rakshasa.MARICHA', fig=RK.MARICHA, tris=11000, tex=1024, motions=CA.maricha_motions(), faces=dict(cry=RK.CRY),
                bind=CA.fitted_bind(RK.MARICHA), bindName='cast.fitted_bind', region=CA.REGION, reveal=dict(uniform='gild', cls=2, rule=GILD))
