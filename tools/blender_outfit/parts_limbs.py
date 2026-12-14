"""Stage 4: hands and feet — white fingerless riding gloves with pink-trimmed wrist straps,
white ankle boots with pink platform soles, brown straps and gold buckles, and the sock stripes
recoloured to the design (white / green / white / brown).
Blender coordinates: x = model's left, -y = front, z = up. Rest pose is a T-pose (arms along x, palms down).
"""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Vector

import outfit_lib as L
from parts_top import (COL, bvh_of, fill_ring, grid_object, grid_texture, orient_from_axis, paint,
                       smooth_ring, textured_material)
from parts_lower import push_out

ARM_Y, ARM_Z = 0.025, 1.289


# ------------------------------------------------------------------ gloves
GLOVE_BONES = ('Hand', 'Index1', 'Middle1', 'Ring1', 'Little1', 'Thumb1', 'Thumb2')


def build_gloves():
    body = L.body_object()
    made = []
    for side, tag in ((1, 'L'), (-1, 'R')):
        names = {f'J_Bip_{tag}_{b}' for b in GLOVE_BONES}
        idx = {g.index for g in body.vertex_groups if g.name in names}
        me = body.data.copy()
        obj = bpy.data.objects.new(f'Limb_Glove_{tag}', me)
        bpy.context.scene.collection.objects.link(obj)
        obj.matrix_world = body.matrix_world.copy()
        for g in body.vertex_groups:
            obj.vertex_groups.new(name=g.name)
        if me.shape_keys:
            obj.shape_key_clear()
        w = [sum(g.weight for g in v.groups if g.group in idx) for v in me.vertices]
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.verts.ensure_lookup_table()
        kill = []
        for f in bm.faces:
            c = f.calc_center_median()
            covered = sum(w[v.index] for v in f.verts) / len(f.verts) > 0.45
            wrist = 0.505 < side * c.x < 0.548 and abs(c.z - ARM_Z) < 0.05
            if not ((covered or wrist) and side * c.x > 0.50):
                kill.append(f)
        bmesh.ops.delete(bm, geom=kill, context='FACES')
        # fingerless: cut the four fingers halfway along the first finger bone, and the thumb after its first bone
        bones = L.armature().data.bones
        k1 = min(side * bones[f'J_Bip_{tag}_{f}1'].head_local.x for f in ('Index', 'Middle', 'Ring', 'Little'))
        k2 = min(side * bones[f'J_Bip_{tag}_{f}2'].head_local.x for f in ('Index', 'Middle', 'Ring', 'Little'))
        cut = k1 + 0.45 * (k2 - k1)
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-6, plane_co=(side * cut, 0, 0), plane_no=(side, 0, 0), clear_outer=True)
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-6, plane_co=(side * 0.513, 0, 0), plane_no=(side, 0, 0), clear_inner=True)
        t2 = body.vertex_groups.get(f'J_Bip_{tag}_Thumb2')
        t3 = body.vertex_groups.get(f'J_Bip_{tag}_Thumb3')
        deform = bm.verts.layers.deform.active
        if deform and t2 is not None and t3 is not None:
            def avg(f, g):
                return sum(v[deform].get(g.index, 0.0) for v in f.verts) / len(f.verts)
            kill = [f for f in bm.faces if avg(f, t3) > 0.15 or avg(f, t2) > 0.55]
            bmesh.ops.delete(bm, geom=kill, context='FACES')
        bm.normal_update()
        for v in bm.verts:
            v.co += v.normal * 0.0016
        bm.to_mesh(me)
        bm.free()
        me.materials.clear()
        me.materials.append(L.mtoon('white', outline=0.0008))
        for p in me.polygons:
            p.material_index = 0
            p.use_smooth = True
        obj.parent = L.armature()
        am = obj.modifiers.new('Armature', 'ARMATURE')
        am.object = L.armature()
        made.append(obj)
        made.append(glove_cuff(side, tag))
    return made


def glove_cuff(side, tag, x0=0.508, x1=0.536, nphi=40, nt=6):
    """Wrist cuff: white band with pink edges, and a strap tab on the back of the hand."""
    body_bvh = bvh_of(L.body_object())
    up, front = Vector((0, 0, 1)), Vector((0, -1, 0))
    dirs = [up * math.cos(2 * math.pi * k / nphi) + front * math.sin(2 * math.pi * k / nphi) for k in range(nphi)]
    G = []
    for j in range(nt + 1):
        x = x0 + (x1 - x0) * j / nt
        o = Vector((side * x, ARM_Y, ARM_Z))
        row = []
        for d in dirs:
            hit = body_bvh.ray_cast(o, d, 0.08)
            r = (hit[0] - o).length if hit[0] is not None else 0.026
            bulge = 0.0035 + 0.0015 * math.sin(math.pi * j / nt)
            row.append(o + d * (r + bulge))
        G.append(row + [row[0]])

    def pattern(x, y, z, U, V):
        rgb = np.broadcast_to(COL['white'], x.shape + (3,)).copy()
        rgb = paint(rgb, (V < 0.18) | (V > 0.82), COL['pink'])
        return rgb
    _, img = grid_texture(G, 256, 64, pattern, f'Limb_Cuff_{tag}')
    cuff = grid_object(f'Limb_Cuff_{tag}', G, True, textured_material(f'Outfit_Cuff_{tag}', img, outline=0.0008))
    orient_from_axis(cuff, Vector((side * x0, ARM_Y, ARM_Z)), Vector((side * x1, ARM_Y, ARM_Z)))
    # strap tab across the back of the hand (top in the T-pose): pink border, white middle
    mb = L.MeshBuilder(f'Limb_CuffTab_{tag}')
    top_r = (G[nt // 2][0] - Vector((side * (x0 + x1) / 2, ARM_Y, ARM_Z))).length

    def tab(u, v, inset=0.0, lift=0.0):
        x = side * (x0 + 0.004 + (x1 - x0 + 0.012) * (inset + (1 - 2 * inset) * u))
        ang = (v - 0.5) * 0.9 * (1 - 2 * inset)
        r = top_r + 0.0018 + lift
        return Vector((x, ARM_Y - r * math.sin(ang), ARM_Z + r * math.cos(ang)))
    mb.grid(6, 6, tab, lambda uc, vc: 'pink', outline=0.0006)
    mb.grid(4, 4, lambda u, v: tab(u, v, 0.22, 0.0006), lambda uc, vc: 'white', outline=0)
    tabo = mb.build()
    L.orient_outward(tabo, Vector((side * (x0 + x1) / 2, ARM_Y, ARM_Z)))
    L.skin_from(cuff, L.body_object(), 0.1)
    L.skin_from(tabo, L.body_object(), 0.1)
    return _join([cuff, tabo], f'Limb_Cuff_{tag}')


def _join(objs, name):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    return o


# ------------------------------------------------------------------ boots
BOOT_TOP = 0.168
SOLE_Z = 0.020


def boot_grid(side, shoe_bvh, na=72, ne=40):
    """Rays from a point inside the foot; the rim is where the old shoe's surface reaches BOOT_TOP."""
    C = Vector((side * 0.077, 0.000, 0.060))

    def d_of(a, e):
        return Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))

    def cast(d):
        hit = shoe_bvh.ray_cast(C, d, 0.4)
        if hit[0] is None:
            return None
        return hit[0]
    angles = [2 * math.pi * i / na for i in range(na)]
    e_top = []
    for a in angles:
        lo, hi = 0.0, math.radians(88)
        for _ in range(22):
            mid = (lo + hi) / 2
            p = cast(d_of(a, mid))
            if p is not None and p.z < BOOT_TOP:
                lo = mid
            else:
                hi = mid
        e_top.append(lo)
    e_top = smooth_ring(e_top, 6)
    G = []
    e_bot = math.radians(-89)
    for j in range(ne + 1):
        t = j / ne
        row, valid = [], []
        for a, et in zip(angles, e_top):
            e = e_bot + (et - e_bot) * t
            p = cast(d_of(a, e))
            valid.append(p is not None)
            row.append((p - C).length if p is not None else 0.0)
        row = smooth_ring(fill_ring(row, valid), 1)
        G.append([C + d_of(a, e_bot + (et - e_bot) * t) * (r + 0.003) for a, et, r in zip(angles, e_top, row)])
    # The old VRoid boot had a raised heel, so its underside climbs toward the back. Square the lower boot off:
    # in each column, below the widest point (under 9 cm) the wall drops straight down and the underside is a
    # flat disc just inside the platform sole, so the sole can reach the whole footprint, heel included.
    ZB = 0.024
    for col in range(len(G[0])):
        rows = [G[j][col] for j in range(len(G))]
        rad = [math.hypot(p.x - C.x, p.y - C.y) for p in rows]
        low = [j for j in range(len(rows)) if rows[j].z < 0.09]
        if not low:
            continue
        jmax = max(low, key=lambda j: rad[j])
        if jmax < 2:
            continue
        R, zr = rad[jmax], rows[jmax].z
        d = Vector((rows[jmax].x - C.x, rows[jmax].y - C.y, 0)).normalized()
        for j in range(jmax):
            t = j / jmax
            if t < 0.5:
                r, z = R * (t / 0.5), ZB
            else:
                r, z = R, ZB + (max(zr, ZB) - ZB) * ((t - 0.5) / 0.5)
            G[j][col] = Vector((C.x + d.x * r, C.y + d.y * r, z))
    return [row + [row[0]] for row in G], C


def boot_pattern_factory(side):
    cx = side * 0.077

    def pattern(x, y, z, U, V):
        rgb = np.broadcast_to(COL['white'], x.shape + (3,)).copy()
        rgb = paint(rgb, z < SOLE_Z, np.array([0xee, 0x86, 0xa0]) / 255)  # hidden inside the sole piece
        brown = np.array([0x7a, 0x4a, 0x2a]) / 255
        # ankle strap (horizontal) and instep strap (tilted, across the top of the foot)
        return rgb
    return pattern


def build_boots(refs):
    shoe_bvh = bvh_of(refs['Shoes'])
    made = []
    for side, tag in ((1, 'L'), (-1, 'R')):
        G, C = boot_grid(side, shoe_bvh)
        _, img = grid_texture(G, 512, 512, boot_pattern_factory(side), f'Limb_Boot_{tag}')
        boot = grid_object(f'Limb_Boot_{tag}', G, True, textured_material(f'Outfit_Boot_{tag}', img, outline=0.0010))
        L.orient_outward(boot, C)
        L.skin_from(boot, refs['Shoes'], 0.1)
        made.append(boot)
        made.append(instep_strap(boot, side, tag, refs))
        made.append(ankle_strap(boot, side, tag, refs))
        sole = build_sole(G, C, side, tag)
        L.skin_from(sole, refs['Shoes'], 0.12)
        made.append(sole)
        # gold buckles on the outer side of both straps + a pull tab at the back of the rim
        mb = L.MeshBuilder(f'Limb_BootParts_{tag}')
        out = Vector((side, 0, 0))

        def surface_point(z, y):
            o = Vector((side * 0.077, y, z))
            hit = shoe_bvh.ray_cast(o, out, 0.2)
            return hit[0] + out * 0.0045 if hit[0] is not None else o + out * 0.045
        for (z, y) in ((0.128, 0.010),):
            p = surface_point(z, y)

            def frame(u, v, p=p):
                th = u * 2 * math.pi
                hw, hh = 0.0075, 0.0068
                r = 0.0011 * math.cos(v * 2 * math.pi)
                bx = max(-1, min(1, 1.35 * math.cos(th)))
                bz = max(-1, min(1, 1.35 * math.sin(th)))
                return p + Vector((0, bx * (hw + r), bz * (hh + r))) + out * (0.0011 * math.sin(v * 2 * math.pi))
            mb.grid(24, 6, frame, lambda uc, vc: 'gold', outline=0.0005)
        back = Vector((side * 0.077, 0.09, BOOT_TOP))
        hit = shoe_bvh.ray_cast(Vector((side * 0.077, 0.0, BOOT_TOP - 0.008)), Vector((0, 1, 0)), 0.2)
        if hit[0] is not None:
            back = hit[0] + Vector((0, 0.003, 0))
        mb.grid(2, 3, lambda u, v: back + Vector(((u - 0.5) * 0.016, 0.0015, -0.006 + 0.022 * v)), lambda uc, vc: 'white',
                outline=0.0006)
        parts = mb.build()
        bm = bmesh.new()
        bm.from_mesh(parts.data)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(parts.data)
        bm.free()
        L.skin_from(parts, refs['Shoes'], 0.1)
        made.append(parts)
    return made


def instep_strap(boot, side, tag, refs, n=40):
    """Brown strap over the instep, slanting toward the toes on the outer side, with a gold buckle outside."""
    bvh = bvh_of(boot)
    cx = side * 0.077
    mb = L.MeshBuilder(f'Limb_Strap_{tag}')

    def strap_pt(t, edge):
        phi = math.radians(-95 + 190 * t)               # -95 = inner side, +95 = outer side
        y = -0.040 - 0.016 * math.sin(phi) + edge * 0.0065  # outer end sits further forward
        o = Vector((cx, y, 0.040))
        d = Vector((side * math.sin(phi), 0, math.cos(phi)))
        hit = bvh.ray_cast(o, d, 0.2)
        p = hit[0] if hit[0] is not None else o + d * 0.04
        return p + d * 0.0022
    for i in range(n):
        t0, t1 = i / n, (i + 1) / n
        mb.add_face([strap_pt(t0, -1), strap_pt(t1, -1), strap_pt(t1, 1), strap_pt(t0, 1)], 'brown', outline=0.0006)
    # buckle on the outer side
    p = strap_pt(0.86, 0)
    out = (p - Vector((cx, p.y, 0.040))).normalized()
    tang = (strap_pt(0.90, 0) - strap_pt(0.82, 0)).normalized()

    def frame(u, v):
        th = u * 2 * math.pi
        r = 0.0011 * math.cos(v * 2 * math.pi)
        bx = max(-1, min(1, 1.35 * math.cos(th)))
        bz = max(-1, min(1, 1.35 * math.sin(th)))
        across = Vector((0, 1, 0))
        return p + tang * (bx * (0.0075 + r)) + across * (bz * (0.0068 + r)) + out * (0.0012 + 0.0011 * math.sin(v * 2 * math.pi))
    mb.grid(24, 6, frame, lambda uc, vc: 'gold', outline=0.0005)
    obj = mb.build()
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    L.skin_from(obj, refs['Shoes'], 0.1)
    return obj


def ankle_strap(boot, side, tag, refs, z=0.128, n=56, w=0.0072):
    bvh = bvh_of(boot)
    o = Vector((side * 0.077, 0.004, z))
    mb = L.MeshBuilder(f'Limb_AnkleStrap_{tag}')

    def pt(t, e):
        a = 2 * math.pi * t
        d = Vector((math.sin(a), -math.cos(a), 0))
        oo = o + Vector((0, 0, e * w))
        hit = bvh.ray_cast(oo, d, 0.2)
        p = hit[0] if hit[0] is not None else oo + d * 0.04
        return p + d * 0.0022
    for i in range(n):
        mb.add_face([pt(i / n, -1), pt((i + 1) / n, -1), pt((i + 1) / n, 1), pt(i / n, 1)], 'brown', outline=0.0006)
    obj = mb.build()
    L.orient_outward(obj, o)
    L.skin_from(obj, refs['Shoes'], 0.1)
    return obj


def build_sole(G, C, side, tag, top=0.027, grow=0.0045):
    """Pink platform sole: the boot's footprint at `top`, grown outward, extruded to the ground."""
    ring = []
    for col in range(len(G[0]) - 1):
        pts = [G[j][col] for j in range(len(G))]
        q = None
        for a, b in zip(pts, pts[1:]):
            if (a.z - top) * (b.z - top) <= 0 and abs(b.z - a.z) > 1e-9:
                t = (top - a.z) / (b.z - a.z)
                q = a.lerp(b, t)
                break
        ring.append(q)
    valid = [q is not None for q in ring]
    ring = [q if q is not None else Vector((C.x, C.y, top)) for q in ring]
    # polar fill for any missing columns
    rr = [math.hypot(q.x - C.x, q.y - C.y) for q in ring]
    ang = [math.atan2(q.x - C.x, -(q.y - C.y)) for q in ring]
    rr = smooth_ring(fill_ring(rr, valid), 1)
    n = len(ring)
    na = [2 * math.pi * i / n for i in range(n)]
    pts = [Vector((C.x + (r + grow) * math.sin(a), C.y - (r + grow) * math.cos(a), 0)) for r, a in zip(rr, na)]
    mb = L.MeshBuilder(f'Limb_Sole_{tag}')
    pink, dark = 'pink_shoe', 'pink_dark'
    def bottom(p):  # flat: the whole sole rests on the floor
        return 0.0

    def roof(p):    # even platform all round
        return top
    for k in range(n):
        a0, a1 = pts[k], pts[(k + 1) % n]
        rows0 = [bottom(a0), bottom(a0) + 0.004, roof(a0) - 0.004, roof(a0)]
        rows1 = [bottom(a1), bottom(a1) + 0.004, roof(a1) - 0.004, roof(a1)]
        for r in range(3):
            key = dark if r == 2 else pink
            mb.add_face([a0 + Vector((0, 0, rows0[r])), a1 + Vector((0, 0, rows1[r])),
                         a1 + Vector((0, 0, rows1[r + 1])), a0 + Vector((0, 0, rows0[r + 1]))], key, outline=0.0010)
        c0 = Vector((C.x, C.y, 0.0))
        mb.add_face([c0, a1 + Vector((0, 0, rows1[0])), a0 + Vector((0, 0, rows0[0]))], pink, outline=0.0010)
        c1 = Vector((C.x, C.y, top))
        mb.add_face([c1, a0 + Vector((0, 0, rows0[3])), a1 + Vector((0, 0, rows1[3]))], pink, outline=0.0010)
    obj = mb.build()
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    return obj


# ------------------------------------------------------------------ sock stripes
def recolor_socks():
    """Sock top on the body texture: white / green / white / orange / white / green  ->  white / green / white / brown / white."""
    body = L.body_object()
    me = body.data
    skin_idx = next(i for i, m in enumerate(me.materials) if 'SKIN' in m.name)
    img = me.materials[skin_idx].vrm_addon_extension.mtoon1.pbr_metallic_roughness.base_color_texture.index.source
    W, H = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(H, W, 4)
    uvl = me.uv_layers.active.data
    mw = body.matrix_world
    zmap = np.full((H, W), np.nan, dtype=np.float32)
    smap = np.zeros((H, W), dtype=np.int8)  # which leg: +1 left, -1 right
    for p in me.polygons:
        if p.material_index != skin_idx:
            continue
        c = mw @ p.center
        if not (0.60 < c.z < 0.80 and abs(c.x) < 0.25):
            continue
        uvs = [Vector(uvl[li].uv) for li in p.loop_indices]
        zs = [(mw @ me.vertices[me.loops[li].vertex_index].co).z for li in p.loop_indices]
        xs = [u.x * W for u in uvs]
        ys = [u.y * H for u in uvs]
        x0, x1 = max(0, int(min(xs)) - 1), min(W - 1, int(max(xs)) + 2)
        y0, y1 = max(0, int(min(ys)) - 1), min(H - 1, int(max(ys)) + 2)
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        for k in range(1, len(uvs) - 1):
            (ax, ay), (bx, by), (qx, qy) = (xs[0], ys[0]), (xs[k], ys[k]), (xs[k + 1], ys[k + 1])
            det = (by - qy) * (ax - qx) + (qx - bx) * (ay - qy)
            if abs(det) < 1e-9:
                continue
            l1 = ((by - qy) * (gx - qx) + (qx - bx) * (gy - qy)) / det
            l2 = ((qy - ay) * (gx - qx) + (ax - qx) * (gy - qy)) / det
            l3 = 1 - l1 - l2
            inside = (l1 >= -0.08) & (l2 >= -0.08) & (l3 >= -0.08)
            z = l1 * zs[0] + l2 * zs[k] + l3 * zs[k + 1]
            sub = zmap[y0:y1 + 1, x0:x1 + 1]
            sub[inside] = z[inside]
            smap[y0:y1 + 1, x0:x1 + 1][inside] = 1 if c.x > 0 else -1
    rgb = px[..., :3]
    has = ~np.isnan(zmap)
    green = has & (rgb[..., 1] > rgb[..., 0] + 0.15) & (rgb[..., 1] > rgb[..., 2] + 0.08)
    orange = has & (rgb[..., 0] > 0.7) & (rgb[..., 0] > rgb[..., 2] + 0.25) & (rgb[..., 1] < rgb[..., 0] - 0.12)
    if green.sum() == 0:
        print('SOCKS: no green found')
        return
    white = np.array([0.93, 0.93, 0.94])
    brown = np.array([0x7a, 0x4a, 0x2a]) / 255
    lower_green = np.zeros_like(green)
    split = 0.0
    for sgn in (1, -1):
        g = green & (smap == sgn)
        if g.sum() == 0:
            continue
        gz = zmap[g]
        split = (gz.min() + gz.max()) / 2
        lower_green |= g & (zmap < split)
    px[lower_green, :3] = white
    px[orange, :3] = brown
    # the old texture only had the stripes on the front: repeat them all the way round each leg
    green_col = np.median(rgb[green & ~lower_green], axis=0) if (green & ~lower_green).any() else np.array([0.18, 0.6, 0.35])
    for sgn in (1, -1):
        side = has & (smap == sgn)
        g = green & ~lower_green & side
        o = orange & side
        if g.any():
            lo, hi = np.percentile(zmap[g], [3, 97])
            px[side & (zmap >= lo) & (zmap <= hi), :3] = green_col
        if o.any():
            lo, hi = np.percentile(zmap[o], [3, 97])
            px[side & (zmap >= lo) & (zmap <= hi), :3] = brown
    img.pixels.foreach_set(px.ravel())
    img.pack()
    # the skin material shades pink, which turned the socks pink on every side facing away from the light:
    # sock faces (below the thighs, not skin coloured in the texture) get a copy of it with a white-cloth shade
    skin = me.materials[skin_idx]
    sock = skin.copy()
    sock.name = 'Outfit_Socks'
    e = sock.vrm_addon_extension.mtoon1.extensions.vrmc_materials_mtoon
    e.shade_color_factor = L.anime_shade(L.hexlin('#ffffff'))
    me.materials.append(sock)
    sock_idx = len(me.materials) - 1
    n_sock = 0
    for p in me.polygons:
        if p.material_index != skin_idx:
            continue
        c = mw @ p.center
        if c.z > 0.80 or abs(c.x) > 0.25:
            continue
        uv = sum((Vector(uvl[li].uv) for li in p.loop_indices), Vector((0, 0))) / p.loop_total
        r, g, b = px[min(H - 1, int(uv.y * H)), min(W - 1, int(uv.x * W)), :3]
        skin_like = (r > g + 0.04) and (r > b + 0.08) and not (r > 0.9 and g > 0.86 and b > 0.86)
        if not skin_like:
            p.material_index = sock_idx
            n_sock += 1
    print('SOCKS: faces on the sock material', n_sock)
    print('SOCKS: green split z', round(float(split), 3), 'lower green px', int(lower_green.sum()), 'orange px', int(orange.sum()))


def build_limbs(refs):
    made = build_gloves()
    made += build_boots(refs)
    recolor_socks()
    return made
