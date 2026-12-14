"""Stage 5: finishing touches — drop earrings, cheek blush and extra facial expressions."""
import math

import bmesh
import bpy
from mathutils import Vector

import outfit_lib as L


def build_earrings():
    head = L.armature().data.bones[L.human_bone('head')].head_local
    mb = L.MeshBuilder('Finish_Earrings')
    for s in (-1, 1):
        top = Vector((head.x + s * 0.094, head.y - 0.004, head.z + 0.010))

        def sphere(c, r, sx=1.0, sz=1.0):
            return lambda u, v: c + Vector((r * sx * math.sin(v * math.pi) * math.cos(u * 2 * math.pi),
                                            r * sx * math.sin(v * math.pi) * math.sin(u * 2 * math.pi),
                                            r * sz * math.cos(v * math.pi)))

        def torus(u, v, c=top):  # hook, in the side plane
            a, b = u * 2 * math.pi, v * 2 * math.pi
            r = 0.0040 + 0.0012 * math.cos(b)
            return c + Vector((0.0012 * math.sin(b), r * math.cos(a), r * math.sin(a)))
        mb.grid(16, 6, torus, lambda uc, vc: 'gold', outline=0)

        def chain(u, v, c=top):
            a = u * 2 * math.pi
            return c + Vector((0.0008 * math.cos(a), 0.0008 * math.sin(a), -0.004 - 0.026 * v))
        mb.grid(6, 2, chain, lambda uc, vc: 'gold', outline=0)
        mb.grid(10, 8, sphere(top + Vector((0, 0, -0.034)), 0.0026), lambda uc, vc: 'gold', outline=0)
        mb.grid(14, 10, sphere(top + Vector((0, 0, -0.042)), 0.0058, 1.0, 1.35), lambda uc, vc: 'orange', outline=0.0005)
        mb.grid(14, 10, sphere(top + Vector((0, 0, -0.057)), 0.0064), lambda uc, vc: 'pearl', outline=0.0005)
    obj = mb.build()
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    L.parent_to_bone(obj, L.human_bone('head'))
    return obj


def build_finish(refs):
    made = [build_earrings(), build_blush()]
    add_expressions()
    return made


# ------------------------------------------------------------------ blush + extra expressions
def build_blush():
    """Two soft pink ellipses on the cheeks. Hidden in the rest shape (collapsed to a point),
    shown by the shape key 'Blush', which the expressions drive."""
    from parts_top import bvh_of
    face = bpy.data.objects['Face']
    bvh = bvh_of(face)
    mb = L.MeshBuilder('Finish_Blush')
    centres = []
    for s in (-1, 1):
        c0 = Vector((s * 0.043, -0.20, 1.425))
        hit = bvh.ray_cast(c0, Vector((0, 1, 0)), 0.4)
        centres.append(hit[0] if hit[0] is not None else Vector((s * 0.043, -0.05, 1.425)))
        NR, NA = 4, 24
        for i in range(NR):
            for k in range(NA):
                def pt(r, a, s=s):
                    q = Vector((s * 0.043 + 0.017 * r * math.cos(a), -0.20, 1.425 + 0.0085 * r * math.sin(a)))
                    h = bvh.ray_cast(q, Vector((0, 1, 0)), 0.4)
                    p = h[0] if h[0] is not None else q
                    n = h[1] if h[0] is not None else Vector((0, -1, 0))
                    return p + n * 0.0012
                r0, r1 = i / NR, (i + 1) / NR
                a0, a1 = 2 * math.pi * k / NA, 2 * math.pi * (k + 1) / NA
                key = 'blush_in' if i < NR - 1 else 'blush_out'
                mb.add_face([pt(r0, a0), pt(r1, a0), pt(r1, a1), pt(r0, a1)], key, outline=0,
                            alpha=0.42 if i < NR - 1 else 0.22, color='#f27a8e')
    obj = mb.build(merge=1e-7)
    me = obj.data
    # rest shape: every vertex pulled into its cheek centre (invisible); key 'Blush' = full ellipses
    obj.shape_key_add(name='Basis')
    full = obj.shape_key_add(name='Blush', from_mix=False)
    for v, kv in zip(me.vertices, full.data):
        kv.co = v.co.copy()
    basis = me.shape_keys.key_blocks['Basis']
    for v in basis.data:
        c = min(centres, key=lambda c: (c - v.co).length)
        v.co = c.copy()
    L.parent_to_bone(obj, L.human_bone('head'))
    return obj


EXPRESSIONS = {
    # name: ([(mesh, shape key, weight)], blocks blink)
    'jito':      ([('Face', 'Fcl_EYE_Close', 0.52), ('Face', 'Fcl_BRW_Angry', 0.30), ('Face', 'Fcl_MTH_Neutral', 0.5)], True),
    'tere':      ([('Finish_Blush', 'Blush', 1.0), ('Face', 'Fcl_EYE_Joy', 0.45), ('Face', 'Fcl_BRW_Sorrow', 0.45),
                   ('Face', 'Fcl_MTH_Small', 0.6)], True),
    'doya':      ([('Face', 'Fcl_EYE_Close', 0.30), ('Face', 'Fcl_BRW_Angry', 0.35), ('Face', 'Fcl_MTH_Fun', 0.8)], True),
    'thinking':  ([('Face', 'Fcl_BRW_Sorrow', 0.55), ('Face', 'Fcl_EYE_Close', 0.12), ('Face', 'Fcl_MTH_Angry', 0.35),
                   ('Face', 'Fcl_MTH_Small', 0.3)], False),
    'winkSmile': ([('Face', 'Fcl_EYE_Close_R', 1.0), ('Face', 'Fcl_EYE_Joy_L', 0.35), ('Face', 'Fcl_BRW_Fun', 0.6),
                   ('Face', 'Fcl_MTH_Fun', 0.8)], True),
    'blush':     ([('Finish_Blush', 'Blush', 1.0)], False),
}


def add_expressions():
    arm = L.armature()
    ex = arm.data.vrm_addon_extension.vrm1.expressions
    for name, (binds, blocks_blink) in EXPRESSIONS.items():
        e = ex.custom.add()
        e.custom_name = name
        e.is_binary = False
        if blocks_blink:
            e.override_blink = 'block'
        for mesh, key, w in binds:
            b = e.morph_target_binds.add()
            b.node.mesh_object_name = mesh
            b.index = key
            b.weight = w
    print('EXPRESSIONS added', list(EXPRESSIONS))
