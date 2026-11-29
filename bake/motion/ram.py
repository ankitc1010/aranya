"""Ram's movement set from MotionBricks on the film's rig.  docs/DESIGN_MOTION.md says how each move is made and what the runtime
reads.  Every key pose is the film's own or authored on the film's rig here; no motion data from anywhere else goes in."""
import math
import cast as CA
from film import Pose
import retarget as RT, moves as MV, ram_upper as UP

FILM = [m.name for m in CA.hero_motions() + CA.archer_motions()]     # the clips the skin weights are fitted on, as before this set
IDLE = CA.idle(0)
HANDS = ('grip', 'relax')
DIRS = dict(f=0, fl=45, l=90, bl=135, b=180, br=-135, r=-90, fr=-45)  # degrees from forward toward Ram's left
WALK, RUN, CROUCH_SPEED = 1.4, 3.0, 1.2
CROUCH = Pose(pel=(0, 5.8, -.5), pelr=(0, 20, 0), cher=(0, 10, 0), hedr=(0, -16, 0), lf=(1.3, .75, 1.6), rf=(-1.4, .75, -1.2), lkn=(.4, 0, 1), rkn=(-.4, 0, 1),
              lft=(14, 0), rft=(-20, 0), lh=(2.6, 6.2, 3.0), rh=(-1.8, 6.4, 2.2), lhand='grip', rhand='relax')


def vel(deg, speed): a = math.radians(deg); return (speed * math.sin(a), speed * math.cos(a))


def locomotion(body):
    stand = MV.context(body, CA.idle, 0., 3.0); low = [RT.soma_of(body, CROUCH)] * 4; out = []
    for tier, speed in (('walk', WALK), ('run', RUN)):
        for d, deg in DIRS.items():
            out.append(MV.loop_motion(f'strafe_{tier}_{d}', body, stand, vel(deg, speed), 0., HANDS,
                                      f'strafe at a {tier}, facing forward, from idle: MotionBricks steered by root-only targets'))
    for d, deg in DIRS.items():
        out.append(MV.loop_motion(f'crouch_{d}', body, low, vel(deg, CROUCH_SPEED), 0., HANDS, stance=CROUCH,
                                  note='crouch walk, facing forward: every target carries the authored crouch body along the velocity'))
    out.append(MV.loop_motion('crouch_idle', body, low, (0., 0.), 0., HANDS, stance=CROUCH, note='crouched and still, breathing: the authored crouch held as the target'))
    return out


def motions():
    body = RT.Body()
    return locomotion(body) + UP.motions()
