"""A rakshasa soldier: the blue brute with his club (chars.rakshasa.HULK), the archive's rk_brute.  cast.soldier says how a soldier is baked.
His attack rows (bake/motion/attacks.py) are clips beside the archive's five; the skin weights stay fitted on those five."""
import os, sys
import cast as CA

ID = 'rk_brute'


def spec():
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'motion'))
    import attacks as AT
    fig, rows = AT.ROWS[ID]; s = CA.soldier('chars.rakshasa.HULK', fig, CA.CHOP, rhand='grip')
    return {**s, 'motions': s['motions'] + [AT.motion(r, fig) for r in rows], 'fit': [m.name for m in s['motions']]}
