"""Real heels: bake a heel-up foot pose into the rest pose, lift the whole model so the soles touch the
floor again, then add a block heel under each boot. Run last, after every other part exists.
Blender coordinates: x = model's left, -y = front, z = up.
"""
import math

import bmesh
import bpy
from mathutils import Vector

import outfit_lib as L

HEEL_ANGLE = math.radians(15)


def _skinned_meshes(arm):
    return [o for o in bpy.data.objects if o.type == 'MESH' and not o.name.startswith('REF_')
            and any(m.type == 'ARMATURE' and m.object == arm for m in o.modifiers)]


def _bake_evaluated(objs):
    dg = bpy.context.evaluated_depsgraph_get()
    for o in objs:
        if o.data.shape_keys:          # only the face has shape keys, and the feet never move it
            continue
        eo = o.evaluated_get(dg)
        m = eo.to_mesh()
        coords = [v.co.copy() for v in m.vertices]
        eo.to_mesh_clear()
        if len(coords) != len(o.data.vertices):
            continue
        for v, c in zip(o.data.vertices, coords):
            v.co = c
        o.data.update()


def _world_min_z(objs):
    dg = bpy.context.evaluated_depsgraph_get()
    zmin = 1e9
    for o in objs:
        eo = o.evaluated_get(dg)
        m = eo.to_mesh()
        mw = eo.matrix_world
        for v in m.vertices:
            zmin = min(zmin, (mw @ v.co).z)
        eo.to_mesh_clear()
    return zmin


def apply_heels():
    arm = L.armature()
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='POSE')
    for tag in ('L', 'R'):
        foot = arm.pose.bones[f'J_Bip_{tag}_Foot']
        toe = arm.pose.bones[f'J_Bip_{tag}_ToeBase']
        foot.rotation_mode = toe.rotation_mode = 'XYZ'
        foot.rotation_euler = (HEEL_ANGLE, 0, 0)    # local x = world +x: toes go down, heel goes up
        toe.rotation_euler = (-HEEL_ANGLE, 0, 0)    # bend the toes back so the front of the sole stays flat
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.context.view_layer.update()
    meshes = _skinned_meshes(arm)
    _bake_evaluated(meshes)
    # make that pose the new rest pose (the meshes already hold the posed shape)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='POSE')
    bpy.ops.pose.select_all(action='SELECT')
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.context.view_layer.update()

    # lift everything so the lowest point is on the floor again
    all_meshes = [o for o in bpy.data.objects if o.type == 'MESH' and not o.name.startswith('REF_')]
    lift = -_world_min_z(all_meshes)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    for eb in arm.data.edit_bones:
        eb.head.z += lift
        eb.tail.z += lift
    bpy.ops.object.mode_set(mode='OBJECT')
    for o in meshes:
        if o.parent_type != 'OBJECT':
            continue
        if o.data.shape_keys:
            for kb in o.data.shape_keys.key_blocks:
                for d in kb.data:
                    d.co.z += lift
        else:
            for v in o.data.vertices:
                v.co.z += lift
        o.data.update()
    bpy.context.view_layer.update()
    print('HEELS: lifted model by', round(lift, 4))
    made = [block_heel(arm, 'L', 1), block_heel(arm, 'R', -1)]
    return made, lift


def block_heel(arm, tag, side, inset=0.04):
    """Pink block under the raised heel. Its outline is the back part of the sole's footprint (all the way to
    the sole's rear edge); its top follows the sole's underside, so there is no gap and nothing overhangs."""
    from parts_top import bvh_of
    sole = bpy.data.objects[f'Limb_Sole_{tag}']
    bvh = bvh_of(sole)
    mw = sole.matrix_world
    pts = [mw @ v.co for v in sole.data.vertices]
    foot = arm.data.bones[f'J_Bip_{tag}_Foot']
    ankle = arm.matrix_world @ foot.head_local
    cut = ankle.y - 0.004                      # front face of the heel block
    back = [p for p in pts if p.y > cut]
    if not back:
        return None
    cx = sum(p.x for p in back) / len(back)
    cy = (cut + max(p.y for p in back)) / 2
    # true outline of the heel part of the sole: farthest point per angle bin (radial, so corners do not overshoot)
    from parts_top import fill_ring, smooth_ring
    n = 40
    radial = [0.0] * n
    for p in back:
        a = math.atan2(p.y - cy, p.x - cx) % (2 * math.pi)
        k = int(a / (2 * math.pi) * n) % n
        radial[k] = max(radial[k], math.hypot(p.x - cx, p.y - cy))
    radial = smooth_ring(fill_ring(radial, [r > 0 for r in radial]), 1)
    ring = []
    for k in range(n):
        a = 2 * math.pi * (k + 0.5) / n
        r = max(0.006, radial[k] * (1 - inset))
        ring.append(Vector((cx + r * math.cos(a), max(cut, cy + r * math.sin(a)), 0.0)))

    def underside(q):
        hit = bvh.ray_cast(Vector((q.x, q.y, -0.05)), Vector((0, 0, 1)), 0.5)
        return hit[0].z if hit[0] is not None else None
    tops = [underside(q) for q in ring]
    known = [t for t in tops if t is not None]
    fallback = min(known) if known else 0.03
    tops = [(t if t is not None else fallback) + 0.003 for t in tops]   # tuck slightly into the sole
    mb = L.MeshBuilder(f'Limb_Heel_{tag}')
    centre = Vector((cx, cy, 0.0))
    for k in range(n):
        q0, q1 = ring[k], ring[(k + 1) % n]
        b0 = centre + (q0 - centre) * 0.975
        b1 = centre + (q1 - centre) * 0.975
        t0 = Vector((q0.x, q0.y, tops[k]))
        t1 = Vector((q1.x, q1.y, tops[(k + 1) % n]))
        mb.add_face([b0, b1, t1, t0], 'pink_shoe', outline=0.0010)
        mb.add_face([centre, b1, b0], 'pink_dark', outline=0.0010)
    obj = mb.build()
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    g = obj.vertex_groups.new(name=f'J_Bip_{tag}_Foot')
    g.add(list(range(len(obj.data.vertices))), 1.0, 'REPLACE')
    obj.parent = arm
    am = obj.modifiers.new('Armature', 'ARMATURE')
    am.object = arm
    return obj
