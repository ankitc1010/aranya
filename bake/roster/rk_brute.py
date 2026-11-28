"""A rakshasa soldier: the blue brute with his club (chars.rakshasa.HULK), the archive's rk_brute.  cast.soldier says how a soldier is baked."""
import cast as CA

ID = 'rk_brute'


def spec():
    from chars import rakshasa as RK
    return CA.soldier('chars.rakshasa.HULK', RK.HULK, CA.CHOP, rhand='grip')
