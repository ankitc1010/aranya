"""A rakshasa soldier: the tusked spearman with his shield (chars.rakshasa.SPEARMAN), the archive's rk_spear.  cast.soldier says how a soldier is baked.  His attack rows (bake/motion/rows_rk_spear.py) are clips beside the archive's five; the skin weights stay fitted on those five."""
import os, sys
import cast as CA

ID = 'rk_spear'


def spec():
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'motion'))
    import attacks as AT
    from chars import rakshasa as RK
    fig, rows = AT.rows(ID); s = CA.soldier('chars.rakshasa.SPEARMAN', fig, CA.STAB, rhand='grip')
    return {**s, 'motions': s['motions'] + [AT.motion(r, fig) for r in rows], 'fit': [m.name for m in s['motions']]}
