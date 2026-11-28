"""A rakshasa soldier: the horned swordsman with his shield (chars.rakshasa.HORN with hold=2 shield=1), the archive's rk_sword.  cast.soldier says how a soldier is baked."""
import cast as CA

ID = 'rk_sword'


def spec():
    from chars import rakshasa as RK
    return CA.soldier('chars.rakshasa.HORN with hold=2 shield=1', RK.HORN.variant(u=dict(hold=2, shield=1)), CA.CHOP, rhand='grip')
