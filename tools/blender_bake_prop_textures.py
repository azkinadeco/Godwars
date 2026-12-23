"""
GOD WARS — PROP TEXTURE BAKE (Blender 3.6, headless)
====================================================
Post-process for the flat-colour prop GLBs (kit_*.glb street/compound dressing, int_*.glb interior
furniture). They ship one PBR-factor material per role (kit_<prop>_<role>, role containing
metal / paint / concrete / wood / cloth / card / glow) and no UVs, so in-game they read as
plastic. For each GLB this script:
  1. imports it and joins every non-glow mesh (bmesh join: keeps the weighted custom normals),
  2. smart-UV-unwraps the joined mesh,
  3. bakes in Cycles a base-colour map and an ORM map (R AO, G roughness, B metalness) with a
     procedural surface per role: chipped paint over steel + rust/grime streaks, brushed/scratched
     metal, pitted stained concrete, wood grain, woven cloth, cardboard fibre; AO + cavity in,
  4. exports one textured material + the untouched emissive glow meshes (JPEG textures).
A GLB that already carries textures is skipped (re-generate it with blender_generate_props.py /
blender_generate_interiors.py first).

Usage:
  Blender -b --factory-startup -P tools/blender_bake_prop_textures.py -- [names...] [--tex 512] [--out DIR] [--preview DIR]
  (no names = every kit_* and int_* GLB)
"""

import bpy
import bmesh
import glob
import json
import math
import os
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGV = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
SRC_DIR = os.path.join(ROOT, 'assets', 'models')
OUT_DIR = ARGV[ARGV.index('--out') + 1] if '--out' in ARGV else SRC_DIR
PREVIEW = ARGV[ARGV.index('--preview') + 1] if '--preview' in ARGV else None
TEX = int(ARGV[ARGV.index('--tex') + 1]) if '--tex' in ARGV else 512
FLAG_VALUES = {ARGV[i + 1] for i, a in enumerate(ARGV[:-1]) if a in ('--out', '--preview', '--tex')}
NAMES = [a for a in ARGV if not a.startswith('--') and a not in FLAG_VALUES]
if not NAMES:
    NAMES = sorted(os.path.basename(f)[:-4] for f in glob.glob(os.path.join(SRC_DIR, 'kit_*.glb')) + glob.glob(os.path.join(SRC_DIR, 'int_*.glb')))
BIG = {'kit_market_stall'}   # 1024 col; everything else 512 (VRAM budget on phones)


class NB:
    def __init__(self, nt):
        self.nt = nt

    def link(self, sock, v):
        if isinstance(v, bpy.types.NodeSocket):
            self.nt.links.new(v, sock)
        elif isinstance(v, (tuple, list)) and len(v) == 3:
            sock.default_value = (*v, 1.0)
        else:
            sock.default_value = v

    def node(self, kind, **props):
        n = self.nt.nodes.new(kind)
        for k, v in props.items():
            setattr(n, k, v)
        return n

    def math(self, op, a, b=0.0, clamp=False):
        m = self.node('ShaderNodeMath', operation=op, use_clamp=clamp)
        self.link(m.inputs[0], a)
        self.link(m.inputs[1], b)
        return m.outputs[0]

    def mr(self, v, a, b, c=0.0, d=1.0):
        m = self.node('ShaderNodeMapRange', clamp=True)
        self.link(m.inputs['Value'], v)
        m.inputs['From Min'].default_value = a
        m.inputs['From Max'].default_value = b
        m.inputs['To Min'].default_value = c
        m.inputs['To Max'].default_value = d
        return m.outputs['Result']

    def mix(self, fac, a, b, blend='MIX'):
        m = self.node('ShaderNodeMixRGB', blend_type=blend)
        self.link(m.inputs['Fac'], fac)
        self.link(m.inputs['Color1'], a)
        self.link(m.inputs['Color2'], b)
        return m.outputs['Color']

    def mapping(self, vec, scale):
        mp = self.node('ShaderNodeMapping')
        self.link(mp.inputs['Vector'], vec)
        mp.inputs['Scale'].default_value = scale
        return mp.outputs['Vector']

    def noise(self, vec, scale, detail=4.0, rough=0.55):
        t = self.node('ShaderNodeTexNoise')
        self.link(t.inputs['Vector'], vec)
        t.inputs['Scale'].default_value = scale
        t.inputs['Detail'].default_value = detail
        t.inputs['Roughness'].default_value = rough
        return t.outputs['Fac']

    def voronoi(self, vec, scale):
        t = self.node('ShaderNodeTexVoronoi', feature='F1')
        self.link(t.inputs['Vector'], vec)
        t.inputs['Scale'].default_value = scale
        return t.outputs['Distance']

    def wave(self, vec, scale, axis='X', distortion=0.0, kind='BANDS'):
        t = self.node('ShaderNodeTexWave', wave_type=kind)
        if kind == 'BANDS':
            t.bands_direction = axis
        else:
            t.rings_direction = axis
        self.link(t.inputs['Vector'], vec)
        t.inputs['Scale'].default_value = scale
        t.inputs['Distortion'].default_value = distortion
        t.inputs['Detail'].default_value = 3.0
        return t.outputs['Fac']

    def sep_z(self, vec):
        s = self.node('ShaderNodeSeparateXYZ')
        self.link(s.inputs['Vector'], vec)
        return s.outputs['Z']


def role_of(name):
    n = name.lower()
    for k in ('glow', 'concrete', 'wood', 'cloth', 'card', 'paint', 'metal'):
        if k in n:
            return k
    return 'paint'


def params(mat):
    b = mat.node_tree.nodes.get('Principled BSDF') if mat and mat.use_nodes else None
    if b is None:
        return (0.5, 0.5, 0.5), 0.0, 0.6
    c = b.inputs['Base Color'].default_value
    return (c[0], c[1], c[2]), b.inputs['Metallic'].default_value, b.inputs['Roughness'].default_value


def bake_graph(mat, role, base, metal0, rough0, img, mode, zmin, zmax):
    nt = mat.node_tree
    nt.nodes.clear()
    b = NB(nt)
    out = b.node('ShaderNodeOutputMaterial')
    obj = b.node('ShaderNodeTexCoord').outputs['Object']
    geo = b.node('ShaderNodeNewGeometry')
    ao = b.node('ShaderNodeAmbientOcclusion', samples=16)
    ao.inputs['Distance'].default_value = 0.12
    aof = b.math('POWER', ao.outputs['AO'], 1.3)
    bev = b.node('ShaderNodeBevel', samples=8)
    bev.inputs['Radius'].default_value = 0.008
    dot = b.node('ShaderNodeVectorMath', operation='DOT_PRODUCT')
    nt.links.new(bev.outputs['Normal'], dot.inputs[0])
    nt.links.new(geo.outputs['Normal'], dot.inputs[1])
    edge = b.mr(dot.outputs['Value'], 0.985, 0.8)
    exposed = b.mr(ao.outputs['AO'], 0.55, 0.95)
    # 0 at the bottom of the prop, 1 at the top (dirt collects low, streaks run down)
    hz = b.mr(b.sep_z(obj), zmin, zmax)
    low = b.math('SUBTRACT', 1.0, hz)
    grime = b.mr(b.noise(obj, 6.0, 5.0, 0.6), 0.38, 0.75)
    streak = b.mr(b.noise(b.mapping(obj, (6.0, 6.0, 0.35)), 4.0, 3.0, 0.5), 0.5, 0.72)
    col0 = (*base, 1.0)
    dark = (base[0] * 0.62, base[1] * 0.62, base[2] * 0.6, 1.0)
    light = tuple(min(1.0, c * 1.35 + 0.02) for c in base) + (1.0,)
    dirt = (0.075, 0.062, 0.045, 1.0)
    rough, metal = rough0, metal0
    if role == 'paint':
        chipn = b.mr(b.noise(obj, 22.0, 4.0, 0.7), 0.42, 0.62)
        chip = b.mr(b.math('ADD', b.math('MULTIPLY', b.math('MULTIPLY', edge, exposed), 0.9), b.math('MULTIPLY', chipn, 0.35)), 0.55, 0.75)
        tone = b.noise(obj, 3.0, 2.0)
        colr = b.mix(b.math('MULTIPLY', tone, 0.25), dark, col0)
        colr = b.mix(b.math('MULTIPLY', streak, b.math('MULTIPLY', hz, 0.45)), colr, dark)   # rain streaks from the top
        rust = (0.2, 0.075, 0.03, 1.0)
        steel = b.mix(b.noise(obj, 40.0), (0.34, 0.33, 0.32, 1.0), rust)
        colr = b.mix(chip, colr, steel)
        rough = b.math('ADD', rough0, b.math('MULTIPLY', chip, 0.1))
        metal = b.math('ADD', b.math('MULTIPLY', b.math('SUBTRACT', 1.0, chip), metal0), b.math('MULTIPLY', chip, 0.75))
    elif role == 'metal':
        brush = b.noise(b.mapping(obj, (1.0, 1.0, 40.0)), 30.0, 2.0)
        scr = b.mr(b.noise(b.mapping(obj, (1.0, 0.06, 1.0)), 55.0, 2.0), 0.66, 0.7)
        colr = b.mix(b.math('MULTIPLY', brush, 0.3), dark, col0)
        colr = b.mix(b.math('MULTIPLY', b.math('MULTIPLY', edge, exposed), 0.5), colr, light)
        colr = b.mix(b.math('MULTIPLY', scr, 0.4), colr, light)
        rough = b.math('ADD', b.math('SUBTRACT', rough0, b.math('MULTIPLY', edge, 0.12)), b.math('MULTIPLY', grime, 0.2))
        metal = metal0
    elif role == 'concrete':
        n1 = b.noise(obj, 4.0, 5.0, 0.6)
        pits = b.mr(b.voronoi(obj, 55.0), 0.0, 0.12, 1.0, 0.0)
        colr = b.mix(b.math('MULTIPLY', n1, 0.5), dark, light)
        colr = b.mix(b.math('MULTIPLY', pits, 0.5), colr, dark)
        colr = b.mix(b.math('MULTIPLY', b.math('MULTIPLY', edge, exposed), 0.45), colr, light)   # chipped arrises
        colr = b.mix(b.math('MULTIPLY', streak, 0.35), colr, dark)
        rough = b.math('ADD', 0.85, b.math('MULTIPLY', n1, 0.1))
        metal = 0.0
    elif role == 'wood':
        grain = b.wave(b.mapping(obj, (1.0, 1.0, 0.25)), 9.0, 'X', 6.0, 'RINGS')
        fib = b.noise(b.mapping(obj, (1.0, 1.0, 12.0)), 40.0, 3.0)
        colr = b.mix(b.math('ADD', b.math('MULTIPLY', grain, 0.6), b.math('MULTIPLY', fib, 0.25)), dark, light)
        colr = b.mix(b.math('MULTIPLY', b.math('MULTIPLY', edge, exposed), 0.35), colr, light)
        rough = b.math('ADD', rough0, b.math('MULTIPLY', fib, 0.1))
        metal = 0.0
    elif role == 'card':
        fib = b.noise(obj, 60.0, 4.0)
        colr = b.mix(b.math('MULTIPLY', fib, 0.4), dark, col0)
        rough = 0.9
        metal = 0.0
    else:  # cloth
        weave = b.math('MULTIPLY', b.wave(obj, 120.0, 'X'), b.wave(obj, 120.0, 'Z'))
        fold = b.noise(obj, 5.0, 3.0)
        colr = b.mix(b.math('ADD', b.math('MULTIPLY', weave, 0.3), b.math('MULTIPLY', fold, 0.35)), dark, col0)
        colr = b.mix(b.math('MULTIPLY', b.math('MULTIPLY', edge, exposed), 0.3), colr, light)
        rough = b.math('ADD', 0.85, b.math('MULTIPLY', weave, 0.1))
        metal = 0.0
    # shared weathering: dirt rising from the ground + cavity grime, then AO
    colr = b.mix(b.math('MULTIPLY', b.math('MULTIPLY', grime, b.math('POWER', low, 2.5)), 0.6), colr, dirt)
    cav = b.math('SUBTRACT', 1.0, aof)
    colr = b.mix(b.math('MULTIPLY', cav, 0.45), colr, dirt)
    colr = b.mix(1.0, colr, aof, 'MULTIPLY')
    if mode == 'col':
        res = colr
    else:
        comb = b.node('ShaderNodeCombineRGB')
        b.link(comb.inputs['R'], aof)
        b.link(comb.inputs['G'], rough)
        b.link(comb.inputs['B'], metal)
        res = comb.outputs['Image']
    em = b.node('ShaderNodeEmission')
    b.link(em.inputs['Color'], res)
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    tex = b.node('ShaderNodeTexImage')
    tex.image = img
    nt.nodes.active = tex


def join_objects(objs):
    """bmesh join (bpy.ops.object.join segfaults intermittently in 3.6 on custom-normal meshes)."""
    tgt = objs[0]
    mats, normals = [], []
    bm = bmesh.new()
    inv = tgt.matrix_world.inverted()
    for o in objs:
        me = o.data
        me.calc_normals_split()
        rot = (inv @ o.matrix_world).to_3x3()
        for poly in me.polygons:
            for li in poly.loop_indices:
                normals.append((rot @ me.loops[li].normal).normalized())
        remap = []
        for m in me.materials:
            if m not in mats:
                mats.append(m)
            remap.append(mats.index(m))
        tmp = me.copy()
        tmp.transform(inv @ o.matrix_world)
        for poly in tmp.polygons:
            poly.material_index = remap[min(poly.material_index, len(remap) - 1)] if remap else 0
        bm.from_mesh(tmp)
        bpy.data.meshes.remove(tmp)
    new = bpy.data.meshes.new(tgt.name + '_j')
    bm.to_mesh(new)
    bm.free()
    for m in mats:
        new.materials.append(m)
    new.use_auto_smooth = True
    if len(normals) == len(new.loops):
        new.normals_split_custom_set(normals)
    tgt.data = new
    for o in objs[1:]:
        bpy.data.objects.remove(o, do_unlink=True)
    return tgt


def has_textures(path):
    d = open(path, 'rb').read()
    n = struct.unpack('<I', d[12:16])[0]
    return bool(json.loads(d[20:20 + n]).get('images'))


def process(name):
    src = os.path.join(SRC_DIR, name + '.glb')
    if not os.path.exists(src):
        print(f'[PROP-BAKE] {name}: missing'); return
    if has_textures(src):
        print(f'[PROP-BAKE] {name}: already textured - skipped'); return
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    glow = [o for o in meshes if o.data.materials and role_of(o.data.materials[0].name) == 'glow']
    body = [o for o in meshes if o not in glow]
    if not body:
        print(f'[PROP-BAKE] {name}: nothing to bake'); return
    tgt = join_objects(body) if len(body) > 1 else body[0]
    mats = list(tgt.data.materials)
    info = {m.name: (role_of(m.name), *params(m)) for m in mats}
    zs = [(tgt.matrix_world @ v.co).z for v in tgt.data.vertices]
    lz = [v.co.z for v in tgt.data.vertices]
    zmin, zmax = min(lz), max(lz) + 1e-3
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    bpy.context.view_layer.objects.active = tgt
    tgt.select_set(True)
    while tgt.data.uv_layers:
        tgt.data.uv_layers.remove(tgt.data.uv_layers[0])
    tgt.data.uv_layers.new(name='UVMap')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.004, area_weight=0.0, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(rotate=True, margin=0.004)
    bpy.ops.object.mode_set(mode='OBJECT')
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 16
    sc.view_settings.view_transform = 'Standard'
    res = TEX * 2 if name in BIG else TEX
    imgs = {}
    for mode, cs in (('col', 'sRGB'), ('orm', 'Non-Color')):
        r = res if mode == 'col' else res // 2
        img = bpy.data.images.new(f'{name}_{mode}', r, r, alpha=False)
        img.colorspace_settings.name = cs
        for m in mats:
            role, base, met, rou = info[m.name]
            bake_graph(m, role, base, met, rou, img, mode, zmin, zmax)
        bpy.ops.object.bake(type='EMIT', margin=4, use_clear=True)
        img.pack()
        imgs[mode] = img
    fm = bpy.data.materials.new(f'{name}_baked')
    fm.use_nodes = True
    nt = fm.node_tree
    bsdf = nt.nodes['Principled BSDF']
    tc = nt.nodes.new('ShaderNodeTexImage'); tc.image = imgs['col']
    to = nt.nodes.new('ShaderNodeTexImage'); to.image = imgs['orm']
    sep = nt.nodes.new('ShaderNodeSeparateColor')   # legacy Separate RGB gets mis-packed by the exporter
    nt.links.new(tc.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(to.outputs['Color'], sep.inputs['Color'])
    nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
    tgt.data.materials.clear()
    tgt.data.materials.append(fm)
    for p in tgt.data.polygons:
        p.material_index = 0
    tgt.name = name
    os.makedirs(OUT_DIR, exist_ok=True)
    dst = os.path.join(OUT_DIR, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_yup=True, export_apply=False,
                              export_image_format='JPEG', export_cameras=False, export_lights=False)
    print(f'[PROP-BAKE] {name} -> {dst} ({len(mats)} roles, {len(glow)} glow meshes, {res}px)')
    if PREVIEW:
        render_preview(name, tgt)


def render_preview(name, tgt):
    os.makedirs(PREVIEW, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x, sc.render.resolution_y = 480, 480
    sc.eevee.use_gtao = True
    sc.view_settings.view_transform = 'Filmic'
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.25, 0.28, 0.32, 1)
    from mathutils import Vector
    pts = [o.matrix_world @ Vector(c) for o in sc.objects if o.type == 'MESH' for c in o.bound_box]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    ctr = (mn + mx) / 2
    size = max((mx - mn).length, 0.5)
    tgt_e = bpy.data.objects.new('t', None); tgt_e.location = ctr; sc.collection.objects.link(tgt_e)
    for nm, off, e in (('key', (1.2, -1.6, 1.8), 300), ('fill', (-1.6, -0.8, 0.8), 90), ('rim', (0.0, 1.8, 1.4), 200)):
        ld = bpy.data.lights.new(nm, 'AREA'); ld.energy = e * size * size / 4; ld.size = size
        ob = bpy.data.objects.new(nm, ld); ob.location = ctr + Vector(off) * size; sc.collection.objects.link(ob)
        tr = ob.constraints.new('TRACK_TO'); tr.target = tgt_e; tr.track_axis = 'TRACK_NEGATIVE_Z'; tr.up_axis = 'UP_Y'
    cd = bpy.data.cameras.new('cam'); cd.lens = 50
    cam = bpy.data.objects.new('cam', cd); sc.collection.objects.link(cam); sc.camera = cam
    cam.location = ctr + Vector((0.9, -1.5, 0.75)) * size * 1.15
    tr = cam.constraints.new('TRACK_TO'); tr.target = tgt_e; tr.track_axis = 'TRACK_NEGATIVE_Z'; tr.up_axis = 'UP_Y'
    sc.render.filepath = os.path.join(PREVIEW, name + '.png')
    bpy.ops.render.render(write_still=True)


for n in NAMES:
    try:
        process(n)
    except Exception as e:  # keep going: one bad prop must not stop the batch
        import traceback
        traceback.print_exc()
        print(f'[PROP-BAKE] {n}: FAILED {e}')
