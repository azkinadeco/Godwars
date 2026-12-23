"""
First-person arm: one skinned GLB (assets/models/viewmodel_arm.glb) used for both hands (the left
hand is the right one mirrored at runtime).

Built as a gloved RIGHT forearm + hand in its rest pose: palm down (Blender -Z), fingers along +Y,
thumb on the -X side, wrist at the origin, elbow at y = -0.32 m. Real-world scale.

  forearm  (root, elbow -> wrist)
  hand     (wrist -> knuckles)
  thumb_1..3, index_1..3, middle_1..3, ring_1..3, pinky_1..3

The surface is the union of simple primitives (tapered phalanx cones, joint spheres, bevelled palm,
thenar pads, forearm, glove cuff) fused by a voxel remesh, then decimated. Skin weights are computed
here (distance to bone segments, blended only between parent / child bones so fingers never pull on
their neighbours). Materials by region: arm_glove / arm_cuff / arm_sleeve (the runtime swaps them
for hero materials).

Run:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender_generate_fp_arm.py \
      [-- --preview /abs/out.png]
"""
import bpy, bmesh, math, os, sys
from mathutils import Vector, Matrix

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'models', 'viewmodel_arm.glb')
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
PREVIEW = argv[argv.index('--preview') + 1] if '--preview' in argv else None

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ------------------------------------------------------------------ skeleton (rest pose)
WRIST = Vector((0, 0, 0))
ELBOW = Vector((0, -0.32, 0))
KNUCK = Vector((0, 0.086, 0.002))
# finger: knuckle (MCP) position, direction (spread), phalanx lengths, radii (glove thickness included)
FINGERS = {
    'index':  (Vector((-0.0265, 0.087, 0.002)), -0.07, (0.041, 0.025, 0.021), (0.0098, 0.0090, 0.0084, 0.0078)),
    'middle': (Vector((-0.0080, 0.091, 0.003)), -0.01, (0.045, 0.029, 0.022), (0.0101, 0.0093, 0.0086, 0.0080)),
    'ring':   (Vector(( 0.0110, 0.088, 0.002)),  0.05, (0.042, 0.027, 0.021), (0.0095, 0.0088, 0.0082, 0.0076)),
    'pinky':  (Vector(( 0.0285, 0.080, 0.000)),  0.12, (0.033, 0.020, 0.019), (0.0085, 0.0079, 0.0074, 0.0069)),
}
THUMB = [Vector((-0.020, 0.016, -0.006)), Vector((-0.043, 0.041, -0.015)), Vector((-0.057, 0.066, -0.019)),
         Vector((-0.065, 0.087, -0.021))]
THUMB_R = (0.0135, 0.0112, 0.0100, 0.0088)

bones = {}   # name -> (head, tail, parent)
bones['forearm'] = (ELBOW.copy(), WRIST.copy(), None)
bones['hand'] = (WRIST.copy(), KNUCK.copy(), 'forearm')
chains = {}
for fname, (mcp, ang, lens, radii) in FINGERS.items():
    d = Vector((math.sin(ang), math.cos(ang), 0)).normalized()
    pts = [mcp.copy()]
    for L in lens:
        pts.append(pts[-1] + d * L)
    chains[fname] = (pts, radii)
    for k in range(3):
        bones[f'{fname}_{k+1}'] = (pts[k], pts[k + 1], 'hand' if k == 0 else f'{fname}_{k}')
chains['thumb'] = (THUMB, THUMB_R)
for k in range(3):
    bones[f'thumb_{k+1}'] = (THUMB[k], THUMB[k + 1], 'hand' if k == 0 else f'thumb_{k}')

# ------------------------------------------------------------------ primitives
parts = []

def link(obj):
    parts.append(obj)
    return obj

def sphere(c, r, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=14, radius=r, location=c)
    o = bpy.context.active_object
    o.scale = scale
    return link(o)

def cone(a, b, ra, rb, sx=1.0, verts=24):
    """Tapered cylinder from a (radius ra) to b (radius rb); sx squashes the local X (cross-section ellipse)."""
    d = b - a
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=ra, radius2=rb, depth=d.length, location=(a + b) / 2)
    o = bpy.context.active_object
    q = Vector((0, 0, 1)).rotation_difference(d.normalized())
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = q
    o.scale = (sx, 1, 1)
    return link(o)

def box(c, size, bevel):
    bpy.ops.mesh.primitive_cube_add(size=1, location=c)
    o = bpy.context.active_object
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    m = o.modifiers.new('b', 'BEVEL'); m.width = bevel; m.segments = 4
    return link(o)

# fingers: cone per phalanx + sphere per joint / tip
for name, (pts, radii) in chains.items():
    for k in range(3):
        cone(pts[k], pts[k + 1], radii[k], radii[k + 1], sx=1.08)
    for k in range(4):
        sphere(pts[k], radii[k] * (1.06 if 0 < k < 3 else 1.0), (1.08, 1, 0.95))
# palm: bevelled block, slightly wider at the knuckles (two overlapping blocks) + pads
box(Vector((0, 0.051, 0.000)), (0.075, 0.070, 0.027), 0.0125)
box(Vector((0, 0.022, -0.001)), (0.066, 0.046, 0.029), 0.0135)
sphere(Vector((-0.024, 0.030, -0.006)), 0.017, (1.0, 1.25, 0.8))    # thenar
sphere(Vector((0.024, 0.036, -0.005)), 0.014, (0.9, 1.5, 0.75))     # hypothenar
sphere(Vector((0, 0.078, 0.004)), 0.013, (2.6, 0.7, 0.75))          # knuckle ridge
# wrist + forearm (elliptic: wider side to side) + muscle bulge near the elbow
cone(Vector((0, -0.020, 0)), Vector((0, 0.014, 0.0)), 0.0255, 0.0275, sx=1.28)
cone(ELBOW + Vector((0, -0.02, 0)), Vector((0, -0.016, 0)), 0.041, 0.025, sx=1.12, verts=32)
sphere(Vector((0, -0.215, 0.003)), 0.040, (1.12, 2.4, 1.0))
# glove cuff: a proud gauntlet lip over the wrist
cone(Vector((0, -0.064, 0)), Vector((0, -0.030, 0)), 0.0305, 0.0290, sx=1.2, verts=32)

for o in parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.convert(target='MESH')
bpy.ops.object.join()
arm = bpy.context.active_object
arm.name = 'fp_arm'
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

rm = arm.modifiers.new('remesh', 'REMESH')
rm.mode = 'VOXEL'; rm.voxel_size = 0.0017; rm.adaptivity = 0.0
sm = arm.modifiers.new('smooth', 'SMOOTH'); sm.factor = 0.6; sm.iterations = 5
dc = arm.modifiers.new('dec', 'DECIMATE'); dc.ratio = 0.1
bpy.ops.object.modifier_apply(modifier='remesh')
bpy.ops.object.modifier_apply(modifier='smooth')
# aim for ~5k triangles
nt = sum(len(p.vertices) - 2 for p in arm.data.polygons)
dc.ratio = min(1.0, 5200 / max(1, nt))
bpy.ops.object.modifier_apply(modifier='dec')
bpy.ops.object.shade_smooth()
print('fp_arm tris before/after decimate:', nt, sum(len(p.vertices) - 2 for p in arm.data.polygons))

# ------------------------------------------------------------------ materials by region
def mat(name, rgb, rough):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = rough
    return m

for m in (mat('arm_glove', (0.17, 0.11, 0.07), 0.6), mat('arm_cuff', (0.05, 0.04, 0.035), 0.7),
          mat('arm_sleeve', (0.035, 0.04, 0.05), 0.9)):
    arm.data.materials.append(m)
for p in arm.data.polygons:
    y = p.center.y
    p.material_index = 0 if y > -0.03 else (1 if y > -0.068 else 2)

# UVs (normal-map detail in the runtime): smart project
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.004)
bpy.ops.object.mode_set(mode='OBJECT')

# ------------------------------------------------------------------ armature
bpy.ops.object.armature_add(location=(0, 0, 0))
rig = bpy.context.active_object
rig.name = 'fp_arm_rig'
rig.data.name = 'fp_arm_rig'
bpy.ops.object.mode_set(mode='EDIT')
eb = rig.data.edit_bones
for b in list(eb):
    eb.remove(b)
order = ['forearm', 'hand'] + [f'{f}_{k}' for f in ('thumb', 'index', 'middle', 'ring', 'pinky') for k in (1, 2, 3)]
for n in order:
    h, t, par = bones[n]
    b = eb.new(n)
    b.head = h; b.tail = t
    b.roll = 0.0
    if par:
        b.parent = eb[par]
        b.use_connect = False
bpy.ops.object.mode_set(mode='OBJECT')

# ------------------------------------------------------------------ skin weights
def seg_dist(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))
    return (p - (a + ab * t)).length, t

parent_of = {n: bones[n][2] for n in order}
vg = {n: arm.vertex_groups.new(name=n) for n in order}
for v in arm.data.vertices:
    p = v.co
    ds = []
    for n in order:
        h, t, _ = bones[n]
        d, _t = seg_dist(p, h, t)
        if n == 'forearm':
            d *= 0.55              # thick segment: compare against its surface, not its axis
        elif n == 'hand':
            d *= 0.6
        ds.append((d, n))
    ds.sort()
    d0, n0 = ds[0]
    w = {n0: 1.0}
    # blend only with an adjacent (parent / child) bone near the joint
    for d1, n1 in ds[1:4]:
        if parent_of.get(n1) == n0 or parent_of.get(n0) == n1:
            k = max(0.0, 1.0 - (d1 - d0) / 0.006)
            if k > 0:
                w[n1] = 0.5 * k
            break
    s = sum(w.values())
    for n, x in w.items():
        vg[n].add([v.index], x / s, 'REPLACE')

arm.parent = rig
md = arm.modifiers.new('rig', 'ARMATURE')
md.object = rig

# ------------------------------------------------------------------ preview (posed fist) / export
if PREVIEW:
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='POSE')
    for f in ('index', 'middle', 'ring', 'pinky'):
        for k, a in ((1, 1.25), (2, 1.45), (3, 0.9)):
            pb = rig.pose.bones[f'{f}_{k}']
            pb.rotation_mode = 'XYZ'
            pb.rotation_euler = (-a, 0, 0)
    for k, a in ((1, 0.3), (2, 0.5), (3, 0.6)):
        pb = rig.pose.bones[f'thumb_{k}']; pb.rotation_mode = 'XYZ'; pb.rotation_euler = (-a, 0, a * 0.6)
    bpy.ops.object.mode_set(mode='OBJECT')
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'MATERIAL'
    scene.render.resolution_x = 900; scene.render.resolution_y = 700
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scene.collection.objects.link(cam)
    cam.location = (0.16, -0.05, 0.22)
    cam.rotation_euler = (math.radians(40), 0, math.radians(35))
    cam.data.lens = 35
    scene.camera = cam
    scene.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
    # second view: rest pose from above
    for pb in rig.pose.bones:
        pb.rotation_euler = (0, 0, 0)
    cam.location = (0, 0.0, 0.45); cam.rotation_euler = (0, 0, 0)
    scene.render.filepath = PREVIEW.replace('.png', '_rest.png')
    bpy.ops.render.render(write_still=True)
else:
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True); rig.select_set(True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=False,
                              export_skins=True, export_animations=False, export_yup=True,
                              export_texcoords=True, export_normals=True, export_materials='EXPORT')
    print('wrote', OUT, os.path.getsize(OUT))
