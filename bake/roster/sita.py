"""Sita in the forest (chars.sita.FOREST), with her own poses.

Her legs are shorter than make.BIND assumes (her ankles hang .18 units up in it), so she binds in cast.fitted_bind, with her feet close
together: her long skirt is built from both legs, and the closer they stand in the bind, the less the skirt has to fold when she walks.
Skinned into every clip, the sari's 95th-percentile error is .115 units at BIND's stance, .093 at half of it and .084 at a fifth
(scratchpad exp.py, .audit/c1-humans.tsv)."""
import cast as CA

ID = 'sita'


def spec():
    from chars import sita as SI
    return dict(name='chars.sita.FOREST', fig=SI.FOREST, tris=12000, tex=1024, motions=CA.sita_motions(), faces=CA.SITA_FACES,
                bind=CA.fitted_bind(SI.FOREST, stance=.2), bindName='cast.fitted_bind(stance=.2)', region=CA.REGION)
