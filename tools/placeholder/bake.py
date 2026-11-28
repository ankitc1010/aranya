"""The placeholder Ram: a 1.80 m stylized mannequin with C1's bones, clips and sidecar shape, built and keyed procedurally.

    blender -b --factory-startup -P tools/placeholder/bake.py -- public/chars

writes <outdir>/rama.glb, rama.json and CREDITS.md. Every number in the sidecar is measured from the keyed motion after keying, by
C1's own rule (aranya-chars bake/anim.py `contacts`): a foot touches while its lowest sole vertex is within 9 mm of the floor, and the
sole vertices touching on two frames running give the speed the ground runs back under it. The clips are in place like C1's: the hips
sway and bob but do not travel, and turns ride on the root with rootYawDeg.

Blender space throughout: Z up, the figure faces -Y, +X is his left. The glTF exporter turns that into Y up, +Z forward."""
import bpy, bmesh, sys, os, json, math, struct, zlib
from mathutils import Vector, Quaternion, Matrix

FPS = 60
CONTACT = .009        # C1's CONTACT_Y in metres: the lowest sole vertex this close to the floor touches
PATCH = .0045         # C1's PATCH: sole vertices this close on two frames running are the touching patch
UP, FWD, LEFT = Vector((0, 0, 1)), Vector((0, -1, 0)), Vector((1, 0, 0))


def at(lat, f, z):
    """a point by its lateral (+ left), forward and height coordinates"""
    return Vector((lat, -f, z))


def smooth(x):
    x = max(0., min(1., x)); return x * x * (3 - 2 * x)


def lerp(a, b, u): return a + (b - a) * u


def rx(deg): return Quaternion(LEFT, math.radians(deg))           # + pitches the front down (lean forward, toe down)
def ry(deg): return Quaternion(-FWD, math.radians(deg))           # + rolls the top toward +X (his left)
def rz(deg): return Quaternion(UP, math.radians(deg))             # + yaws toward his left


# ------------------------------------------------------------------------------------------------------------------
# The skeleton: C1's names, roles and hierarchy (bake/skeleton.py), without fingers. Heads and tails in metres.
# ------------------------------------------------------------------------------------------------------------------

ANKLE = .085
HIP_Z, KNEE_Z = .92, .50
SHOULDER = (.19, 1.44)
ARM_DIR = {s: Vector((sg * math.cos(math.radians(40)), 0, -math.sin(math.radians(40)))) for s, sg in (('L', 1), ('R', -1))}
UPPER_ARM, FOREARM, HAND = .29, .26, .17

BONES = [('root', None, at(0, 0, 0), at(0, .25, 0)), ('hips', 'root', at(0, 0, .95), at(0, 0, 1.05)),
         ('spine', 'hips', at(0, 0, 1.05), at(0, 0, 1.22)), ('chest', 'spine', at(0, 0, 1.22), at(0, 0, 1.48)),
         ('neck', 'chest', at(0, 0, 1.48), at(0, 0, 1.57)), ('head', 'neck', at(0, 0, 1.57), at(0, 0, 1.78))]
for s, sg in (('L', 1), ('R', -1)):
    sh = at(sg * SHOULDER[0], 0, SHOULDER[1]); el = sh + ARM_DIR[s] * UPPER_ARM; wr = el + ARM_DIR[s] * FOREARM
    BONES += [('upperarm_' + s, 'chest', sh, el), ('forearm_' + s, 'upperarm_' + s, el, wr), ('hand_' + s, 'forearm_' + s, wr, wr + ARM_DIR[s] * HAND)]
for s, sg in (('L', 1), ('R', -1)):
    BONES += [('thigh_' + s, 'hips', at(sg * .095, 0, HIP_Z), at(sg * .095, 0, KNEE_Z)), ('shin_' + s, 'thigh_' + s, at(sg * .095, 0, KNEE_Z), at(sg * .095, 0, ANKLE)),
              ('foot_' + s, 'shin_' + s, at(sg * .095, 0, ANKLE), at(sg * .095, .15, .02))]
HEAD = {b: h for b, _, h, _ in BONES}
PARENT = {b: p for b, p, _, _ in BONES}
NAMES = [b for b, _, _, _ in BONES]
THIGH, SHIN = HIP_Z - KNEE_Z, KNEE_Z - ANKLE
# the sole: a flat-bottomed wedge whose heel and toe edges are the pivots a planted foot rolls on
HEEL_Y, TOE_Y = -.055, .165                         # forward coordinates from the ankle
HEEL_OFF, TOE_OFF = at(0, HEEL_Y, -ANKLE), at(0, TOE_Y, -ANKLE)


# ------------------------------------------------------------------------------------------------------------------
# Poses: each bone's rotation as a world delta from its rest orientation, and the hips' offset. Legs by two-bone IK, so
# every planted foot is placed exactly; arms by angles, which blend without flipping.
# ------------------------------------------------------------------------------------------------------------------

class Pose:
    def __init__(self):
        self.g = {b: Quaternion() for b in NAMES}
        self.hips = Vector((0, 0, 0))

    def heads(self):
        """armature-space joint positions by forward kinematics over world-delta rotations"""
        out = {}
        for b in NAMES:
            p = PARENT[b]
            if p is None: out[b] = HEAD[b].copy()
            else:
                out[b] = out[p] + self.g[p] @ (HEAD[b] - HEAD[p])
                if b == 'hips': out[b] += self.hips
        return out


def frame(d, h):
    """the rotation whose columns are the hinge h (made square to d), the bone direction d and their cross"""
    d = d.normalized(); h = (h - d * h.dot(d)).normalized()
    return Matrix((h, d, h.cross(d))).transposed()


def turn_frame(d0, h0, d1, h1):
    """the world rotation taking a bone from its rest direction and hinge (d0, h0) to (d1, h1)"""
    return (frame(d1, h1) @ frame(d0, h0).transposed()).to_quaternion()


def two_bone(root, target, l1, l2, pole, name):
    """the middle joint and the hinge axis of a two-bone chain from root reaching target, bending toward pole"""
    v = target - root; dist = v.length; reach = l1 + l2
    if dist > reach * .999: raise ValueError(f'{name}: target {dist:.3f} m away, reach {reach:.3f} m')
    u = v / dist; w = (pole - u * pole.dot(u)).normalized()
    ca = (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist); sa = math.sqrt(max(0., 1 - ca * ca))
    mid = root + (u * ca + w * sa) * l1
    return mid, w.cross(u).normalized()


DROPS = []           # per pose, how far plant() lowered the hips so the farther foot could reach


def plant(p, feet):
    """legs on their targets {side: (ankle, pitch, yaw)}, the hips lowered first just enough that each foot is within 98.5% of the leg's
    reach, as a body drops its pelvis when a foot is far"""
    h = p.heads(); drop = 0.
    for side, (a, _, _) in feet.items():
        v = h['thigh_' + side] - a; flat = v.xy.length; far = (THIGH + SHIN) * .985
        if v.length > far: drop = max(drop, v.z - math.sqrt(max(0., far * far - flat * flat)))
    if drop > 0: p.hips.z -= drop; h = p.heads()
    DROPS.append(drop)
    for side, (a, pitch, yaw) in feet.items(): set_leg(p, side, a, pitch, yaw, h)


def set_leg(p, side, ankle, pitch, yaw, heads, pole=FWD):
    """thigh, shin and foot so the ankle lands on `ankle` with the foot pitched and yawed as given (world degrees)"""
    hip = heads['thigh_' + side]
    knee, hinge = two_bone(hip, ankle, THIGH, SHIN, rz(yaw) @ pole + UP * .05, 'leg ' + side)
    down = -UP
    p.g['thigh_' + side] = turn_frame(down, LEFT, knee - hip, hinge)
    p.g['shin_' + side] = turn_frame(down, LEFT, ankle - knee, hinge)
    p.g['foot_' + side] = rz(yaw) @ rx(pitch)


REST_OUT = 50.                                   # the bind pose's arms: 50 degrees out from hanging, 40 below horizontal


def hang(side, swing, out, yaw=0.):
    """an arm's direction and elbow hinge, in the chest's frame: hanging, swung forward by `swing`, out by `out`, then turned about the
    chest's vertical by `yaw` toward the front (degrees). Flexing about the hinge brings the forearm forward."""
    sg = 1 if side == 'L' else -1
    q = rz(-yaw * sg) @ rx(-swing) @ ry(-sg * out)
    return q @ -UP, q @ -LEFT


def set_arm(p, side, heads, swing, out, elbow, hand=0., yaw=0.):
    """an arm by its angles (see hang), the elbow and wrist flexed forward by `elbow` and `hand` degrees"""
    chest = p.g['chest']; d, h = hang(side, swing, out, yaw); d1, h1 = chest @ d, chest @ h
    d2 = Quaternion(h1, math.radians(elbow)) @ d1; d3 = Quaternion(h1, math.radians(hand)) @ d2      # the wrist flexes on the elbow's hinge
    d0, h0 = hang(side, 0., REST_OUT)
    p.g['upperarm_' + side] = turn_frame(d0, h0, d1, h1)
    p.g['forearm_' + side] = turn_frame(d0, h0, d2, h1)
    p.g['hand_' + side] = turn_frame(d0, h0, d3, h1)


def body(p, root_yaw=0., pelvis=(0, 0, 0), pelvis_rot=(0, 0, 0), spine_rot=(0, 0, 0), chest_rot=(0, 0, 0), look=(0, 0)):
    """root, hips, spine, chest, neck and head. Rotations are (pitch, roll, yaw) degrees, each relative to the joint below; look is the
    head's (pitch, yaw) in the world, so the head stays level while the body bobs and twists."""
    p.g['root'] = rz(root_yaw)
    p.hips = rz(root_yaw) @ Vector(pelvis)
    q = p.g['root']
    for b, (pi, ro, ya) in (('hips', pelvis_rot), ('spine', spine_rot), ('chest', chest_rot)):
        q = q @ rz(ya) @ rx(pi) @ ry(ro); p.g[b] = q
    head = rz(root_yaw + look[1]) @ rx(look[0])
    p.g['head'] = head; p.g['neck'] = q.slerp(head, .5)


# ------------------------------------------------------------------------------------------------------------------
# Feet: stances fixed on the ground, rolling heel to flat to toe, and swings between them.
# ------------------------------------------------------------------------------------------------------------------

class Stance:
    """a foot on the ground from land to lift. W is where the ankle sits in the world while the foot is flat; the foot rolls in over its
    heel edge for roll_in seconds from `heel` degrees toe-up, and out over its toe edge for roll_out seconds to `toe` degrees heel-up."""
    def __init__(self, land, lift, W, yaw=0., heel=0., toe=0., roll_in=0., roll_out=0.):
        self.land, self.lift, self.W, self.yaw = land, lift, W, yaw
        self.heel, self.toe, self.roll_in, self.roll_out = heel, toe, roll_in, roll_out

    def at(self, t):
        """world ankle and pitch at t inside the stance"""
        q = rz(self.yaw)
        if self.roll_in > 0 and t < self.land + self.roll_in:
            a = -self.heel * (1 - smooth((t - self.land) / self.roll_in)); piv = self.W + q @ HEEL_OFF
            return piv + q @ (rx(a) @ -HEEL_OFF), a
        if self.roll_out > 0 and t > self.lift - self.roll_out:
            a = self.toe * smooth((t - (self.lift - self.roll_out)) / self.roll_out); piv = self.W + q @ TOE_OFF
            return piv + q @ (rx(a) @ -TOE_OFF), a
        return self.W.copy(), 0.


def hermite(p0, m0, p1, m1, u):
    u2, u3 = u * u, u * u * u
    return p0 * (2 * u3 - 3 * u2 + 1) + m0 * (u3 - 2 * u2 + u) + p1 * (-2 * u3 + 3 * u2) + m1 * (u3 - u2)


class Foot:
    """one foot's stances in order, and the swings between them in root space. A swing's forward path leaves the ground still running
    back with it (`carry` of the ground's speed) and comes in running back to meet it, so neither end jerks; its height arcs by `lift`,
    and `kick` raises the heel early in the swing as a runner's does."""
    def __init__(self, stances, travel, lift=.08, kick=0., kick_pitch=0., carry=.6):
        self.st, self.travel, self.lift, self.kick, self.kick_pitch, self.carry = stances, travel, lift, kick, kick_pitch, carry

    def at(self, t):
        """root-space ankle, pitch, yaw"""
        s = self.travel
        for k, st in enumerate(self.st):
            if st.land <= t <= st.lift:
                w, a = st.at(t); return w - FWD * s(t), a, st.yaw
            nxt = self.st[k + 1] if k + 1 < len(self.st) else None
            if nxt and st.lift < t < nxt.land:
                (w0, a0), (w1, a1) = st.at(st.lift), nxt.at(nxt.land)
                r0, r1 = w0 - FWD * s(st.lift), w1 - FWD * s(nxt.land)
                T = nxt.land - st.lift; u = (t - st.lift) / T
                v0 = (s(st.lift + 1e-3) - s(st.lift)) / 1e-3; v1 = (s(nxt.land) - s(nxt.land - 1e-3)) / 1e-3
                f = hermite(-r0.y, -v0 * T * self.carry, -r1.y, -v1 * T * self.carry, u)
                lat = lerp(r0.x, r1.x, smooth(u))
                bump = math.sin(math.pi * u ** .75)
                z = lerp(r0.z, r1.z, smooth(u)) + self.lift * math.sin(math.pi * u) + self.kick * bump ** 2
                a = lerp(a0, a1, smooth(u)) + self.kick_pitch * bump
                return at(lat, f, z), a, lerp(st.yaw, nxt.yaw, smooth(u))
        raise ValueError(f'no stance or swing at t={t:.3f}')


def cycle_feet(T, duty, speed, front, width, lift, kick, kick_pitch, heel, toe, roll_in, roll_out, carry=.6, land_l=0.):
    """walk, run and sprint: L lands at land_l and R half a cycle later, each `front` ahead of the hips, for loops"""
    s = lambda t: speed * t
    feet = {}
    for side, sg, t0 in (('L', 1, land_l), ('R', -1, land_l + T / 2)):
        st = []
        for k in range(-3, 4):
            land = t0 + k * T
            st.append(Stance(land, land + duty * T, at(sg * width, s(land) + front, ANKLE), 0., heel, toe, roll_in, roll_out))
        feet[side] = Foot(st, s, lift, kick, kick_pitch, carry)
    return feet, s


# ------------------------------------------------------------------------------------------------------------------
# The clips. Each is a function of t that returns a Pose; `make` keys it at 60 fps.
# ------------------------------------------------------------------------------------------------------------------

IDLE_FEET = {'L': (at(.12, .05, ANKLE), 8.), 'R': (at(-.12, -.04, ANKLE), -12.)}


def idle_pose(t, breathe=True):
    p = Pose(); b = math.sin(2 * math.pi * t / 3.) if breathe else 0.; sway = math.sin(2 * math.pi * t / 3. + .7) if breathe else 0.
    body(p, pelvis=(-.022 + .006 * sway, .01, -.025), pelvis_rot=(2, -3 + .6 * sway, 4), spine_rot=(-1 + .8 * b, 1.5, -2), chest_rot=(-1.5 + 1.2 * b, 1.5, -3),
         look=(-2 + .6 * b, 0))
    plant(p, {s: (W, 0., yaw) for s, (W, yaw) in IDLE_FEET.items()})
    h = p.heads()
    set_arm(p, 'L', h, 4 + 1.5 * b, 9, 14, 6); set_arm(p, 'R', h, 2 - 1.5 * b, 10, 18, 6)
    return p


class Gait:
    """the upper body of a cycle, as a function of phase (0 = L lands, .5 = R lands)"""
    def __init__(self, duty, height, bob, twist, roll, lean, sway, swing, elbow, out, look=-4., walk=False):
        self.__dict__.update(locals()); del self.__dict__['self']

    def upper(self, p, ph, w=1., base=None):
        """the hips and spine at phase ph, blended by w from the idle values (start and stop ramp w)"""
        d = self.duty
        mid = d / 2
        bob = math.cos(4 * math.pi * (ph - mid)) * (1 if self.walk else -1) * self.bob
        yaw = -self.twist * math.cos(2 * math.pi * (ph - .05));        # the L hip furthest forward just after L lands
        roll = self.roll * math.cos(4 * math.pi * (ph - mid) + math.pi / 2)
        side = self.sway * math.cos(2 * math.pi * (ph - mid))
        idle = dict(pelvis=(-.022, .01, -.025), pelvis_rot=(2, -3, 4), spine_rot=(-1, 1.5, -2), chest_rot=(-1.5, 1.5, -3))
        go = dict(pelvis=(side, 0, self.height - .95 + bob), pelvis_rot=(self.lean * .5, roll, yaw), spine_rot=(self.lean * .3, -roll * .5, -yaw * 1.1),
                  chest_rot=(self.lean * .2, 0, -yaw * .9))
        mixed = {k: tuple(lerp(a, b, w) for a, b in zip(idle[k], go[k])) for k in idle}
        body(p, look=(lerp(-2, self.look, w), 0), **mixed)

    def arms(self, p, ph, w=1.):
        """opposite arm swing: the L arm forward when the R leg is (a = -1). The elbow closes as the arm comes forward."""
        h = p.heads(); a = math.cos(2 * math.pi * (ph - .04)); flex = self.elbow * .3
        set_arm(p, 'L', h, lerp(4, -self.swing * a, w), lerp(9, self.out, w), lerp(14, self.elbow - flex * a, w), lerp(6, 25, w))
        set_arm(p, 'R', h, lerp(2, self.swing * a, w), lerp(10, self.out, w), lerp(18, self.elbow + flex * a, w), lerp(6, 25, w))


WALK = Gait(duty=.62, height=.925, bob=.018, twist=6, roll=3, lean=4, sway=.018, swing=20, elbow=24, out=9, walk=True)
RUN = Gait(duty=.34, height=.895, bob=.03, twist=9, roll=4, lean=14, sway=.012, swing=36, elbow=92, out=12)
SPRINT = Gait(duty=.30, height=.885, bob=.032, twist=11, roll=4, lean=20, sway=.01, swing=50, elbow=95, out=10, look=-8.)


def cycle_note(gait, T, speed, heel, toe, **_):
    """a gait clip's sidecar note, from the numbers that key it"""
    return (f'{speed:.1f} m/s, {T:.3g} s cycle, feet down {gait.duty:.0%} of it: heel strike {heel} degrees, toe-off {toe}, pelvis bob '
            f'{gait.bob * 100:.1f} cm {"high" if gait.walk else "low"} at mid-stance, {gait.lean} degrees lean, elbows near {gait.elbow}, opposite arm swing')


def cycle(gait, T, speed, front, width, lift, kick, kick_pitch, heel, toe, roll_in, roll_out):
    feet, s = cycle_feet(T, gait.duty, speed, front, width, lift, kick, kick_pitch, heel, toe, roll_in, roll_out)
    def pose(t):
        p = Pose(); gait.upper(p, (t / T) % 1.)
        plant(p, {side: f.at(t) for side, f in feet.items()})
        gait.arms(p, (t / T) % 1.); return p
    return pose


WALK_ARGS = dict(front=.2, width=.1, lift=.06, kick=.05, kick_pitch=12, heel=15, toe=26, roll_in=.06, roll_out=.14)
SPRINT_ARGS = dict(front=.26, width=.08, lift=.1, kick=.38, kick_pitch=50, heel=10, toe=42, roll_in=.025, roll_out=.07)
RUN_T, RUN_V = 2 / 3, 3.0
RUN_ARGS = dict(front=.22, width=.085, lift=.1, kick=.30, kick_pitch=40, heel=12, toe=38, roll_in=.03, roll_out=.08)


def run_start():
    """idle into the run in .5 s: speed eases out to the run's, the back foot (R) steps first, then L lands where the run cycle's L lands
    (the cycle's phase 0), so the hand-off is on the run's own footfall"""
    T = .5
    v = lambda t: RUN_V * (1 - (1 - min(max(t, 0.), T) / T) ** 2)
    def s(t):
        u = min(max(t, 0.), T); return RUN_V * (u + T / 3 * ((1 - u / T) ** 3 - 1)) + RUN_V * max(0., t - T)
    (wl, yl), (wr, yr) = IDLE_FEET['L'], IDLE_FEET['R']
    a = RUN_ARGS
    L = Foot([Stance(-1., .29, wl, yl, 0, a['toe'], 0, .09), Stance(T, 2., at(.085, s(T) + a['front'], ANKLE), 0., a['heel'], a['toe'], a['roll_in'], a['roll_out'])],
             s, .09, .22, 30)
    R = Foot([Stance(-1., .06, wr, yr, 0, 24, 0, .06), Stance(.22, .40, at(-.085, s(.22) + .23, ANKLE), 0., 8, a['toe'], .03, .08),
              Stance(T + RUN_T / 2, 3., at(-.085, s(T) + RUN_V * RUN_T / 2 + a['front'], ANKLE), 0.)], s, .09, .25, 34)
    def pose(t):
        w = smooth(t / .3); ph = (.5 + .5 * (t - .22) / (T - .22)) % 1.      # R lands at .22 (phase .5), L at .5 (phase 0)
        p = Pose(); RUN.upper(p, ph, w); body_lean(p, 10 * math.sin(math.pi * min(1, t / .45)))
        plant(p, {'L': L.at(t), 'R': R.at(t)})
        RUN.arms(p, ph, w); return p
    return pose, T, frame_speeds(s, v, T)


def frame_speeds(s, v, T):
    """the rootSpeedCurve: each frame's own ground run-back times 60, which is how C1's bake moves a planted foot from frame f to f + 1
    and how the parser sums travel, so the curve and the feet agree frame by frame; the last frame has no next, so it takes v(T)"""
    n = round(T * FPS); return [(s((f + 1) / FPS) - s(f / FPS)) * FPS for f in range(n)] + [v(T)]


def body_lean(p, deg):
    """an extra forward lean from the hips up, for accelerating and braking"""
    q = rx(deg)
    for b in ('spine', 'chest', 'neck'): p.g[b] = q @ p.g[b]


def run_stop():
    """the run braking to idle in .6 s from the run's L landing (phase 0): a short braking step with R, then L steps up beside it and the
    body settles back to idle"""
    T = .6
    v = lambda t: RUN_V * (1 - min(max(t, 0.), T) / T) ** 2
    def s(t):
        u = min(max(t, 0.), T); return RUN_V * T / 3 * (1 - (1 - u / T) ** 3) + RUN_V * min(0., t)
    a = RUN_ARGS; d = RUN.duty
    (wl, yl), (wr, yr) = IDLE_FEET['L'], IDLE_FEET['R']
    end = s(T)
    L = Foot([Stance(0., .27, at(.085, a['front'], ANKLE), 0., a['heel'], 18, a['roll_in'], .07), Stance(.47, 2., wl + FWD * end, yl)], s, .09, .1, 15)
    R = Foot([Stance(-RUN_T / 2, -RUN_T / 2 + d * RUN_T, at(-.085, s(-RUN_T / 2) + a['front'], ANKLE), 0., a['heel'], a['toe'], a['roll_in'], a['roll_out']),
              Stance(.2, 2., wr + FWD * end, yr, 10, 0, .04, 0)], s, .09, .18, 24)
    def pose(t):
        w = 1 - smooth((t - .15) / .45); ph = .5 * t / .2 if t < .2 else .5 + .25 * smooth((t - .2) / .4)
        p = Pose(); RUN.upper(p, ph, w)
        body_lean(p, -14 * math.sin(math.pi * min(1, t / .42)) + 3 * math.sin(math.pi * max(0, (t - .42) / .18)))
        plant(p, {'L': L.at(t), 'R': R.at(t)})
        RUN.arms(p, ph, w); return p
    return pose, T, frame_speeds(s, v, T)


def turn(sg):
    """90 degrees on the spot, left for sg 1: the root carries the yaw; the head leads, the chest follows, the pelvis lags; the outside
    foot steps round first, then the inside foot settles. Both end in the idle stance turned 90 degrees, so the clip ends in idle."""
    T = .6; total = 90. * sg
    yaw = lambda t: total * smooth((t - .06) / .46)
    q = rz(total)
    out_s, in_s = ('R', 'L') if sg > 0 else ('L', 'R')
    still = lambda t: 0.
    def feet(side, a, b):
        W, y = IDLE_FEET[side]
        return Foot([Stance(-1., a, W, y), Stance(b, 2., q @ W, y + total)], still, .07)
    F = {out_s: feet(out_s, .12, .40), in_s: feet(in_s, .36, .54)}
    def pose(t):
        ry_ = yaw(t); p = Pose()
        lead, lag = smooth(t / .36), smooth((t - .1) / .45)
        shift = math.sin(math.pi * smooth(t / .5)) * .03 * (1 if in_s == 'L' else -1)
        body(p, root_yaw=ry_, pelvis=(-.022 + shift, .01, -.025 - .012 * math.sin(math.pi * smooth(t / .55))),
             pelvis_rot=(2, -3, 4 + (total * lag - ry_) * .6), spine_rot=(-1, 1.5, -2 + (total * smooth(t / .45) - total * lag) * .5),
             chest_rot=(-1.5, 1.5, -3 + (total * lead - total * lag) * .4), look=(-2, total * lead - ry_))
        plant(p, {side: f.at(t) for side, f in F.items()})
        h = p.heads(); set_arm(p, 'L', h, 4 + 6 * lead * (1 - lead), 9 + 8 * math.sin(math.pi * lead), 14, 6); set_arm(p, 'R', h, 2, 10 + 8 * math.sin(math.pi * lead), 18, 6)
        return p
    return pose, T, yaw


def dash():
    """a low burst forward: R pushes off behind, L drives up and lands ahead, the body low and leaning hard, arms swept back"""
    T, V = .25, 5.
    s = lambda t: V * t
    L = Foot([Stance(-1., -.02, at(.09, s(-.02) - .05, ANKLE), 0.), Stance(.20, 1., at(.09, s(.20) + .30, ANKLE), 0., 14, 0, .025, 0)], s, .12, .12, 20, .4)
    R = Foot([Stance(-1., .065, at(-.09, -.14, ANKLE), 0., 0, 42, 0, .05), Stance(1., 2., at(-.09, s(1.) + .3, ANKLE), 0.)], s, .1, .34, 45, .4)
    def pose(t):
        u = t / T; low = math.sin(math.pi * min(1, u / .7))
        p = Pose()
        body(p, pelvis=(0, .02, -.1 - .05 * low), pelvis_rot=(22 + 8 * low, -4, -10 * (1 - u)), spine_rot=(10, 2, 8), chest_rot=(8, 0, 6), look=(-14, 0))
        plant(p, {'L': L.at(t), 'R': R.at(t)})
        h = p.heads(); set_arm(p, 'L', h, -55 + 20 * u, 18, 35, -10); set_arm(p, 'R', h, -45 + 10 * u, 22, 30, -10)
        return p
    return pose, T, V


def hurt():
    """a hit from the front: a snap back through the spine in .06 s, head thrown, arms flung, knees giving, then most of the way back"""
    T = .3
    def pose(t):
        k = smooth(t / .06) * (1 - .85 * smooth((t - .07) / .23)); p = Pose()
        body(p, pelvis=(-.022, .01 + .045 * k, -.025 - .035 * k), pelvis_rot=(2 - 10 * k, -3 + 4 * k, 4 + 12 * k), spine_rot=(-1 - 12 * k, 1.5 + 5 * k, -2 + 8 * k),
             chest_rot=(-1.5 - 12 * k, 1.5, -3 + 8 * k), look=(-2 - 24 * k, 18 * k))
        plant(p, {s: (W, 0., yaw) for s, (W, yaw) in IDLE_FEET.items()})
        h = p.heads(); set_arm(p, 'L', h, 4 + 25 * k, 9 + 40 * k, 14 + 35 * k, 6 + 20 * k); set_arm(p, 'R', h, 2 + 20 * k, 10 + 45 * k, 18 + 30 * k, 6 + 20 * k)
        return p
    return pose, T


IDLE_BODY = dict(pelvis=(-.022, .01, -.025), pelvis_rot=(2, -3, 4), spine_rot=(-1, 1.5, -2), chest_rot=(-1.5, 1.5, -3), look=(-2, 0))


AIM_BODY = dict(pelvis=(-.01, .015, -.035), pelvis_rot=(3, -2, -32), spine_rot=(-2, 2, -16), chest_rot=(-3, -2, -18), look=(-1, 0))
IDLE_ARMS = {'L': (4., 9., 0., 14.), 'R': (2., 10., 0., 18.)}       # (swing, out, yaw, elbow), as idle_pose holds them


def solve_arm(p, side, target, elbow_toward):
    """arm parameters (swing, out, yaw, elbow) whose wrist lands on target with the elbow pointing as near `elbow_toward` from the
    shoulder as it can: a coarse grid over the four angles, then coordinate descent from its best few. The wrist decides; the elbow
    only picks among the ways to reach it, so a hand at the jaw never gets there by wrapping over the head."""
    chest, sh, hint = p.g['chest'], p.heads()['upperarm_' + side], elbow_toward.normalized()
    def cost(q):
        if not (0 <= q[3] <= 155 and -30 <= q[1] <= 115): return 9.          # elbow flexion, and the arm no higher than just over level
        d, h = hang(side, *q[:3]); d1, h1 = chest @ d, chest @ h
        el = sh + d1 * UPPER_ARM; wr = el + (Quaternion(h1, math.radians(q[3])) @ d1) * FOREARM
        return (wr - target).length + .15 * (1 - d1.dot(hint))
    grid = [(sw, o, y, e) for sw in range(-60, 121, 20) for o in range(-20, 111, 15) for y in range(-90, 91, 30) for e in range(0, 151, 30)]
    best = None
    for start in sorted(grid, key=cost)[:4]:
        prm, c, step = list(start), cost(start), 10.
        while step > .005:
            moved = False
            for i in range(4):
                for dv in (step, -step):
                    q = prm[:]; q[i] += dv; cq = cost(q)
                    if cq < c: prm, c, moved = q, cq, True
            if not moved: step /= 2
        if best is None or c < best[1]: best = (tuple(prm), c)
    prm = best[0]; d, h = hang(side, *prm[:3]); d1, h1 = chest @ d, chest @ h
    miss = (sh + d1 * UPPER_ARM + (Quaternion(h1, math.radians(prm[3])) @ d1) * FOREARM - target).length
    return prm, miss


def aim_pose():
    """the archer's arm parameters at the nock, at full draw and after the release, solved once on the aiming body"""
    p = Pose(); body(p, **AIM_BODY); h = p.heads()
    sh_l, sh_r = h['upperarm_L'], h['upperarm_R']
    bow_at = sh_l + (FWD + UP * .05).normalized() * (UPPER_ARM + FOREARM - .02)
    jaw = h['head'] + at(-.06, .07, .04)
    nock = sh_r + (bow_at - sh_r).normalized() * (UPPER_ARM + FOREARM - .08)
    side_back = -LEFT - FWD * .5 + UP * .15                   # the draw elbow: out to his right, a little back, about shoulder high
    bow_arm, e1 = solve_arm(p, 'L', bow_at, FWD)
    at_nock, e2 = solve_arm(p, 'R', nock, -UP - LEFT)
    at_jaw, e3 = solve_arm(p, 'R', jaw, side_back)
    loose, e4 = solve_arm(p, 'R', jaw + at(-.12, -.14, .05), side_back)
    print('archer arms (swing, out, yaw, elbow):', {k: tuple(round(x, 1) for x in v) for k, v in dict(bow=bow_arm, nock=at_nock, jaw=at_jaw, loose=loose).items()},
          'misses', [round(e, 3) for e in (e1, e2, e3, e4)])
    worst = max(e1, e2, e3, e4)
    if worst > .01: raise ValueError(f'archer arms miss their targets by {worst:.3f} m')
    return dict(bow=bow_arm, nock=at_nock, jaw=at_jaw, loose=loose)


AIM = {}


def archer(p, w=1., draw=1., tremble=0., release=0.):
    """the archer side-on to a target straight ahead, `w` of the way from idle: the bow arm out toward the target, the draw hand from the
    nock back to the jaw by `draw`, `release` the follow-through once the string goes. Arms move by their parameters, so nothing flips."""
    if not AIM: AIM.update(aim_pose())
    mix = lambda a, b, u: tuple(lerp(x, y, u) for x, y in zip(a, b))
    aim = dict(AIM_BODY, chest_rot=(-3, -2, -18 + 6 * release))
    body(p, **{k: mix(IDLE_BODY[k], aim[k], w) for k in IDLE_BODY})
    plant(p, {s: (W, 0., yaw) for s, (W, yaw) in IDLE_FEET.items()})
    h = p.heads()
    bow_arm = mix(AIM['bow'], (AIM['bow'][0] - 12, AIM['bow'][1] - 6, AIM['bow'][2], AIM['bow'][3] + 10), release)
    draw_arm = mix(mix(AIM['nock'], AIM['jaw'], smooth(draw)), AIM['loose'], release)
    shake = (tremble * .4, tremble * .3, 0., 0.)
    for side, prm in (('L', tuple(x + y for x, y in zip(bow_arm, shake))), ('R', draw_arm)):
        swing, out, yaw, elbow = mix(IDLE_ARMS[side], prm, w); set_arm(p, side, h, swing, out, elbow, 6 * (1 - w), yaw)


def bow(kind):
    n = 20 / FPS
    if kind == 'bow_draw':
        def pose(t):
            u = t / n; p = Pose(); archer(p, smooth(u / .5), smooth((u - .3) / .7)); return p
        return pose, n
    if kind == 'bow_aim':
        def pose(t):
            p = Pose(); archer(p, 1., 1., math.sin(2 * math.pi * t) + .4 * math.sin(6 * math.pi * t)); return p
        return pose, 1.
    def pose(t):
        u = t / n; p = Pose(); archer(p, 1., 1., 0., smooth(u / .25) - .55 * smooth((u - .3) / .7)); return p
    return pose, n


def clips():
    """name -> (pose of t, seconds, loop, extra sidecar keys, face)"""
    rs, rs_T, rs_curve = run_start(); st, st_T, st_curve = run_stop(); dp, dT, dV = dash(); hp, hT = hurt()
    out = {
        'idle': (idle_pose, 3., True, {}, 'neutral'),
        'walk': (cycle(WALK, 1., 1.0, **WALK_ARGS), 1., True, {}, 'neutral'),
        'run': (cycle(RUN, RUN_T, RUN_V, **RUN_ARGS), RUN_T, True, {}, 'neutral'),
        'sprint': (cycle(SPRINT, .6, 4.3, **SPRINT_ARGS), .6, True, {}, 'determined'),
        'run_start': (rs, rs_T, False, dict(rootSpeedCurve=rs_curve, exitClip='run', exitPhase=0.), 'determined'),
        'run_stop': (st, st_T, False, dict(rootSpeedCurve=st_curve, entryClip='run', entryPhase=0.), 'neutral'),
        'dash': (dp, dT, False, {}, 'fierce'),
        'hurt': (hp, hT, False, {}, 'hurt'),
    }
    for sg, name in ((1, 'turn_l'), (-1, 'turn_r')):
        tp, tT, yaw = turn(sg); out[name] = (tp, tT, False, dict(rootYawDeg=[round(yaw(f / FPS), 3) for f in range(round(tT * FPS) + 1)]), 'neutral')
    for name, face in (('bow_draw', 'determined'), ('bow_aim', 'fierce'), ('bow_release', 'fierce')):
        bp, bT = bow(name); out[name] = (bp, bT, name == 'bow_aim', dict(events=dict(release=round(2 / FPS, 4))) if name == 'bow_release' else {}, face)
    return out


# ------------------------------------------------------------------------------------------------------------------
# The mesh: tubes along the limbs and torso, a head, feet and hands, coloured from a small palette, skinned by distance
# along each chain so joints bend cleanly.
# ------------------------------------------------------------------------------------------------------------------

PALETTE = {   # class index: (name, base, shadow, film class)
    1: ('skin', '#4f7fb0', '#27406f', 1), 2: ('hair', '#1d1826', '#0c0a14', 5), 3: ('dhoti', '#e8962a', '#9a4a18', 1),
    4: ('sash', '#5a1e1a', '#2a0c0c', 1), 5: ('gold', '#e0b040', '#7a5018', 2), 6: ('eye', '#141018', '#08060c', 6),
}
CLS = {v[0]: k for k, v in PALETTE.items()}


class Mesh:
    def __init__(self):
        self.v, self.w, self.f, self.c = [], [], [], []

    def add(self, verts, weights, faces, colours):
        o = len(self.v); self.v += verts; self.w += weights
        self.f += [tuple(i + o for i in f) for f in faces]; self.c += colours


def tube(m, path, radii, sides, weight, colour, cap0=True, cap1=True, phase=0.):
    """rings at the path's points (radii (lateral, front) per ring), axis along the path; weight(i) -> {bone: w}; colour(i, angle) -> class"""
    rings = []
    for i, c in enumerate(path):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        side = (FWD.cross(t) if abs(t.dot(FWD)) < .9 else UP.cross(t)).normalized(); front = t.cross(side).normalized()
        if side.dot(LEFT) < 0 and abs(t.dot(UP)) > .5: side = -side; front = -front
        ring = []
        for k in range(sides):
            a = 2 * math.pi * k / sides + phase
            ring.append(c + side * math.cos(a) * radii[i][0] + front * math.sin(a) * radii[i][1])
        rings.append(ring)
    verts = [v for r in rings for v in r]; weights = [weight(i) for i, r in enumerate(rings) for _ in r]
    faces, colours = [], []
    for i in range(len(rings) - 1):
        for k in range(sides):
            a, b = i * sides + k, i * sides + (k + 1) % sides
            faces.append((a, b, b + sides, a + sides)); colours.append(colour(i, 2 * math.pi * (k + .5) / sides + phase))
    n = len(verts)
    if cap0:
        verts.append(path[0]); weights.append(weight(0)); faces += [(n, (k + 1) % sides, k) for k in range(sides)]; colours += [colour(0, 0)] * sides
    if cap1:
        e = len(verts); verts.append(path[-1]); weights.append(weight(len(path) - 1)); base = (len(rings) - 1) * sides
        faces += [(e, base + k, base + (k + 1) % sides) for k in range(sides)]; colours += [colour(len(path) - 1, 0)] * sides
    m.add(verts, weights, faces, colours)


def blendw(a, b, z, mid, half):
    """weights for a vertex at z between bone a (above) and b (below), crossing over within half of mid"""
    u = smooth((mid + half - z) / (2 * half)); return {a: 1 - u, b: u} if 0 < u < 1 else ({b: 1.} if u >= 1 else {a: 1.})


def ellipsoid(m, centre, r, rings, sides, weight, colour):
    verts, weights = [], []
    for i in range(1, rings):
        th = math.pi * i / rings
        for k in range(sides):
            ph = 2 * math.pi * k / sides
            verts.append(centre + Vector((r[0] * math.sin(th) * math.cos(ph), r[1] * math.sin(th) * math.sin(ph), r[2] * math.cos(th))))
    top, bot = len(verts), len(verts) + 1
    verts += [centre + Vector((0, 0, r[2])), centre - Vector((0, 0, r[2]))]
    weights = [weight(v) for v in verts]
    faces, colours = [], []
    for i in range(rings - 2):
        for k in range(sides):
            a, b = i * sides + k, i * sides + (k + 1) % sides
            faces.append((a, a + sides, b + sides, b)); colours.append(colour((verts[a] + verts[b + sides]) / 2 - centre))
    for k in range(sides):
        faces.append((top, k, (k + 1) % sides)); colours.append(colour(verts[k] - centre))
        last = (rings - 2) * sides
        faces.append((bot, last + (k + 1) % sides, last + k)); colours.append(colour(verts[last + k] - centre))
    m.add(verts, weights, faces, colours)


def build_mesh():
    m = Mesh()
    zs = [.84, .86, .9, .94, .98, 1.0, 1.03, 1.06, 1.09, 1.12, 1.15, 1.18, 1.21, 1.24, 1.27, 1.3, 1.33, 1.36, 1.39, 1.42, 1.45, 1.47, 1.49, 1.51]
    prof = {.84: (.13, .09), .9: (.165, .108), .98: (.16, .105), 1.06: (.142, .095), 1.16: (.15, .098), 1.28: (.175, .105), 1.39: (.19, .108), 1.46: (.15, .09), 1.51: (.07, .06)}
    keys = sorted(prof)
    def radius(z):
        for a, b in zip(keys, keys[1:]):
            if z <= b: u = (z - a) / (b - a); return tuple(lerp(x, y, smooth(u)) for x, y in zip(prof[a], prof[b]))
        return prof[keys[-1]]
    def torso_w(i):
        z = zs[i]
        if z < 1.13: return blendw('spine', 'hips', z, 1.05, .05)
        if z < 1.35: return blendw('chest', 'spine', z, 1.22, .06)
        return blendw('neck', 'chest', z, 1.49, .025)
    def torso_c(i, a):
        z = zs[i]
        if z < .995: return CLS['dhoti']
        if z < 1.07: return CLS['sash']
        if 1.45 < z: return CLS['gold']
        band = (z - 1.08) / .36 - (1 + math.cos(a)) / 2          # the uttariya: his left shoulder (cos a = 1) down to his right hip
        return CLS['sash'] if abs(band) < .11 else CLS['skin']
    tube(m, [at(0, -.005, z) for z in zs], [radius(z) for z in zs], 32, torso_w, torso_c)

    nz = [1.47, 1.52, 1.57, 1.62]
    tube(m, [at(0, .0, z) for z in nz], [(.052, .05)] * 4, 12, lambda i: blendw('head', 'neck', nz[i], 1.585, .04) if nz[i] > 1.53 else blendw('neck', 'chest', nz[i], 1.49, .025),
         lambda i, a: CLS['skin'], False, False)

    hc = at(0, .005, 1.665)
    def head_c(d):
        front = -d.y > .045 and d.z < .07
        return CLS['skin'] if front or d.z < -.06 else CLS['hair']
    ellipsoid(m, hc, (.092, .108, .118), 12, 20, lambda v: {'head': 1.}, head_c)
    ellipsoid(m, at(0, -.025, 1.77), (.042, .042, .03), 6, 10, lambda v: {'head': 1.}, lambda d: CLS['hair'])
    ellipsoid(m, at(0, -.025, 1.745), (.05, .05, .012), 4, 12, lambda v: {'head': 1.}, lambda d: CLS['gold'])
    for sg in (1, -1):
        ellipsoid(m, hc + at(sg * .036, .098, .012), (.014, .007, .011), 4, 8, lambda v: {'head': 1.}, lambda d: CLS['eye'])
    nose = hc + at(0, .108, -.012)
    m.add([nose + at(0, .022, -.01), nose + at(.014, 0, -.022), nose + at(-.014, 0, -.022), nose + at(0, 0, .02)], [{'head': 1.}] * 4,
          [(0, 1, 3), (0, 3, 2), (0, 2, 1)], [CLS['skin']] * 3)

    for s, sg in (('L', 1), ('R', -1)):
        x = sg * .095
        dz = [1.0, .95, .9, .84, .78, .72, .66, .6, .565, .55]
        def dhoti_r(z): return (lerp(.105, .088, smooth((1.0 - z) / .4)) + .02 * smooth((.62 - z) / .07),) * 2
        tube(m, [at(x * (1 - .25 * smooth((z - .9) / .1)), 0, z) for z in dz], [dhoti_r(z) for z in dz], 16,
             lambda i: blendw('hips', 'thigh_' + s, dz[i], .9, .06), lambda i, a: CLS['gold'] if dz[i] < .57 else CLS['dhoti'], False, False)
        lz = [.6, .55, .52, .5, .48, .45, .4, .33, .26, .2, .15, .115]
        lr = {.6: .062, .52: .056, .48: .052, .4: .055, .3: .05, .2: .04, .115: .038}
        lk = sorted(lr)
        def leg_r(z):
            for a, b in zip(lk, lk[1:]):
                if z <= b: return (lerp(lr[a], lr[b], (z - a) / (b - a)),) * 2
            return (lr[lk[-1]],) * 2
        tube(m, [at(x, -.004, z) for z in lz], [leg_r(z) for z in lz], 14, lambda i: blendw('thigh_' + s, 'shin_' + s, lz[i], KNEE_Z, .055) if lz[i] > .2 else blendw('shin_' + s, 'foot_' + s, lz[i], .11, .02),
             lambda i, a: CLS['skin'], False, True)
        # the foot: a flat-bottomed wedge, its bottom heel and toe edges exactly on the pivots the clips roll on
        ys = [HEEL_Y, -.03, 0., .04, .08, .12, TOE_Y]
        top = {HEEL_Y: .075, -.03: .11, 0.: .125, .04: .1, .08: .07, .12: .05, TOE_Y: .032}
        wid = {HEEL_Y: .034, -.03: .04, 0.: .042, .04: .045, .08: .047, .12: .045, TOE_Y: .036}
        verts, faces, cols, ws = [], [], [], []
        for y in ys:
            w_ = wid[y]
            for (lx, z) in ((-w_, 0.), (w_, 0.), (w_ * .9, top[y]), (-w_ * .9, top[y])):
                verts.append(at(x + lx, y, z)); ws.append({'foot_' + s: 1.} if z < .1 else {'foot_' + s: .8, 'shin_' + s: .2})
        for i in range(len(ys) - 1):
            a = i * 4
            for k in range(4): faces.append((a + k, a + (k + 1) % 4, a + 4 + (k + 1) % 4, a + 4 + k)); cols.append(CLS['skin'])
        faces += [(3, 2, 1, 0), tuple(len(ys) * 4 - 4 + k for k in range(4))]; cols += [CLS['skin']] * 2
        m.add(verts, ws, faces, cols)

        sh, d = HEAD['upperarm_' + s], ARM_DIR[s]
        az = [-.03, 0, .06, .13, .2, .25, .27, .29, .31, .33, .4, .48, .55]
        ar = {-.03: .045, .02: .056, .12: .048, .22: .043, .29: .039, .38: .038, .48: .032, .55: .03}
        ak = sorted(ar)
        def arm_r(u):
            for a, b in zip(ak, ak[1:]):
                if u <= b: return (lerp(ar[a], ar[b], (u - a) / (b - a)),) * 2
            return (ar[ak[-1]],) * 2
        def arm_w(i):
            u = az[i]
            if u < .1: return blendw('chest', 'upperarm_' + s, -u, -.04, .04)
            if u < .42: return blendw('upperarm_' + s, 'forearm_' + s, -u, -UPPER_ARM, .04)
            return blendw('forearm_' + s, 'hand_' + s, -u, -(UPPER_ARM + FOREARM), .02)
        tube(m, [sh + d * u for u in az], [arm_r(u) for u in az], 12, arm_w, lambda i, a: CLS['gold'] if .13 <= az[i] < .2 else CLS['skin'], True, False)
        wr = sh + d * (UPPER_ARM + FOREARM)
        hz = [0., .025, .055, .08, .095]
        tube(m, [wr + d * u for u in hz], [(.03, .026), (.04, .034), (.042, .036), (.034, .03), (.016, .014)], 10, lambda i: {'hand_' + s: 1.} if i else {'hand_' + s: .7, 'forearm_' + s: .3},
             lambda i, a: CLS['skin'], False, True)
    return m


# ------------------------------------------------------------------------------------------------------------------
# Building the scene, keying, measuring, exporting.
# ------------------------------------------------------------------------------------------------------------------

def make_rig():
    arm = bpy.data.armatures.new('rama_rig'); ao = bpy.data.objects.new('rama_rig', arm); bpy.context.scene.collection.objects.link(ao)
    bpy.context.view_layer.objects.active = ao; bpy.ops.object.mode_set(mode='EDIT')
    for name, parent, head, tail in BONES:
        e = arm.edit_bones.new(name); e.head, e.tail, e.roll = head, tail, 0.
        if parent: e.parent = arm.edit_bones[parent]; e.use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    rest = {b.name: b.matrix_local.to_quaternion() for b in arm.bones}
    for pb in ao.pose.bones: pb.rotation_mode = 'QUATERNION'
    return ao, rest


def make_body(m, ao):
    me = bpy.data.meshes.new('rama'); me.from_pydata([tuple(v) for v in m.v], [], m.f); me.update()
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    uv0, uv1 = me.uv_layers.new(name='base'), me.uv_layers.new(name='decal')
    col = me.color_attributes.new(name='Col', type='BYTE_COLOR', domain='CORNER'); me.color_attributes.active_color = col
    for p in me.polygons:
        k = m.c[p.index]; u, v = palette_uv(k)
        for li in p.loop_indices:
            uv0.data[li].uv = (u, 1 - v); uv1.data[li].uv = (0., 0.); col.data[li].color = (1., 0., 0., 1.)
    mo = bpy.data.objects.new('rama', me); bpy.context.scene.collection.objects.link(mo); mo.parent = ao
    groups = {b: mo.vertex_groups.new(name=b) for b in NAMES}
    for i, w in enumerate(m.w):
        for b, x in w.items():
            if x > 0: groups[b].add([i], x, 'REPLACE')
    mo.modifiers.new('Armature', 'ARMATURE').object = ao
    me.materials.append(bpy.data.materials.new('rama_film'))
    return mo, me


GRID = 4                                       # the palette textures: GRID x GRID blocks of BLOCK px


def palette_uv(k):
    i = k - 1; return ((i % GRID) + .5) / GRID, ((i // GRID) + .5) / GRID       # glTF uv, v down


def local_basis(p, rest):
    """Blender's pose channels from a world-delta pose: rotation R⁻¹(G_parent⁻¹ G)R per bone, and the hips' offset in its own frame"""
    out = {}
    for b in NAMES:
        par = PARENT[b]; g = p.g[b]; gp = p.g[par] if par else Quaternion()
        r = rest[b]; out[b] = (r.inverted() @ (gp.inverted() @ g) @ r, None)
    r = rest['hips']; loc = r.inverted() @ (p.g['root'].inverted() @ p.hips)
    out['hips'] = (out['hips'][0], loc)
    return out


def key_clip(ao, rest, name, pose, seconds, loop):
    act = bpy.data.actions.new(name); ao.animation_data.action = act
    n = round(seconds * FPS)
    prev = {}
    for f in range(n + 1):
        p = pose(0. if (loop and f == n) else f / FPS)
        for b, (q, loc) in local_basis(p, rest).items():
            pb = ao.pose.bones[b]
            if b in prev and prev[b].dot(q) < 0: q = -q
            prev[b] = q; pb.rotation_quaternion = q; pb.keyframe_insert('rotation_quaternion', frame=f)
            if loc is not None: pb.location = loc; pb.keyframe_insert('location', frame=f)
    act.use_frame_range = True; act.frame_start, act.frame_end = 0, n
    return act, n


def sole_points(mo):
    """each foot's vertices on the floor at rest, in its bone's rest frame"""
    out = {}
    for s in 'LR':
        g = mo.vertex_groups['foot_' + s].index; bone = mo.parent.data.bones['foot_' + s]; inv = bone.matrix_local.inverted()
        pts = [inv @ v.co for v in mo.data.vertices if v.co.z < .03 and any(x.group == g and x.weight > .5 for x in v.groups)]
        out[s] = pts
    return out


def measure(ao, soles, n, loop, profile):
    """C1's contacts(): intervals per foot, the root speed the touching sole points imply, and the largest slide over a contact"""
    feet = {s: [] for s in 'LR'}; hips = []
    for f in range(n + 1):
        bpy.context.scene.frame_set(f)
        for s in 'LR':
            M = ao.pose.bones['foot_' + s].matrix; feet[s].append([M @ p for p in soles[s]])
        hips.append(ao.pose.bones['hips'].head.copy())
    res = dict(feet={}); vel = []; steps = {'L': [], 'R': []}; ts = [f / FPS for f in range(n + 1)]
    for s in 'LR':
        P = feet[s]; on = [min(p.z for p in P[i]) < CONTACT for i in range(n + 1)]; iv = []; k0 = None
        for i, c in enumerate(on):
            if c and k0 is None: k0 = i
            if (not c or i == n) and k0 is not None: iv.append((k0, i if c else i - 1)); k0 = None
        res['feet'][s] = dict(intervals=[[round(ts[a], 4), round(ts[b], 4)] for a, b in iv])
        for a, b in iv:
            for i in range(a, b):
                t = [k for k in range(len(P[i])) if P[i][k].z < PATCH and P[i + 1][k].z < PATCH]
                if t:
                    d = sum((P[i + 1][k] - P[i][k] for k in t), Vector()) / len(t) * FPS; vel.append(d.y); steps[s].append((a, i, d))
    vel.sort(); speed = (vel[len(vel) // 2] if len(vel) % 2 else (vel[len(vel) // 2 - 1] + vel[len(vel) // 2]) / 2) if vel else 0.
    if abs(speed) < .05: speed = 0.
    v = [speed] * (n + 1) if profile is None else profile
    slide = {}
    for s in 'LR':
        for a, i, d in steps[s]: slide[(s, a)] = slide.get((s, a), 0.) + math.hypot(d.x, d.y - v[i]) / FPS * 100
    hips_xy = max((h - hips[0]).xy.length for h in hips)
    return res, speed, max(slide.values(), default=0.), hips_xy


def png(w, h, rgba):
    """RGBA bytes to a PNG, no dependencies"""
    raw = b''.join(b'\x00' + bytes(rgba[y * w * 4:(y + 1) * w * 4]) for y in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')


def hexrgb(h): return [int(h[i:i + 2], 16) for i in (1, 3, 5)]


def textures():
    B = 16; size = GRID * B; base = bytearray(size * size * 4); shade = bytearray(size * size * 4)
    for k, (_, b, sh, cls) in PALETTE.items():
        i = k - 1; cx, cy = (i % GRID) * B, (i // GRID) * B
        for y in range(cy, cy + B):
            for x in range(cx, cx + B):
                o = (y * size + x) * 4; base[o:o + 4] = bytes(hexrgb(b) + [255]); shade[o:o + 4] = bytes(hexrgb(sh) + [round(cls / 8 * 255)])
    face = bytearray(64 * 64 * 4)
    return png(size, size, base), png(size, size, shade), png(64, 64, face)


def finish_glb(path, images):
    """add the base, shade and face images in the slots C1's file uses (base colour, occlusion at strength 0, emissive on TEXCOORD_1 at
    factor 0), so the renderer reads one material shape for both characters"""
    b = open(path, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n])
    m = struct.unpack('<I', b[20 + n:24 + n])[0]; bin_ = bytearray(b[28 + n:28 + n + m])
    j.setdefault('images', []); j.setdefault('textures', []); j['samplers'] = [dict(magFilter=9728, minFilter=9984, wrapS=33071, wrapT=33071)]
    tex = {}
    for name, data in images:
        while len(bin_) % 4: bin_.append(0)
        j['bufferViews'].append(dict(buffer=0, byteOffset=len(bin_), byteLength=len(data))); bin_ += data
        j['images'].append(dict(bufferView=len(j['bufferViews']) - 1, mimeType='image/png', name=name))
        j['textures'].append(dict(sampler=0, source=len(j['images']) - 1, name=name)); tex[name] = len(j['textures']) - 1
    while len(bin_) % 4: bin_.append(0)
    j['buffers'][0]['byteLength'] = len(bin_)
    j['materials'] = [dict(name='rama_film', pbrMetallicRoughness=dict(baseColorTexture=dict(index=tex['base']), metallicFactor=0., roughnessFactor=1.),
                           occlusionTexture=dict(index=tex['shade'], strength=0.), emissiveTexture=dict(index=tex['face'], texCoord=1), emissiveFactor=[0., 0., 0.],
                           extras=dict(film=True, textures=tex))]
    j['extras'] = dict(sidecar='rama.json')
    js = json.dumps(j, separators=(',', ':')).encode()
    while len(js) % 4: js += b' '
    out = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bin_)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(bin_), 0x004E4942) + bytes(bin_)
    open(path, 'wb').write(out)
    return j


CREDITS = """# Characters

`rama.glb` and `rama.json` are the placeholder Ram: a stylized mannequin made for this repository by
`tools/placeholder/bake.py` (Blender {blender}, run as `blender -b --factory-startup -P tools/placeholder/bake.py -- public/chars`).
Every vertex, weight and key is generated by that script; no third-party model, texture or animation is in either file.
They stand in until unit C1's Ram, baked from the film, replaces both files.
"""


def main(outdir):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene; sc.render.fps = FPS; sc.render.fps_base = 1
    bpy.context.preferences.edit.keyframe_new_interpolation_type = 'LINEAR'
    ao, rest = make_rig(); m = build_mesh(); mo, me = make_body(m, ao)
    ao.animation_data_create(); soles = sole_points(mo)
    meta = {}
    for name, (pose, seconds, loop, extra, face) in clips().items():
        DROPS.clear(); act, n = key_clip(ao, rest, name, pose, seconds, loop)
        profile = extra.get('rootSpeedCurve')
        feet, speed, slide, hips_xy = measure(ao, soles, n, loop, profile)
        moved = sorted({fc.data_path.split('"')[1] for fc in channels(act) if fc.data_path.endswith('location')})
        c = dict(seconds=round(n / FPS, 4), loop=loop, fps=FPS, source='authored', note=NOTES[name], frames=n + 1, face=face, events=extra.get('events', {}),
                 translatedBones=moved, **feet, rootSpeed=round(speed if profile is None else sum(profile) / len(profile), 4),
                 stride=round(speed * seconds, 4) if loop else None, maxPlantedSlideCm=round(slide, 2))
        for k in ('rootSpeedCurve', 'rootYawDeg'):
            if k in extra: c[k] = [round(x, 4) for x in extra[k]]
        for k in ('exitClip', 'exitPhase', 'entryClip', 'entryPhase'):
            if k in extra: c[k] = extra[k]
        meta[name] = c
        print(f'{name:12s} {n + 1:3d} frames  speed {c["rootSpeed"]:.3f}  stride {c["stride"]}  slide {slide:.2f} cm  hips xy {hips_xy * 100:.1f} cm  '
              f'drop {max(DROPS) * 100:.1f} cm  '
              f'L {c["feet"]["L"]["intervals"]}  R {c["feet"]["R"]["intervals"]}')
        tr = ao.animation_data.nla_tracks.new(); tr.name = name; tr.strips.new(name, 0, act); tr.mute = True
        ao.animation_data.action = None
    for tr in ao.animation_data.nla_tracks: tr.mute = False
    sc.frame_set(0)
    for pb in ao.pose.bones: pb.rotation_quaternion = Quaternion(); pb.location = Vector()
    os.makedirs(outdir, exist_ok=True); path = os.path.join(outdir, 'rama.glb')
    bpy.ops.object.select_all(action='DESELECT'); ao.select_set(True); mo.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_animation_mode='ACTIONS', export_vertex_color='ACTIVE', export_image_format='NONE',
                              export_def_bones=False, export_leaf_bone=False, export_morph=False, export_cameras=False, export_lights=False, export_extras=False,
                              export_optimize_animation_size=True, export_force_sampling=True, export_frame_step=1, export_skins=True, export_influence_nb=4,
                              use_selection=True)
    j = finish_glb(path, list(zip(('base', 'shade', 'face'), textures())))
    names = [x.get('name') for x in j['nodes']]; joints = j['skins'][0]['joints']; bones = [names[k] for k in joints]
    parent_of = {c: i for i, x in enumerate(j['nodes']) for c in x.get('children', [])}
    parents = [joints.index(parent_of[k]) if parent_of.get(k) in joints else -1 for k in joints]
    tris = sum(len(f) - 2 for f in m.f)
    roles = {b: b for b in bones}
    pal = {str(k): dict(base=b, shadow=sh, cls=cls) for k, (_, b, sh, cls) in PALETTE.items()}
    height = max(v.z for v in m.v)
    side = dict(id='rama', film=dict(figure='placeholder mannequin', bindPose='tools/placeholder/bake.py BONES'), metresPerFilmUnit=None, heightM=round(height, 4), floorM=0.,
                skeleton=dict(bones=bones, parents=parents, roles=roles), clips=meta,
                material=dict(base='texture "base": rgb base colour (sRGB) per palette block, alpha 1',
                              shade='texture "shade": rgb shadow colour (sRGB), alpha film class/8: read it with texelFetch, classes do not blend',
                              color0='COLOR_0: r ink weight (outline strength), g face decal mask (0: the placeholder has no painted face)',
                              classes={'1': 'matte (skin, cloth, stone)', '2': 'gold leaf', '5': 'hair or fur', '6': 'flat painted'}),
                face=dict(texture='face', grid=[4, 4], cellPx=16, cells=dict(neutral=0, determined=1, fierce=2, hurt=3), box=None,
                          uv='TEXCOORD_1: all 0; the placeholder carries no decal and its eyes are geometry', blend='as C1', shadowTint=[.5, .45, .62], flatAbove=.93),
                palette=pal,
                budget=dict(triangles=tris, vertices=len(m.v), bones=len(bones), textures=dict(base=[16 * GRID] * 2, shade=[16 * GRID] * 2, face=[64, 64]),
                            glbBytes=os.path.getsize(path)))
    json.dump(side, open(os.path.join(outdir, 'rama.json'), 'w'), indent=1)
    open(os.path.join(outdir, 'CREDITS.md'), 'w').write(CREDITS.format(blender=bpy.app.version_string))
    print(f'rama.glb {os.path.getsize(path)} bytes, {tris} triangles, {len(bones)} bones, {len(meta)} clips, height {height:.3f} m')


def channels(act):
    """an action's F-curves through its layered storage (Blender 4.4+)"""
    for layer in act.layers:
        for strip in layer.strips:
            for bag in strip.channelbags: yield from bag.fcurves


NOTES = {
    'idle': 'weight on the right leg, a 3 s breath through the chest',
    'walk': cycle_note(WALK, 1., 1.0, **WALK_ARGS),
    'run': cycle_note(RUN, RUN_T, RUN_V, **RUN_ARGS) + ', a heel kick and knee drive',
    'sprint': cycle_note(SPRINT, .6, 4.3, **SPRINT_ARGS) + ', a higher kick and knee drive',
    'run_start': 'idle to run in .5 s: speed eases out to 3.0 m/s, R steps first, L lands on the run cycle phase 0',
    'run_stop': 'run at its L landing (phase 0) braking to idle in .6 s: a braking step with R, L steps up, the body leans back then settles',
    'turn_l': '90 degrees left on the spot: the root carries the yaw (rootYawDeg); head leads, chest follows, pelvis lags; R steps round, then L',
    'turn_r': '90 degrees right on the spot: the root carries the yaw (rootYawDeg); head leads, chest follows, pelvis lags; L steps round, then R',
    'dash': 'a low burst at 5 m/s: R pushes off behind, L lands ahead, arms swept back',
    'hurt': 'a hit from the front: a .06 s snap back through the spine, then most of the way back to idle',
    'bow_draw': 'idle to full draw: the bow arm rises toward the target ahead, the draw hand comes back to the jaw',
    'bow_aim': 'held at full draw, a small tremble',
    'bow_release': 'the string goes at .033 s (event release): the draw hand flies back, the bow arm drops a little',
}


if __name__ == '__main__':
    main(os.path.abspath(sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'public/chars'))
