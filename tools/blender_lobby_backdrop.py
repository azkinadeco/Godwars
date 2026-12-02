"""Render the lobby stage backdrop: dusk sky over a sea of clouds, floating Norse citadels,
a giant rune gate framing the squad and an original warship silhouette, with volumetric sun shafts.
  Blender -b --factory-startup -P tools/blender_lobby_backdrop.py -- [pct]
Writes assets/ui/lobby_backdrop.webp. The camera matches the three.js lobby camera
(pos 0,1.55,5.4 looking at 0,1.15,0) with a 52 deg vertical FOV and 2.4:1 aspect, so js/lobby.js can put
the image on a camera-facing plane and it lines up with the 3D stage.
"""
import bpy, sys, os, math, random
from mathutils import Vector

ROOT = "/Users/apple/Documents/CODING/God Wars"
ARGV = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
PCT = int(ARGV[0]) if ARGV else 100
OUT = os.path.join(ROOT, "assets/ui/lobby_backdrop.webp") if PCT == 100 else "/tmp/gw/lob5/backdrop_prev.webp"
random.seed(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE'
ee = sc.eevee
ee.taa_render_samples = 48
ee.use_gtao = True
ee.use_bloom = True
ee.bloom_intensity = 0.06
ee.bloom_threshold = 1.2
ee.use_volumetric_lights = True
ee.use_volumetric_shadows = True
ee.volumetric_start = 2
ee.volumetric_end = 1400
ee.volumetric_tile_size = '4'
ee.volumetric_samples = 96
ee.volumetric_sample_distribution = 0.9
ee.use_soft_shadows = True
ee.shadow_cascade_size = '2048'
sc.view_settings.view_transform = 'Filmic'
sc.view_settings.look = 'High Contrast'
sc.view_settings.exposure = -0.2
sc.render.resolution_x = 2400
sc.render.resolution_y = 1000
sc.render.resolution_percentage = PCT
sc.render.image_settings.file_format = 'WEBP'
sc.render.image_settings.color_mode = 'RGB'
sc.render.image_settings.quality = 84

# ---------------------------------------------------------------- world: dusk sky + thin haze
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
nt = w.node_tree; nt.nodes.clear()
sky = nt.nodes.new('ShaderNodeTexSky'); sky.sky_type = 'NISHITA'
sky.sun_elevation = math.radians(2.5); sky.sun_rotation = math.radians(-12)
sky.altitude = 2500; sky.air_density = 1.4; sky.dust_density = 4.0; sky.ozone_density = 2.5
sky.sun_size = math.radians(1.6); sky.sun_intensity = 0.6
bg = nt.nodes.new('ShaderNodeBackground'); bg.inputs[1].default_value = 0.28
# darken + cool the zenith a touch so the UI reads on top
grad = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ')
mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs[1].default_value = 0.05; mr.inputs[2].default_value = 0.6
mr.inputs[3].default_value = 0.0; mr.inputs[4].default_value = 1.0
mix = nt.nodes.new('ShaderNodeMixRGB'); mix.blend_type = 'MULTIPLY'
mix.inputs[2].default_value = (0.22, 0.26, 0.5, 1)
out = nt.nodes.new('ShaderNodeOutputWorld')
nt.links.new(grad.outputs['Generated'], sep.inputs[0])
nt.links.new(sep.outputs['Z'], mr.inputs[0])
nt.links.new(mr.outputs[0], mix.inputs[0])
nt.links.new(sky.outputs[0], mix.inputs[1])
nt.links.new(mix.outputs[0], bg.inputs[0])
nt.links.new(bg.outputs[0], out.inputs['Surface'])
vol = nt.nodes.new('ShaderNodeVolumePrincipled')
vol.inputs['Color'].default_value = (0.75, 0.62, 0.62, 1)
vol.inputs['Density'].default_value = 0.0016
vol.inputs['Anisotropy'].default_value = 0.6
nt.links.new(vol.outputs[0], out.inputs['Volume'])

# ---------------------------------------------------------------- helpers
def mat(name, color, rough=0.6, metal=0.0, emit=None, estr=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = estr
    return m

def emit_mat(name, color, strength):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nodes = m.node_tree.nodes; nodes.clear()
    e = nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (*color, 1); e.inputs[1].default_value = strength
    o = nodes.new('ShaderNodeOutputMaterial'); m.node_tree.links.new(e.outputs[0], o.inputs[0])
    return m

ROCK = mat("rock", (0.09, 0.085, 0.09), 0.9)
STONE = mat("stone", (0.32, 0.3, 0.29), 0.75)
DARKSTONE = mat("dstone", (0.12, 0.115, 0.12), 0.7)
GOLD = mat("gold", (0.9, 0.62, 0.25), 0.3, 1.0)
ROOF = mat("roof", (0.05, 0.12, 0.14), 0.5, 0.4)
HULL = mat("hull", (0.05, 0.055, 0.065), 0.45, 0.7)
GRASS = mat("grass", (0.08, 0.12, 0.06), 0.9)
WIN = emit_mat("win", (1.0, 0.62, 0.25), 9)
RUNE = emit_mat("rune", (0.35, 0.8, 1.0), 14)
ENGINE = emit_mat("engine", (0.3, 0.75, 1.0), 40)
BIFROST = emit_mat("bifrost", (0.55, 0.85, 1.0), 6)

def link(o):
    if o.name not in sc.collection.objects: pass
    return o

def add(prim, mat_, loc, scale=(1, 1, 1), rot=(0, 0, 0), **kw):
    getattr(bpy.ops.mesh, prim)(location=loc, rotation=rot, **kw)
    o = bpy.context.active_object
    o.scale = scale
    o.data.materials.append(mat_)
    return o

def displace(o, strength, size, cuts=0):
    if cuts:
        m = o.modifiers.new("sub", 'SUBSURF'); m.levels = cuts; m.render_levels = cuts; m.subdivision_type = 'SIMPLE'
    t = bpy.data.textures.new("n" + o.name, 'CLOUDS'); t.noise_scale = size; t.noise_depth = 4
    d = o.modifiers.new("disp", 'DISPLACE'); d.texture = t; d.strength = strength; d.texture_coords = 'GLOBAL'

# ---------------------------------------------------------------- sea of clouds far below the platform
bpy.ops.mesh.primitive_grid_add(x_subdivisions=260, y_subdivisions=260, size=4000, location=(0, 1500, -55))
clouds = bpy.context.active_object
cm = bpy.data.materials.new("cloud"); cm.use_nodes = True
cb = cm.node_tree.nodes["Principled BSDF"]
cb.inputs['Base Color'].default_value = (0.85, 0.72, 0.72, 1)
cb.inputs['Roughness'].default_value = 1.0
cb.inputs['Subsurface'].default_value = 0.4
cb.inputs['Subsurface Color'].default_value = (1.0, 0.55, 0.4, 1)
cb.inputs['Emission'].default_value = (0.25, 0.2, 0.32, 1)
cb.inputs['Emission Strength'].default_value = 0.25
clouds.data.materials.append(cm)
t = bpy.data.textures.new("cl", 'CLOUDS'); t.noise_scale = 70; t.noise_depth = 5; t.contrast = 1.4
d = clouds.modifiers.new("disp", 'DISPLACE'); d.texture = t; d.strength = 60; d.texture_coords = 'GLOBAL'
bpy.ops.object.shade_smooth()

# ---------------------------------------------------------------- floating islands with citadels
def tower(x, y, z, r, h, roof_h, mat_=STONE):
    add('primitive_cylinder_add', mat_, (x, y, z + h / 2), (r, r, h / 2), vertices=10)
    add('primitive_cylinder_add', GOLD, (x, y, z + h), (r * 1.08, r * 1.08, 0.04 * h), vertices=10)
    add('primitive_cone_add', ROOF, (x, y, z + h + roof_h / 2), (r * 1.15, r * 1.15, roof_h / 2), vertices=10)
    for k in range(3):
        a = random.random() * 6.28
        add('primitive_cube_add', WIN, (x + math.cos(a) * r * 0.98, y + math.sin(a) * r * 0.98, z + h * (0.35 + 0.18 * k)), (r * 0.12, r * 0.12, h * 0.05))

def hall(x, y, z, w_, d_, h, rotz=0):
    add('primitive_cube_add', STONE, (x, y, z + h / 2), (w_ / 2, d_ / 2, h / 2), (0, 0, rotz))
    r = add('primitive_cylinder_add', ROOF, (x, y, z + h + w_ * 0.22), (w_ * 0.62, w_ * 0.62, d_ / 2 * 1.04), (math.radians(90), 0, rotz + math.radians(90)), vertices=3)
    r.scale = (w_ * 0.36, w_ * 0.62, d_ / 2 * 1.06)
    for k in range(4):
        add('primitive_cube_add', WIN, (x - w_ / 2 - 0.05, y - d_ * 0.35 + k * d_ * 0.23, z + h * 0.5), (0.05, d_ * 0.05, h * 0.18), (0, 0, rotz))

def island(x, y, z, r, depth, n_build=4, seed=0):
    random.seed(seed)
    o = add('primitive_cone_add', ROCK, (x, y, z - depth / 2), (r, r, depth / 2), (math.radians(180), 0, 0), vertices=24)
    displace(o, r * 0.25, r * 0.35, 3)
    add('primitive_cylinder_add', GRASS, (x, y, z), (r * 0.98, r * 0.98, r * 0.03), vertices=24)
    for i in range(n_build):
        a = random.random() * 6.28; rr = random.random() * r * 0.55
        bx, by = x + math.cos(a) * rr, y + math.sin(a) * rr
        if random.random() < 0.55:
            tower(bx, by, z, r * random.uniform(0.06, 0.1), r * random.uniform(0.45, 0.9), r * random.uniform(0.18, 0.3))
        else:
            hall(bx, by, z, r * 0.22, r * 0.36, r * 0.18, random.random() * 3)
    # centre spire
    tower(x, y, z, r * 0.11, r * 1.25, r * 0.38)

island(-190, 520, 30, 60, 120, 6, 1)
island(250, 700, 70, 80, 160, 7, 2)
island(80, 1100, 140, 120, 220, 8, 3)
island(-420, 950, -5, 70, 140, 5, 4)
island(520, 380, -20, 35, 80, 3, 5)
island(-80, 260, 55, 16, 38, 2, 6)

# ---------------------------------------------------------------- the rune gate framing the squad
GX, GY = 0, 140
for sx in (-1, 1):
    p = add('primitive_cube_add', DARKSTONE, (GX + sx * 34, GY, 22), (5, 5, 62), (0, 0, 0))
    p.scale = (5, 5, 62)
    add('primitive_cube_add', GOLD, (GX + sx * 34, GY - 5.2, 40), (5.3, 0.3, 0.6))
    add('primitive_cube_add', GOLD, (GX + sx * 34, GY - 5.2, 64), (5.3, 0.3, 0.6))
    for k in range(7):
        add('primitive_cube_add', RUNE, (GX + sx * 34, GY - 5.15, 46 + k * 2.4), (0.6 + (k % 3) * 0.35, 0.1, 0.25))
    # base plinth on its own rock
    o = add('primitive_cone_add', ROCK, (GX + sx * 34, GY, -60), (14, 14, 30), (math.radians(180), 0, 0), vertices=16)
    displace(o, 4, 6, 2)
add('primitive_cube_add', DARKSTONE, (GX, GY, 86), (44, 6, 4.5))
add('primitive_cube_add', GOLD, (GX, GY - 6.2, 86), (40, 0.3, 0.7))
add('primitive_cube_add', DARKSTONE, (GX, GY, 93), (30, 5, 2.5))
add('primitive_cylinder_add', RUNE, (GX, GY - 6.3, 86), (3.0, 3.0, 0.25), (math.radians(90), 0, 0), vertices=6)

# ---------------------------------------------------------------- warships (original design)
def warship(x, y, z, L, rotz, n_eng=5):
    ang = math.radians(rotz)
    def P(dx, dy, dz):
        return (x + dx * math.cos(ang) - dy * math.sin(ang), y + dx * math.sin(ang) + dy * math.cos(ang), z + dz)
    hull = add('primitive_cylinder_add', HULL, P(0, 0, 0), (L * 0.09, L * 0.5, L * 0.06), (math.radians(90), 0, ang), vertices=6)
    add('primitive_cone_add', HULL, P(0, L * 0.6, 0), (L * 0.09, L * 0.06, L * 0.12), (math.radians(-90), 0, ang), vertices=6)
    add('primitive_cube_add', HULL, P(0, -L * 0.12, L * 0.09), (L * 0.05, L * 0.16, L * 0.05), (0, 0, ang))
    add('primitive_cube_add', HULL, P(0, -L * 0.18, L * 0.16), (L * 0.025, L * 0.06, L * 0.04), (0, 0, ang))
    for s in (-1, 1):
        add('primitive_cube_add', HULL, P(s * L * 0.15, -L * 0.15, -L * 0.01), (L * 0.08, L * 0.18, L * 0.015), (0, 0, ang))
    for k in range(n_eng):
        dx = (k - (n_eng - 1) / 2) * L * 0.035
        add('primitive_cylinder_add', ENGINE, P(dx, -L * 0.505, 0), (L * 0.014, L * 0.014, L * 0.01), (math.radians(90), 0, ang), vertices=10)
    for k in range(9):
        add('primitive_cube_add', WIN, P(L * 0.091, -L * 0.3 + k * L * 0.07, L * 0.01), (L * 0.002, L * 0.01, L * 0.003), (0, 0, ang))

warship(-260, 430, 120, 190, -62)
warship(330, 900, 210, 120, 70, 3)
warship(-60, 1300, 260, 70, 95, 3)

# bifrost beam on the horizon
add('primitive_cylinder_add', BIFROST, (-330, 1400, 300), (5, 5, 700), vertices=16)

# ---------------------------------------------------------------- lights
sun_d = bpy.data.lights.new("sun", 'SUN'); sun_d.energy = 4.5; sun_d.color = (1.0, 0.62, 0.42); sun_d.angle = math.radians(1.5)
sun = bpy.data.objects.new("sun", sun_d); sc.collection.objects.link(sun)
sdir = Vector((math.sin(math.radians(12)) * 1, 1, 0.045)).normalized()  # direction *to* the sun
sun.rotation_euler = (-sdir).to_track_quat('-Z', 'Y').to_euler()
fill_d = bpy.data.lights.new("fill", 'SUN'); fill_d.energy = 0.35; fill_d.color = (0.45, 0.55, 1.0)
fill = bpy.data.objects.new("fill", fill_d); sc.collection.objects.link(fill)
fill.rotation_euler = (math.radians(50), 0, math.radians(200))
for (lx, ly, lz, c) in [(-22, 120, 120, (0.4, 0.75, 1.0)), (22, 120, 120, (1.0, 0.55, 0.3))]:
    ld = bpy.data.lights.new("beam", 'SPOT'); ld.energy = 4.0e6; ld.color = c
    ld.spot_size = math.radians(9); ld.spot_blend = 0.6; ld.shadow_soft_size = 1
    lo = bpy.data.objects.new("beam", ld); sc.collection.objects.link(lo)
    lo.location = (lx, ly, lz)
    lo.rotation_euler = (Vector((lx * 0.2, 40, -60)) - Vector((lx, ly, lz))).to_track_quat('-Z', 'Y').to_euler()

# ---------------------------------------------------------------- camera = three.js lobby camera
cd = bpy.data.cameras.new("cam"); cd.sensor_fit = 'VERTICAL'; cd.clip_end = 6000
cam = bpy.data.objects.new("cam", cd); sc.collection.objects.link(cam); sc.camera = cam
cam.location = (0, -5.4, 1.55)
pitch = math.atan2(1.55 - 1.15, 5.4)
cam.rotation_euler = (math.radians(90) - pitch, 0, 0)
sc.render.resolution_x, sc.render.resolution_y = 2400, 1000
cd.angle = math.radians(52)  # vertical with sensor_fit VERTICAL

os.makedirs(os.path.dirname(OUT), exist_ok=True)
sc.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print("WROTE", OUT)
