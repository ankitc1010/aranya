"""A rakshasa soldier: the grey archer, the bow in his left hand (chars.rakshasa.ARCHER), the archive's rk_archer.  cast.soldier says how a soldier is baked."""
import cast as CA

ID = 'rk_archer'


def spec():
    from chars import rakshasa as RK
    return CA.soldier('chars.rakshasa.ARCHER', RK.ARCHER, CA.SHOOT, lhand='grip')
