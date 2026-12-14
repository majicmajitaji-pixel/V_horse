"""Stage 5: finishing touches — drop earrings (gold hook and chain, orange drop, pearl)."""
import math

import bmesh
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
    return [build_earrings()]
