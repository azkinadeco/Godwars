"""
GOD WARS — foliage trees v2 (Blender 3.6, headless)
===================================================
Replaces the faceted icosphere canopies (read as Minecraft blobs) with the stylised-foliage technique
modern games use:
  * canopy = many alpha-cut LEAF CARDS (painted leaf-clump texture, generated here with numpy)
    wrapped around branch-tip clusters, over a small opaque core so the crown never looks see-through,
  * every card vertex gets a custom normal pointing OUT of the crown (blend of crown centre and
    cluster centre), so the whole canopy shades like a soft volume instead of flickering flat quads,
  * pines: drooping needle-sprig cards in tiers (X-crossed for volume) around an inner dark cone.
The runtime (ModelFactory.foliagePass) keeps the outward normal on back faces, adds wind sway and
alpha-cut shadows.

Outputs (assets/models): prop_tree_lite.glb (instanced meadow tree), prop_pine_tree.glb (instanced
pine), prop_asgard_tree.glb (hero meadow tree). Materials: <id>_bark, <id>_foliage, <id>_core.

  Blender -b --factory-startup -P tools/blender_generate_trees_v2.py -- [lite pine asgard] [--out DIR] [--preview DIR]
"""
import bpy
import bmesh
import math
import os
import random
import sys

import numpy as np
from mathutils import Vector, Matrix, noise

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGV = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = ARGV[ARGV.index('--out') + 1] if '--out' in ARGV else os.path.join(ROOT, 'assets', 'models')
PREVIEW = ARGV[ARGV.index('--preview') + 1] if '--preview' in ARGV else None
ONLY = [a for a in ARGV if a in ('lite', 'pine', 'asgard', 'ygg')] or ['lite', 'pine', 'asgard', 'ygg']


def srgb(c):
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)


# ----------------------------------------------------------------------------- textures (numpy)
def _finish(arr, size, name):
    """Bleed leaf colour into the transparent pixels (no dark fringes once mip-mapped) and pack."""
    a = arr[..., 3] > 0.5
    if a.any():
        mean = arr[a][:, :3].mean(axis=0)
        arr[~a, :3] = mean * 0.8
    img = bpy.data.images.new(name, size, size, alpha=True)
    img.pixels.foreach_set(np.flipud(arr).astype(np.float32).ravel())
    img.pack()
    return img


def leaf_texture(name, size, palette, seed, n_leaves=95):
    rng = np.random.default_rng(seed)
    arr = np.zeros((size, size, 4), np.float32)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    for i in range(n_leaves):
        depth = i / n_leaves                     # back -> front: front leaves lighter
        r = math.sqrt(rng.random()) * 0.36
        a = rng.random() * math.tau
        cx, cy = 0.5 + math.cos(a) * r, 0.5 + math.sin(a) * r * 0.92
        ang = a + rng.uniform(-0.9, 0.9)         # leaves point roughly away from the clump centre
        L = rng.uniform(0.1, 0.15)
        W = L * rng.uniform(0.36, 0.48)
        x0, x1 = int(max(0, (cx - L) * size)), int(min(size, (cx + L) * size))
        y0, y1 = int(max(0, (cy - L) * size)), int(min(size, (cy + L) * size))
        if x1 <= x0 or y1 <= y0:
            continue
        px, py = xx[y0:y1, x0:x1] - cx, yy[y0:y1, x0:x1] - cy
        u = px * math.cos(ang) + py * math.sin(ang)          # along the leaf (stem at u = -L/2)
        v = -px * math.sin(ang) + py * math.cos(ang)
        t = np.clip(u / L + 0.5, 0, 1)
        half = W * 0.5 * np.sin(np.pi * t) ** 0.75 * (1 - 0.35 * t)
        mask = (np.abs(v) < half) & (u > -L / 2) & (u < L / 2)
        if not mask.any():
            continue
        base = np.array(palette[rng.integers(len(palette))], np.float32)
        lum = (0.55 + 0.6 * depth) * rng.uniform(0.85, 1.12)
        shade = 0.82 + 0.3 * t + 0.12 * (v / (W * 0.5 + 1e-6))          # lighter at the tip, one lit side
        rib = np.exp(-(v / (W * 0.06 + 1e-6)) ** 2) * 0.18                # pale midrib
        col = base[None, None, :] * (lum * shade)[..., None] + rib[..., None] * 0.6
        tile = arr[y0:y1, x0:x1]
        tile[mask, :3] = np.clip(col[mask], 0, 1)
        tile[mask, 3] = 1.0
    return _finish(arr, size, name)


def needle_texture(name, size, palette, seed):
    """Fir sprig: stem along +u (left -> right), needles angled forward on both sides."""
    rng = np.random.default_rng(seed)
    arr = np.zeros((size, size, 4), np.float32)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size

    def seg(x0, y0, x1, y1, w, col):
        mnx, mxx = int(max(0, (min(x0, x1) - w) * size)), int(min(size, (max(x0, x1) + w) * size) + 1)
        mny, mxy = int(max(0, (min(y0, y1) - w) * size)), int(min(size, (max(y0, y1) + w) * size) + 1)
        if mxx <= mnx or mxy <= mny:
            return
        px, py = xx[mny:mxy, mnx:mxx], yy[mny:mxy, mnx:mxx]
        dx, dy = x1 - x0, y1 - y0
        ll = dx * dx + dy * dy + 1e-9
        t = np.clip(((px - x0) * dx + (py - y0) * dy) / ll, 0, 1)
        d = np.hypot(px - (x0 + t * dx), py - (y0 + t * dy))
        m = d < w * (1 - 0.6 * t)
        tile = arr[mny:mxy, mnx:mxx]
        tile[m, :3] = col
        tile[m, 3] = 1.0

    # side twigs first, then the main stem, then needles front-to-back
    stems = [(0.02, 0.5, 0.98, 0.5, 0.012)]
    for k in range(9):
        sx = 0.1 + k * 0.09
        side = 1 if k % 2 else -1
        stems.append((sx, 0.5, sx + 0.22, 0.5 + side * rng.uniform(0.22, 0.36), 0.007))
    for (x0, y0, x1, y1, w) in stems:
        n = int(math.hypot(x1 - x0, y1 - y0) * 120)
        for j in range(n):
            t = j / max(1, n - 1)
            bx, by = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
            ln = (0.13 if w > 0.01 else 0.09) * (1 - 0.45 * t) * rng.uniform(0.8, 1.1)
            for s in (-1, 1):
                ang = math.atan2(y1 - y0, x1 - x0) + s * rng.uniform(0.75, 1.05)
                base = np.array(palette[rng.integers(len(palette))], np.float32) * rng.uniform(0.7, 1.15) * (0.75 + 0.35 * t)
                seg(bx, by, bx + math.cos(ang) * ln, by + math.sin(ang) * ln, 0.009, np.clip(base, 0, 1))
        seg(x0, y0, x1, y1, w, np.array((0.16, 0.1, 0.06), np.float32))
    return _finish(arr, size, name)


# ----------------------------------------------------------------------------- materials
def mat_solid(name, col, rough=0.9):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*col, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Specular'].default_value = 0.2
    return m


def mat_foliage(name, img):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    t = nt.nodes.new('ShaderNodeTexImage')
    t.image = img
    nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    nt.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
    b.inputs['Roughness'].default_value = 0.8
    b.inputs['Specular'].default_value = 0.25
    m.blend_method = 'CLIP'
    m.alpha_threshold = 0.5
    m.use_backface_culling = False
    return m


# ----------------------------------------------------------------------------- geometry helpers
class Cards:
    """Accumulates quads with UVs and per-loop custom normals into one mesh."""

    def __init__(self):
        self.v, self.f, self.uv, self.n = [], [], [], []

    def quad(self, corners, uvs, normals):
        i = len(self.v)
        self.v += [tuple(c) for c in corners]
        self.f.append((i, i + 1, i + 2, i + 3))
        self.uv += uvs
        self.n += [tuple(n.normalized()) for n in normals]

    def build(self, name, mat):
        me = bpy.data.meshes.new(name)
        me.from_pydata(self.v, [], self.f)
        uvl = me.uv_layers.new(name='UVMap')
        for poly in me.polygons:
            for li in poly.loop_indices:
                uvl.data[li].uv = self.uv[me.loops[li].vertex_index]
        me.use_auto_smooth = True
        me.normals_split_custom_set_from_vertices(self.n)
        me.materials.append(mat)
        o = bpy.data.objects.new(name, me)
        bpy.context.collection.objects.link(o)
        return o


def outward_normals(o, center, up=0.25):
    me = o.data
    ns = [((Vector(v.co) - center).normalized() + Vector((0, 0, up))).normalized() for v in me.vertices]
    me.use_auto_smooth = True
    me.normals_split_custom_set_from_vertices(ns)


def grow_skeleton(rng, base, direction, length, radius, depth, max_depth, verts, edges, radii, tips, parent_idx, oak=False):
    segs = 3 if depth == 0 else 2
    prev = parent_idx
    pos = base.copy()
    d = direction.normalized()
    for s in range(segs):
        bend = Vector((rng.uniform(-0.25, 0.25), rng.uniform(-0.25, 0.25), rng.uniform(-0.05, 0.12)))
        d = (d + bend * (0.6 if depth else 0.25)).normalized()
        pos = pos + d * (length / segs)
        r = radius * (1 - 0.45 * (s + 1) / segs)
        verts.append(pos.copy()); radii.append(r)
        idx = len(verts) - 1
        edges.append((prev, idx)); prev = idx
    if depth >= max_depth:
        tips.append((pos.copy(), radius))
        return
    # oak: some mid branches carry their own leaf lobe, so the crown is layered instead of one ball on a stick
    if oak and depth >= 1 and rng.random() < 0.45:
        tips.append((pos.copy(), radius))
    n_children = rng.randint(2, 3) if depth else rng.randint(4, 5)
    for c in range(n_children):
        ang = (c / n_children) * math.tau + rng.uniform(-0.4, 0.4)
        if oak:
            tilt = rng.uniform(0.85, 1.2) if depth == 0 else rng.uniform(0.45, 0.95)
        else:
            tilt = rng.uniform(0.55, 0.95) if depth == 0 else rng.uniform(0.35, 0.8)
        nd = Vector((math.cos(ang) * math.sin(tilt), math.sin(ang) * math.sin(tilt), math.cos(tilt)))
        nd = (nd + d * 0.35).normalized()
        grow_skeleton(rng, pos, nd, length * (rng.uniform(0.75, 0.95) if oak and depth == 0 else rng.uniform(0.5, 0.65)), radius * 0.55, depth + 1, max_depth, verts, edges, radii, tips, prev, oak)


def build_trunk(name, rng, height, trunk_r, depth, roots, bark_mat, subsurf, oak=False):
    verts, edges, radii, tips = [Vector((0, 0, -0.4))], [], [trunk_r * 1.25], []
    for i in range(roots):
        a = i / roots * math.tau + rng.uniform(-0.2, 0.2)
        p1 = Vector((math.cos(a) * trunk_r * 1.6, math.sin(a) * trunk_r * 1.6, 0.15 * height / 40))
        p2 = Vector((math.cos(a) * trunk_r * (2.2 if oak else 3.0), math.sin(a) * trunk_r * (2.2 if oak else 3.0), -0.6))
        verts += [p1, p2]; radii += ([trunk_r * 0.42, trunk_r * 0.14] if oak else [trunk_r * 0.55, trunk_r * 0.25])
        edges += [(0, len(verts) - 2), (len(verts) - 2, len(verts) - 1)]
    grow_skeleton(rng, Vector((0, 0, -0.4)), Vector((0, 0, 1)), height * (0.3 if oak else 0.46), trunk_r, 0, depth, verts, edges, radii, tips, 0, oak)
    me = bpy.data.meshes.new(name + '_bark')
    me.from_pydata([tuple(v) for v in verts], edges, [])
    trunk = bpy.data.objects.new(name + '_bark', me)
    bpy.context.collection.objects.link(trunk)
    bpy.context.view_layer.objects.active = trunk
    trunk.select_set(True)
    sk = trunk.modifiers.new('Skin', 'SKIN')
    for i, r in enumerate(radii):
        sv = me.skin_vertices[0].data[i]
        sv.radius = (r, r)
        sv.use_root = (i == 0)
    bpy.ops.object.modifier_apply(modifier='Skin')
    if subsurf:
        sub = trunk.modifiers.new('Sub', 'SUBSURF'); sub.levels = 1
        bpy.ops.object.modifier_apply(modifier='Sub')
    bm = bmesh.new(); bm.from_mesh(trunk.data); bm.normal_update()
    for v in bm.verts:
        n = noise.noise(Vector((v.co.x * 1.7, v.co.y * 1.7, v.co.z * 0.35)) * (40.0 / height))
        v.co += v.normal * n * trunk_r * 0.12
    bm.to_mesh(trunk.data); bm.free()
    bpy.ops.object.shade_smooth()
    trunk.data.materials.append(bark_mat)
    trunk.select_set(False)
    return trunk, tips


def ico(loc, radius, subdiv=2):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=radius)
    for v in bm.verts:
        v.co += Vector(loc)
    return bm


def build_broadleaf(tid, height, trunk_r, canopy_r, depth, seed, roots, subsurf, cards_per, leaf_pal, bark_col, core_col, glow=None, tex=512, oak=False):
    rng = random.Random(seed)
    bark = mat_solid(f'{tid}_bark', bark_col, 0.92)
    img = leaf_texture(f'{tid}_leaves', tex, leaf_pal, seed)
    fol = mat_foliage(f'{tid}_foliage', img)
    core = mat_solid(f'{tid}_core', core_col, 0.95)
    _, tips = build_trunk(tid, rng, height, trunk_r, depth, roots, bark, subsurf, oak)
    crown = Vector((0, 0, 0))
    for (p, _) in tips:
        crown += p
    crown /= max(1, len(tips))
    crown.z -= canopy_r * 0.15
    C = Cards()
    core_bm = bmesh.new()
    for (tip, _) in tips:
        s = canopy_r * (rng.uniform(0.26, 0.42) if oak else rng.uniform(0.34, 0.46))
        c = tip + Vector((0, 0, s * (0.3 if oak else 0.15)))
        # opaque core: hides the sky through gaps between cards
        b = ico(c, s * (0.36 if oak else 0.5), 2)
        for v in b.verts:
            w = noise.noise(v.co * (1.3 / s))
            v.co = c + (v.co - c) * (1 + 0.18 * w)
        m = bpy.data.meshes.new('tmp'); b.to_mesh(m); b.free()
        core_bm.from_mesh(m); bpy.data.meshes.remove(m)
        for k in range(cards_per):
            # direction biased upward / outward from the crown centre
            d = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0.35, 1))).normalized()
            d = (d + (c - crown).normalized() * 0.6).normalized()
            pos = c + d * s * rng.uniform(0.35, 0.8)
            size = s * rng.uniform(1.15, 1.55)
            # card plane: roughly tangent to the clump sphere, randomly rolled and tilted
            nrm = (d + Vector((rng.uniform(-0.5, 0.5), rng.uniform(-0.5, 0.5), rng.uniform(-0.3, 0.5)))).normalized()
            tan = nrm.cross(Vector((0, 0, 1)))
            if tan.length < 1e-3:
                tan = Vector((1, 0, 0))
            tan.normalize()
            tan = Matrix.Rotation(rng.uniform(0, math.tau), 3, nrm) @ tan
            bit = nrm.cross(tan).normalized()
            h = size * 0.5
            corners = [pos - tan * h - bit * h, pos + tan * h - bit * h, pos + tan * h + bit * h, pos - tan * h + bit * h]
            ns = [((q - crown).normalized() * 0.55 + (q - c).normalized() * 0.45 + Vector((0, 0, 0.3))) for q in corners]
            C.quad(corners, [(0, 0), (1, 0), (1, 1), (0, 1)], ns)
    cards = C.build(f'{tid}_foliage', fol)
    if glow:
        gm = bpy.data.materials.new(f'{tid}_glow'); gm.use_nodes = True
        gb = gm.node_tree.nodes['Principled BSDF']
        gb.inputs['Base Color'].default_value = (*glow, 1)
        gb.inputs['Emission'].default_value = (*glow, 1)
        gb.inputs['Emission Strength'].default_value = 3.0
        gbm = bmesh.new()
        for (tip, _) in tips:
            if rng.random() < 0.4:
                b = ico(tip + Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), -0.6)) * canopy_r * 0.12, canopy_r * 0.045, 1)
                m = bpy.data.meshes.new('tmp'); b.to_mesh(m); b.free(); gbm.from_mesh(m); bpy.data.meshes.remove(m)
        gme = bpy.data.meshes.new(f'{tid}_glow'); gbm.to_mesh(gme); gbm.free()
        go = bpy.data.objects.new(f'{tid}_glow', gme); bpy.context.collection.objects.link(go)
        gme.materials.append(gm)
    cm = bpy.data.meshes.new(f'{tid}_core')
    core_bm.to_mesh(cm); core_bm.free()
    co = bpy.data.objects.new(f'{tid}_core', cm)
    bpy.context.collection.objects.link(co)
    cm.materials.append(core)
    for p in cm.polygons:
        p.use_smooth = True
    outward_normals(co, crown, 0.3)
    return len(tips)


def build_pine(tid, height, seed, needle_pal, bark_col, core_col):
    rng = random.Random(seed)
    bark = mat_solid(f'{tid}_bark', bark_col, 0.92)
    img = needle_texture(f'{tid}_needles', 512, needle_pal, seed)
    fol = mat_foliage(f'{tid}_foliage', img)
    core = mat_solid(f'{tid}_core', core_col, 0.95)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=False, segments=8, radius1=height * 0.035, radius2=height * 0.008, depth=height * 0.95)
    for v in bm.verts:
        v.co.z += height * 0.45
    me = bpy.data.meshes.new(f'{tid}_bark'); bm.to_mesh(me); bm.free()
    tr = bpy.data.objects.new(f'{tid}_bark', me); bpy.context.collection.objects.link(tr)
    me.materials.append(bark)
    for p in me.polygons:
        p.use_smooth = True
    C = Cards()
    core_bm = bmesh.new()
    tiers = 8
    axis = Vector((0, 0, 1))
    for i in range(tiers):
        t = i / (tiers - 1)
        z = height * (0.2 + 0.72 * t)
        r = height * (0.3 * (1 - t) ** 0.9 + 0.05)
        nb = max(6, int(round(12 - 5 * t)))
        off = rng.uniform(0, math.tau)
        # inner dark cone for this tier
        cb = bmesh.new()
        bmesh.ops.create_cone(cb, cap_ends=False, segments=8, radius1=r * 0.6, radius2=r * 0.08, depth=r * 0.75)
        for v in cb.verts:
            v.co.z += z + r * 0.1
        m = bpy.data.meshes.new('tmp'); cb.to_mesh(m); cb.free(); core_bm.from_mesh(m); bpy.data.meshes.remove(m)
        for k in range(nb):
            a = off + k / nb * math.tau + rng.uniform(-0.2, 0.2)
            rad = Vector((math.cos(a), math.sin(a), 0))
            L = r * rng.uniform(0.9, 1.1)
            droop = rng.uniform(0.28, 0.42)
            root = Vector((0, 0, z + r * 0.12)) + rad * height * 0.02
            dirv = (rad - axis * droop).normalized()
            tipp = root + dirv * L
            side0 = axis.cross(rad).normalized()
            for roll in (0.0, 1.15):                   # X-crossed cards for volume
                side = (Matrix.Rotation(roll, 3, dirv) @ side0).normalized()
                w0, w1 = L * 0.22, L * 0.62
                # stem runs along u: UV u 0 at the trunk, 1 at the tip; v across
                uvs = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
                corners = [root - side * w0, tipp - side * w1 * 0.55, tipp + side * w1 * 0.55, root + side * w0]
                ns = [(Vector((q.x, q.y, 0)).normalized() + Vector((0, 0, 0.55))) for q in corners]
                C.quad(corners, uvs, ns)
    C.build(f'{tid}_foliage', fol)
    cm = bpy.data.meshes.new(f'{tid}_core'); core_bm.to_mesh(cm); core_bm.free()
    co = bpy.data.objects.new(f'{tid}_core', cm); bpy.context.collection.objects.link(co)
    cm.materials.append(core)
    for p in cm.polygons:
        p.use_smooth = True
    outward_normals(co, Vector((0, 0, height * 0.4)), 0.5)


def export(fn):
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, fn), export_format='GLB', export_yup=True,
                              export_apply=True, export_image_format='AUTO', export_cameras=False, export_lights=False)
    print('[TREES-V2] exported', fn)


def preview(fn):
    if not PREVIEW:
        return
    os.makedirs(PREVIEW, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x, sc.render.resolution_y = 600, 600
    sc.eevee.use_gtao = True
    sc.view_settings.view_transform = 'Filmic'
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.45, 0.6, 0.8, 1)
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.9
    sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 3.5
    so = bpy.data.objects.new('sun', sun); so.rotation_euler = (0.8, 0.2, 0.9); sc.collection.objects.link(so)
    pts = [o.matrix_world @ Vector(c) for o in sc.objects if o.type == 'MESH' for c in o.bound_box]
    zmax = max(p.z for p in pts)
    t = bpy.data.objects.new('t', None); t.location = (0, 0, zmax * 0.45); sc.collection.objects.link(t)
    cd = bpy.data.cameras.new('c'); cd.lens = 45
    cam = bpy.data.objects.new('c', cd); sc.collection.objects.link(cam); sc.camera = cam
    cam.location = (zmax * 0.9, -zmax * 1.35, zmax * 0.55)
    tc = cam.constraints.new('TRACK_TO'); tc.target = t; tc.track_axis = 'TRACK_NEGATIVE_Z'; tc.up_axis = 'UP_Y'
    sc.render.filepath = os.path.join(PREVIEW, fn.replace('.glb', '.png'))
    bpy.ops.render.render(write_still=True)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


# sRGB-authored palettes
MEADOW = [c for c in [(0.28, 0.45, 0.13), (0.36, 0.55, 0.16), (0.46, 0.62, 0.2), (0.22, 0.38, 0.12), (0.55, 0.66, 0.22)]]
NEEDLE = [c for c in [(0.12, 0.3, 0.16), (0.16, 0.36, 0.18), (0.2, 0.42, 0.2), (0.1, 0.25, 0.14)]]

if 'lite' in ONLY:
    reset()
    n = build_broadleaf('lite', 8, 0.36, 4.6, 2, 33, 3, False, 15, MEADOW, srgb((0.3, 0.2, 0.13)), srgb((0.2, 0.33, 0.1)), oak=True)
    print('[TREES-V2] lite clusters', n)
    export('prop_tree_lite.glb'); preview('prop_tree_lite.glb')
if 'asgard' in ONLY:
    reset()
    n = build_broadleaf('tree', 9, 0.42, 4.8, 2, 24, 4, True, 18, MEADOW, srgb((0.3, 0.2, 0.13)), srgb((0.2, 0.33, 0.1)), oak=True)
    print('[TREES-V2] asgard clusters', n)
    export('prop_asgard_tree.glb'); preview('prop_asgard_tree.glb')
if 'pine' in ONLY:
    reset()
    build_pine('pine', 11, 5, NEEDLE, srgb((0.26, 0.17, 0.11)), srgb((0.09, 0.2, 0.11)))
    export('prop_pine_tree.glb'); preview('prop_pine_tree.glb')
if 'ygg' in ONLY:
    reset()
    WORLD = [(0.2, 0.5, 0.3), (0.28, 0.6, 0.34), (0.38, 0.68, 0.36), (0.6, 0.62, 0.22), (0.16, 0.42, 0.26)]
    n = build_broadleaf('ygg', 42, 4.4, 22, 3, 7, 7, True, 12, WORLD, srgb((0.24, 0.15, 0.09)), srgb((0.1, 0.26, 0.13)), glow=srgb((1.0, 0.72, 0.25)), tex=1024)
    print('[TREES-V2] ygg clusters', n)
    export('prop_yggdrasil_tree.glb'); preview('prop_yggdrasil_tree.glb')
