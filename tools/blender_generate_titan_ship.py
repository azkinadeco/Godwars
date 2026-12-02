"""
GOD WARS — TITAN WARSHIP (match drop mothership) generator, Blender 3.6 headless.
=================================================================================
An original colossal alien warlord carrier: faceted dark-violet armoured spindle hull, gold
crown blades at the bow, swept blade wings, four side nacelles + two dorsal engines with
emissive violet nozzles, rows of amber hull lights and an open rear HANGAR BAY with a lowered
ramp where the squad stands before the jump.

Conventions: metres. Nose points Blender -Y (-> glTF +Z), rear/hangar at Blender +Y (-> glTF -Z).
Origin = hull centreline. Hangar floor at Blender z = -7 (glTF y = -7), ramp hinge at y = +62.
One object per material (6-8 draw calls). Emissive roles are named *_glow.

Usage:  Blender -b --factory-startup -P tools/blender_generate_titan_ship.py [-- --no-render]
Output: assets/models/ship_titan.glb, preview /tmp/gw/drop/ship_preview*.png
"""
import bpy, bmesh, math, os, sys, random
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'assets', 'models', 'ship_titan.glb')
ARGV = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
DO_RENDER = '--no-render' not in ARGV
random.seed(7)

bpy.ops.wm.read_factory_settings(use_empty=True)

# ------------------------------------------------------------------ materials
MATS = {}
def mat(name, col, metal, rough, emit=None, strength=1.0):
    m = bpy.data.materials.new('titan_' + name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*col, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    if emit:
        b.inputs['Emission'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = strength
    MATS[name] = m
    return m

mat('hull', (0.085, 0.045, 0.13), 0.72, 0.36)
mat('armor', (0.035, 0.028, 0.05), 0.65, 0.42)
mat('gold', (0.82, 0.56, 0.2), 1.0, 0.26)
mat('steel', (0.2, 0.2, 0.23), 0.85, 0.42)
mat('engine_glow', (0.8, 0.35, 1.0), 0.0, 0.4, emit=(0.85, 0.38, 1.0), strength=6.0)
mat('amber_glow', (1.0, 0.62, 0.22), 0.0, 0.4, emit=(1.0, 0.6, 0.2), strength=4.0)
mat('white_glow', (1.0, 0.95, 0.86), 0.0, 0.4, emit=(1.0, 0.93, 0.8), strength=5.0)

# one bmesh per material, joined at the end
BM = {k: bmesh.new() for k in MATS}

def add_box(m, center, size, rot=None, taper=1.0):
    """Oriented box. rot = Matrix 3x3 (columns = local axes). taper scales the +Z face."""
    bm = BM[m]
    sx, sy, sz = size[0] / 2, size[1] / 2, size[2] / 2
    R = rot if rot is not None else Matrix.Identity(3)
    c = Vector(center)
    vs = []
    for z in (-1, 1):
        t = taper if z > 0 else 1.0
        for (x, y) in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            vs.append(bm.verts.new(c + R @ Vector((x * sx * t, y * sy * t, z * sz))))
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    for q in f:
        try: bm.faces.new([vs[i] for i in q])
        except ValueError: pass

def add_cyl(m, p0, p1, r0, r1, seg=12, cap0=True, cap1=True):
    bm = BM[m]
    a, b = Vector(p0), Vector(p1)
    ax = (b - a).normalized()
    up = Vector((0, 0, 1)) if abs(ax.z) < 0.9 else Vector((1, 0, 0))
    u = ax.cross(up).normalized(); v = ax.cross(u).normalized()
    ra, rb = [], []
    for i in range(seg):
        t = i / seg * math.tau
        d = u * math.cos(t) + v * math.sin(t)
        ra.append(bm.verts.new(a + d * r0)); rb.append(bm.verts.new(b + d * r1))
    for i in range(seg):
        j = (i + 1) % seg
        bm.faces.new((ra[i], ra[j], rb[j], rb[i]))
    if cap0: bm.faces.new(list(reversed(ra)))
    if cap1: bm.faces.new(rb)

def add_disc(m, c, n, r, seg=16):
    bm = BM[m]
    c, n = Vector(c), Vector(n).normalized()
    up = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))
    u = n.cross(up).normalized(); v = n.cross(u).normalized()
    vs = [bm.verts.new(c + (u * math.cos(i / seg * math.tau) + v * math.sin(i / seg * math.tau)) * r) for i in range(seg)]
    bm.faces.new(vs)

def add_prism(m, pts2d, z0, z1, plane='xy', bev_top=1.0):
    """Extrude a 2D polygon (x,y) between z0..z1."""
    bm = BM[m]
    lo = [bm.verts.new((x, y, z0)) for x, y in pts2d]
    hi = [bm.verts.new((x, y, z1)) for x, y in pts2d]
    n = len(pts2d)
    bm.faces.new(list(reversed(lo))); bm.faces.new(hi)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((lo[i], lo[j], hi[j], hi[i]))

def rot_from(z_axis, x_hint):
    z = Vector(z_axis).normalized()
    x = (Vector(x_hint) - z * Vector(x_hint).dot(z)).normalized()
    y = z.cross(x)
    return Matrix((x, y, z)).transposed()

# ------------------------------------------------------------------ hull (lofted faceted spindle)
# stations: y, half width, z top, z bottom   (nose at -Y)
ST = [(-84, 0.6, 1.5, -0.5), (-76, 5.5, 4.5, -3.5), (-64, 11, 8, -6.5), (-48, 15.5, 11, -8.5),
      (-28, 18.5, 13.5, -10), (-4, 20.5, 15, -11), (22, 21.5, 15.5, -11.5), (44, 21.5, 15, -11.5),
      (62, 20.5, 14, -11)]
PROF = [(0, 1.0), (0.42, 0.93), (0.8, 0.58), (1.0, 0.12), (1.0, -0.12), (0.86, -0.55), (0.45, -0.92), (0, -1.0)]

def section(st):
    y, w, zt, zb = st
    pts = []
    side = list(PROF) + [(-x, z) for (x, z) in reversed(PROF[1:-1])]
    for (x, z) in side:
        pts.append(Vector((x * w, y, z * (zt if z > 0 else -zb) if z != 0 else 0)))
    return pts

hb = bmesh.new()
rings = [[hb.verts.new(p) for p in section(s)] for s in ST]
N = len(rings[0])
for a, b in zip(rings[:-1], rings[1:]):
    for i in range(N):
        j = (i + 1) % N
        hb.faces.new((a[i], a[j], b[j], b[i]))
hb.faces.new(list(reversed(rings[0])))
hb.faces.new(rings[-1])
hb.normal_update()
bmesh.ops.recalc_face_normals(hb, faces=hb.faces)

def surf_x(y, z):
    """approximate hull half-width at (y, z) by interpolating stations + profile."""
    for a, b in zip(ST[:-1], ST[1:]):
        if a[0] <= y <= b[0]:
            t = (y - a[0]) / (b[0] - a[0])
            w = a[1] + (b[1] - a[1]) * t; zt = a[2] + (b[2] - a[2]) * t; zb = a[3] + (b[3] - a[3]) * t
            zn = z / zt if z >= 0 else z / -zb
            zn = max(-1, min(1, zn))
            for p, q in zip(PROF[:-1], PROF[1:]):
                if q[1] <= zn <= p[1]:
                    tt = (zn - p[1]) / (q[1] - p[1] + 1e-9)
                    return w * (p[0] + (q[0] - p[0]) * tt)
            return w
    return ST[-1][1]

hull_me = bpy.data.meshes.new('hull'); hb.to_mesh(hull_me); hb.free()
hull = bpy.data.objects.new('hull', hull_me); bpy.context.collection.objects.link(hull)
hull_me.materials.append(MATS['hull'])

# hangar cavity (rear, open)
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 49, -2.5))
cutter = bpy.context.active_object; cutter.scale = (24, 30, 9.5)
mod = hull.modifiers.new('hangar', 'BOOLEAN'); mod.operation = 'DIFFERENCE'; mod.object = cutter; mod.solver = 'EXACT'
bpy.context.view_layer.objects.active = hull
bpy.ops.object.modifier_apply(modifier='hangar')
bpy.data.objects.remove(cutter, do_unlink=True)
# hangar faces = steel
hull_me.materials.append(MATS['steel'])
for p in hull_me.polygons:
    c = p.center
    if 33.9 < c.y < 64.5 and abs(c.x) < 12.05 and -7.3 < c.z < 2.3:
        p.material_index = 1

# ------------------------------------------------------------------ armour plates / greebles on hull
for s0, s1 in zip(ST[1:-2], ST[2:-1]):
    for k in range(10):
        y = random.uniform(s0[0] + 2, s1[0] - 2)
        for sgn in (-1, 1):
            z = random.uniform(-6, 11)
            x = surf_x(y, z) * sgn
            # normal approx
            nx = Vector((sgn * 1.0, 0, (z / 14.0) * 1.2)).normalized()
            R = rot_from(nx, (0, 1, 0))
            L = random.uniform(3, 9); W = random.uniform(1.2, 3.2)
            add_box('armor' if random.random() < 0.7 else 'hull', Vector((x, y, z)) + nx * 0.25, (L, W, 0.6), R, taper=0.82)
# dorsal armour ridge segments + spine fins
for i in range(14):
    y = -58 + i * 8.2
    zt = None
    for a, b in zip(ST[:-1], ST[1:]):
        if a[0] <= y <= b[0]:
            t = (y - a[0]) / (b[0] - a[0]); zt = a[2] + (b[2] - a[2]) * t
    if zt is None: continue
    add_box('armor', (0, y, zt + 0.6), (5.5, 6.8, 1.6), taper=0.6)
    if i % 2 == 0 and y < 30:
        add_prism('gold', [(-0.2, y - 3), (0.2, y - 3), (0.2, y + 3.5), (-0.2, y + 3.5)], zt + 1.2, zt + 1.6)
        # swept spine fin
        bm = BM['hull']
        v = [bm.verts.new(p) for p in ((-0.35, y - 2.5, zt + 1.2), (0.35, y - 2.5, zt + 1.2), (0.35, y + 3.2, zt + 1.2), (-0.35, y + 3.2, zt + 1.2),
                                      (-0.15, y + 3.0, zt + 4.5 - i * 0.12), (0.15, y + 3.0, zt + 4.5 - i * 0.12))]
        for q in ((0, 1, 5, 4), (1, 2, 5), (2, 3, 4, 5), (3, 0, 4)):
            bm.faces.new([v[j] for j in q])
# keel blades underneath
for i, y in enumerate((-40, -20, 0, 20)):
    bm = BM['gold']
    h = 5.5 - i * 0.6
    v = [bm.verts.new(p) for p in ((-0.4, y - 6, -10.4), (0.4, y - 6, -10.4), (0.4, y + 6, -10.6), (-0.4, y + 6, -10.6), (0, y + 4, -10.6 - h))]
    for q in ((0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (3, 2, 1, 0)):
        bm.faces.new([v[j] for j in q])

# ------------------------------------------------------------------ bow: gold crown blades, ram & eye
for k, (xo, ang, ln) in enumerate(((0, 0.0, 22), (5.5, 0.38, 17), (-5.5, -0.38, 17), (10, 0.75, 13), (-10, -0.75, 13))):
    y0 = -46 + abs(xo) * 0.9
    zt = 11 + 0 * k
    base = Vector((xo, y0, zt - 1.0 - abs(xo) * 0.25))
    tip = base + Vector((math.sin(ang) * ln * 0.45, -ln * 0.55, ln * 0.75))
    bm = BM['gold']
    side = Vector((math.cos(ang), math.sin(ang) * 0.3, 0)).normalized()
    fwd = Vector((0, 1, 0))
    v = [bm.verts.new(p) for p in (base - side * 1.4 - fwd * 2.2, base + side * 1.4 - fwd * 2.2, base + side * 1.4 + fwd * 2.2, base - side * 1.4 + fwd * 2.2, tip)]
    for q in ((0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (3, 2, 1, 0)):
        bm.faces.new([v[j] for j in q])
# ram blade
bm = BM['gold']
v = [bm.verts.new(p) for p in ((-1.2, -78, -1.5), (1.2, -78, -1.5), (1.2, -70, 1), (-1.2, -70, 1), (0, -98, -2.5))]
for q in ((0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (3, 2, 1, 0)):
    bm.faces.new([v[j] for j in q])
# glowing eye slits
for sgn in (-1, 1):
    x = surf_x(-62, 3.5) * sgn
    add_box('engine_glow', (x * 0.98, -62, 3.5), (0.5, 9, 0.9), rot_from((sgn, 0.25, 0.2), (0, 1, 0)))
# gold trim bands around hull
for y in (-48, -4, 44):
    for a, b in zip(ST[:-1], ST[1:]):
        if a[0] <= y <= b[0]:
            pass
    pts = section((y, surf_x(y, 0) + 0.35, None, None)) if False else None
    sec = None
    for a, b in zip(ST[:-1], ST[1:]):
        if a[0] <= y <= b[0]:
            t = (y - a[0]) / (b[0] - a[0])
            sec = (y, a[1] + (b[1] - a[1]) * t + 0.3, a[2] + (b[2] - a[2]) * t + 0.3, a[3] + (b[3] - a[3]) * t - 0.3)
    ring = section(sec)
    for i in range(len(ring)):
        p, q = ring[i], ring[(i + 1) % len(ring)]
        if y > 40 and (p.z < 2.5 and q.z < 2.5) and abs(p.x) < 13 and abs(q.x) < 13: continue
        mid = (p + q) / 2; d = (q - p); L = d.length
        if L < 0.1: continue
        nrm = Vector((mid.x, 0, mid.z)).normalized()
        R = rot_from(nrm, d)
        add_box('gold', mid, (L + 0.3, 1.4, 0.5), R)

# ------------------------------------------------------------------ wings (swept blades) + canards
for sgn in (-1, 1):
    pts = [(sgn * 19, -8), (sgn * 60, 26), (sgn * 66, 44), (sgn * 58, 46), (sgn * 20, 40)]
    if sgn < 0: pts = list(reversed(pts))
    add_prism('hull', pts, -3.2, -1.6)
    # leading-edge gold strip
    a, b = Vector((sgn * 19, -8, -2.4)), Vector((sgn * 60, 26, -2.4))
    d = b - a
    add_box('gold', (a + b) / 2 + Vector((-sgn * 0.3, -0.6, 0)), (d.length, 1.2, 1.9), rot_from((0, 0, 1), d))
    # wing armour plates
    for k in range(5):
        t = 0.15 + k * 0.17
        c = Vector((sgn * (24 + 34 * t), 6 + 30 * t, -1.2))
        add_box('armor', c, (7, 5, 0.8), rot_from((0, 0, 1), (1, 0.55 * sgn, 0)), taper=0.8)
    # wingtip spire + nav light
    add_cyl('gold', (sgn * 64, 30, -2.4), (sgn * 64, 54, -2.4), 1.3, 0.2, seg=6)
    add_box('amber_glow' if sgn > 0 else 'engine_glow', (sgn * 66.4, 44, -2.4), (0.8, 2.2, 0.8))
    # canards near the bow
    cp = [(sgn * 14, -52), (sgn * 30, -40), (sgn * 31, -33), (sgn * 15, -34)]
    if sgn < 0: cp = list(reversed(cp))
    add_prism('armor', cp, -4.6, -3.6)

# ------------------------------------------------------------------ engines
def engine(x, z, y0, y1, r, seg=14):
    add_cyl('hull', (x, y0, z), (x, y1 - 3, z), r * 0.65, r, seg=seg)
    add_cyl('armor', (x, y1 - 3, z), (x, y1, z), r, r * 0.92, seg=seg, cap1=False)
    for yy in (y0 + (y1 - y0) * 0.45, y1 - 4.2):
        add_cyl('gold', (x, yy, z), (x, yy + 1.2, z), r * 1.06, r * 1.06, seg=seg)
    # recessed glowing nozzle + inner cone
    add_cyl('steel', (x, y1, z), (x, y1 - 2.2, z), r * 0.92, r * 0.72, seg=seg, cap0=False, cap1=False)
    add_disc('engine_glow', (x, y1 - 2.2, z), (0, 1, 0), r * 0.74, seg=seg)
    add_cyl('white_glow', (x, y1 - 2.3, z), (x, y1 - 0.2, z), r * 0.3, r * 0.05, seg=8, cap0=False)
    # fins
    for a in (0.0, math.pi / 2, math.pi, -math.pi / 2):
        c = Vector((x + math.cos(a) * r * 1.05, y1 - 9, z + math.sin(a) * r * 1.05))
        add_box('armor', c, (0.6, 10, 1.6), rot_from((math.cos(a), 0, math.sin(a)), (0, 1, 0)), taper=0.4)

for sgn in (-1, 1):
    engine(sgn * 27, -3.0, 30, 74, 5.2)
    engine(sgn * 40, -4.0, 40, 70, 3.6, seg=12)
    engine(sgn * 12.5, 11.0, 40, 72, 4.2)
    # pylons
    add_box('armor', (sgn * 21, 44, -3), (12, 18, 2.6))
    add_box('armor', (sgn * 12.5, 50, 7.5), (3.2, 16, 4))

# ------------------------------------------------------------------ hull lights (window rows + nav)
for row_z in (4.5, -2.0, -6.5):
    y = -44.0
    while y < 58:
        if not (y > 32 and row_z < 2.5):
            for sgn in (-1, 1):
                x = surf_x(y, row_z) * sgn
                n = Vector((sgn, 0, row_z / 20)).normalized()
                if random.random() < 0.8:
                    add_box('amber_glow', Vector((x, y, row_z)) + n * 0.12, (0.25, 1.4, 0.55), rot_from(n, (0, 1, 0)))
        y += 3.1
# under-hull violet strip lights
for sgn in (-1, 1):
    for i in range(12):
        y = -50 + i * 8
        add_box('engine_glow', (sgn * surf_x(y, -8) * 0.98, y, -8.0), (0.3, 4.5, 0.3))

# ------------------------------------------------------------------ hangar interior + ramp
HZ = -7.0  # floor
# floor plates, grate lines
add_box('steel', (0, 49, HZ - 0.25), (23.8, 30, 0.5))
for i in range(6):
    add_box('armor', (0, 36 + i * 5, HZ + 0.03), (23, 0.35, 0.08))
# floor guide lights to the ramp
for sgn in (-1, 1):
    for i in range(9):
        add_box('amber_glow', (sgn * 4.2, 36 + i * 3.3, HZ + 0.06), (0.35, 1.2, 0.08))
# ceiling ribs + light strips
for i in range(7):
    y = 36 + i * 4.4
    add_box('armor', (0, y, 1.6), (23.6, 0.9, 1.2))
    for sgn in (-1, 1):
        add_box('armor', (sgn * 11.4, y, -2.6), (0.9, 0.9, 9.0))
for sgn in (-1, 1):
    add_box('white_glow', (sgn * 5, 49, 1.85), (0.6, 27, 0.2))
    # side wall panels + racks
    for i in range(5):
        add_box('hull', (sgn * 11.6, 38 + i * 5.2, -3.5), (0.5, 4, 5.5))
        add_box('amber_glow', (sgn * 11.3, 38 + i * 5.2, -0.4), (0.15, 3.2, 0.25))
# front bulkhead sigil (gold ring + glowing core) on the hangar's forward wall (y = 34)
add_cyl('gold', (0, 34.3, -2.4), (0, 34.6, -2.4), 4.0, 4.0, seg=24)
add_cyl('armor', (0, 34.62, -2.4), (0, 34.75, -2.4), 3.3, 3.3, seg=24)
add_disc('engine_glow', (0, 34.8, -2.4), (0, 1, 0), 1.4, seg=16)
for k in range(6):
    a = k / 6 * math.tau
    add_box('gold', (math.cos(a) * 2.4, 34.8, -2.4 + math.sin(a) * 2.4), (0.4, 0.2, 1.6), rot_from((0, 1, 0), (math.cos(a), 0, math.sin(a))))
# door frame around the opening (gold) + hazard lights
add_box('gold', (0, 64.0, 2.6), (25.5, 1.2, 1.2))
for sgn in (-1, 1):
    add_box('gold', (sgn * 12.4, 64.0, -2.3), (1.2, 1.2, 10.4))
    for i in range(4):
        add_box('amber_glow', (sgn * 12.0, 64.4, -6 + i * 2.6), (0.3, 0.3, 0.9))
# ramp: hinged at the hangar lip, angled down 11 deg, with side rails + edge lights
ang = math.radians(11)
R = Matrix.Rotation(-ang, 3, 'X')
hinge = Vector((0, 64.0, HZ - 0.3))
def rp(lp): return hinge + R @ Vector(lp)
add_box('steel', rp((0, 7, 0)), (22, 14, 0.6), R)
for i in range(6):
    add_box('armor', rp((0, 1.5 + i * 2.3, 0.33)), (21, 0.3, 0.1), R)
for sgn in (-1, 1):
    add_box('armor', rp((sgn * 11.2, 7, 0.5)), (0.8, 14, 1.4), R)
    add_box('engine_glow', rp((sgn * 10.7, 7, 0.45)), (0.2, 13.5, 0.25), R)
add_box('amber_glow', rp((0, 13.9, 0.35)), (21, 0.3, 0.15), R)
# hydraulic struts
for sgn in (-1, 1):
    add_cyl('steel', (sgn * 9, 63.5, HZ - 0.5), tuple(rp((sgn * 9, 9, -0.4))), 0.35, 0.35, seg=6)

# ------------------------------------------------------------------ assemble
objs = [hull]
for k, bm in BM.items():
    if len(bm.faces) == 0: continue
    me = bpy.data.meshes.new('ship_' + k); bm.to_mesh(me); bm.free()
    me.materials.append(MATS[k])
    o = bpy.data.objects.new('ship_' + k, me); bpy.context.collection.objects.link(o)
    objs.append(o)
for o in objs:
    for p in o.data.polygons: p.use_smooth = False
    o.select_set(True)
bpy.context.view_layer.objects.active = hull
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)
print('[TITAN] objects', len(objs), 'tris', tris)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True, export_apply=True,
                          use_selection=True, export_normals=True, export_tangents=False,
                          export_cameras=False, export_lights=False)
print('[TITAN] wrote', OUT)

# ------------------------------------------------------------------ preview render
if DO_RENDER:
    os.makedirs('/tmp/gw/drop', exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 24; sc.cycles.device = 'CPU'
    sc.render.resolution_x, sc.render.resolution_y = 960, 540
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.35, 0.5, 0.75, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = 0.8
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 4
    sun.rotation_euler = (0.8, 0.3, 0.6); sc.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.lens = 35
    for i, (pos, tgt) in enumerate((((150, -120, 70), (0, 0, 0)), ((40, 170, 20), (0, 40, -4)), ((0, 82, -1), (0, 30, -4)))):
        cam.location = pos
        d = Vector(tgt) - Vector(pos)
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = f'/tmp/gw/drop/ship_preview{i}.png'
        bpy.ops.render.render(write_still=True)
