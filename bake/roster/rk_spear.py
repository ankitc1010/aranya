"""A rakshasa soldier: the tusked spearman with his shield (chars.rakshasa.SPEARMAN), the archive's rk_spear.  cast.soldier says how a soldier is baked."""
import cast as CA

ID = 'rk_spear'


def spec():
    from chars import rakshasa as RK
    return CA.soldier('chars.rakshasa.SPEARMAN', RK.SPEARMAN, CA.STAB, rhand='grip')
