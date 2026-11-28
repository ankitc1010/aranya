"""The gilded shade: Maricha's figure gilded (chars.rakshasa.MARICHA with gild=1), the archive's shade.  The archive set hold=2, but
Maricha's program (KIND 4) draws no weapon, so the archive's shade swung an empty hand; here he carries the film's sword (props.SWORD)
in his right hand, placed as the archive placed Laxman's.  cast.soldier says how a soldier is baked."""
import cast as CA, props as PP

ID = 'shade'


def spec():
    from chars import rakshasa as RK
    return dict(CA.soldier('chars.rakshasa.MARICHA gild=1', RK.MARICHA.variant(u=dict(hold=2, shield=0, gild=1.)), CA.CHOP, rhand='grip'), gear=PP.SWORD, propTris=dict(sword=700))
