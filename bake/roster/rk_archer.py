"""A rakshasa soldier: the grey archer, the bow in his left hand (chars.rakshasa.ARCHER), the archive's rk_archer.  cast.soldier says how a soldier is baked.  His attack rows (bake/motion/rows_rk_archer.py) are clips beside the archive's five; the skin weights stay fitted on those five."""
import os, sys
import cast as CA

ID = 'rk_archer'


def spec():
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'motion'))
    import attacks as AT
    from chars import rakshasa as RK
    fig, rows = AT.rows(ID); s = CA.soldier('chars.rakshasa.ARCHER', fig, CA.SHOOT, lhand='grip')
    return {**s, 'motions': s['motions'] + [AT.motion(r, fig) for r in rows], 'fit': [m.name for m in s['motions']]}
