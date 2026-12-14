"""Stage 3: lower body — overskirt (open at the front) + white petticoat frill, white shorts,
brown belt with a gold horseshoe buckle, hip card pouch, and thigh skin repaint (socks stay on the body texture).
Blender coordinates: x = model's left, -y = front, z = up.
"""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import outfit_lib as L
from parts_top import (COL, band, bvh_of, grid_object, grid_texture, hexrgb, paint, shade_band, stitches, textured_material)

BELT_BOT, BELT_TOP = 1.000, 1.034
SKIRT_TOP = 1.012
SHORTS_HEM = 0.800


# ------------------------------------------------------------------ body cross-section
def body_world_bm():
    body = L.body_object()
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bm.transform(body.matrix_world)
    return bm


def contour(z, n=96):
    """Body cross-section at height z: centre (x, y) and radius per angle (a=0 front, toward +x)."""
    bm = body_world_bm()
    res = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-6,
                                 plane_co=(0, 0, z), plane_no=(0, 0, 1))
    pts = [v.co.copy() for v in res['geom_cut'] if isinstance(v, bmesh.types.BMVert)]
    bm.free()
    pts = [p for p in pts if abs(p.x) < 0.25]
    cx = sum(p.x for p in pts) / len(pts)
    cy = sum(p.y for p in pts) / len(pts)
    radii = [0.0] * n
    for p in pts:
        a = math.atan2(p.x - cx, -(p.y - cy)) % (2 * math.pi)
        k = int(round(a / (2 * math.pi) * n)) % n
        radii[k] = max(radii[k], math.hypot(p.x - cx, p.y - cy))
    valid = [r > 0 for r in radii]
    from parts_top import fill_ring, smooth_ring
    radii = smooth_ring(fill_ring(radii, valid), 2)
    return cx, cy, radii


def ring_point(cx, cy, radii, a, extra, z):
    n = len(radii)
    k = a / (2 * math.pi) * n
    i0 = int(math.floor(k)) % n
    f = k - math.floor(k)
    r = radii[i0] * (1 - f) + radii[(i0 + 1) % n] * f + extra
    return Vector((cx + r * math.sin(a), cy - r * math.cos(a), z))


def push_out(p, bvh, clearance):
    loc, nor, _, dist = bvh.find_nearest(p)
    if loc is None:
        return p
    d = (p - loc).dot(nor)
    if d < clearance:
        return p + nor * (clearance - d)
    return p


# ------------------------------------------------------------------ shorts
def build_shorts():
    """Copy of the body between the hem and the belt, puffed out a little; keeps the body's weights."""
    body = L.body_object()
    me = body.data.copy()
    obj = bpy.data.objects.new('Lower_Shorts', me)
    bpy.context.scene.collection.objects.link(obj)
    obj.matrix_world = body.matrix_world.copy()
    for g in body.vertex_groups:
        obj.vertex_groups.new(name=g.name)
    if me.shape_keys:
        obj.shape_key_clear()
    bm = bmesh.new()
    bm.from_mesh(me)
    for z, keep_above in ((SHORTS_HEM, True), (BELT_TOP + 0.004, False)):
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-6, plane_co=(0, 0, z), plane_no=(0, 0, 1),
                               clear_inner=keep_above, clear_outer=not keep_above)
    kill = [f for f in bm.faces if abs(f.calc_center_median().x) > 0.24]
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * 0.0070
    # round off the crotch so the shorts read as fabric, not body
    crotch = [v for v in bm.verts if abs(v.co.x) < 0.06 and v.co.z < 0.93]
    for _ in range(12):
        bmesh.ops.smooth_vert(bm, verts=crotch, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.normal_update()
    for v in crotch:
        v.co += v.normal * 0.003
    # never sink into the body
    body_bvh = bvh_of(body)
    for v in bm.verts:
        v.co = push_out(v.co, body_bvh, 0.005)
    # hem cuff: extrude the bottom boundary down and outward
    hem_edges = [e for e in bm.edges if e.is_boundary and all(v.co.z < SHORTS_HEM + 0.01 for v in e.verts)]
    ret = bmesh.ops.extrude_edge_only(bm, edges=hem_edges)
    new_verts = [v for v in ret['geom'] if isinstance(v, bmesh.types.BMVert)]
    for v in new_verts:
        side = 1 if v.co.x > 0 else -1
        leg_axis = Vector((side * 0.077, 0.0, v.co.z))
        out = (v.co - leg_axis)
        out.z = 0
        out.normalize()
        v.co += out * 0.007 + Vector((0, 0, -0.010))
    bm.to_mesh(me)
    bm.free()
    me.materials.clear()
    me.materials.append(L.mtoon('white', outline=0.0012))
    for p in me.polygons:
        p.material_index = 0
        p.use_smooth = True
    obj.parent = L.armature()
    am = obj.modifiers.new('Armature', 'ARMATURE')
    am.object = L.armature()
    return obj


# ------------------------------------------------------------------ belt + horseshoe buckle
def build_belt(ws):
    zc = (BELT_BOT + BELT_TOP) / 2
    cx, cy, radii = contour(zc)
    na, nh = 96, 4
    G = []
    for j in range(nh + 1):
        z = BELT_BOT + (BELT_TOP - BELT_BOT) * j / nh
        G.append([ring_point(cx, cy, radii, 2 * math.pi * i / na, 0.011, z) for i in range(na)] + [None])
    for row in G:
        row[-1] = row[0]

    def pattern(x, y, z, U, V):
        rgb = np.broadcast_to(np.array([0x7a, 0x4a, 0x2a]) / 255, x.shape + (3,)).copy()
        edge = (V < 0.12) | (V > 0.88)
        rgb = paint(rgb, edge, np.array([0x5a, 0x34, 0x1c]) / 255)
        stitch = ((np.abs(V - 0.2) < 0.025) | (np.abs(V - 0.8) < 0.025)) & ((U * 260) % 1 < 0.55)
        rgb = paint(rgb, stitch, np.array([0xc9, 0x9a, 0x6a]) / 255)
        return rgb
    _, img = grid_texture(G, 1024, 64, pattern, 'Lower_Belt')
    belt = grid_object('Lower_Belt', G, True, textured_material('Outfit_Belt', img, outline=0.0010))
    L.orient_outward(belt, Vector((cx, cy, zc)))
    L.skin_from(belt, ws, 0.2)

    # horseshoe buckle (gold U, opening upward) with nail holes, centred on the front of the belt
    front = ring_point(cx, cy, radii, 0.0, 0.017, zc)
    mb = L.MeshBuilder('Lower_Buckle')
    R, w, t = 0.0185, 0.0085, 0.0055
    A0, A1 = math.radians(-125), math.radians(125)   # angle 0 = bottom of the U

    def shoe(u, v):
        a = A0 + (A1 - A0) * u
        th = v * 2 * math.pi
        r = R + (w / 2) * math.cos(th)
        return front + Vector((r * math.sin(a), -t / 2 * math.sin(th) - 0.002, -r * math.cos(a) + 0.003))
    mb.grid(40, 10, shoe, lambda uc, vc: 'gold', outline=0.0006)
    for k in range(6):
        a = A0 + (A1 - A0) * (0.12 + 0.76 * k / 5)

        def hole(u, v, a=a):
            th, ph = u * 2 * math.pi, v * math.pi / 2
            r = 0.0016
            return front + Vector((R * math.sin(a) + r * math.sin(ph) * math.cos(th), -t - 0.0022 - r * 0.4 * math.cos(ph),
                                   -R * math.cos(a) + 0.003 + r * math.sin(ph) * math.sin(th)))
        mb.grid(8, 3, hole, lambda uc, vc: 'gold_dark', outline=0)
    buckle = mb.build()
    bm = bmesh.new()
    bm.from_mesh(buckle.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(buckle.data)
    bm.free()
    L.parent_to_bone(buckle, L.human_bone('hips'))
    return [belt, buckle]


# ------------------------------------------------------------------ skirt
def skirt_open(a, v, half_top, half_bot):
    """True when angle a (0 = front) is inside the front opening at height fraction v."""
    half = half_top + (half_bot - half_top) * v
    d = min(a, 2 * math.pi - a)
    return d < half


def skirt_grid(body_bvh, cx, cy, radii, hem_len, flare, extra, half_top, half_bot, na=180, nv=22, pleats=26, pleat_amp=0.05, v0=0.0, clear=0.012):
    """Columns run round the skirt from one opening edge to the other (through the back)."""
    G = []
    for j in range(nv + 1):
        v = v0 + (1 - v0) * j / nv
        half = half_top + (half_bot - half_top) * v
        row = []
        for i in range(na + 1):
            a = half + (2 * math.pi - 2 * half) * i / na
            back = 0.5 - 0.5 * math.cos(a)  # 0 front, 1 back
            L_ = hem_len * (0.84 + 0.24 * back ** 1.5)
            z = SKIRT_TOP - L_ * v
            tri = abs(((a / (2 * math.pi) * pleats) % 1) - 0.5) * 2  # 0..1 zigzag
            r_extra = extra + flare * v ** 1.15 * (1 + pleat_amp * 6 * (tri - 0.5) * min(1.0, v * 3))
            p = ring_point(cx, cy, radii, a, r_extra, z)
            p = push_out(p, body_bvh, clear + 0.010 * v)
            row.append(p)
        G.append(row)
    G.reverse()  # row 0 = hem, last row = waist (texture V = 1 at the waist)
    return G


def pleat_shading(rgb, x, y, V, cx, cy, pleats):
    """Baked pleat shading: dark folds in the valleys, opening up toward the hem."""
    a = np.arctan2(x - cx, -(y - cy)) % (2 * np.pi)
    tri = np.abs(((a / (2 * np.pi) * pleats) % 1) - 0.5) * 2      # 1 = outer fold, 0 = inner fold
    depth = np.clip((1 - V) * 3, 0, 1)
    rgb = shade_band(rgb, depth * (0.10 * (1 - tri) + 0.20 * np.exp(-(tri / 0.07) ** 2)))
    return rgb


SKIRT_C = [0.0, 0.0]  # contour centre, filled in by build_skirt


def skirt_pattern(x, y, z, U, V):
    # V: 0 hem .. 1 waist;  U: 0 / 1 = the two front opening edges
    rgb = np.broadcast_to(COL['pink'], x.shape + (3,)).copy()
    rgb = paint(rgb, (V > 0.105) & (V < 0.165), COL['orange'])
    rgb = paint(rgb, (V > 0.185) & (V < 0.215), COL['white'])
    rgb = paint(rgb, V < 0.045, COL['white'])
    edge = np.minimum(U, 1 - U)
    rgb = paint(rgb, (edge < 0.030) & (edge > 0.018), COL['orange'])
    rgb = paint(rgb, edge < 0.012, COL['white'])
    rgb = paint(rgb, V > 0.96, COL['pink_dark'])
    rgb = paint(rgb, stitches(U * 1.3, V - 0.075), hexrgb('#e2c6cf'))
    rgb = pleat_shading(rgb, x, y, V, SKIRT_C[0], SKIRT_C[1], 26)
    return rgb


def build_skirt(refs, body_bvh):
    cx, cy, radii = contour(SKIRT_TOP)
    SKIRT_C[0], SKIRT_C[1] = cx, cy
    made = []
    # outer skirt
    G = skirt_grid(body_bvh, cx, cy, radii, hem_len=0.205, flare=0.110, extra=0.014,
                   half_top=math.radians(10), half_bot=math.radians(42))
    _, img = grid_texture(G, 1024, 256, skirt_pattern, 'Lower_Skirt')
    sk = grid_object('Lower_Skirt', G, False, textured_material('Outfit_Skirt', img, outline=0.0012))
    L.orient_outward(sk, Vector((cx, cy, 0.95)))
    made.append(sk)
    # white petticoat: a little shorter in front opening, longer at the hem, ruffled
    PG = skirt_grid(body_bvh, cx, cy, radii, hem_len=0.226, flare=0.094, extra=0.006,
                    half_top=math.radians(10), half_bot=math.radians(40.5), pleats=60, pleat_amp=0.05, v0=0.40, clear=0.006)
    for j, row in enumerate(PG):
        v = 1 - j / (len(PG) - 1)  # 1 at hem
        if v > 0.75:
            for i, p in enumerate(row):
                wave = math.sin(i * 2 * math.pi / 6)
                row[i] = p + Vector((0, 0, -0.006 * wave * (v - 0.75) * 4))

    def pet_pattern(x, y, z, U, V):
        rgb = np.broadcast_to(COL['white'], x.shape + (3,)).copy()
        rgb = paint(rgb, V < 0.05, np.array([0xe9, 0xe1, 0xe8]) / 255)
        # lace: rows of small eyelets just above the ruffled hem
        fu, fv = (U * 220) % 1 - 0.5, (V * 60) % 1 - 0.5
        lace = (V > 0.05) & (V < 0.20) & (fu ** 2 + fv ** 2 < 0.09)
        rgb = paint(rgb, lace, hexrgb('#e4d8e3'))
        return rgb
    _, pimg = grid_texture(PG, 512, 128, pet_pattern, 'Lower_Petticoat')
    pt = grid_object('Lower_Petticoat', PG, False, textured_material('Outfit_Petticoat', pimg, outline=0.0))
    L.orient_outward(pt, Vector((cx, cy, 0.95)))
    made.append(pt)
    made.append(edge_ruffles(G, cx, cy))
    made += upper_tier(body_bvh, cx, cy, radii)
    for o in made:
        L.skin_from(o, refs['Bottoms'], 0.15, smooth=10)
        drop_leg_weights(o)
    return made


TIER1_FRAC = 0.56  # the upper tier is this fraction of the lower tier's length


def upper_tier(body_bvh, cx, cy, radii, L2=0.205, flare2=0.110, extra2=0.014):
    """Short upper tier over the main skirt (pink, orange + white trim) with a white ruffle under its hem."""
    f = TIER1_FRAC
    G = skirt_grid(body_bvh, cx, cy, radii, hem_len=L2 * f, flare=flare2 * f ** 1.15 + 0.016, extra=extra2 + 0.007,
                   half_top=math.radians(11), half_bot=math.radians(33), pleats=20, pleat_amp=0.04, clear=0.020)

    def pattern(x, y, z, U, V):
        rgb = np.broadcast_to(COL['pink'], x.shape + (3,)).copy()
        rgb = paint(rgb, (V > 0.10) & (V < 0.20), COL['orange'])
        rgb = paint(rgb, (V > 0.23) & (V < 0.27), COL['white'])
        rgb = paint(rgb, V < 0.05, COL['white'])
        edge = np.minimum(U, 1 - U)
        rgb = paint(rgb, (edge < 0.034) & (edge > 0.020), COL['orange'])
        rgb = paint(rgb, edge < 0.013, COL['white'])
        rgb = paint(rgb, V > 0.95, COL['pink_dark'])
        rgb = paint(rgb, stitches(U * 1.2, V - 0.075), hexrgb('#e2c6cf'))
        rgb = pleat_shading(rgb, x, y, V, cx, cy, 20)
        return rgb
    _, img = grid_texture(G, 1024, 192, pattern, 'Lower_SkirtUpper')
    tier = grid_object('Lower_SkirtUpper', G, False, textured_material('Outfit_SkirtUpper', img, outline=0.0012))
    L.orient_outward(tier, Vector((cx, cy, 0.97)))

    # white ruffle hanging just below the upper tier's hem
    hem = G[0]
    mb = L.MeshBuilder('Lower_SkirtUpperRuffle')
    n = len(hem) - 1
    for i in range(n):
        def pt(k, s):
            p = hem[k]
            radial = Vector((p.x - cx, p.y - cy, 0)).normalized()
            wave = math.sin(k * 2 * math.pi / 5)
            return p + radial * (-0.003 + 0.007 * s + 0.003 * wave * s) + Vector((0, 0, -0.024 * s + 0.004 * wave * s))
        for s0, s1 in ((0.0, 0.5), (0.5, 1.0)):
            mb.add_face([pt(i, s0), pt(i + 1, s0), pt(i + 1, s1), pt(i, s1)], 'white', outline=0.0)
    ruffle = mb.build()
    for p in ruffle.data.polygons:
        p.use_smooth = True
    return [tier, ruffle]


def edge_ruffles(G, cx, cy, width=0.026, n_wave=9):
    """White ruffle cascading down both front edges of the overskirt, peeking out from under it."""
    mb = L.MeshBuilder('Lower_EdgeRuffle')
    rows = len(G)
    for col, sgn in ((0, 1), (len(G[0]) - 1, -1)):
        nb = (len(G[0]) - 1) if col == 0 else 0
        path = [G[j][col] for j in range(rows)]  # row 0 = hem, last = waist
        NV = 30
        for k in range(NV):
            def pt(t, s):
                f = t * (rows - 1)
                j = min(rows - 2, int(f))
                p = path[j].lerp(path[j + 1], f - j)
                radial = Vector((p.x - cx, p.y - cy, 0)).normalized()
                tangent = Vector((radial.y, -radial.x, 0)) * sgn  # toward the opening
                wave = math.sin(t * n_wave * 2 * math.pi)
                return p + tangent * (s * width * (0.55 + 0.45 * (1 - t))) - radial * (0.004 - 0.006 * s * wave) + Vector((0, 0, -0.004 * s))
            t0, t1 = k / NV * 0.86, (k + 1) / NV * 0.86  # stop below the belt
            for s0, s1 in ((0.0, 0.5), (0.5, 1.0)):
                mb.add_face([pt(t0, s0), pt(t1, s0), pt(t1, s1), pt(t0, s1)], 'white', outline=0.0)
    obj = mb.build()
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def drop_leg_weights(obj):
    """Skirts follow the hips and the skirt spring bones only; the leg colliders push them out of the way."""
    hips = L.human_bone('hips')
    if hips not in obj.vertex_groups:
        obj.vertex_groups.new(name=hips)
    legs = [g for g in obj.vertex_groups if 'Leg' in g.name or 'Foot' in g.name]
    leg_idx = {g.index for g in legs}
    hip_g = obj.vertex_groups[hips]
    for v in obj.data.vertices:
        lost = sum(g.weight for g in v.groups if g.group in leg_idx)
        if lost > 0:
            hip_g.add([v.index], lost, 'ADD')
    for g in legs:
        obj.vertex_groups.remove(g)


# ------------------------------------------------------------------ hip card pouch
def build_pouch():
    """Card holder on the left hip: white case, framed card window, pink strap with a ring up to the belt."""
    cx, cy, radii = contour(BELT_BOT)
    ang = math.radians(50)
    top = ring_point(cx, cy, radii, ang, 0.082, BELT_BOT - 0.030)
    TILT = 0.046  # the case leans out with the skirt's flare
    out = Vector((math.sin(ang), -math.cos(ang), 0))
    side = Vector((math.cos(ang), math.sin(ang), 0))
    W, H, D = 0.056, 0.074, 0.010
    mb = L.MeshBuilder('Lower_Pouch')

    def box(u, v):
        th = u * 2 * math.pi
        x = (W / 2) * max(-1, min(1, 1.3 * math.cos(th)))
        y = (D / 2) * max(-1, min(1, 1.3 * math.sin(th)))
        return top + side * x + out * (y + TILT * v) + Vector((0, 0, -H * v))
    mb.grid(40, 6, box, lambda uc, vc: 'white', outline=0.0008)
    for v in (0.0, 1.0):
        mb.grid(40, 1, lambda u, s_, v=v: (top + out * (TILT * v) + Vector((0, 0, -H * v))).lerp(box(u, v), s_),
                lambda uc, vc: 'white', outline=0.0008)

    def window(u, v, inset):
        return (top + side * ((u - 0.5) * (W - 2 * inset)) + out * (D / 2 + 0.0006 + (0.0010 if inset > 0.008 else 0))
                + out * (TILT * (inset + (H - 2 * inset) * v) / H) + Vector((0, 0, -inset - (H - 2 * inset) * v)))
    mb.grid(4, 4, lambda u, v: window(u, v, 0.007), lambda uc, vc: 'grey_dark', outline=0)
    mb.grid(4, 4, lambda u, v: window(u, v, 0.0095), lambda uc, vc: 'white', outline=0)

    def strap(u, v):
        return top + side * ((u - 0.5) * 0.010 - 0.012) + out * (0.001 - 0.012 * v) + Vector((0, 0, 0.002 + 0.028 * v))
    mb.grid(2, 5, strap, lambda uc, vc: 'pink_dark', outline=0.0006)

    def ring(u, v):
        th, ph = u * 2 * math.pi, v * 2 * math.pi
        r = 0.0055 + 0.0013 * math.cos(ph)
        return top + side * (-0.012 + r * math.cos(th)) + out * (0.0015 * math.sin(ph) + 0.002) + Vector((0, 0, 0.004 + r * math.sin(th)))
    mb.grid(16, 6, ring, lambda uc, vc: 'frame_shade', outline=0)
    obj = mb.build()
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    L.parent_to_bone(obj, L.human_bone('hips'))
    return obj


# ------------------------------------------------------------------ thigh repaint (tights -> skin above the socks)
def repaint_thighs():
    """VRoid's texture paints white tights up to the waist; the design has bare thighs above the socks.
    Repaint texels of thigh faces (above the sock stripes) in the body's skin colour."""
    body = L.body_object()
    me = body.data
    skin_idx = next(i for i, m in enumerate(me.materials) if 'SKIN' in m.name)
    img = me.materials[skin_idx].vrm_addon_extension.mtoon1.pbr_metallic_roughness.base_color_texture.index.source
    W, H = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(H, W, 4)
    uvl = me.uv_layers.active.data
    mw = body.matrix_world

    def tex(uv):
        x = min(W - 1, max(0, int(uv[0] * W)))
        y = min(H - 1, max(0, int(uv[1] * H)))
        return px[y, x, :3]

    # sock band top: highest face on the legs whose texture is green
    green_z = 0.0
    leg_faces = []
    for p in me.polygons:
        if p.material_index != skin_idx:
            continue
        c = mw @ p.center
        if 0.35 < c.z < 1.10 and abs(c.x) < 0.25:
            uv = sum((Vector(uvl[li].uv) for li in p.loop_indices), Vector((0, 0))) / p.loop_total
            col = tex(uv)
            if col[1] > col[0] + 0.15 and col[1] > col[2] + 0.1 and c.z < 0.8:
                green_z = max(green_z, c.z)
            leg_faces.append((p, c))
    # skin colour: sampled from the belly
    belly = [tex(sum((Vector(uvl[li].uv) for li in p.loop_indices), Vector((0, 0))) / p.loop_total)
             for p, c in leg_faces if 1.05 < c.z < 1.09 and c.y < -0.05 and abs(c.x) < 0.04]
    skin = np.median(np.array(belly), axis=0) if belly else np.array([0.98, 0.86, 0.80])
    z_from = green_z + 0.030  # keep the white stripe above the green one
    mask = np.zeros((H, W), dtype=bool)
    for p, c in leg_faces:
        if not (z_from < c.z < SHORTS_HEM + 0.012):  # under the shorts stays white, in case anything shows through
            continue
        uvs = [Vector(uvl[li].uv) for li in p.loop_indices]
        xs = [u.x * W for u in uvs]
        ys = [u.y * H for u in uvs]
        x0, x1 = max(0, int(min(xs)) - 1), min(W - 1, int(max(xs)) + 2)
        y0, y1 = max(0, int(min(ys)) - 1), min(H - 1, int(max(ys)) + 2)
        # rasterise the polygon (fan triangles) with a 1-px margin
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        inside = np.zeros_like(gx, dtype=bool)
        for k in range(1, len(uvs) - 1):
            (ax, ay), (bx, by), (qx, qy) = (xs[0], ys[0]), (xs[k], ys[k]), (xs[k + 1], ys[k + 1])
            det = (by - qy) * (ax - qx) + (qx - bx) * (ay - qy)
            if abs(det) < 1e-9:
                continue
            l1 = ((by - qy) * (gx - qx) + (qx - bx) * (gy - qy)) / det
            l2 = ((qy - ay) * (gx - qx) + (ax - qx) * (gy - qy)) / det
            l3 = 1 - l1 - l2
            m = -0.08
            inside |= (l1 >= m) & (l2 >= m) & (l3 >= m)
        mask[y0:y1 + 1, x0:x1 + 1] |= inside
    # only repaint light, low-saturation texels (the tights), so any line art survives
    rgb = px[..., :3]
    light = (rgb.min(axis=2) > 0.55) & ((rgb.max(axis=2) - rgb.min(axis=2)) < 0.18)
    sel = mask & light
    px[sel, :3] = skin
    img.pixels.foreach_set(px.ravel())
    img.pack()
    print('THIGH repaint: sock top z', round(green_z, 3), 'texels', int(sel.sum()), 'skin', skin.round(3))


def build_lower(refs):
    body_bvh = bvh_of(L.body_object())
    from parts_top import weight_source
    ws = weight_source(refs)
    made = [build_shorts()]
    made += build_belt(ws)
    made += build_skirt(refs, body_bvh)
    made.append(build_pouch())
    repaint_thighs()
    return made
