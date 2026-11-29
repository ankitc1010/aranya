"""Laxman in exile (chars.rama.LAKSHMANA), the second hero, with his sword in his right hand, the bow slung on his back and the quiver.
His movement set is bake/motion/laxman.py (docs/DESIGN_MOTION.md, Laxman); five of his film clips stay in it.  The skin weights stay
fitted on his fifteen film clips (fitMotions), so the new set does not move them.  He has Ram's proportions, so he binds in make.BIND
(binding his sword hand shut measured no better).

The faces his strikes, dash and kneel play with are added to the face atlas, so the sidecar names them (cast.LAXMAN_FACES)."""
import os, sys
import cast as CA, props as PP

ID = 'laxman'


def spec():
    from chars import rama as RA
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'motion'))
    import laxman as LX
    return dict(name='chars.rama.LAKSHMANA', fig=RA.LAKSHMANA, tris=14000, tex=1024, gear=PP.LAXMAN, propTris=dict(quiver=700, bow_slung=1000, sword=700),
                motions=LX.motions(), fitMotions=LX.film()[1], faces=CA.LAXMAN_FACES)
