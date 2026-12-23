"""
GOD WARS — stylised boulders (Blender 3.6, headless)
====================================================
Replaces the smooth noise-icosahedron boulders (read as black blobs) with chiselled rocks:
  * icosphere -> fBm displacement -> a few planar CUTS (big flat facets, the stylised-rock look)
    -> tilted STRATA terraces -> flat buried base, decimated to ~1.5k tris, 35 deg auto-smooth,
  * Cycles bake: warm grey stone with strata bands, pale chipped edges, dark cavities, MOSS on
    up-facing surfaces, dirt at the foot, AO -> col + ORM (512 px JPEG).
Shape matches the runtime fallback: radius ~1 in X/Z, top ~+0.85, base ~-0.45 (glTF Y-up),
so js/world.js keeps its colliders and placement.

  Blender -b --factory-startup -P tools/blender_generate_rocks.py -- [--out DIR] [--preview DIR] [--tex 512]
Outputs: assets/models/rock_boulder_0.glb .. rock_boulder_2.glb
"""
import bpy
import bmesh
import math
import os
import random
import sys
from mathutils import Vector, noise

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGV = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = ARGV[ARGV.index('--out') + 1] if '--out' in ARGV else os.path.join(ROOT, 'assets', 'models')
PREVIEW = ARGV[ARGV.index('--preview') + 1] if '--preview' in ARGV else None
TEX = int(ARGV[ARGV.index('--tex') + 1]) if '--tex' in ARGV else 512


def fbm(p, oct=4):
    s, a, f = 0.0, 0.5, 1.0
    for _ in range(oct):
        s += a * noise.noise(p * f)
        a *= 0.5
        f *= 2.03
    return s


def build_rock(k):
    rng = random.Random(100 + k * 17)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1.0)
    off = Vector((k * 7.3, k * 3.1, k * 5.7))
    for v in bm.verts:
        d = v.co.normalized()
        v.co = d * (0.82 + 0.42 * fbm(d * 1.25 + off, 4))
    # chisel cuts: everything beyond a plane is pushed back onto it -> big flat facets
    for _ in range(5 + k % 2):
        n = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.2, 1.0))).normalized()
        dist = rng.uniform(0.62, 0.8)
        for v in bm.verts:
            h = v.co.dot(n)
            if h > dist:
                v.co -= n * (h - dist) * 0.92
    # strata: tilted terraces
    ax = Vector((rng.uniform(-0.25, 0.25), rng.uniform(-0.25, 0.25), 1.0)).normalized()
    step = 0.22 + 0.04 * k
    for v in bm.verts:
        h = v.co.dot(ax)
        q = math.floor(h / step) * step
        t = (h - q) / step
        # sharp riser, flat tread
        v.co -= ax * (h - (q + step * (t ** 3))) * 0.45
        r = math.hypot(v.co.x, v.co.y)
        if r > 1e-4:
            dent = 1.0 - 0.06 * math.sin(t * math.pi)
            v.co.x *= dent; v.co.y *= dent
    # proportions: squat, flat buried base
    for v in bm.verts:
        v.co.z *= 0.78
        v.co.x *= 1.05
        if v.co.z < -0.38:
            v.co.z = -0.38 - (v.co.z + 0.38) * 0.15
    me = bpy.data.meshes.new(f'rock_{k}')
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(f'rock_boulder_{k}', me)
    bpy.context.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    dec = o.modifiers.new('dec', 'DECIMATE'); dec.ratio = 0.5
    bpy.ops.object.modifier_apply(modifier='dec')
    # normalise: radius ~1 in X/Y (Blender), top ~0.85
    xs = [v.co.x for v in me.vertices]; ys = [v.co.y for v in me.vertices]; zs = [v.co.z for v in me.vertices]
    sx = 2.0 / (max(xs) - min(xs)); sy = 2.0 / (max(ys) - min(ys)); sz = 1.3 / (max(zs) - min(zs))
    cx = (max(xs) + min(xs)) / 2; cy = (max(ys) + min(ys)) / 2; z0 = min(zs)
    for v in me.vertices:
        v.co.x = (v.co.x - cx) * sx
        v.co.y = (v.co.y - cy) * sy
        v.co.z = (v.co.z - z0) * sz - 0.45
    me.use_auto_smooth = True
    me.auto_smooth_angle = math.radians(35)
    for p in me.polygons:
        p.use_smooth = True
    return o


class NB:
    def __init__(self, nt):
        self.nt = nt

    def link(self, sock, v):
        if isinstance(v, bpy.types.NodeSocket):
            self.nt.links.new(v, sock)
        else:
            sock.default_value = v

    def node(self, kind, **props):
        n = self.nt.nodes.new(kind)
        for a, b in props.items():
            setattr(n, a, b)
        return n

    def math(self, op, a, b=0.0):
        m = self.node('ShaderNodeMath', operation=op)
        self.link(m.inputs[0], a); self.link(m.inputs[1], b)
        return m.outputs[0]

    def mr(self, v, a, b, c=0.0, d=1.0):
        m = self.node('ShaderNodeMapRange', clamp=True)
        self.link(m.inputs['Value'], v)
        m.inputs['From Min'].default_value = a; m.inputs['From Max'].default_value = b
        m.inputs['To Min'].default_value = c; m.inputs['To Max'].default_value = d
        return m.outputs['Result']

    def mix(self, fac, a, b, blend='MIX'):
        m = self.node('ShaderNodeMixRGB', blend_type=blend)
        self.link(m.inputs['Fac'], fac); self.link(m.inputs['Color1'], a); self.link(m.inputs['Color2'], b)
        return m.outputs['Color']

    def noise(self, vec, scale, detail=4.0, rough=0.55):
        t = self.node('ShaderNodeTexNoise')
        self.link(t.inputs['Vector'], vec)
        t.inputs['Scale'].default_value = scale; t.inputs['Detail'].default_value = detail; t.inputs['Roughness'].default_value = rough
        return t.outputs['Fac']

    def sep(self, vec, comp):
        s = self.node('ShaderNodeSeparateXYZ'); self.link(s.inputs['Vector'], vec)
        return s.outputs[comp]


def bake_graph(mat, img, mode, k):
    nt = mat.node_tree
    nt.nodes.clear()
    b = NB(nt)
    out = b.node('ShaderNodeOutputMaterial')
    obj = b.node('ShaderNodeTexCoord').outputs['Object']
    geo = b.node('ShaderNodeNewGeometry')
    ao = b.node('ShaderNodeAmbientOcclusion', samples=16); ao.inputs['Distance'].default_value = 0.35
    aof = b.math('POWER', ao.outputs['AO'], 1.4)
    bev = b.node('ShaderNodeBevel', samples=8); bev.inputs['Radius'].default_value = 0.03
    dot = b.node('ShaderNodeVectorMath', operation='DOT_PRODUCT')
    nt.links.new(bev.outputs['Normal'], dot.inputs[0]); nt.links.new(geo.outputs['Normal'], dot.inputs[1])
    edge = b.mr(dot.outputs['Value'], 0.99, 0.86)
    nz = b.sep(geo.outputs['Normal'], 'Z')
    z = b.sep(obj, 'Z')
    # stone: warm grey with strata bands and large tonal blotches
    wave = b.node('ShaderNodeTexWave', wave_type='BANDS', bands_direction='Z')
    b.link(wave.inputs['Vector'], obj); wave.inputs['Scale'].default_value = 3.2 + k * 0.4
    wave.inputs['Distortion'].default_value = 4.0; wave.inputs['Detail'].default_value = 3.0
    blot = b.noise(obj, 2.2, 3.0)
    fine = b.noise(obj, 22.0, 5.0, 0.65)
    # linear values (the bake target is sRGB-encoded): ~#3a3835 .. #7a756c
    c_dark = (0.075, 0.072, 0.066, 1); c_mid = (0.165, 0.158, 0.142, 1); c_light = (0.29, 0.28, 0.25, 1)
    col = b.mix(b.mr(blot, 0.3, 0.7), c_dark, c_mid)
    col = b.mix(b.math('MULTIPLY', wave.outputs['Fac'], 0.16), col, c_light)
    col = b.mix(b.math('MULTIPLY', b.mr(fine, 0.4, 0.7), 0.3), col, c_dark)
    col = b.mix(b.math('MULTIPLY', edge, 0.5), col, (0.38, 0.37, 0.34, 1))       # chipped pale edges
    # moss on up-facing surfaces (breakup noise), dirt creeping up from the base
    mossN = b.noise(obj, 5.0, 4.0, 0.6)
    moss = b.mr(b.math('ADD', b.math('MULTIPLY', b.mr(nz, 0.6, 0.95), 0.9), b.math('MULTIPLY', mossN, 0.7)), 0.85, 1.15)
    moss_c = b.mix(b.noise(obj, 14.0), (0.05, 0.085, 0.02, 1), (0.11, 0.15, 0.035, 1))
    col = b.mix(moss, col, moss_c)
    base = b.mr(z, -0.45, -0.1, 1.0, 0.0)
    col = b.mix(b.math('MULTIPLY', base, 0.6), col, (0.035, 0.028, 0.018, 1))
    cav = b.math('SUBTRACT', 1.0, aof)
    col = b.mix(b.math('MULTIPLY', cav, 0.35), col, (0.02, 0.019, 0.017, 1))
    col = b.mix(1.0, col, aof, 'MULTIPLY')
    if mode == 'col':
        res = col
    else:
        comb = b.node('ShaderNodeCombineRGB')
        b.link(comb.inputs['R'], aof)
        b.link(comb.inputs['G'], b.math('ADD', 0.78, b.math('MULTIPLY', moss, 0.15)))
        b.link(comb.inputs['B'], 0.0)
        res = comb.outputs['Image']
    em = b.node('ShaderNodeEmission'); b.link(em.inputs['Color'], res)
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    t = b.node('ShaderNodeTexImage'); t.image = img
    nt.nodes.active = t


def process(k):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    o = build_rock(k)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.003)
    bpy.ops.object.mode_set(mode='OBJECT')
    m = bpy.data.materials.new(f'rock_{k}_bake'); m.use_nodes = True
    o.data.materials.append(m)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 16
    sc.view_settings.view_transform = 'Standard'
    imgs = {}
    for mode, cs in (('col', 'sRGB'), ('orm', 'Non-Color')):
        r = TEX if mode == 'col' else TEX // 2
        img = bpy.data.images.new(f'rock_{k}_{mode}', r, r, alpha=False)
        img.colorspace_settings.name = cs
        bake_graph(m, img, mode, k)
        bpy.ops.object.bake(type='EMIT', margin=4, use_clear=True)
        img.pack()
        imgs[mode] = img
    fm = bpy.data.materials.new(f'rock_boulder_{k}'); fm.use_nodes = True
    nt = fm.node_tree; bsdf = nt.nodes['Principled BSDF']
    tc = nt.nodes.new('ShaderNodeTexImage'); tc.image = imgs['col']
    to = nt.nodes.new('ShaderNodeTexImage'); to.image = imgs['orm']
    sp = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(tc.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(to.outputs['Color'], sp.inputs['Color'])
    nt.links.new(sp.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(sp.outputs['Blue'], bsdf.inputs['Metallic'])
    o.data.materials.clear(); o.data.materials.append(fm)
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, f'rock_boulder_{k}.glb'), export_format='GLB', export_yup=True,
                              export_apply=True, export_image_format='JPEG', export_cameras=False, export_lights=False)
    print(f'[ROCKS] rock_boulder_{k}: {len(o.data.polygons)} faces')
    if PREVIEW:
        os.makedirs(PREVIEW, exist_ok=True)
        sc.render.engine = 'BLENDER_EEVEE'; sc.render.resolution_x = sc.render.resolution_y = 500
        sc.view_settings.view_transform = 'Filmic'
        w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
        w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.45, 0.55, 0.7, 1)
        sun = bpy.data.lights.new('s', 'SUN'); sun.energy = 3.5
        so = bpy.data.objects.new('s', sun); so.rotation_euler = (0.9, 0.2, 0.8); sc.collection.objects.link(so)
        cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); sc.collection.objects.link(cam); sc.camera = cam
        cam.location = (2.6, -3.4, 1.8)
        t = bpy.data.objects.new('t', None); t.location = (0, 0, 0.1); sc.collection.objects.link(t)
        tc2 = cam.constraints.new('TRACK_TO'); tc2.target = t; tc2.track_axis = 'TRACK_NEGATIVE_Z'; tc2.up_axis = 'UP_Y'
        sc.render.filepath = os.path.join(PREVIEW, f'rock_{k}.png')
        bpy.ops.render.render(write_still=True)


for k in range(3):
    process(k)
