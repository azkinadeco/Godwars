"""
GOD WARS: ASGARD ROYALE — VALKYRIE BARBIE COSTUME PIPELINE
Full headless Blender 3.6 script:
  1. Loads 'barbie /blend/girl.blend' (static prone-pose mesh) & fixes all textures/materials from 'barbie /varina/'.
  2. Stage 1 (Un-Pose): Builds a precision anatomical UnposeRig inside the prone pose, aligns every bone
     parent-to-child into a clean symmetrical Standing T-Pose (facing -Y in Blender -> +Z in Three.js),
     applies Dual-Quaternion deformation, and normalizes height to 1.74m standing on Z=0.
  3. Stage 2 (Game Rig): Builds God Wars' exact 17-bone HeroAnim skeleton ('valkyrie_Rig'), paints & smooths
     clean weights (zero distortion on face/eyes/hair/elbows/knees), and bakes silky 60 FPS Idle/Walk/Run/Slide clips.
  4. Saves 'barbie /blend/girl_tpose_rigged.blend', exports 'assets/models/hero_valkyrie_barbie.glb',
     and renders multi-angle Eevee verification PNGs.
"""
import os
import sys
import math
import bpy
import mathutils
from mathutils import Vector, Matrix, Quaternion, Euler

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
BLEND_IN = os.path.join(ROOT_DIR, 'barbie ', 'blend', 'girl.blend')
TEX_DIR = os.path.join(ROOT_DIR, 'barbie ', 'varina')
BLEND_OUT = os.path.join(ROOT_DIR, 'barbie ', 'blend', 'girl_tpose_rigged.blend')
GLB_OUT = os.path.join(ROOT_DIR, 'assets', 'models', 'hero_valkyrie_barbie.glb')
PREVIEW_DIR = '/Users/apple/.gemini/antigravity-cli/brain/e00ea2e1-db05-4419-80cf-8b5f6b6f85dd/scratch'
NO_RENDER = '--no-render' in sys.argv

TARGET_HEIGHT = 1.74  # Matches God Wars hero proportions cleanly


def log(msg):
    print(f'[ValkyrieBarbie] {msg}', flush=True)


def clear_selection():
    bpy.ops.object.select_all(action='DESELECT')


def obj_world_center(obj):
    vs = [obj.matrix_world @ v.co for v in obj.data.vertices]
    if not vs:
        return Vector((0, 0, 0))
    return sum(vs, Vector((0, 0, 0))) / len(vs)


def rebuild_materials_and_pack():
    """Rebuild clean Principled BSDF materials from barbie /varina/ textures & resize/pack for fast WebGL."""
    # Clean missing HDRI world so nothing turns magenta
    world = bpy.context.scene.world
    if world:
        world.use_nodes = True
        nt = world.node_tree
        nt.nodes.clear()
        bg = nt.nodes.new('ShaderNodeBackground')
        bg.inputs['Color'].default_value = (0.14, 0.17, 0.24, 1.0)
        bg.inputs['Strength'].default_value = 0.8
        out = nt.nodes.new('ShaderNodeOutputWorld')
        nt.links.new(bg.outputs['Background'], out.inputs['Surface'])

    # Map texture files in TEX_DIR by stem
    tex_files = {}
    if os.path.isdir(TEX_DIR):
        for fn in os.listdir(TEX_DIR):
            if fn.lower().endswith(('.png', '.jpg', '.jpeg')):
                tex_files[os.path.splitext(fn)[0].lower()] = os.path.join(TEX_DIR, fn)

    loaded_imgs = {}

    def get_image(path, max_dim=512):
        if path in loaded_imgs:
            return loaded_imgs[path]
        img = bpy.data.images.load(path, check_existing=True)
        w, h = img.size[0], img.size[1]
        if w > max_dim or h > max_dim:
            scale = max_dim / float(max(w, h))
            img.scale(max(16, int(w * scale)), max(16, int(h * scale)))
        try:
            img.pack()
        except Exception:
            pass
        loaded_imgs[path] = img
        return img

    for mat in list(bpy.data.materials):
        if not mat:
            continue
        mat.use_nodes = True
        mat.use_backface_culling = False
        nt = mat.node_tree

        # Try to find existing image texture in old node tree
        found_path = None
        for n in nt.nodes:
            if n.type == 'TEX_IMAGE' and n.image:
                bn = os.path.basename(bpy.path.abspath(n.image.filepath))
                stem = os.path.splitext(bn)[0].lower()
                if stem in tex_files:
                    found_path = tex_files[stem]
                    break
        if not found_path:
            stem = mat.name.lower()
            if stem in tex_files:
                found_path = tex_files[stem]
            elif stem == 'dress' and '1174' in tex_files:
                found_path = tex_files['1174']

        # Preserve base color if dress or solid material
        old_color = (0.90, 0.42, 0.68, 1.0)
        for n in nt.nodes:
            if n.type == 'BSDF_PRINCIPLED':
                old_color = tuple(n.inputs['Base Color'].default_value)
                break

        nt.nodes.clear()
        bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
        out = nt.nodes.new('ShaderNodeOutputMaterial')
        nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])

        bsdf.inputs['Metallic'].default_value = 0.0
        bsdf.inputs['Specular'].default_value = 0.28
        bsdf.inputs['Roughness'].default_value = 0.62

        # Stylized Valkyrie Barbie chic pink/rose-gold dress if 'Dress'
        if mat.name == 'Dress':
            bsdf.inputs['Base Color'].default_value = (0.88, 0.24, 0.56, 1.0)
            bsdf.inputs['Roughness'].default_value = 0.48
            if found_path:
                img = get_image(found_path, 512)
                tex = nt.nodes.new('ShaderNodeTexImage')
                tex.image = img
                mix = nt.nodes.new('ShaderNodeMix')
                mix.data_type = 'RGBA'
                mix.blend_type = 'MULTIPLY'
                mix.inputs['Factor'].default_value = 0.45
                mix.inputs[6].default_value = (0.94, 0.30, 0.62, 1.0)
                nt.links.new(tex.outputs['Color'], mix.inputs[7])
                nt.links.new(mix.outputs[2], bsdf.inputs['Base Color'])
        elif found_path:
            max_d = 512
            img = get_image(found_path, max_d)
            tex = nt.nodes.new('ShaderNodeTexImage')
            tex.image = img
            nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
            if 'model002_material001' in found_path.lower():
                # Hair strands: alpha clip so back/bangs look natural with zero black blocks
                nt.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
                mat.blend_method = 'CLIP'
                mat.alpha_threshold = 0.35
                bsdf.inputs['Roughness'].default_value = 0.52
                continue
            if 'material005' in found_path.lower() or 'material006' in found_path.lower():
                # Eyes: glossy cornea feel
                bsdf.inputs['Roughness'].default_value = 0.18
                bsdf.inputs['Specular'].default_value = 0.6
        else:
            bsdf.inputs['Base Color'].default_value = old_color

        mat.blend_method = 'OPAQUE'


def assign_capsule_fallback_weights(mesh_obj, arm_obj, only_unweighted=True):
    """Bulletproof smooth inverse-distance capsule weighting for any vertex Bone Heat missed."""
    bone_segs = []
    for b in arm_obj.data.bones:
        h = arm_obj.matrix_world @ b.head_local
        t = arm_obj.matrix_world @ b.tail_local
        vg = mesh_obj.vertex_groups.get(b.name) or mesh_obj.vertex_groups.new(name=b.name)
        bone_segs.append((b.name, vg, h, t))

    filled = 0
    for v in mesh_obj.data.vertices:
        if only_unweighted:
            tot = sum(g.weight for g in v.groups)
            if tot > 0.05:
                continue
        p = mesh_obj.matrix_world @ v.co
        dists = []
        for bname, vg, h, t in bone_segs:
            ab = t - h
            ab_len2 = ab.length_squared
            if ab_len2 < 1e-8:
                d = (p - h).length
            else:
                u = max(0.0, min(1.0, (p - h).dot(ab) / ab_len2))
                closest = h + ab * u
                d = (p - closest).length
            dists.append((d, vg))
        dists.sort(key=lambda x: x[0])
        top = dists[:3]
        inv = [1.0 / ((d + 0.012) ** 3) for d, _ in top]
        s_inv = sum(inv)
        for (_, vg), w in zip(top, inv):
            wn = w / s_inv
            if wn > 0.01:
                vg.add([v.index], wn, 'REPLACE')
        filled += 1
    if filled:
        log(f'  Capsule fallback weighted {filled} vertices on {mesh_obj.name}')


import heapq
from collections import defaultdict


def transfer_weights_from_body(src_body, dst_dress):
    """Copy exact vertex weights from body -> dress (Nearest Face Interpolated) so dress NEVER clips through skin!"""
    dst_dress.vertex_groups.clear()
    for vg in src_body.vertex_groups:
        dst_dress.vertex_groups.new(name=vg.name)
    mod = dst_dress.modifiers.new('WeightTransfer', 'DATA_TRANSFER')
    mod.object = src_body
    mod.use_vert_data = True
    mod.data_types_verts = {'VGROUP_WEIGHTS'}
    mod.vert_mapping = 'POLYINTERP_NEAREST'
    clear_selection()
    dst_dress.select_set(True)
    bpy.context.view_layer.objects.active = dst_dress
    bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
    bpy.ops.object.modifier_apply(modifier=mod.name)


def clean_unpose_weights_geodesic(body_obj, dress_obj, arm_obj):
    """
    Use mesh-edge geodesic (Dijkstra) + anatomical masking on body_obj so:
      - Left Hand & Right Hand NEVER bleed into each other
      - Right/Left Breasts & Torso NEVER get pulled by UpperArmR/L
      - Left Leg & Right Leg NEVER bleed into each other
    Then transfer the exact cleaned weights from body_obj -> dress_obj via DATA_TRANSFER!
    """
    if not body_obj:
        return
    mesh = body_obj.data
    n_verts = len(mesh.vertices)
    adj = [[] for _ in range(n_verts)]
    for e in mesh.edges:
        a, b = e.vertices[0], e.vertices[1]
        d = (mesh.vertices[a].co - mesh.vertices[b].co).length
        adj[a].append((b, d))
        adj[b].append((a, d))

    bone_groups = {
        'Hips': 'TORSO', 'Spine': 'TORSO', 'Chest': 'TORSO', 'Neck': 'TORSO', 'Head': 'TORSO',
        'UpperArmL': 'ARM_L', 'ForearmL': 'ARM_L', 'HandL': 'ARM_L',
        'UpperArmR': 'ARM_R', 'ForearmR': 'ARM_R', 'HandR': 'ARM_R',
        'ThighL': 'LEG_L', 'ShinL': 'LEG_L', 'FootL': 'LEG_L',
        'ThighR': 'LEG_R', 'ShinR': 'LEG_R', 'FootR': 'LEG_R',
    }
    pq = []
    best_dist = [1e9] * n_verts
    best_region = [None] * n_verts

    # Seed TORSO cleanly across hips/spine/chest/breasts/neck/head, and seed ARMS at outer elbows & wrists!
    seed_points = [
        (arm_obj.data.bones['Hips'].head_local.lerp(arm_obj.data.bones['Hips'].tail_local, 0.5), 'TORSO'),
        (arm_obj.data.bones['Spine'].head_local.lerp(arm_obj.data.bones['Spine'].tail_local, 0.5), 'TORSO'),
        (arm_obj.data.bones['Chest'].head_local.lerp(arm_obj.data.bones['Chest'].tail_local, 0.5), 'TORSO'),
        (Vector((-0.075, -0.185, 0.115)), 'TORSO'),  # Right chest/breast explicitly seeded as TORSO!
        (Vector((+0.055, -0.185, 0.115)), 'TORSO'),  # Left chest/breast explicitly seeded as TORSO!
        (Vector((-0.015, -0.195, 0.215)), 'TORSO'),  # Upper sternum
        (arm_obj.data.bones['Neck'].head_local, 'TORSO'),
        (arm_obj.data.bones['Head'].head_local, 'TORSO'),
        # Arms seeded strictly at outer elbow & wrist (guaranteed inside arm mesh, zero chest contact!)
        (arm_obj.data.bones['UpperArmL'].tail_local, 'ARM_L'),
        (arm_obj.data.bones['ForearmL'].tail_local, 'ARM_L'),
        (arm_obj.data.bones['UpperArmR'].tail_local, 'ARM_R'),
        (arm_obj.data.bones['ForearmR'].tail_local, 'ARM_R'),
        # Legs seeded at mid-thigh, mid-shin, foot
        (arm_obj.data.bones['ThighL'].head_local.lerp(arm_obj.data.bones['ThighL'].tail_local, 0.55), 'LEG_L'),
        (arm_obj.data.bones['ShinL'].head_local.lerp(arm_obj.data.bones['ShinL'].tail_local, 0.5), 'LEG_L'),
        (arm_obj.data.bones['FootL'].head_local.lerp(arm_obj.data.bones['FootL'].tail_local, 0.5), 'LEG_L'),
        (arm_obj.data.bones['ThighR'].head_local.lerp(arm_obj.data.bones['ThighR'].tail_local, 0.55), 'LEG_R'),
        (arm_obj.data.bones['ShinR'].head_local.lerp(arm_obj.data.bones['ShinR'].tail_local, 0.5), 'LEG_R'),
        (arm_obj.data.bones['FootR'].head_local.lerp(arm_obj.data.bones['FootR'].tail_local, 0.5), 'LEG_R'),
    ]
    for pt, reg in seed_points:
        nearest = sorted(range(n_verts), key=lambda i: (mesh.vertices[i].co - pt).length_squared)[:4]
        for vi in nearest:
            if 0.0 < best_dist[vi]:
                best_dist[vi] = 0.0
                best_region[vi] = reg
                heapq.heappush(pq, (0.0, vi, reg))

    while pq:
        d, u, reg = heapq.heappop(pq)
        if d > best_dist[u] + 1e-9:
            continue
        for v, w in adj[u]:
            nd = d + w
            if nd < best_dist[v]:
                best_dist[v] = nd
                best_region[v] = reg
                heapq.heappush(pq, (nd, v, reg))

    region_allowed = {
        'TORSO': {'Hips', 'Spine', 'Chest', 'Neck', 'Head'},
        'ARM_L': {'Chest', 'UpperArmL', 'ForearmL', 'HandL'},
        'ARM_R': {'Chest', 'UpperArmR', 'ForearmR', 'HandR'},
        'LEG_L': {'Hips', 'ThighL', 'ShinL', 'FootL'},
        'LEG_R': {'Hips', 'ThighR', 'ShinR', 'FootR'},
    }
    bone_segs = {b.name: (b.head_local.copy(), b.tail_local.copy()) for b in arm_obj.data.bones}

    def nearest_allowed_bone(p, allowed):
        best_b, best_d = None, 1e9
        for bn in allowed:
            a, b = bone_segs[bn]
            ab = b - a
            u = max(0.0, min(1.0, (p - a).dot(ab) / max(1e-8, ab.length_squared)))
            d = (p - (a + ab * u)).length
            if d < best_d:
                best_d, best_b = d, bn
        return best_b

    for v in mesh.vertices:
        reg = best_region[v.index] or 'TORSO'
        # Hard anatomical guard: breasts & central ribcage in prone pose are ALWAYS TORSO (never ARM_R / ARM_L!)
        if reg == 'ARM_R' and v.co.x > -0.158 and v.co.y > -0.245 and v.co.z > 0.030:
            reg = 'TORSO'
        elif reg == 'ARM_L' and v.co.x < 0.118 and v.co.y > -0.245 and v.co.z > 0.030:
            reg = 'TORSO'
        allowed = region_allowed[reg]
        for vg in body_obj.vertex_groups:
            if vg.name not in allowed:
                vg.remove([v.index])
        if sum(g.weight for g in v.groups) < 0.05:
            bn = nearest_allowed_bone(v.co, allowed)
            vg = body_obj.vertex_groups.get(bn)
            if vg:
                vg.add([v.index], 1.0, 'REPLACE')

    clear_selection()
    body_obj.select_set(True)
    bpy.context.view_layer.objects.active = body_obj
    bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
    bpy.ops.object.vertex_group_smooth(group_select_mode='ALL', factor=0.35, repeat=3, expand=0.0)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
    bpy.ops.object.mode_set(mode='OBJECT')

    # Transfer exact cleaned body weights -> dress, then strictly strip arm/forearm/hand bleed from dress bodice!
    if dress_obj:
        transfer_weights_from_body(body_obj, dress_obj)
        forbidden_dress = {'ForearmL', 'HandL', 'ForearmR', 'HandR', 'ThighL', 'ShinL', 'FootL', 'ThighR', 'ShinR', 'FootR'}
        for v in dress_obj.data.vertices:
            for vg in dress_obj.vertex_groups:
                if vg.name in forbidden_dress:
                    vg.remove([v.index])
                # Only actual short-sleeve caps (outer shoulder, z > 0.185) may have UpperArm weight; bodice/chest = 100% torso!
                elif vg.name == 'UpperArmR' and not (v.co.x < -0.115 and v.co.z > 0.185 and v.co.y < -0.12):
                    vg.remove([v.index])
                elif vg.name == 'UpperArmL' and not (v.co.x > 0.095 and v.co.z > 0.185 and v.co.y < -0.12):
                    vg.remove([v.index])
            if sum(g.weight for g in v.groups) < 0.05:
                vg_name = 'Chest' if v.co.y < -0.08 else ('Spine' if v.co.y < 0.05 else 'Hips')
                vg = dress_obj.vertex_groups.get(vg_name)
                if vg:
                    vg.add([v.index], 1.0, 'REPLACE')
        clear_selection()
        dress_obj.select_set(True)
        bpy.context.view_layer.objects.active = dress_obj
        bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
        bpy.ops.object.vertex_group_smooth(group_select_mode='ALL', factor=0.35, repeat=2, expand=0.0)
        bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
        bpy.ops.object.mode_set(mode='OBJECT')
    log('Applied geodesic limb-isolated weight mask + clean bodice-safe body->dress DATA_TRANSFER.')


def bind_with_heat_and_fallback(mesh_obj, arm_obj, merge_dist=0.00001, preserve_volume=False):
    """Clean exact-duplicate verts, scale 10x for reliable Bone Heat, and fill any missed verts via capsule fallback."""
    clear_selection()
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=merge_dist)
    bpy.ops.object.mode_set(mode='OBJECT')

    # Temporarily scale 10x around origin so Blender's Bone Heat solver never fails on small meshes
    mesh_obj.scale = (10.0, 10.0, 10.0)
    arm_obj.scale = (10.0, 10.0, 10.0)
    bpy.context.view_layer.update()

    clear_selection()
    mesh_obj.select_set(True)
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')

    arm_obj.scale = (1.0, 1.0, 1.0)
    mesh_obj.scale = (1.0, 1.0, 1.0)
    mesh_obj.location = (0.0, 0.0, 0.0)
    mesh_obj.rotation_euler = (0.0, 0.0, 0.0)
    mesh_obj.matrix_parent_inverse = Matrix.Identity(4)
    bpy.context.view_layer.update()

    for mod in mesh_obj.modifiers:
        if mod.type == 'ARMATURE':
            mod.use_deform_preserve_volume = preserve_volume

    assign_capsule_fallback_weights(mesh_obj, arm_obj, only_unweighted=True)


def stage1_unpose_to_tpose():
    """Convert the prone-pose meshes into a clean standing T-Pose and apply deformation."""
    log('Stage 1: Measuring prone pose & building UnposeRig...')

    # Delete stray/empty objects
    for name in ['Camera', 'varina.017', 'varina.025']:
        o = bpy.data.objects.get(name)
        if o:
            bpy.data.objects.remove(o, do_unlink=True)

    # Categorize meshes
    head_rigid_names = {'varina.005', 'varina.006', 'varina.007', 'varina.008', 'varina.009', 'varina.010', 'varina.018', 'varina.020', 'varina.021'}
    neck_rigid_names = {'varina.022', 'varina.023'}
    deform_names = {'varina.015', 'varina.024'}

    mesh_objs = [o for o in bpy.data.objects if o.type == 'MESH' and len(o.data.vertices) > 0]

    # Bake world transforms into vertices so all coordinates are pure world space
    bpy.ops.object.mode_set(mode='OBJECT')
    for o in mesh_objs:
        if o.data.shape_keys:
            o.shape_key_clear()
        mw = o.matrix_world.copy()
        o.data.transform(mw)
        o.matrix_world = Matrix.Identity(4)

    # Measure key landmarks from baked vertices
    eye1 = obj_world_center(bpy.data.objects['varina.005'])  # right eye (-X side)
    eye2 = obj_world_center(bpy.data.objects['varina.006'])  # left eye (+X side)
    choker = obj_world_center(bpy.data.objects['varina.022'])
    eyes_mid = (eye1 + eye2) * 0.5
    # Estimate head center slightly behind eyes_mid along neck->eyes
    head_ctr = Vector((
        eyes_mid.x - 0.025,
        eyes_mid.y + 0.045,
        eyes_mid.z + 0.015
    ))

    # Build precision prone-pose UnposeRig matching the exact limb centerlines measured earlier
    arm_data = bpy.data.armatures.new('UnposeRig_Data')
    arm_obj = bpy.data.objects.new('UnposeRig', arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode='EDIT')

    eb = arm_data.edit_bones

    def add_bone(name, head, tail, parent=None, connect=False):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        if parent:
            b.parent = eb[parent]
            b.use_connect = connect
        return b

    # Spine chain (from prone pelvis -> waist -> chest -> neck -> head)
    p_hips = Vector((-0.070, 0.115, 0.125))
    p_spine = Vector((-0.055, -0.025, 0.118))
    p_chest = Vector((-0.015, -0.175, 0.205))
    p_neck = Vector((choker.x - 0.005, choker.y + 0.005, choker.z - 0.010))
    p_head_base = Vector((choker.x - 0.008, choker.y - 0.010, choker.z + 0.040))
    p_head_top = Vector((head_ctr.x - 0.015, head_ctr.y - 0.010, head_ctr.z + 0.115))

    add_bone('Hips', p_hips, p_spine)
    add_bone('Spine', p_spine, p_chest, 'Hips', True)
    add_bone('Chest', p_chest, p_neck, 'Spine', True)
    add_bone('Neck', p_neck, p_head_base, 'Chest', True)
    add_bone('Head', p_head_base, p_head_top, 'Neck', True)

    # Right Arm (-X side in prone pose — placed strictly along outer right arm centerline, clear of chest!)
    p_sh_r = Vector((-0.142, -0.212, 0.245))
    p_el_r = Vector((-0.162, -0.202, 0.068))
    p_wr_r = Vector((-0.055, -0.372, 0.048))
    p_hd_r = Vector((0.025, -0.455, 0.036))
    add_bone('UpperArmR', p_sh_r, p_el_r, 'Chest', False)
    add_bone('ForearmR', p_el_r, p_wr_r, 'UpperArmR', True)
    add_bone('HandR', p_wr_r, p_hd_r, 'ForearmR', True)

    # Left Arm (+X side in prone pose)
    p_sh_l = Vector((0.118, -0.222, 0.245))
    p_el_l = Vector((0.155, -0.205, 0.068))
    p_wr_l = Vector((0.125, -0.380, 0.048))
    p_hd_l = Vector((0.095, -0.475, 0.036))
    add_bone('UpperArmL', p_sh_l, p_el_l, 'Chest', False)
    add_bone('ForearmL', p_el_l, p_wr_l, 'UpperArmL', True)
    add_bone('HandL', p_wr_l, p_hd_l, 'ForearmL', True)

    # Right Leg (-X side in prone pose)
    p_hip_r = Vector((-0.145, 0.135, 0.115))
    p_kn_r = Vector((-0.221, 0.405, 0.065))
    p_an_r = Vector((-0.228, 0.455, 0.385))
    p_ft_r = Vector((-0.222, 0.585, 0.525))
    add_bone('ThighR', p_hip_r, p_kn_r, 'Hips', False)
    add_bone('ShinR', p_kn_r, p_an_r, 'ThighR', True)
    add_bone('FootR', p_an_r, p_ft_r, 'ShinR', True)

    # Left Leg (+X side in prone pose)
    p_hip_l = Vector((-0.010, 0.140, 0.115))
    p_kn_l = Vector((-0.040, 0.402, 0.072))
    p_an_l = Vector((-0.055, 0.270, 0.405))
    p_ft_l = Vector((-0.068, 0.295, 0.540))
    add_bone('ThighL', p_hip_l, p_kn_l, 'Hips', False)
    add_bone('ShinL', p_kn_l, p_an_l, 'ThighL', True)
    add_bone('FootL', p_an_l, p_ft_l, 'ShinL', True)

    bpy.ops.object.mode_set(mode='OBJECT')

    # Parent body & dress with clean Bone Heat (exact seam merge + 10x scale + LBS to avoid chest ballooning!)
    for name in deform_names:
        o = bpy.data.objects.get(name)
        if not o:
            continue
        bind_with_heat_and_fallback(o, arm_obj, merge_dist=0.00001, preserve_volume=False)

    # Parent rigid head/neck accessories strictly 100% to Head or Neck
    for o in mesh_objs:
        if o.name in head_rigid_names or o.name in neck_rigid_names:
            target_bone = 'Head' if o.name in head_rigid_names else 'Neck'
            o.vertex_groups.clear()
            vg = o.vertex_groups.new(name=target_bone)
            vg.add(list(range(len(o.data.vertices))), 1.0, 'REPLACE')
            mod = o.modifiers.new('Armature', 'ARMATURE')
            mod.object = arm_obj
            mod.use_deform_preserve_volume = False
            o.parent = arm_obj

    # Strictly isolate limbs via mesh-edge geodesic Dijkstra (zero cross-hand / arm-to-chest bleed!)
    clean_unpose_weights_geodesic(bpy.data.objects.get('varina.015'), bpy.data.objects.get('varina.024'), arm_obj)

    # Enter Pose Mode and align every bone parent-to-child into a clean Standing T-Pose!
    # Convention: +Z = UP, -Y = FORWARD (facing camera in front view, exports to +Z forward in Three.js),
    #             -X = anatomical RIGHT, +X = anatomical LEFT.
    clear_selection()
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode='POSE')

    for pb in arm_obj.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = Quaternion()

    def align_bone_world(bone_name, target_dir, target_roll_axis=None, target_roll_dir=None):
        """Rotate pose bone so its world tail-head direction matches target_dir exactly."""
        bpy.context.view_layer.update()
        pb = arm_obj.pose.bones[bone_name]
        cur_dir = (pb.tail - pb.head).normalized()
        tgt = Vector(target_dir).normalized()
        dq = cur_dir.rotation_difference(tgt)

        # Apply world delta quaternion in bone's local pose space
        # M_world_new = dq @ M_world_cur  =>  M_local_delta = M_cur^-1 @ dq @ M_cur
        m_cur = pb.matrix.to_3x3().normalized()
        q_local = (m_cur.inverted() @ dq.to_matrix() @ m_cur).to_quaternion()
        pb.rotation_quaternion = pb.rotation_quaternion @ q_local
        bpy.context.view_layer.update()

        # Optional twist alignment around bone's Y axis (e.g., so face/hips face -Y cleanly)
        if target_roll_axis is not None and target_roll_dir is not None:
            m_now = pb.matrix.to_3x3().normalized()
            y_axis = m_now.col[1].normalized()
            cur_ax = (m_now @ Vector(target_roll_axis)).normalized()
            # Project both onto plane perpendicular to y_axis
            cur_p = (cur_ax - y_axis * cur_ax.dot(y_axis))
            tgt_p = (Vector(target_roll_dir) - y_axis * Vector(target_roll_dir).dot(y_axis))
            if cur_p.length > 1e-4 and tgt_p.length > 1e-4:
                cur_p.normalize()
                tgt_p.normalize()
                ang = cur_p.angle(tgt_p)
                if cur_p.cross(tgt_p).dot(y_axis) < 0:
                    ang = -ang
                twist_q = Quaternion(Vector((0, 1, 0)), ang)
                pb.rotation_quaternion = pb.rotation_quaternion @ twist_q
                bpy.context.view_layer.update()

    # 1. Straighten Hips -> Spine -> Chest -> Neck -> Head upright along +Z, facing -Y
    # In prone pose, Hips local +Z (or dorsal side) points roughly +Z, front points -Z.
    # After tilting Hips from -Y to +Z, front faces -Y!
    align_bone_world('Hips', (0, 0, 1))
    # Ensure hips left-to-right axis (HipR -> HipL) aligns with +X
    bpy.context.view_layer.update()
    hip_r_pos = arm_obj.pose.bones['ThighR'].head.copy()
    hip_l_pos = arm_obj.pose.bones['ThighL'].head.copy()
    lr_vec = (hip_l_pos - hip_r_pos)
    lr_vec.z = 0
    if lr_vec.length > 1e-4:
        lr_vec.normalize()
        ang_z = lr_vec.angle(Vector((1, 0, 0)))
        if lr_vec.cross(Vector((1, 0, 0))).z < 0:
            ang_z = -ang_z
        pb_h = arm_obj.pose.bones['Hips']
        m_cur = pb_h.matrix.to_3x3().normalized()
        dq = Quaternion(Vector((0, 0, 1)), ang_z)
        pb_h.rotation_quaternion = pb_h.rotation_quaternion @ (m_cur.inverted() @ dq.to_matrix() @ m_cur).to_quaternion()
        bpy.context.view_layer.update()

    align_bone_world('Spine', (0, 0, 1))
    align_bone_world('Chest', (0, 0, 1))
    align_bone_world('Neck', (0, 0, 1))
    align_bone_world('Head', (0, 0, 1))

    # Level Head so eyes face straight forward (-Y) with zero head tilt
    bpy.context.view_layer.update()
    pb_head = arm_obj.pose.bones['Head']
    m_head_delta = pb_head.matrix @ pb_head.bone.matrix_local.inverted()
    e1_now = m_head_delta @ eye1
    e2_now = m_head_delta @ eye2
    eye_lr = (e2_now - e1_now).normalized()
    # Rotate head around world Z & Y so eye_lr aligns with +X (left eye at +X, right eye at -X)
    dq_eye = eye_lr.rotation_difference(Vector((1, 0, 0)))
    m_cur = pb_head.matrix.to_3x3().normalized()
    pb_head.rotation_quaternion = pb_head.rotation_quaternion @ (m_cur.inverted() @ dq_eye.to_matrix() @ m_cur).to_quaternion()
    bpy.context.view_layer.update()

    # 2. Extend Arms into a TRUE horizontal T-Pose!
    align_bone_world('UpperArmR', (-1.0, 0.0, 0.0))
    align_bone_world('ForearmR', (-1.0, 0.0, 0.0))
    align_bone_world('HandR', (-1.0, 0.0, 0.0))

    align_bone_world('UpperArmL', (1.0, 0.0, 0.0))
    align_bone_world('ForearmL', (1.0, 0.0, 0.0))
    align_bone_world('HandL', (1.0, 0.0, 0.0))

    # 3. Straighten Legs vertically downward (-Z) and plant Feet flat pointing forward (-Y)
    align_bone_world('ThighR', (-0.03, 0.0, -1.0))
    align_bone_world('ShinR', (0.0, 0.0, -1.0))
    align_bone_world('FootR', (0.0, -0.96, -0.28))

    align_bone_world('ThighL', (0.03, 0.0, -1.0))
    align_bone_world('ShinL', (0.0, 0.0, -1.0))
    align_bone_world('FootL', (0.0, -0.96, -0.28))

    bpy.ops.object.mode_set(mode='OBJECT')

    # Apply the UnposeRig armature modifier permanently on every mesh!
    for o in mesh_objs:
        clear_selection()
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        for mod in list(o.modifiers):
            if mod.type == 'ARMATURE':
                bpy.ops.object.modifier_apply(modifier=mod.name)
        o.parent = None
        o.vertex_groups.clear()

    # Remove temporary UnposeRig
    bpy.data.objects.remove(arm_obj, do_unlink=True)

    # Keep Dress separate from Body until AFTER Stage 2 weight transfer so Dress NEVER clips through skin!
    dress_obj = bpy.data.objects.get('varina.024')
    body_parts = [o for o in mesh_objs if o != dress_obj]
    clear_selection()
    for o in body_parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = bpy.data.objects['varina.015']
    bpy.ops.object.join()
    hero_mesh = bpy.context.view_layer.objects.active
    hero_mesh.name = 'valkyrie_barbie'
    hero_mesh.data.name = 'valkyrie_barbie_mesh'

    # Apply subtle corrective smooth (3 iterations) on body & dress to erase knee/elbow/hip unpose creases
    for obj in [hero_mesh, dress_obj]:
        if not obj:
            continue
        clear_selection()
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        sm = obj.modifiers.new('SmoothPolish', 'SMOOTH')
        sm.factor = 0.28
        sm.iterations = 3
        bpy.ops.object.modifier_apply(modifier=sm.name)

    # Give Dress a tiny +0.005m outward clearance along vertex normals so skin NEVER pokes through!
    if dress_obj:
        dress_obj.data.update()
        for v in dress_obj.data.vertices:
            v.co += v.normal * 0.005
        dress_obj.data.update()

    # Normalize height to TARGET_HEIGHT (1.74m), standing on Z = 0, centered on X = 0, Y = 0
    vs = [v.co for v in hero_mesh.data.vertices]
    min_z = min(v.z for v in vs)
    max_z = max(v.z for v in vs)
    cur_h = max(0.01, max_z - min_z)
    scale_f = TARGET_HEIGHT / cur_h

    mid_vs = [v for v in vs if min_z + cur_h * 0.35 <= v.z <= min_z + cur_h * 0.72]
    cx = sum(v.x for v in mid_vs) / max(1, len(mid_vs))
    cy = sum(v.y for v in mid_vs) / max(1, len(mid_vs))

    for obj in [hero_mesh, dress_obj]:
        if not obj:
            continue
        for v in obj.data.vertices:
            v.co.x = (v.co.x - cx) * scale_f
            v.co.y = (v.co.y - cy) * scale_f
            v.co.z = (v.co.z - min_z) * scale_f
        obj.data.update()
        for p in obj.data.polygons:
            p.use_smooth = True

    # Clean up hidden inner-dress torso/chest skin faces while keeping BOTH horizontal T-pose arms 100% intact!
    # In true horizontal T-Pose (1.74m), arms sit at z in [1.36, 1.50] for |x| > 0.16.
    # Dress bodice covers z in [0.91, 1.32] inside |x| < 0.22 (and any stray right-breast skin hangs below z < 1.345!).
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(hero_mesh.data)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    to_del = []
    for f in bm.faces:
        c = f.calc_center_median()
        if (0.91 <= c.z <= 1.315 and abs(c.x) < 0.22) or (1.12 <= c.z <= 1.315 and -0.40 < c.x < -0.14):
            to_del.append(f)
    if to_del:
        bmesh.ops.delete(bm, geom=to_del, context='FACES')
        log(f'Removed {len(to_del)} hidden inner-dress torso/chest faces while keeping arms 100% intact!')
    bm.to_mesh(hero_mesh.data)
    bm.free()
    hero_mesh.data.update()

    log(f'Stage 1 complete: T-Pose mesh normalized to {TARGET_HEIGHT:.2f}m ({len(hero_mesh.data.vertices)} body verts)')
    return hero_mesh, dress_obj


def stage2_build_game_rig_and_anims(hero_mesh, dress_obj):
    """Build God Wars' exact 17-bone HeroAnim skeleton ('valkyrie_Rig'), clean weights, and 60 FPS animations."""
    log('Stage 2: Building production 17-bone valkyrie_Rig & 60 FPS animations...')

    vs = [v.co for v in hero_mesh.data.vertices]
    max_z = max(v.z for v in vs)
    min_x = min(v.x for v in vs)
    max_x = max(v.x for v in vs)

    # Measure arm Z level from outermost arm vertices (|x| > 0.30)
    arm_r_vs = [v for v in vs if v.x < -0.30]
    arm_l_vs = [v for v in vs if v.x > 0.30]
    sh_z = max_z * 0.805
    wr_r_x = min_x * 0.82 if arm_r_vs else -0.62
    wr_l_x = max_x * 0.82 if arm_l_vs else 0.62
    wr_r_z = (sum(v.z for v in arm_r_vs if v.x < wr_r_x * 0.85) / max(1, sum(1 for v in arm_r_vs if v.x < wr_r_x * 0.85))) if arm_r_vs else sh_z - 0.10
    wr_l_z = (sum(v.z for v in arm_l_vs if v.x > wr_l_x * 0.85) / max(1, sum(1 for v in arm_l_vs if v.x > wr_l_x * 0.85))) if arm_l_vs else sh_z - 0.10
    arm_y = (sum(v.y for v in (arm_r_vs + arm_l_vs)) / max(1, len(arm_r_vs) + len(arm_l_vs))) if (arm_r_vs or arm_l_vs) else 0.01

    # Measure leg X centers around knee height (Z = 0.42..0.52)
    knee_r_vs = [v for v in vs if 0.40 <= v.z <= 0.54 and v.x < 0.0]
    knee_l_vs = [v for v in vs if 0.40 <= v.z <= 0.54 and v.x > 0.0]
    leg_rx = sum(v.x for v in knee_r_vs) / len(knee_r_vs) if knee_r_vs else -0.10
    leg_lx = sum(v.x for v in knee_l_vs) / len(knee_l_vs) if knee_l_vs else 0.10
    leg_y = sum(v.y for v in (knee_r_vs + knee_l_vs)) / max(1, len(knee_r_vs) + len(knee_l_vs)) if (knee_r_vs or knee_l_vs) else 0.0

    # Measure head center above 0.86 * max_z
    head_vs = [v for v in vs if v.z >= max_z * 0.86]
    head_x = sum(v.x for v in head_vs) / max(1, len(head_vs))
    head_y = sum(v.y for v in head_vs) / max(1, len(head_vs))

    # Build 17-bone Armature matching js/anim.js HeroAnim contract 100%
    arm_data = bpy.data.armatures.new('valkyrie_Rig')
    arm_obj = bpy.data.objects.new('valkyrie_Rig', arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode='EDIT')

    eb = arm_data.edit_bones

    def mk(name, head, tail, parent=None, connect=False):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        b.roll = 0.0
        if parent:
            b.parent = eb[parent]
            b.use_connect = connect
        return b

    z_hips = max_z * 0.525
    z_spine = max_z * 0.605
    z_chest = max_z * 0.705
    z_neck = max_z * 0.815
    z_head = max_z * 0.855
    z_top = max_z * 0.995

    mk('Hips',  (0.0, 0.0, z_hips),   (0.0, 0.0, z_spine))
    mk('Spine', (0.0, 0.0, z_spine),  (0.0, 0.0, z_chest), 'Hips', True)
    mk('Chest', (0.0, 0.0, z_chest),  (0.0, 0.0, z_neck), 'Spine', True)
    mk('Neck',  (0.0, 0.0, z_neck),   (0.0, 0.0, z_head), 'Chest', True)
    mk('Head',  (0.0, 0.0, z_head),   (0.0, 0.0, z_top), 'Neck', True)

    # Arms (Left = +X, Right = -X; js/anim.js auto-detects trigger arm on -X!)
    sh_x = 0.145
    el_lx = (sh_x + wr_l_x) * 0.5
    el_lz = (sh_z + wr_l_z) * 0.5
    mk('UpperArmL', (sh_x, arm_y, sh_z),    (el_lx, arm_y + 0.01, el_lz), 'Chest', False)
    mk('ForearmL',  (el_lx, arm_y + 0.01, el_lz), (wr_l_x, arm_y, wr_l_z), 'UpperArmL', True)
    mk('HandL',     (wr_l_x, arm_y, wr_l_z), (max_x * 0.99, arm_y, wr_l_z - 0.02), 'ForearmL', True)

    el_rx = (-sh_x + wr_r_x) * 0.5
    el_rz = (sh_z + wr_r_z) * 0.5
    mk('UpperArmR', (-sh_x, arm_y, sh_z),   (el_rx, arm_y + 0.01, el_rz), 'Chest', False)
    mk('ForearmR',  (el_rx, arm_y + 0.01, el_rz), (wr_r_x, arm_y, wr_r_z), 'UpperArmR', True)
    mk('HandR',     (wr_r_x, arm_y, wr_r_z), (min_x * 0.99, arm_y, wr_r_z - 0.02), 'ForearmR', True)

    # Legs (Left = +X, Right = -X; Feet point -Y forward)
    z_hip_j = max_z * 0.505
    z_knee = max_z * 0.275
    z_ankle = max_z * 0.055
    mk('ThighL', (leg_lx, leg_y, z_hip_j), (leg_lx, leg_y - 0.01, z_knee), 'Hips', False)
    mk('ShinL',  (leg_lx, leg_y - 0.01, z_knee), (leg_lx, leg_y + 0.01, z_ankle), 'ThighL', True)
    mk('FootL',  (leg_lx, leg_y + 0.01, z_ankle), (leg_lx, leg_y - 0.16, 0.01), 'ShinL', True)

    mk('ThighR', (leg_rx, leg_y, z_hip_j), (leg_rx, leg_y - 0.01, z_knee), 'Hips', False)
    mk('ShinR',  (leg_rx, leg_y - 0.01, z_knee), (leg_rx, leg_y + 0.01, z_ankle), 'ThighR', True)
    mk('FootR',  (leg_rx, leg_y + 0.01, z_ankle), (leg_rx, leg_y - 0.16, 0.01), 'ShinR', True)

    bpy.ops.object.mode_set(mode='OBJECT')

    # Bind hero_mesh to valkyrie_Rig with clean Bone Heat + LBS (matches Three.js WebGL SkinnedMesh 1:1!)
    bind_with_heat_and_fallback(hero_mesh, arm_obj, merge_dist=0.00001, preserve_volume=False)

    # Strict T-pose torso vs arm isolation so dropping arms from T-pose NEVER pulls chest/breasts/dress!
    arm_l_bones = {'UpperArmL', 'ForearmL', 'HandL'}
    arm_r_bones = {'UpperArmR', 'ForearmR', 'HandR'}
    torso_idx = [v.index for v in hero_mesh.data.vertices if abs(v.co.x) < 0.155 and v.co.z >= z_hips - 0.05 and v.co.z < max_z * 0.845]
    for vg in hero_mesh.vertex_groups:
        if vg.name in arm_l_bones or vg.name in arm_r_bones:
            vg.remove(torso_idx)
    vg_chest = hero_mesh.vertex_groups.get('Chest')
    if vg_chest:
        for vi in torso_idx:
            if sum(g.weight for g in hero_mesh.data.vertices[vi].groups) < 0.05:
                vg_chest.add([vi], 1.0, 'REPLACE')
    left_arm_idx = [v.index for v in hero_mesh.data.vertices if v.co.x > 0.175 and v.co.z > z_hips]
    right_arm_idx = [v.index for v in hero_mesh.data.vertices if v.co.x < -0.175 and v.co.z > z_hips]
    for vg in hero_mesh.vertex_groups:
        if vg.name not in (arm_l_bones | {'Chest'}):
            vg.remove(left_arm_idx)
        if vg.name not in (arm_r_bones | {'Chest'}):
            vg.remove(right_arm_idx)
    # Guarantee ZERO unweighted arm/hand vertices (prevents any single-vertex spike during walk/run!)
    for idx_list, side_bones in [(left_arm_idx, ['UpperArmL', 'ForearmL', 'HandL']), (right_arm_idx, ['UpperArmR', 'ForearmR', 'HandR'])]:
        for vi in idx_list:
            v = hero_mesh.data.vertices[vi]
            if sum(g.weight for g in v.groups) < 0.05:
                # Pick nearest bone along the arm
                best_bn = min(side_bones, key=lambda bn: (v.co - arm_obj.data.bones[bn].head_local.lerp(arm_obj.data.bones[bn].tail_local, 0.5)).length_squared)
                vg = hero_mesh.vertex_groups.get(best_bn)
                if vg:
                    vg.add([vi], 1.0, 'REPLACE')

    # Smooth weights gently across joints BEFORE locking Head so face/eyes/chin stay 100% rigid!
    clear_selection()
    hero_mesh.select_set(True)
    bpy.context.view_layer.objects.active = hero_mesh
    bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
    bpy.ops.object.vertex_group_smooth(group_select_mode='ALL', factor=0.35, repeat=3, expand=0.0)
    bpy.ops.object.mode_set(mode='OBJECT')

    # Lock ENTIRE head/face/chin/choker/eyes/hair above lower neck (z >= 0.822 * max_z AND inside head X < 0.18!) strictly 100% to Head!
    vg_head = hero_mesh.vertex_groups.get('Head')
    if vg_head:
        head_idx = [v.index for v in hero_mesh.data.vertices if v.co.z >= max_z * 0.822 and abs(v.co.x) < 0.18]
        for vg in hero_mesh.vertex_groups:
            if vg.name != 'Head':
                vg.remove(head_idx)
        vg_head.add(head_idx, 1.0, 'REPLACE')

    clear_selection()
    hero_mesh.select_set(True)
    bpy.context.view_layer.objects.active = hero_mesh
    bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
    bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
    bpy.ops.object.mode_set(mode='OBJECT')

    # Bind dress_obj directly to valkyrie_Rig cleanly (only torso/hips/shoulder bones — ZERO forearm/hand/shin bleed!)
    if dress_obj:
        bind_with_heat_and_fallback(dress_obj, arm_obj, merge_dist=0.00001, preserve_volume=False)
        for v in dress_obj.data.vertices:
            for vg in dress_obj.vertex_groups:
                if vg.name in {'ForearmL', 'HandL', 'ForearmR', 'HandR', 'ShinL', 'FootL', 'ShinR', 'FootR', 'Head'}:
                    vg.remove([v.index])
                elif vg.name == 'UpperArmL' and v.co.x < 0.145:
                    vg.remove([v.index])
                elif vg.name == 'UpperArmR' and v.co.x > -0.145:
                    vg.remove([v.index])
            if sum(g.weight for g in v.groups) < 0.05:
                bn = 'Chest' if v.co.z >= z_chest else ('Spine' if v.co.z >= z_spine else 'Hips')
                vg = dress_obj.vertex_groups.get(bn)
                if vg:
                    vg.add([v.index], 1.0, 'REPLACE')
        clear_selection()
        dress_obj.select_set(True)
        bpy.context.view_layer.objects.active = dress_obj
        bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
        bpy.ops.object.vertex_group_smooth(group_select_mode='ALL', factor=0.35, repeat=3, expand=0.0)
        bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
        bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
        bpy.ops.object.mode_set(mode='OBJECT')

        # Join dress + body into single production mesh
        clear_selection()
        dress_obj.select_set(True)
        hero_mesh.select_set(True)
        bpy.context.view_layer.objects.active = hero_mesh
        bpy.ops.object.join()

    # Bake 60 FPS Biomechanical Animations (Idle, Walk, Run, Slide)
    bake_animations(arm_obj)
    return arm_obj


def bake_animations(arm_obj):
    """Bake 60 FPS Idle, Walk, Run, Slide actions using world-space rotation helper."""
    scn = bpy.context.scene
    scn.render.fps = 60

    clear_selection()
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode='POSE')

    rest_mats = {b.name: b.matrix_local.to_3x3().normalized() for b in arm_obj.data.bones}
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = 'QUATERNION'

    def reset_pose():
        for pb in arm_obj.pose.bones:
            pb.location = Vector((0, 0, 0))
            pb.rotation_quaternion = Quaternion()
            pb.scale = Vector((1, 1, 1))

    def set_world_rot(bname, rx=0.0, ry=0.0, rz=0.0):
        """Apply clean world-space XYZ Euler rotation relative to bone's own rest frame."""
        pb = arm_obj.pose.bones.get(bname)
        if not pb:
            return
        m_rest = rest_mats[bname]
        m_world = Euler((rx, ry, rz), 'XYZ').to_matrix()
        m_local = m_rest.inverted() @ m_world @ m_rest
        pb.rotation_quaternion = m_local.to_quaternion()

    def set_world_loc(bname, dx=0.0, dy=0.0, dz=0.0):
        pb = arm_obj.pose.bones.get(bname)
        if not pb:
            return
        m_rest = rest_mats[bname]
        pb.location = m_rest.inverted() @ Vector((dx, dy, dz))

    def record_action(name, total_frames, step, pose_fn):
        act = bpy.data.actions.new(name)
        arm_obj.animation_data_create()
        arm_obj.animation_data.action = act
        for f in range(0, total_frames + 1, step):
            scn.frame_set(f)
            t = (f % total_frames) / float(total_frames)
            reset_pose()
            pose_fn(t)
            for pb in arm_obj.pose.bones:
                pb.keyframe_insert(data_path='rotation_quaternion', frame=f)
                if pb.name == 'Hips':
                    pb.keyframe_insert(data_path='location', frame=f)
        # Smooth BEZIER AUTO_CLAMPED curves
        for fc in act.fcurves:
            for kp in fc.keyframe_points:
                kp.interpolation = 'BEZIER'
                kp.handle_left_type = 'AUTO_CLAMPED'
                kp.handle_right_type = 'AUTO_CLAMPED'
        # Push to NLA track so glTF exports all clips cleanly
        track = arm_obj.animation_data.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 0, act)
        strip.name = name
        arm_obj.animation_data.action = None
        return act

    # Note: In Blender facing -Y:
    #   +rx tilts top toward -Y (forward lean), swings hanging legs BACK (+Y), so -rx swings thigh FORWARD (-Y)!
    #   For shins (bending knee backward +Y): +rx bends knee backward!
    #   For arms in T-pose (UpperArmL along +X, UpperArmR along -X):
    #     dropping arms down to sides: UpperArmL ry = +1.18, UpperArmR ry = -1.18!

    def pose_idle(t):
        ph = t * math.tau
        breath = math.sin(ph)
        sway = math.sin(ph * 0.5)
        set_world_loc('Hips', sway * 0.012, 0.0, breath * 0.008)
        set_world_rot('Hips', 0.0, sway * 0.02, sway * 0.03)
        set_world_rot('Spine', 0.02 + breath * 0.015, 0.0, -sway * 0.02)
        set_world_rot('Chest', breath * 0.025, 0.0, -sway * 0.02)
        set_world_rot('Head', -0.02 - breath * 0.015, 0.0, sway * 0.04)
        # Relaxed arms down at sides (from T-pose -> natural A-idle)
        set_world_rot('UpperArmL', 0.04 + breath * 0.02, 1.15, 0.08)
        set_world_rot('ForearmL', -0.22, 0.0, 0.14)
        set_world_rot('HandL', 0.0, 0.0, 0.05)
        set_world_rot('UpperArmR', 0.04 + breath * 0.02, -1.15, -0.08)
        set_world_rot('ForearmR', -0.22, 0.0, -0.14)
        set_world_rot('HandR', 0.0, 0.0, -0.05)
        # Subtle weight-shift stance
        set_world_rot('ThighL', -0.02, -0.03, 0.02)
        set_world_rot('ShinL', 0.04, 0.0, 0.0)
        set_world_rot('FootL', -0.02, 0.0, 0.0)
        set_world_rot('ThighR', 0.02, 0.03, -0.02)
        set_world_rot('ShinR', 0.03, 0.0, 0.0)
        set_world_rot('FootR', -0.02, 0.0, 0.0)

    def pose_walk(t):
        ph = t * math.tau
        s = math.sin(ph)
        c = math.cos(ph)
        bob = abs(c) * 0.028 - 0.015
        set_world_loc('Hips', -s * 0.022, 0.0, bob)
        set_world_rot('Hips', 0.03, s * 0.045, s * 0.09)
        set_world_rot('Spine', 0.03, -s * 0.03, -s * 0.06)
        set_world_rot('Chest', 0.02, -s * 0.02, -s * 0.07)
        set_world_rot('Head', -0.04, 0.0, s * 0.05)

        # Left leg forward when s > 0 (-rx swings thigh forward -Y)
        th_l = -s * 0.42
        kn_l = max(0.04, -c * 0.55 + 0.14)
        ft_l = -th_l * 0.35 - kn_l * 0.35
        set_world_rot('ThighL', th_l, 0.0, 0.0)
        set_world_rot('ShinL', kn_l, 0.0, 0.0)
        set_world_rot('FootL', ft_l, 0.0, 0.0)

        # Right leg opposite phase
        th_r = s * 0.42
        kn_r = max(0.04, c * 0.55 + 0.14)
        ft_r = -th_r * 0.35 - kn_r * 0.35
        set_world_rot('ThighR', th_r, 0.0, 0.0)
        set_world_rot('ShinR', kn_r, 0.0, 0.0)
        set_world_rot('FootR', ft_r, 0.0, 0.0)

        # Counter-swinging arms (graceful feminine walk from true horizontal T-pose)
        set_world_rot('UpperArmL', s * 0.32, 1.28, 0.05)
        set_world_rot('ForearmL', -0.22 - max(0.0, -s) * 0.24, 0.0, 0.06)
        set_world_rot('UpperArmR', -s * 0.32, -1.28, -0.05)
        set_world_rot('ForearmR', -0.22 - max(0.0, s) * 0.24, 0.0, -0.06)

    def pose_run(t):
        ph = t * math.tau
        s = math.sin(ph)
        c = math.cos(ph)
        bob = abs(c) * 0.055 - 0.035
        set_world_loc('Hips', -s * 0.025, 0.0, bob)
        set_world_rot('Hips', 0.12, s * 0.05, s * 0.13)
        set_world_rot('Spine', 0.08, -s * 0.03, -s * 0.08)
        set_world_rot('Chest', 0.06, -s * 0.02, -s * 0.10)
        set_world_rot('Head', -0.14, 0.0, s * 0.06)

        th_l = -s * 0.72 - 0.08
        kn_l = max(0.08, -c * 0.95 + 0.38)
        ft_l = -th_l * 0.3 - kn_l * 0.35
        set_world_rot('ThighL', th_l, 0.0, 0.0)
        set_world_rot('ShinL', kn_l, 0.0, 0.0)
        set_world_rot('FootL', ft_l, 0.0, 0.0)

        th_r = s * 0.72 - 0.08
        kn_r = max(0.08, c * 0.95 + 0.38)
        ft_r = -th_r * 0.3 - kn_r * 0.35
        set_world_rot('ThighR', th_r, 0.0, 0.0)
        set_world_rot('ShinR', kn_r, 0.0, 0.0)
        set_world_rot('FootR', ft_r, 0.0, 0.0)

        set_world_rot('UpperArmL', s * 0.65, 1.12, 0.10)
        set_world_rot('ForearmL', -0.95, 0.0, 0.12)
        set_world_rot('UpperArmR', -s * 0.65, -1.12, -0.10)
        set_world_rot('ForearmR', -0.95, 0.0, -0.12)

    def pose_slide(t):
        set_world_loc('Hips', 0.0, 0.0, -0.45)
        set_world_rot('Hips', -0.42, 0.0, 0.18)
        set_world_rot('Spine', 0.15, 0.0, -0.10)
        set_world_rot('Chest', 0.12, 0.0, -0.12)
        set_world_rot('Head', 0.20, 0.0, 0.05)
        set_world_rot('ThighL', -1.05, 0.0, 0.05)
        set_world_rot('ShinL', 0.20, 0.0, 0.0)
        set_world_rot('ThighR', -0.45, 0.0, -0.15)
        set_world_rot('ShinR', 1.45, 0.0, 0.0)
        set_world_rot('UpperArmL', -0.35, 0.95, 0.15)
        set_world_rot('ForearmL', -0.65, 0.0, 0.0)
        set_world_rot('UpperArmR', 0.25, -1.05, -0.15)
        set_world_rot('ForearmR', -0.75, 0.0, 0.0)

    record_action('Idle', 120, 4, pose_idle)
    record_action('Walk', 60, 2, pose_walk)
    record_action('Run', 44, 2, pose_run)
    record_action('Slide', 30, 5, pose_slide)

    reset_pose()
    bpy.ops.object.mode_set(mode='OBJECT')
    log('Baked 60 FPS Idle, Walk, Run, Slide actions cleanly.')


def render_verifications(arm_obj, hero_mesh):
    """Render T-Pose (front/side/back) and Walk mid-stride for mandatory visual inspection."""
    if NO_RENDER:
        return
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    scn = bpy.context.scene
    scn.render.engine = 'BLENDER_EEVEE'
    scn.render.resolution_x = 640
    scn.render.resolution_y = 760
    scn.eevee.taa_render_samples = 24

    # Studio 3-point lighting
    lights = []
    for name, loc, en, col in [
        ('KeyL', (2.2, -2.8, 2.6), 420, (1.0, 0.96, 0.92)),
        ('FillL', (-2.4, -2.0, 1.8), 220, (0.88, 0.94, 1.0)),
        ('RimL', (0.0, 2.8, 2.4), 260, (1.0, 0.85, 0.95)),
    ]:
        ld = bpy.data.lights.new(name, 'POINT')
        ld.energy = en
        ld.color = col
        lo = bpy.data.objects.new(name, ld)
        lo.location = loc
        scn.collection.objects.link(lo)
        lights.append(lo)

    cam_d = bpy.data.cameras.new('VerifyCam')
    cam_d.lens = 50
    cam = bpy.data.objects.new('VerifyCam', cam_d)
    scn.collection.objects.link(cam)
    scn.camera = cam

    target = Vector((0.0, 0.0, TARGET_HEIGHT * 0.50))

    def snap(fname, cam_pos):
        cam.location = Vector(cam_pos)
        cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
        scn.render.filepath = os.path.join(PREVIEW_DIR, fname)
        bpy.ops.render.render(write_still=True)

    # 1. Rest T-Pose (front, side, back)
    arm_obj.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    snap('valk_tpose_front.png', (0.0, -3.1, 1.05))
    snap('valk_tpose_side.png', (3.0, -0.3, 1.05))
    snap('valk_tpose_back.png', (0.0, 3.1, 1.05))

    # 2. Walk cycle mid-stride (frame 15 of 60 = peak stride!) — disable NLA blending during single-clip preview!
    arm_obj.data.pose_position = 'POSE'
    walk_act = bpy.data.actions.get('Walk')
    if walk_act:
        arm_obj.animation_data.use_nla = False
        arm_obj.animation_data.action = walk_act
        scn.frame_set(15)
        bpy.context.view_layer.update()
        snap('valk_walk_stride.png', (1.9, -2.5, 1.05))
        arm_obj.animation_data.action = None
        arm_obj.animation_data.use_nla = True

    # Reset pose & clean temporary lights/cam before export
    arm_obj.data.pose_position = 'POSE'
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode='POSE')
    for pb in arm_obj.pose.bones:
        pb.location = Vector((0, 0, 0))
        pb.rotation_quaternion = Quaternion()
        pb.scale = Vector((1, 1, 1))
    bpy.ops.object.mode_set(mode='OBJECT')

    for o in lights + [cam]:
        bpy.data.objects.remove(o, do_unlink=True)


def export_assets(arm_obj, hero_mesh):
    """Save clean T-pose rigged .blend and export production .glb."""
    # Save .blend
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)
    log(f'Saved rigged T-Pose blend: {BLEND_OUT}')

    # Export GLB with exact God Wars flags
    clear_selection()
    arm_obj.select_set(True)
    hero_mesh.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.export_scene.gltf(
        filepath=GLB_OUT,
        export_format='GLB',
        export_yup=True,
        export_apply=False,
        use_selection=True,
        export_normals=True,
        export_texcoords=True,
        export_materials='EXPORT',
        export_skins=True,
        export_animations=True,
        export_nla_strips=True,
        export_bake_animation=True,
        export_image_format='JPEG',
    )
    sz_kb = os.path.getsize(GLB_OUT) / 1024.0
    log(f'Exported GLB: {GLB_OUT} ({sz_kb:.1f} KB)')


def main():
    log(f'Opening {BLEND_IN}...')
    bpy.ops.wm.open_mainfile(filepath=BLEND_IN)
    rebuild_materials_and_pack()
    hero_mesh, dress_obj = stage1_unpose_to_tpose()
    arm_obj = stage2_build_game_rig_and_anims(hero_mesh, dress_obj)
    render_verifications(arm_obj, hero_mesh)
    export_assets(arm_obj, hero_mesh)
    log('ALL DONE!')


if __name__ == '__main__':
    main()
