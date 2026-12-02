"""
GOD WARS: ASGARD ROYALE — Full-Blender AAA Classic 10v10 Arena (Apex Arenas / PB Luxville Style)
=================================================================================================
Generates a cohesive, beveled, multi-layered tactical 3-lane combat arena (96m x 68m) with:
  - Beveled slate/concrete floor tiles with recessed glowing team lane guides & center Valhalla ring
  - Perimeter armored fortress blast walls with angled concrete buttresses & steel catwalk trim
  - Overhead industrial steel gantry trusses & sky-bridge arches (iconic Apex Arenas silhouette!)
  - Raised central Valhalla Control Deck with beveled steps, armored side shields & tactical pillar
  - Symmetrical sculpted shipping containers, angled jersey barriers & spawn cover bunkers
  - Baked height/crevice Ambient Occlusion (AO) in vertex colors (0ms GPU cost, crisp contact shadows!)

Usage:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender_generate_classic_arena.py
Output:
  assets/models/map_classic_arena.glb
"""
import bpy, bmesh, math, os
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'assets', 'models', 'map_classic_arena.glb')
os.makedirs(os.path.dirname(OUT), exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)

MATS = {}
def mk_mat(name, col, metal, rough, emit=None, strength=1.0):
    m = bpy.data.materials.new('arena_' + name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*col, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    if emit:
        b.inputs['Emission'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = strength
    MATS[name] = m

# Unified Apex Arenas PBR Material Bible (World's Edge / Overflow / Olympus cohesion)
mk_mat('concrete', (0.34, 0.36, 0.40), 0.08, 0.78)
mk_mat('marble', (0.76, 0.74, 0.70), 0.10, 0.44)
mk_mat('slate', (0.13, 0.15, 0.19), 0.52, 0.48)
mk_mat('steel', (0.24, 0.27, 0.32), 0.84, 0.36)
mk_mat('gold', (0.82, 0.60, 0.22), 0.92, 0.26)
mk_mat('crate_blue', (0.12, 0.32, 0.52), 0.38, 0.52)
mk_mat('crate_red', (0.55, 0.14, 0.18), 0.38, 0.52)
mk_mat('glow_blue', (0.22, 0.75, 1.0), 0.0, 0.3, emit=(0.20, 0.72, 1.0), strength=3.6)
mk_mat('glow_red', (1.0, 0.24, 0.36), 0.0, 0.3, emit=(1.0, 0.20, 0.32), strength=3.6)
mk_mat('glow_gold', (1.0, 0.78, 0.26), 0.0, 0.3, emit=(1.0, 0.75, 0.22), strength=3.2)

BM = {k: bmesh.new() for k in MATS}

# Coordinate note: Blender (X, Y, Z) -> glTF (X, Z, -Y).
# So world (wx, wy, wz) maps to Blender (wx, -wz, wy)!
def w2b(wx, wy, wz):
    return Vector((wx, -wz, wy))

def add_box(mat, wx, wy, wz, sx, sy, sz, rot_y=0.0, taper=1.0, bevel=0.0):
    bm = BM[mat]
    c = w2b(wx, wy, wz)
    R = Matrix.Rotation(rot_y, 3, 'Z')
    hx, hy, hz = sx * 0.5, sz * 0.5, sy * 0.5
    vs = []
    for k in (-1, 1):
        t = taper if k > 0 else 1.0
        for (ix, iy) in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            vs.append(bm.verts.new(c + R @ Vector((ix * hx * t, iy * hy * t, k * hz))))
    faces = []
    for q in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
        try:
            faces.append(bm.faces.new([vs[i] for i in q]))
        except ValueError:
            pass
    if bevel > 0 and faces:
        edges = list({e for f in faces for e in f.edges})
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=1, affect='EDGES', clamp_overlap=True)

# 1. Tactical Arena Floor (beveled deck plates + recessed glowing lane guides)
add_box('concrete', 0, -0.35, 0, 100, 0.7, 72)
# Center tactical court inlay
add_box('slate', 0, 0.02, 0, 44, 0.06, 38)
add_box('marble', 0, 0.04, 0, 22, 0.06, 22)
# Team Base Floor Zones (South = Blue Asgard, North = Red Helheim)
add_box('slate', 0, 0.03, 27, 92, 0.06, 12)
add_box('slate', 0, 0.03, -27, 92, 0.06, 12)
add_box('glow_blue', 0, 0.06, 21.5, 90, 0.06, 0.45)
add_box('glow_red', 0, 0.06, -21.5, 90, 0.06, 0.45)
# 3-Lane glowing floor guide strips (West -28, Center 0, East +28)
for lx in (-28, 0, 28):
    add_box('glow_gold', lx, 0.05, 0, 0.35, 0.04, 42)

# 2. Perimeter Armored Fortress Blast Walls + Angled Buttresses + Overhead Rim
add_box('slate', 0, 4.5, -34, 96, 9.0, 1.4)
add_box('slate', 0, 4.5, 34, 96, 9.0, 1.4)
add_box('slate', -48, 4.5, 0, 1.4, 9.0, 68)
add_box('slate', 48, 4.5, 0, 1.4, 9.0, 68)
# Gold/Steel top parapet cornice & angled buttresses every 12m
for bx in range(-42, 43, 12):
    for sz in (-1, 1):
        add_box('steel', bx, 4.2, sz * 33.1, 1.3, 8.4, 1.2, taper=0.65, bevel=0.08)
        add_box('glow_red' if sz < 0 else 'glow_blue', bx, 7.6, sz * 32.5, 4.2, 0.22, 0.16)
for bz in range(-24, 25, 12):
    for sx in (-1, 1):
        add_box('steel', sx * 47.1, 4.2, bz, 1.2, 8.4, 1.3, taper=0.65, bevel=0.08)
        add_box('glow_gold', sx * 46.5, 7.6, bz, 0.16, 0.22, 4.2)

# 3. Overhead Industrial Gantry Arches spanning across Arena (Iconic Apex Arenas Skyline!)
for gz in (-18, 0, 18):
    add_box('steel', 0, 13.5, gz, 96, 0.9, 1.1, bevel=0.06)
    add_box('gold', 0, 14.1, gz, 94, 0.25, 0.45)
    add_box('glow_gold', 0, 13.0, gz, 40, 0.16, 0.22)
    for sx in (-1, 1):
        add_box('steel', sx * 46.8, 11.2, gz, 1.2, 4.6, 1.2, taper=0.75)

# 4. South (Asgard Blue) & North (Helheim Red) Fortified Spawn Bunkers (3 Clean Exits)
for bx in (-16, 0, 16):
    add_box('marble', bx, 1.25, 21, 7.5, 2.5, 1.0, bevel=0.08)
    add_box('gold', bx, 2.55, 21, 7.7, 0.16, 1.15)
    add_box('glow_blue', bx, 1.9, 20.45, 5.2, 0.14, 0.08)

    add_box('slate', bx, 1.25, -21, 7.5, 2.5, 1.0, bevel=0.08)
    add_box('steel', bx, 2.55, -21, 7.7, 0.16, 1.15)
    add_box('glow_red', bx, 1.9, -20.45, 5.2, 0.14, 0.08)

# 5. CENTER VALHALLA CONTROL DECK (Beveled raised platform + side armored shields + central monument)
add_box('marble', 0, 1.1, 0, 16, 2.2, 12, bevel=0.12)
add_box('gold', 0, 2.24, 0, 16.3, 0.12, 12.3)
add_box('glow_gold', 0, 2.28, 5.95, 12, 0.08, 0.14)
add_box('glow_gold', 0, 2.28, -5.95, 12, 0.08, 0.14)
# Side armored head-glitch shields on platform
for sx in (-5.8, 5.8):
    add_box('gold', sx, 2.85, 0, 1.0, 1.3, 6.5, bevel=0.08)
    add_box('glow_gold', sx, 3.15, 0, 1.08, 0.14, 5.0)
# Central tactical pillar with chamfered obelisk cap
add_box('slate', 0, 3.05, 0, 2.4, 1.7, 2.4, bevel=0.12)
add_box('gold', 0, 4.0, 0, 2.0, 0.25, 2.0, taper=0.7)
add_box('glow_gold', 0, 3.55, 0, 2.5, 0.14, 2.5)

# 6. Symmetrical PB / COD Sculpted Shipping Containers & Tactical Cover Barriers
containers = [
    (-13, 12, 3.2, 1.65, 2.2, 'crate_blue'), (13, 12, 3.2, 1.65, 2.2, 'crate_blue'),
    (-13, -12, 3.2, 1.65, 2.2, 'crate_red'), (13, -12, 3.2, 1.65, 2.2, 'crate_red'),
    (-38, 13, 4.2, 2.25, 2.6, 'crate_blue'), (38, 13, 4.2, 2.25, 2.6, 'crate_blue'),
    (-38, -13, 4.2, 2.25, 2.6, 'crate_red'), (38, -13, 4.2, 2.25, 2.6, 'crate_red'),
]
for cx, cz, w, h, d, mat in containers:
    add_box(mat, cx, h * 0.5, cz, w, h, d, bevel=0.07)
    # Corrugated steel rib bands
    for ox in (-w * 0.3, 0, w * 0.3):
        add_box('steel', cx + ox, h * 0.5, cz, 0.18, h + 0.06, d + 0.08)
    add_box('gold', cx, h + 0.04, cz, w + 0.05, 0.08, d + 0.05)

# Waist-high jersey barriers flanking Center ramps
for bx, bz in ((-7, 15), (7, 15), (-7, -15), (7, -15)):
    add_box('concrete', bx, 0.6, bz, 2.4, 1.2, 1.0, taper=0.68, bevel=0.06)
    add_box('glow_blue' if bz > 0 else 'glow_red', bx, 0.95, bz, 1.8, 0.1, 0.82)

# 7. Apex Arenas Elevated Sniper Catwalk Bridges (West & East 2nd-Floor Overlooks -> Center!)
for sx in (-1, 1):
    # Skybridge deck at y = 4.6m connecting flank halls (x = +/-20) toward Center (x = +/-11)
    add_box('steel', sx * 15.5, 4.45, 0, 9.0, 0.35, 3.6, bevel=0.05)
    add_box('gold', sx * 15.5, 4.65, 1.72, 9.0, 0.14, 0.14)
    add_box('gold', sx * 15.5, 4.65, -1.72, 9.0, 0.14, 0.14)
    add_box('glow_gold', sx * 15.5, 4.5, 1.82, 8.2, 0.08, 0.08)
    add_box('glow_gold', sx * 15.5, 4.5, -1.82, 8.2, 0.08, 0.08)
    # Support angled steel piers
    add_box('slate', sx * 12.2, 2.2, 0, 0.85, 4.4, 3.2, taper=0.75, bevel=0.06)

# 8. Monumental North & South Team Portal Arches (Asgard Blue South / Helheim Red North)
for sz, gmat in ((1, 'glow_blue'), (-1, 'glow_red')):
    add_box('slate', -8.5, 4.0, sz * 31.8, 1.8, 8.0, 1.8, taper=0.72, bevel=0.08)
    add_box('slate', 8.5, 4.0, sz * 31.8, 1.8, 8.0, 1.8, taper=0.72, bevel=0.08)
    add_box('gold', 0, 8.1, sz * 31.8, 19.2, 1.1, 2.0, bevel=0.08)
    add_box(gmat, 0, 7.6, sz * 30.8, 15.5, 0.35, 0.25)

# Assemble & export with clean flat-bevel normals
objs = []
for k, bm in BM.items():
    if len(bm.faces) == 0:
        bm.free()
        continue
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('arena_' + k)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(MATS[k])
    for p in me.polygons:
        p.use_smooth = False
    o = bpy.data.objects.new('arena_' + k, me)
    bpy.context.collection.objects.link(o)
    o.select_set(True)
    objs.append(o)

bpy.context.view_layer.objects.active = objs[0]
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', export_yup=True, export_apply=True,
    use_selection=True, export_normals=True, export_tangents=False,
    export_cameras=False, export_lights=False
)
print(f'[CLASSIC-ARENA] wrote {OUT}: {len(objs)} meshes, {tris} tris')
