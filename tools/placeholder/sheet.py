"""Strips of the baked placeholder for looking at: the exported rama.glb read back through Blender's own glTF importer, each clip rendered
as frames side by side from the side and the front, on a ground line that moves back at the clip's root speed, so planted feet should
sit still against the ticks.

    blender -b --factory-startup -P tools/placeholder/sheet.py -- public/chars out/sheets [clip ...]

writes <outdir>/<clip>.png. Cycles on the CPU, so it needs no GPU."""
import bpy, sys, os, json, math
import numpy as np

args = sys.argv[sys.argv.index('--') + 1:]
src, outdir, only = os.path.abspath(args[0]), os.path.abspath(args[1]), args[2:]
side = json.load(open(os.path.join(src, 'rama.json')))
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; sc.render.fps = 60
bpy.ops.import_scene.gltf(filepath=os.path.join(src, 'rama.glb'))
rig = next(o for o in sc.objects if o.type == 'ARMATURE')
body = next(o for o in sc.objects if o.type == 'MESH')

# flat palette colours from the base texture, lit by one sun, so the read is the silhouette and the colour blocks
mat = body.data.materials[0]; nt = mat.node_tree
for n in list(nt.nodes):
    if n.type != 'OUTPUT_MATERIAL': nt.nodes.remove(n)
img = nt.nodes.new('ShaderNodeTexImage'); img.image = next(i for i in bpy.data.images if i.name.startswith('base')); img.interpolation = 'Closest'
bsdf = nt.nodes.new('ShaderNodeBsdfDiffuse'); nt.links.new(img.outputs['Color'], bsdf.inputs['Color'])
nt.links.new(bsdf.outputs['BSDF'], next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL').inputs['Surface'])

ground = bpy.data.materials.new('ground'); ground.diffuse_color = (.75, .7, .6, 1); ground.use_nodes = True
ground.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.75, .7, .6, 1)
tick = bpy.data.materials.new('tick'); tick.use_nodes = True; tick.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.15, .1, .08, 1)
bpy.ops.mesh.primitive_plane_add(size=40); floor = bpy.context.object; floor.data.materials.append(ground)
ticks = []
for k in range(-20, 21):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, k * .25, .001)); c = bpy.context.object; c.scale = (2.4, .012, .002); c.data.materials.append(tick); ticks.append(c)
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun)
sun.data.energy = 3.5; sun.rotation_euler = (math.radians(50), 0, math.radians(-35))
sc.world = bpy.data.worlds.new('w'); sc.world.use_nodes = True
sc.world.node_tree.nodes['Background'].inputs['Color'].default_value = (.85, .88, .92, 1); sc.world.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.type = 'ORTHO'; cam.data.ortho_scale = 2.3
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 12; sc.cycles.use_denoising = False
sc.render.resolution_x, sc.render.resolution_y = 200, 260; sc.render.film_transparent = False
os.makedirs(outdir, exist_ok=True)

VIEWS = {'side': ((3.4, -.35, 1.55), (math.radians(80), 0, math.radians(90))), 'front': ((0, -3.4, 1.55), (math.radians(80), 0, 0))}
def pixels(path):
    im = bpy.data.images.load(path); a = np.array(im.pixels[:], dtype=np.float32).reshape(im.size[1], im.size[0], 4); bpy.data.images.remove(im); return a


for track in rig.animation_data.nla_tracks: track.mute = True
for name, clip in side['clips'].items():
    if only and name not in only: continue
    act = bpy.data.actions.get(name) or next(a for a in bpy.data.actions if a.name.startswith(name + '_') or a.name.split('|')[-1] == name)
    rig.animation_data.action = act
    if hasattr(rig.animation_data, 'action_slot') and act.slots: rig.animation_data.action_slot = act.slots[0]
    n = clip['frames'] - 1; shots = 8 if n >= 8 else n + 1
    frames = [round(i * n / (shots if clip['loop'] else shots - 1)) for i in range(shots)]
    speed = clip.get('rootSpeedCurve') or [clip['rootSpeed']] * (n + 1)
    travel = [0.]
    for f in range(n): travel.append(travel[-1] + speed[f] / 60)
    strips = []
    for view, (loc, rot) in VIEWS.items():
        cam.location, cam.rotation_euler = loc, rot; row = []
        for f in frames:
            sc.frame_set(f)
            for k, c in enumerate(ticks): c.location.y = (k - 20) * .25 + (travel[f] % .25)
            path = os.path.join(outdir, f'_{name}_{view}_{f}.png'); sc.render.filepath = path; bpy.ops.render.render(write_still=True)
            row.append(pixels(path)); os.remove(path)
        strips.append(np.concatenate(row, axis=1))
    sheet = np.concatenate(strips[::-1], axis=0)          # Blender's pixels run bottom-up, so the side view goes last to sit on top
    out = bpy.data.images.new(name, sheet.shape[1], sheet.shape[0]); out.pixels = sheet.ravel()
    out.filepath_raw = os.path.join(outdir, name + '.png'); out.file_format = 'PNG'; out.save(); print(out.filepath_raw)
