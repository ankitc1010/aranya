"""Laxman in exile (chars.rama.LAKSHMANA), the second hero: Ram's clips with his sword in hand, his three strikes, the bow slung on his
back and the quiver.  He has Ram's proportions, so he binds in make.BIND (binding his sword hand shut measured no better).

The faces his strikes, dash and kneel play with are added to the face atlas, so the sidecar names them (cast.LAXMAN_FACES)."""
import cast as CA, props as PP

ID = 'laxman'


def spec():
    from chars import rama as RA
    return dict(name='chars.rama.LAKSHMANA', fig=RA.LAKSHMANA, tris=14000, tex=1024, gear=PP.LAXMAN, propTris=dict(quiver=700, bow_slung=1000, sword=700),
                motions=CA.laxman_motions(), faces=CA.LAXMAN_FACES)
