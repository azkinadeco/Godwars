"""
GOD WARS — HERO TEXTURE BAKE (Blender 3.6, headless)
====================================================
Post-process for the rigged hero GLBs (assets/models/hero_*.glb). They ship with six flat colour
materials (fabric / leather / skin / armor / metal / glow) and no UVs, which reads as plastic toys
in-game. This script:
  1. imports the GLB (bone_heuristic=BLENDER round-trips the rig + Idle/Run/Slide exactly),
  2. smart-UV-unwraps the body in rest pose,
  3. bakes in Cycles, per material kind, a base-colour map (woven fabric / pebbled leather / skin
     mottling / armour edge wear + scratches / grime, AO multiplied in) and an ORM map
     (R AO, G roughness, B metalness) from the original material colours,
  4. collapses everything except the emissive glow into ONE textured material and re-exports the
     GLB with skin + animations (JPEG textures).

Usage:
  Blender -b --factory-startup -P tools/blender_bake_hero_textures.py -- [heroes...] [--tex 1024] [--out DIR] [--preview DIR]
"""

import bpy
import math
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGV = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ALL = ['thor', 'loki', 'hades', 'zeus', 'hela', 'valkyrie']
ONLY = [a for a in ARGV if a in ALL] or ALL
SRC_DIR = os.path.join(ROOT, 'assets', 'models')
OUT_DIR = ARGV[ARGV.index('--out') + 1] if '--out' in ARGV else SRC_DIR
PREVIEW = ARGV[ARGV.index('--preview') + 1] if '--preview' in ARGV else None
TEX = int(ARGV[ARGV.index('--tex') + 1]) if '--tex' in ARGV else 1024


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

    def wave(self, vec, scale, axis='X'):
        t = self.node('ShaderNodeTexWave', wave_type='BANDS', bands_direction=axis)
        self.link(t.inputs['Vector'], vec)
        t.inputs['Scale'].default_value = scale
        t.inputs['Distortion'].default_value = 0.0
        return t.outputs['Fac']


def kind_of(mat_name):
    n = mat_name.lower()
    for k in ('fabric', 'leather', 'skin', 'armor', 'metal', 'glow'):
        if n.endswith('_' + k) or k in n:
            return k
    return 'armor'


def orig_params(mat):
    b = mat.node_tree.nodes.get('Principled BSDF') if mat.use_nodes else None
    if b is None:
        return (0.5, 0.5, 0.5), 0.0, 0.6
    c = b.inputs['Base Color'].default_value
    return (c[0], c[1], c[2]), b.inputs['Metallic'].default_value, b.inputs['Roughness'].default_value


def bake_graph(mat, kind, base, metal0, rough0, img, mode, vcol=None):
    nt = mat.node_tree
    nt.nodes.clear()
    b = NB(nt)
    # hero colours live in the COLOR_0 vertex colours (materials are white); base becomes a socket
    if vcol:
        base_s = b.node('ShaderNodeVertexColor', layer_name=vcol).outputs['Color']
    else:
        base_s = (*base, 1.0)

    def mul(c, rgb):
        m = b.node('ShaderNodeMixRGB', blend_type='MULTIPLY')
        m.inputs['Fac'].default_value = 1.0
        b.link(m.inputs['Color1'], c)
        m.inputs['Color2'].default_value = (*rgb, 1.0)
        return m.outputs['Color']

    def lighten(c, k):
        m = b.node('ShaderNodeMixRGB', blend_type='SCREEN')
        m.inputs['Fac'].default_value = k
        b.link(m.inputs['Color1'], c)
        m.inputs['Color2'].default_value = (1, 1, 1, 1)
        return m.outputs['Color']
    out = b.node('ShaderNodeOutputMaterial')
    obj = b.node('ShaderNodeTexCoord').outputs['Object']
    geo = b.node('ShaderNodeNewGeometry')
    ao = b.node('ShaderNodeAmbientOcclusion', samples=16)
    ao.inputs['Distance'].default_value = 0.06
    aof = b.math('POWER', ao.outputs['AO'], 1.2)
    bev = b.node('ShaderNodeBevel', samples=8)
    bev.inputs['Radius'].default_value = 0.004
    dot = b.node('ShaderNodeVectorMath', operation='DOT_PRODUCT')
    nt.links.new(bev.outputs['Normal'], dot.inputs[0])
    nt.links.new(geo.outputs['Normal'], dot.inputs[1])
    edge = b.mr(dot.outputs['Value'], 0.985, 0.85)
    exposed = b.mr(ao.outputs['AO'], 0.6, 0.95)
    grime = b.mr(b.noise(obj, 9.0, 5.0, 0.6), 0.35, 0.72)
    col0 = base_s
    dark = mul(base_s, (0.72, 0.72, 0.72))
    light = lighten(base_s, 0.22)
    rough = rough0
    metal = metal0
    if kind == 'fabric':
        weave = b.math('MULTIPLY', b.wave(obj, 180.0, 'X'), b.wave(obj, 180.0, 'Z'))
        fib = b.noise(b.mapping(obj, (1.0, 1.0, 14.0)), 60.0, 2.0)
        colr = b.mix(b.math('ADD', b.math('MULTIPLY', weave, 0.35), b.math('MULTIPLY', fib, 0.25)), dark, col0)
        colr = b.mix(b.math('MULTIPLY', grime, 0.5), colr, dark)
        colr = b.mix(b.math('MULTIPLY', b.math('MULTIPLY', edge, exposed), 0.35), colr, light)   # worn seams
        rough = b.math('ADD', 0.8, b.math('MULTIPLY', weave, 0.12))
        metal = 0.0
    elif kind == 'leather':
        peb = b.mr(b.voronoi(obj, 140.0), 0.0, 0.5)
        colr = b.mix(b.math('MULTIPLY', peb, 0.35), dark, col0)
        colr = b.mix(b.math('MULTIPLY', grime, 0.45), colr, dark)
        wear = b.mr(b.math('MULTIPLY', b.math('MULTIPLY', edge, exposed), b.math('ADD', 0.3, b.noise(obj, 40.0))), 0.2, 0.6)
        colr = b.mix(b.math('MULTIPLY', wear, 0.6), colr, light)
        rough = b.math('SUBTRACT', b.math('ADD', 0.55, b.math('MULTIPLY', peb, 0.2)), b.math('MULTIPLY', wear, 0.15))
        metal = 0.0
    elif kind == 'skin':
        mott = b.noise(obj, 26.0, 3.0, 0.5)
        pores = b.mr(b.voronoi(obj, 420.0), 0.0, 0.4)
        colr = b.mix(b.math('ADD', b.math('MULTIPLY', mott, 0.25), b.math('MULTIPLY', pores, 0.08)), mul(base_s, (0.9, 0.84, 0.82)), col0)
        # warm (subsurface-ish) occlusion: crevices go red-brown, not grey
        cav = b.math('SUBTRACT', 1.0, aof)
        colr = b.mix(b.math('MULTIPLY', cav, 0.7), colr, mul(base_s, (0.55, 0.3, 0.25)))
        rough = b.math('ADD', 0.5, b.math('MULTIPLY', mott, 0.15))
        metal = 0.0
    else:  # armor / metal plates
        chip = b.mr(b.noise(obj, 45.0, 3.0, 0.65), 0.48, 0.62)
        wear = b.mr(b.math('MULTIPLY', b.math('MULTIPLY', edge, exposed), b.math('ADD', 0.3, chip)), 0.38, 0.72)
        scr = b.mr(b.noise(b.mapping(obj, (1.0, 0.08, 1.0)), 70.0, 2.0), 0.66, 0.7)
        # worn edges: lighter version of the plate colour (flat grey-white chips on black armour read as a starfield)
        bare = b.mix(0.38, col0, (0.62, 0.6, 0.56, 1.0)) if metal0 > 0.5 else light
        colr = b.mix(grime, col0, dark)
        colr = b.mix(b.math('MAXIMUM', wear, b.math('MULTIPLY', scr, 0.22)), colr, bare)
        rough = b.math('SUBTRACT', b.math('ADD', max(0.2, rough0 - 0.05), b.math('MULTIPLY', grime, 0.18)), b.math('MULTIPLY', wear, 0.15))
        metal = b.math('ADD', metal0, b.math('MULTIPLY', wear, 1.0 - metal0), clamp=True) if metal0 > 0.3 else metal0
    cav = b.math('SUBTRACT', 1.0, aof)
    if kind != 'skin':
        colr = b.mix(b.math('MULTIPLY', cav, 0.4), colr, (0.01, 0.009, 0.008, 1.0))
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


def setup_cycles():
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 24
    sc.view_settings.view_transform = 'Standard'
    sc.render.bake.margin = 6


def process(hero):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    src = os.path.join(SRC_DIR, f'hero_{hero}.glb')
    bpy.ops.import_scene.gltf(filepath=src, bone_heuristic='BLENDER')
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    arms = [o for o in bpy.context.scene.objects if o.type == 'ARMATURE']
    for a in arms:
        a.data.pose_position = 'REST'
    body = meshes[0]
    vcol = body.data.color_attributes[0].name if len(body.data.color_attributes) else None
    print('[HERO-BAKE] vertex colours:', vcol)
    if not vcol or any(m.name.endswith('_body') for m in body.data.materials):
        print(f'[HERO-BAKE] {hero}: source is already baked (no vertex colours) - restore the original GLB first; skipped')
        return
    mats = list(body.data.materials)
    params = {m.name: orig_params(m) for m in mats}
    kinds = {m.name: kind_of(m.name) for m in mats}
    # UVs
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    bpy.context.view_layer.objects.active = body
    body.select_set(True)
    while body.data.uv_layers:
        body.data.uv_layers.remove(body.data.uv_layers[0])
    body.data.uv_layers.new(name='UVMap')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.002, area_weight=0.0, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(rotate=True, margin=0.002)
    bpy.ops.object.mode_set(mode='OBJECT')
    setup_cycles()
    imgs = {}
    glow_mat = next((m for m in mats if kinds[m.name] == 'glow'), None)
    glow_copy = glow_mat.copy() if glow_mat else None   # keep the original emissive material for export
    for mode, cs in (('col', 'sRGB'), ('orm', 'Non-Color')):
        res = TEX if mode == 'col' else TEX // 2
        img = bpy.data.images.new(f'{hero}_{mode}', res, res, alpha=False)
        img.colorspace_settings.name = cs
        for m in mats:
            base, met, rou = params[m.name]
            bake_graph(m, kinds[m.name] if kinds[m.name] != 'glow' else 'armor', base, met, rou, img, mode, vcol)
        bpy.ops.object.bake(type='EMIT', margin=6, use_clear=True)
        img.pack()
        imgs[mode] = img
    fm = bpy.data.materials.new(f'{hero}_body')
    fm.use_nodes = True
    nt = fm.node_tree
    bsdf = nt.nodes['Principled BSDF']
    tc = nt.nodes.new('ShaderNodeTexImage'); tc.image = imgs['col']
    to = nt.nodes.new('ShaderNodeTexImage'); to.image = imgs['orm']
    sep = nt.nodes.new('ShaderNodeSeparateColor')   # (legacy Separate RGB is mis-packed by the exporter)
    nt.links.new(tc.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(to.outputs['Color'], sep.inputs['Color'])
    nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
    glow_idx = mats.index(glow_mat) if glow_mat else -1
    glow_faces = [p.index for p in body.data.polygons if glow_idx >= 0 and p.material_index == glow_idx]
    body.data.materials.clear()          # (clear() resets the per-face indices: re-assign afterwards)
    body.data.materials.append(fm)
    if glow_copy:
        glow_copy.name = f'{hero}_glow'
        body.data.materials.append(glow_copy)
    polys = body.data.polygons
    for p in polys:
        p.material_index = 0
    for i in glow_faces:
        polys[i].material_index = 1
    print(f'[HERO-BAKE] {hero}: {len(glow_faces)} glow faces')
    # colours are baked into the texture now; drop COLOR_0 or three.js multiplies them in twice
    while len(body.data.color_attributes):
        body.data.color_attributes.remove(body.data.color_attributes[0])
    for a in arms:
        a.data.pose_position = 'POSE'
    os.makedirs(OUT_DIR, exist_ok=True)
    dst = os.path.join(OUT_DIR, f'hero_{hero}.glb')
    bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_yup=True, export_skins=True,
                              export_animations=True, export_apply=False, export_image_format='JPEG',
                              export_cameras=False, export_lights=False)
    print(f'[HERO-BAKE] {hero} -> {dst}')
    if PREVIEW:
        render_preview(hero, body, arms)


def render_preview(hero, body, arms):
    os.makedirs(PREVIEW, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x, sc.render.resolution_y = 700, 900
    sc.eevee.use_gtao = True
    sc.view_settings.view_transform = 'Filmic'
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.08, 0.09, 0.11, 1)
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.0
    for name, loc, e in (('key', (2.0, -2.5, 3.0), 500), ('fill', (-2.5, -1.5, 2.0), 180), ('rim', (0.0, 3.0, 2.5), 350)):
        ld = bpy.data.lights.new(name, 'AREA'); ld.energy = e; ld.size = 2.0
        ob = bpy.data.objects.new(name, ld); ob.location = loc; sc.collection.objects.link(ob)
        tr = ob.constraints.new('TRACK_TO'); tr.target = body; tr.track_axis = 'TRACK_NEGATIVE_Z'; tr.up_axis = 'UP_Y'
    cd = bpy.data.cameras.new('cam'); cd.lens = 60
    cam = bpy.data.objects.new('cam', cd); sc.collection.objects.link(cam); sc.camera = cam
    tgt = bpy.data.objects.new('t', None); tgt.location = (0, 0, 1.0); sc.collection.objects.link(tgt)
    tr = cam.constraints.new('TRACK_TO'); tr.target = tgt; tr.track_axis = 'TRACK_NEGATIVE_Z'; tr.up_axis = 'UP_Y'
    for suf, loc in (('front', (0.9, -3.6, 1.35)), ('back', (-0.9, 3.6, 1.35))):
        cam.location = loc
        sc.render.filepath = os.path.join(PREVIEW, f'{hero}_{suf}.png')
        bpy.ops.render.render(write_still=True)


for h in ONLY:
    process(h)
