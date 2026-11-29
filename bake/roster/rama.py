"""Ram in exile (chars.rama.EXILE), with his bow and quiver.  The faces his dash, bow release and kneel play with are added to the face
atlas, so the sidecar names them (they were "neutral" before)."""
import cast as CA, props as PP
from film import Face

ID = 'rama'


def spec():
    from chars import rama as RA
    import sys, os; sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'motion'))
    import ram as MR
    return dict(name='chars.rama.EXILE', fig=RA.EXILE, tris=14000, tex=1024, gear=PP.ARCHER, propTris=dict(quiver=700, bow=1000, bow_drawn=1000, arrow=240),
                motions=CA.hero_motions() + CA.archer_motions() + MR.motions(), fit=MR.FILM, faces=dict(set=Face(frown=.3), bowed=Face(sad=.4, lid=.7)))
