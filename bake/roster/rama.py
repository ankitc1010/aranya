"""Ram in exile (chars.rama.EXILE), with his bow and quiver."""
import cast as CA, props as PP

ID = 'rama'


def spec():
    from chars import rama as RA
    return dict(name='chars.rama.EXILE', fig=RA.EXILE, tris=14000, tex=1024, gear=PP.ARCHER, propTris=dict(quiver=700, bow=1000, bow_drawn=1000, arrow=240),
                motions=CA.hero_motions() + CA.archer_motions())
