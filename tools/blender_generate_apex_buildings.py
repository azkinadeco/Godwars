"""
GOD WARS: ASGARD ROYALE — Apex Legends-Style Modular Building Shells (Blender 3.6)
==================================================================================
Generates 4 distinct architectural exterior/roofline/rib shells matching a normalized
1.0 x 1.0 x 1.0 unit footprint (scaled per building in world.js around real walkable
interiors, open N/S doors, open E/W windows, and explicit wall colliders — ZERO
invisible bounding-box walls!).

Unified PBR Material Bible (zero toon/candy-red clash):
  - marble_warm, slate_dark, obsidian, brushed_gold, steel_frame
  - glow_gold, glow_lava, glow_cyan, glow_hel

Usage:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender_generate_apex_buildings.py
Outputs:
  assets/models/bldg_valhalla_pavilion.glb
  assets/models/bldg_forge_foundry.glb
  assets/models/bldg_skydocks_hangar.glb
  assets/models/bldg_helheim_bastion.glb
"""
import bpy, bmesh, math, os
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(HERE, '..', 'assets', 'models')
os.makedirs(OUT_DIR, exist_ok=True)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mats = {}
    def mk(name, col, metal, rough, emit=None, strength=1.0):
        m = bpy.data.materials.new('bldg_' + name)
        m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = (*col, 1)
        b.inputs['Metallic'].default_value = metal
        b.inputs['Roughness'].default_value = rough
        if emit:
            b.inputs['Emission'].default_value = (*emit, 1)
            b.inputs['Emission Strength'].default_value = strength
        mats[name] = m
    mk('marble', (0.78, 0.76, 0.72), 0.08, 0.42)
    mk('slate', (0.14, 0.16, 0.20), 0.58, 0.46)
    mk('obsidian', (0.06, 0.08, 0.10), 0.45, 0.34)
    mk('steel', (0.24, 0.27, 0.31), 0.82, 0.38)
    mk('gold', (0.80, 0.58, 0.22), 0.92, 0.26)
    mk('glow_gold', (1.0, 0.82, 0.35), 0.0, 0.3, emit=(1.0, 0.78, 0.28), strength=3.2)
    mk('glow_lava', (1.0, 0.42, 0.10), 0.0, 0.3, emit=(1.0, 0.38, 0.08), strength=3.6)
    mk('glow_cyan', (0.22, 0.75, 1.0), 0.0, 0.3, emit=(0.20, 0.72, 1.0), strength=3.4)
    mk('glow_hel', (0.08, 0.82, 0.65), 0.0, 0.3, emit=(0.08, 0.78, 0.62), strength=3.4)
    bms = {k: bmesh.new() for k in mats}
    return mats, bms


def add_box(bms, mat, center, size, rot=None, taper=1.0):
    bm = bms[mat]
    sx, sy, sz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
    R = rot if rot is not None else Matrix.Identity(3)
    c = Vector(center)
    vs = []
    for z in (-1, 1):
        t = taper if z > 0 else 1.0
        for (x, y) in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            vs.append(bm.verts.new(c + R @ Vector((x * sx * t, y * sy * t, z * sz))))
    for q in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
        try:
            bm.faces.new([vs[i] for i in q])
        except ValueError:
            pass


def add_cyl(bms, mat, p0, p1, r0, r1, seg=10):
    bm = bms[mat]
    a, b = Vector(p0), Vector(p1)
    ax = (b - a).normalized()
    up = Vector((0, 0, 1)) if abs(ax.z) < 0.9 else Vector((1, 0, 0))
    u = ax.cross(up).normalized()
    v = ax.cross(u).normalized()
    ra, rb = [], []
    for i in range(seg):
        t = i / seg * math.tau
        d = u * math.cos(t) + v * math.sin(t)
        ra.append(bm.verts.new(a + d * r0))
        rb.append(bm.verts.new(b + d * r1))
    for i in range(seg):
        j = (i + 1) % seg
        bm.faces.new((ra[i], ra[j], rb[j], rb[i]))
    bm.faces.new(list(reversed(ra)))
    bm.faces.new(rb)


def export_bms(filename, mats, bms):
    objs = []
    for k, bm in bms.items():
        if len(bm.faces) == 0:
            bm.free()
            continue
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new('m_' + k)
        bm.to_mesh(me)
        bm.free()
        me.materials.append(mats[k])
        for p in me.polygons:
            p.use_smooth = False
        o = bpy.data.objects.new('o_' + k, me)
        bpy.context.collection.objects.link(o)
        o.select_set(True)
        objs.append(o)
    bpy.context.view_layer.objects.active = objs[0]
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)
    out = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out, export_format='GLB', export_yup=True, export_apply=True,
        use_selection=True, export_normals=True, export_tangents=False,
        export_cameras=False, export_lights=False
    )
    print(f'[APEX-BLDG] {filename}: {len(objs)} meshes, {tris} tris')


# Note: Blender Z = glTF +Y (height 0..1), Blender X = width (-0.5..0.5), Blender Y = depth (-0.5..0.5)
# All decorative ribs sit cleanly OUTSIDE (-0.51..0.51) or ABOVE (z >= 1.0) so doors/windows stay 100% open!

def build_valhalla_pavilion():
    """Olympus / Valhalla Grand Pavilion: chamfered corner pilasters, gold cornice fins, cantilevered roof wing & skylight crest."""
    mats, bms = reset_scene()
    # 4 corner monumental pilasters + gold capitals
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_box(bms, 'marble', (sx * 0.515, sy * 0.515, 0.5), (0.055, 0.055, 1.02), taper=0.92)
            add_box(bms, 'gold', (sx * 0.52, sy * 0.52, 0.98), (0.072, 0.072, 0.06))
            add_box(bms, 'gold', (sx * 0.52, sy * 0.52, 0.06), (0.075, 0.075, 0.08))
            # Swept Olympian wing fin at roof corners
            R = Matrix.Rotation(math.radians(-18 * sx), 3, 'Y')
            add_box(bms, 'gold', (sx * 0.54, sy * 0.48, 1.13), (0.03, 0.14, 0.18), R, taper=0.45)
    # Mid-facade vertical ribs flanking center doorways (never blocking center door at x=0!)
    for sx in (-0.26, 0.26):
        for sy in (-1, 1):
            add_box(bms, 'marble', (sx, sy * 0.515, 0.5), (0.036, 0.04, 1.0))
            add_box(bms, 'glow_gold', (sx, sy * 0.535, 0.52), (0.012, 0.012, 0.72))
    # Sleek cantilevered overhanging roof fascia & horizontal glowing frieze
    for sy in (-1, 1):
        add_box(bms, 'marble', (0, sy * 0.54, 1.01), (1.12, 0.08, 0.055))
        add_box(bms, 'gold', (0, sy * 0.56, 1.03), (1.14, 0.03, 0.025))
        add_box(bms, 'glow_gold', (0, sy * 0.555, 0.985), (0.96, 0.015, 0.015))
    for sx in (-1, 1):
        add_box(bms, 'marble', (sx * 0.54, 0, 1.01), (0.08, 1.08, 0.055))
        add_box(bms, 'gold', (sx * 0.56, 0, 1.03), (0.03, 1.10, 0.025))
    # Rooftop Olympus-style arch canopy over center (open underneath, clear of west stair!)
    for sy in (-0.24, 0.24):
        add_box(bms, 'steel', (0.08, sy, 1.18), (0.52, 0.04, 0.035))
        for sx in (-0.16, 0.32):
            add_box(bms, 'gold', (sx, sy, 1.09), (0.032, 0.032, 0.18))
    add_box(bms, 'marble', (0.08, 0, 1.21), (0.56, 0.56, 0.035), taper=0.88)
    add_box(bms, 'glow_cyan', (0.08, 0, 1.19), (0.44, 0.44, 0.014))
    export_bms('bldg_valhalla_pavilion.glb', mats, bms)


def build_forge_foundry():
    """World's Edge / Mjolnir Industrial Foundry: angled steel exoskeleton ribs, lava conduits, sloped roof vents & twin exhaust stacks."""
    mats, bms = reset_scene()
    # Heavy slanted exoskeleton buttresses along N/S facades (clear of center doors)
    for sx in (-0.48, -0.25, 0.25, 0.48):
        for sy in (-1, 1):
            R = Matrix.Rotation(math.radians(10 * sy), 3, 'X')
            add_box(bms, 'steel', (sx, sy * 0.54, 0.48), (0.048, 0.075, 1.02), R, taper=0.72)
            add_box(bms, 'glow_lava', (sx, sy * 0.56, 0.55), (0.016, 0.016, 0.55), R)
    # Corner armored bumper columns
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_box(bms, 'slate', (sx * 0.52, sy * 0.52, 0.5), (0.08, 0.08, 1.04))
            add_box(bms, 'gold', (sx * 0.53, sy * 0.53, 0.5), (0.09, 0.09, 0.06))
    # Industrial roofline truss + molten amber warning strips
    for sy in (-1, 1):
        add_box(bms, 'slate', (0, sy * 0.53, 1.02), (1.08, 0.07, 0.07))
        add_box(bms, 'glow_lava', (0, sy * 0.568, 1.02), (0.88, 0.012, 0.02))
    for sx in (-1, 1):
        add_box(bms, 'slate', (sx * 0.53, 0, 1.02), (0.07, 1.08, 0.07))
    # Twin tall industrial smelter chimneys on East roof (clear of West stairwell!)
    for sy in (-0.28, 0.28):
        add_cyl(bms, 'slate', (0.34, sy, 1.0), (0.34, sy, 1.38), 0.065, 0.048, seg=8)
        add_cyl(bms, 'gold', (0.34, sy, 1.28), (0.34, sy, 1.32), 0.058, 0.058, seg=8)
        add_cyl(bms, 'glow_lava', (0.34, sy, 1.36), (0.34, sy, 1.39), 0.042, 0.042, seg=8)
    # Sloped industrial ventilator hood on roof
    R_hood = Matrix.Rotation(math.radians(16), 3, 'Y')
    add_box(bms, 'steel', (0.06, 0, 1.12), (0.36, 0.42, 0.14), R_hood, taper=0.82)
    export_bms('bldg_forge_foundry.glb', mats, bms)


def build_skydocks_hangar():
    """Apex Airbase / Valkyrie Sky Docks Hangar: curved aviation barrel-vault ribs, illuminated flight deck beacon, comms mast."""
    mats, bms = reset_scene()
    # 5 sweeping aviation hangar arch ribs spanning the roof (open below!)
    for sx in (-0.46, -0.23, 0.0, 0.23, 0.46):
        # Side vertical struts (skip x=0 on N/S so center doors stay wide open)
        if abs(sx) > 0.1:
            for sy in (-1, 1):
                add_box(bms, 'steel', (sx, sy * 0.525, 0.5), (0.04, 0.05, 1.02))
        # Segmented arched rib across roof
        segs = 7
        for i in range(segs):
            t0 = -0.52 + (i / segs) * 1.04
            t1 = -0.52 + ((i + 1) / segs) * 1.04
            tm = (t0 + t1) * 0.5
            h0 = 1.02 + math.cos(t0 * math.pi * 0.92) * 0.22
            h1 = 1.02 + math.cos(t1 * math.pi * 0.92) * 0.22
            hm = (h0 + h1) * 0.5
            ang = math.atan2(h1 - h0, t1 - t0)
            seg_len = math.hypot(t1 - t0, h1 - h0)
            R = Matrix.Rotation(ang, 3, 'X')
            add_box(bms, 'steel', (sx, tm, hm), (0.045, seg_len + 0.015, 0.042), R)
    # Longitudinal spine ridge + cyan/gold flight deck guide lights
    add_box(bms, 'gold', (0, 0, 1.25), (1.02, 0.06, 0.035))
    add_box(bms, 'glow_cyan', (0, 0, 1.27), (0.94, 0.025, 0.016))
    for sy in (-1, 1):
        add_box(bms, 'gold', (0, sy * 0.535, 1.02), (1.06, 0.04, 0.04))
        add_box(bms, 'glow_cyan', (0, sy * 0.558, 1.02), (0.92, 0.012, 0.018))
    # Comms / Radar mast at NE roof corner
    add_cyl(bms, 'steel', (0.38, -0.34, 1.0), (0.38, -0.34, 1.48), 0.024, 0.01, seg=8)
    add_box(bms, 'gold', (0.38, -0.34, 1.38), (0.18, 0.02, 0.04))
    add_box(bms, 'glow_gold', (0.38, -0.34, 1.49), (0.035, 0.035, 0.035))
    export_bms('bldg_skydocks_hangar.glb', mats, bms)


def build_helheim_bastion():
    """Helheim Obsidian Bastion: sharp angular gothic-sci-fi monolith ribs, cantilevered blade spires, emerald-teal energy conduits."""
    mats, bms = reset_scene()
    # 4 towering angular obsidian corner monolith spires
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_box(bms, 'obsidian', (sx * 0.52, sy * 0.52, 0.56), (0.075, 0.075, 1.14), taper=0.55)
            # Crown blade spire
            R = Matrix.Rotation(math.radians(-14 * sx), 3, 'Y')
            add_box(bms, 'obsidian', (sx * 0.53, sy * 0.52, 1.22), (0.05, 0.06, 0.26), R, taper=0.12)
            add_box(bms, 'glow_hel', (sx * 0.555, sy * 0.52, 0.65), (0.014, 0.018, 0.78))
    # Angular faceted cornice & runic energy belt
    for sy in (-1, 1):
        add_box(bms, 'obsidian', (0, sy * 0.535, 1.02), (1.08, 0.07, 0.08), taper=0.88)
        add_box(bms, 'glow_hel', (0, sy * 0.572, 1.02), (0.90, 0.014, 0.02))
    for sx in (-1, 1):
        add_box(bms, 'obsidian', (sx * 0.535, 0, 1.02), (0.07, 1.08, 0.08), taper=0.88)
        add_box(bms, 'glow_hel', (sx * 0.572, 0, 1.02), (0.014, 0.90, 0.02))
    # Rooftop dark obelisk crest (east side, clear of west stairwell)
    add_box(bms, 'obsidian', (0.28, 0, 1.18), (0.14, 0.14, 0.34), taper=0.22)
    add_box(bms, 'glow_hel', (0.28, 0, 1.18), (0.16, 0.03, 0.24), taper=0.4)
    export_bms('bldg_helheim_bastion.glb', mats, bms)


build_valhalla_pavilion()
build_forge_foundry()
build_skydocks_hangar()
build_helheim_bastion()
