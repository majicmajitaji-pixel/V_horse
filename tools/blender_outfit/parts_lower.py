"""Stage 3: lower body — pleated wrap skirt (short front, long left side and back) with white frills, white shorts,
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
CROTCH_Z = 0.838   # where the body's cross-section splits into two legs


def section(z, side=0, n=96):
    """Body cross-section at z. side=0: whole body; +1 / -1: that leg only (x * side > 0).
    Returns centre (x, y) and the radius for n directions (a=0 front, increasing toward +x)."""
    bm = body_world_bm()
    res = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-6,
                                 plane_co=(0, 0, z), plane_no=(0, 0, 1))
    pts = [v.co.copy() for v in res['geom_cut'] if isinstance(v, bmesh.types.BMVert)]
    bm.free()
    pts = [p for p in pts if abs(p.x) < 0.25 and (side == 0 or p.x * side > 0.0)]
    cx = sum(p.x for p in pts) / len(pts)
    cy = sum(p.y for p in pts) / len(pts)
    radii = [0.0] * n
    for p in pts:
        a = math.atan2(p.x - cx, -(p.y - cy)) % (2 * math.pi)
        k = int(round(a / (2 * math.pi) * n)) % n
        radii[k] = max(radii[k], math.hypot(p.x - cx, p.y - cy))
    from parts_top import fill_ring, smooth_ring
    radii = smooth_ring(fill_ring(radii, [r > 0 for r in radii]), 2)
    return cx, cy, radii


def ring_r(radii, a):
    n = len(radii)
    k = (a % (2 * math.pi)) / (2 * math.pi) * n
    i0 = int(k) % n
    f = k - int(k)
    return radii[i0] * (1 - f) + radii[(i0 + 1) % n] * f


def build_shorts():
    """Cream shorts built as two leg tubes (not a copy of the body, which hugged the body like underwear).
    Each tube is a loose ring round its thigh below the crotch; above it, the tube's outer half follows the
    hips and its inner half closes through the inside of the body (hidden), so the two tubes meet in a
    centre seam front and back. Below the hem each leg gets a turned-up cuff."""
    body = L.body_object()
    body_bvh = bvh_of(body)
    top = BELT_TOP + 0.004
    NT = 72
    zs = []
    for k in range(25):                                  # dense around the crotch
        t = k / 24
        zs.append(SHORTS_HEM + (top - SHORTS_HEM) * (t ** 1.35))
    sec_cache = {}

    def sec(z, side):
        key = (round(z, 4), side)
        if key not in sec_cache:
            sec_cache[key] = section(z, side)
        return sec_cache[key]
    legs = []
    for side in (1, -1):
        G = []
        for z in zs:
            row = []
            zl = min(z, CROTCH_Z - 0.006)
            lx, ly, lr = sec(zl, side)
            zp = max(z, CROTCH_Z + 0.026)
            px, py, pr = sec(zp, 0)
            w = min(1.0, max(0.0, (z - CROTCH_Z) / 0.026))
            w = w * w * (3 - 2 * w)                      # 0 = thigh ring, 1 = half hips + hidden inner closure
            # the inner half closes earlier, a little below the body's crotch, so fabric (a gusset with a
            # centre seam) covers the crotch instead of leaving the body visible between the legs
            w_in = min(1.0, max(0.0, (z - (CROTCH_Z - 0.016)) / 0.016))
            w_in = w_in * w_in * (3 - 2 * w_in)
            tt = min(1.0, max(0.0, (CROTCH_Z - z) / (CROTCH_Z - SHORTS_HEM)))
            for i in range(NT):
                t = i / NT
                # thigh ring: t=0 front, 0.25 outer side, 0.5 back, 0.75 inner side
                th = 2 * math.pi * t
                d = Vector((side * math.sin(th), -math.cos(th), 0))
                a_leg = math.atan2(d.x, -d.y) % (2 * math.pi)
                inner = max(0.0, -d.x * side)
                ease = (0.005 + 0.011 * tt * tt * (3 - 2 * tt)) * (1 - 0.75 * inner)
                p_leg = Vector((lx, ly, z)) + d * (ring_r(lr, a_leg) + ease)
                # hips: outer half of the hip ring for t in [0, 0.5], straight inner closure for t in [0.5, 1]
                if t <= 0.5:
                    a = (side * 2 * math.pi * t) % (2 * math.pi)
                    dd = Vector((math.sin(a), -math.cos(a), 0))
                    p_hip = Vector((px, py, z)) + dd * (ring_r(pr, a) + 0.006)
                    if t in (0.0, 0.5):
                        p_hip.x = side * 0.0004
                else:
                    f = (t - 0.5) / 0.5
                    back = Vector((px, py, z)) + Vector((0, 1, 0)) * (ring_r(pr, math.pi) + 0.006)
                    front = Vector((px, py, z)) + Vector((0, -1, 0)) * (ring_r(pr, 0.0) + 0.006)
                    p_hip = back.lerp(front, f)
                    p_hip.x = side * 0.0004
                s_in = max(0.0, -math.sin(2 * math.pi * t))   # 1 on the inner side, 0 front / back / outer
                s_c = abs(math.cos(2 * math.pi * t)) ** 6        # front and back centre lines
                wp = w + (max(w, w_in) - w) * min(1.0, max(s_in * 1.6, s_c))
                p = p_leg.lerp(p_hip, wp)
                hidden = wp * (1.0 if t > 0.5 else 0.0)
                if hidden < 0.5:
                    p = push_out(p, body_bvh, 0.004)
                row.append(p)
            row.append(row[0])
            G.append(row)
        if side == -1:
            G = [list(reversed(r)) for r in G]               # mirror: keep the faces facing out
        legs.append(G)

    me = bpy.data.meshes.new('Lower_Shorts')
    bm = bmesh.new()
    for G in legs:
        R, C = len(G), len(G[0])
        vs = [[bm.verts.new(G[j][i]) for i in range(C)] for j in range(R)]
        for j in range(R - 1):
            for i in range(C - 1):
                bm.faces.new((vs[j][i], vs[j][i + 1], vs[j + 1][i + 1], vs[j + 1][i]))
        # turned-up cuff below the hem: out, straight band down, small lip back in
        prev = vs[0]
        for step_out, step_down in ((0.0050, -0.001), (0.0010, 0.017), (-0.0035, 0.0015)):
            ring = []
            for v in prev:
                c = Vector((sum(q.co.x for q in vs[0]) / C, sum(q.co.y for q in vs[0]) / C, v.co.z))
                o = (v.co - c)
                o.z = 0
                o.normalize()
                inner = max(0.0, -o.x * (1 if c.x > 0 else -1))
                ring.append(bm.verts.new(v.co + o * step_out * (1 - 0.85 * inner) + Vector((0, 0, -step_down))))
            for i in range(C - 1):
                bm.faces.new((ring[i], ring[i + 1], prev[i + 1], prev[i]))
            prev = ring
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new('Lower_Shorts', me)
    bpy.context.scene.collection.objects.link(obj)
    cream = L.mtoon('cream', outline=0.0012)
    # warm shade for the cream cloth (the shared rule would pull it toward lavender)
    cream.vrm_addon_extension.mtoon1.extensions.vrmc_materials_mtoon.shade_color_factor = tuple(
        c * f for c, f in zip(L.hexlin('#fbf5e8'), (0.86, 0.80, 0.74)))
    me.materials.append(cream)
    for p in me.polygons:
        p.use_smooth = True
    # face out: majority vote per leg against the leg centre
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    score = 0.0
    for f in bm.faces:
        c = f.calc_center_median()
        ref = Vector((0.077 if c.x > 0 else -0.077, 0.004, c.z))
        if c.z < CROTCH_Z:
            score += f.normal.dot((c - ref).normalized())
    if score < 0:
        for f in bm.faces:
            f.normal_flip()
    bm.to_mesh(me)
    bm.free()
    # weights from the body; each leg keeps only its own leg bones below the crotch
    L.skin_from(obj, body, 0.1)
    other = {1: '_R_', -1: '_L_'}
    for v in me.vertices:
        if v.co.z > CROTCH_Z + 0.01:
            continue
        side = 1 if v.co.x > 0 else -1
        bad = [g for g in v.groups if other[side] in obj.vertex_groups[g.group].name
               and ('Leg' in obj.vertex_groups[g.group].name or 'Foot' in obj.vertex_groups[g.group].name)]
        lost = sum(g.weight for g in bad)
        if lost <= 0:
            continue
        for g in bad:
            obj.vertex_groups[g.group].remove([v.index])
        keep = [g for g in v.groups if g.weight > 0]
        tot = sum(g.weight for g in keep)
        if tot > 0:
            for g in keep:
                obj.vertex_groups[g.group].add([v.index], g.weight / tot, 'REPLACE')
    return obj


def build_shorts_seams(shorts):
    """Darker cream seam lines laid on the shorts: centre seam down to the crotch, the J-shaped fly
    stitching, slant front pockets and the side seams. Projected from the front / side onto the shorts."""
    sb = bvh_of(shorts)
    mb = L.MeshBuilder('Lower_ShortsSeams')

    def lay(path, direction, width=0.0013, lift=0.0007):
        pts = []
        for p in path:
            hit = sb.ray_cast(p - direction * 0.25, direction, 0.5)
            if hit[0] is not None:
                pts.append((hit[0], hit[1]))
            else:
                pts.append(None)
        for (a, b) in zip(pts, pts[1:]):
            if a is None or b is None:
                continue
            (pa, na), (pb, nb) = a, b
            t = (pb - pa)
            if t.length < 1e-6:
                continue
            side = t.cross(na).normalized() * (width / 2)
            sideb = t.cross(nb).normalized() * (width / 2)
            mb.add_face([pa - side + na * lift, pb - sideb + nb * lift, pb + sideb + nb * lift, pa + side + na * lift],
                        'cream_dark', outline=0)

    front = Vector((0, 1, 0))
    N = 40
    lay([Vector((0.0, 0, 0.995 - (0.995 - 0.858) * i / N)) for i in range(N + 1)], front, width=0.0022)  # centre seam
    lay([Vector((0.016 * math.sin(math.pi / 2 * min(1, (0.995 - z) / 0.070)) if z > 0.925 else
                 0.016 * (z - 0.905) / 0.020 if z > 0.905 else 0.0, 0, z))
         for z in [0.995 - 0.090 * i / N for i in range(N + 1)]], front)                          # fly (J)
    for sgn in (-1, 1):
        lay([Vector((sgn * (0.070 + 0.048 * (i / N) ** 1.3), 0, 0.995 - 0.070 * (i / N))) for i in range(N + 1)], front)
        lay([Vector((sgn * 0.30, 0.012, 0.995 - (0.995 - SHORTS_HEM - 0.002) * i / N)) for i in range(N + 1)],
            Vector((-sgn, 0, 0)))                                                                # side seam
    obj = mb.build()
    for p in obj.data.polygons:
        p.use_smooth = True
    L.skin_from(obj, shorts, 0.05)
    return obj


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
    R, w, t = 0.0155, 0.0075, 0.0055
    A0, A1 = math.radians(-125), math.radians(125)   # angle 0 = bottom of the U

    def shoe(u, v):
        a = A0 + (A1 - A0) * u
        th = v * 2 * math.pi
        r = R + (w / 2) * math.cos(th)
        zl = -r * math.cos(a) + 0.003
        lean = 0.009 * max(0.0, -zl) / R          # lower half leans out with the skirt below the belt
        return front + Vector((r * math.sin(a), -t / 2 * math.sin(th) - 0.002 - lean, zl))
    mb.grid(L.res(40, 28), L.res(10, 8), shoe, lambda uc, vc: 'gold', outline=0.0006)
    for k in range(6):
        a = A0 + (A1 - A0) * (0.12 + 0.76 * k / 5)

        def hole(u, v, a=a):
            th, ph = u * 2 * math.pi, v * math.pi / 2
            r = 0.0016
            zl = -R * math.cos(a) + 0.003 + r * math.sin(ph) * math.sin(th)
            lean = 0.009 * max(0.0, -zl) / R
            return front + Vector((R * math.sin(a) + r * math.sin(ph) * math.cos(th), -t - 0.0022 - r * 0.4 * math.cos(ph) - lean, zl))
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


# ------------------------------------------------------------------ skirt (rebuilt to the character sheet)
# A pleated wrap skirt, short in front and long at the model's left side and the back.
# Angles: a = 0 front, pi/2 the model's left (+x, the pouch side), pi back, 3pi/2 the model's right.
# The columns start at the front edge of the long panel (a little to the model's left of the buckle),
# run round through the left side, the back and the right side, and end in front, where the short
# front part laps over the start of the long panel. The long panel's front edge runs diagonally down
# and out toward the side, so the shorts show between the short front hem and that edge, as on the sheet.
WRAP_A0 = math.radians(16)     # long panel's front edge at the waist
WRAP_DA = math.radians(36)     # ... moved this much toward the side at the hem
WRAP_OVER = math.radians(10)   # the short front part laps this far over the long panel
SKIRT_PLEATS = 28
HEM_KEYS = [  # (angle, hem length): long panel at the left side, a little shorter at the back, short in front
    (WRAP_A0, 0.215), (math.radians(90), 0.235), (math.radians(180), 0.205),
    (math.radians(270), 0.140), (math.radians(345), 0.100), (2 * math.pi + WRAP_A0 + WRAP_OVER, 0.096)]


def hem_length(a):
    """Hem length for an unwrapped angle a in [WRAP_A0, 2pi + WRAP_A0 + WRAP_OVER] (smooth steps between keys)."""
    for (a0, l0), (a1, l1) in zip(HEM_KEYS, HEM_KEYS[1:]):
        if a <= a1:
            t = min(1.0, max(0.0, (a - a0) / (a1 - a0)))
            return l0 + (l1 - l0) * t * t * (3 - 2 * t)
    return HEM_KEYS[-1][1]


def skirt_grid(body_bvh, cx, cy, radii, na=168, nv=16, extra=0.013, flare=0.105, pleat_amp=0.05, clear=0.012):
    """G[row][col], row 0 = hem, last row = waist. Also returns the hem length of every column."""
    G, lens = [], []
    a_end = 2 * math.pi + WRAP_A0 + WRAP_OVER
    for j in range(nv + 1):
        v = j / nv
        a_start = WRAP_A0 + WRAP_DA * v ** 0.9
        row = []
        for i in range(na + 1):
            u = i / na
            a = a_start + (a_end - a_start) * u
            L_ = hem_length(a)
            if j == nv:
                lens.append(L_)
            z = SKIRT_TOP - L_ * v
            tri = abs(((a / (2 * math.pi) * SKIRT_PLEATS) % 1) - 0.5) * 2  # 0..1 zigzag
            r_extra = extra + flare * (L_ / 0.22) * v ** 1.15 * (1 + pleat_amp * 6 * (tri - 0.5) * min(1.0, v * 3))
            # the short front end lies on top of the long panel where they overlap
            r_extra += 0.0045 * min(1.0, max(0.0, (a - (2 * math.pi + WRAP_A0 - math.radians(6))) / math.radians(6)))
            # under the belt the waist is tucked in, so belt and buckle sit on top of it
            k = min(1.0, max(0.0, (BELT_BOT + 0.002 - z) / 0.014))
            k = k * k * (3 - 2 * k)
            r_extra = 0.005 + (r_extra - 0.005) * k
            p = ring_point(cx, cy, radii, a % (2 * math.pi), r_extra, z)
            p = push_out(p, body_bvh, 0.004 + (clear - 0.004) * k + 0.010 * v)
            row.append(p)
        G.append(row)
    G.reverse()
    return G, lens


def pleat_shading(rgb, x, y, V, cx, cy, pleats):
    """Baked pleat shading: dark folds in the valleys, opening up toward the hem."""
    a = np.arctan2(x - cx, -(y - cy)) % (2 * np.pi)
    tri = np.abs(((a / (2 * np.pi) * pleats) % 1) - 0.5) * 2      # 1 = outer fold, 0 = inner fold
    depth = np.clip((1 - V) * 3, 0, 1)
    rgb = shade_band(rgb, depth * (0.10 * (1 - tri) + 0.20 * np.exp(-(tri / 0.07) ** 2)))
    return rgb


def frill(name, hem, cx, cy, length, top_lift, inset, weight=None, wl=0.034, amp=0.0110, flare=0.016):
    """Gathered white frill hanging from a hem polyline (resampled evenly so the gathers keep one size)."""
    # follow the hem without its pleat zigzag (average over about one pleat), so the gathers read cleanly
    W_ = 4
    pts = []
    for i in range(len(hem)):
        win = hem[max(0, i - W_):min(len(hem), i + W_ + 1)]
        c = sum(win, Vector((0, 0, 0))) / len(win)
        outer = max(win, key=lambda q: (q.x - cx) ** 2 + (q.y - cy) ** 2)
        r_out = math.hypot(outer.x - cx, outer.y - cy)
        d = Vector((c.x - cx, c.y - cy, 0)).normalized()
        pts.append(Vector((cx, cy, c.z)) + d * (r_out - 0.002))
    seg = [(pts[i + 1] - pts[i]).length for i in range(len(pts) - 1)]
    total = sum(seg)
    n = max(8, int(total / (wl / 8)))
    cum = [0.0]
    for d in seg:
        cum.append(cum[-1] + d)
    samples, wts, k = [], [], 0
    for m in range(n + 1):
        s = total * m / n
        while k < len(seg) - 1 and cum[k + 1] < s:
            k += 1
        f = (s - cum[k]) / max(1e-9, seg[k])
        samples.append(pts[k].lerp(pts[k + 1], f))
        wts.append(1.0 if weight is None else weight[k] * (1 - f) + weight[k + 1] * f)
    mb = L.MeshBuilder(name)
    ROWS = 3

    def fp(m, r):
        s_ = r / ROWS
        p = samples[m]
        radial = Vector((p.x - cx, p.y - cy, 0)).normalized()
        g = math.sin(2 * math.pi * (total * m / n) / wl)
        L_ = length * wts[m]
        # gathered at the top, opening into soft round waves at the bottom edge
        open_ = s_ ** 0.8
        return (p + radial * (-inset + flare * open_ + amp * g * open_)
                + Vector((0, 0, top_lift - (top_lift + L_) * s_ - 0.0030 * (1 - g) * s_ * s_)))
    for m in range(n):
        if wts[m] < 0.05 and wts[m + 1] < 0.05:
            continue
        for r in range(ROWS):
            mb.add_face([fp(m, r), fp(m + 1, r), fp(m + 1, r + 1), fp(m, r + 1)], 'white', outline=0.0004)
    obj = mb.build()
    for p in obj.data.polygons:
        p.use_smooth = True
    L.orient_outward(obj, Vector((cx, cy, 0.95)))
    return obj


def build_skirt(refs, body_bvh):
    cx, cy, radii = contour(SKIRT_TOP)
    G, lens = skirt_grid(body_bvh, cx, cy, radii)
    # arc length of the skirt round the hem (texture U -> metres) for even trims
    hem = G[0]
    circ = sum((hem[i + 1] - hem[i]).length for i in range(len(hem) - 1))
    waist = G[-1]
    circ_w = sum((waist[i + 1] - waist[i]).length for i in range(len(waist) - 1))
    col_u = np.linspace(0, 1, len(lens))
    lens_a = np.array(lens)

    def pattern(x, y, z, U, V):
        rgb = np.broadcast_to(COL['pink'], x.shape + (3,)).copy()
        d = V * np.interp(U, col_u, lens_a)              # metres above the hem
        rgb = paint(rgb, (d > 0.009) & (d < 0.021), COL['orange'])
        rgb = paint(rgb, (d > 0.025) & (d < 0.0285), COL['white'])
        rgb = paint(rgb, d < 0.0045, COL['white'])
        # long panel's diagonal front edge: white piping and an orange band, as along the hem
        e = U * (circ_w + (circ - circ_w) * (1 - V))       # metres from that edge
        rgb = paint(rgb, (e > 0.007) & (e < 0.018), COL['orange'])
        rgb = paint(rgb, e < 0.0040, COL['white'])
        e2 = (1 - U) * (circ_w + (circ - circ_w) * (1 - V))
        rgb = paint(rgb, e2 < 0.0035, COL['white'])
        rgb = paint(rgb, V > 0.965, COL['pink_dark'])
        rgb = paint(rgb, stitches(U * circ, d - 0.0325), hexrgb('#e2c6cf'))
        rgb = pleat_shading(rgb, x, y, V, cx, cy, SKIRT_PLEATS)
        return rgb
    _, img = grid_texture(G, 2048, 256, pattern, 'Lower_Skirt')
    sk = grid_object('Lower_Skirt', G, False, textured_material('Outfit_Skirt', img, outline=0.0012))
    L.orient_outward(sk, Vector((cx, cy, 0.95)))
    made = [sk]
    # white frills under the hem: one all round, a second, lower one under the short front part
    short_w = [min(1.0, max(0.0, (0.165 - l_) / 0.05)) for l_ in lens]
    made.append(frill('Lower_SkirtFrill', hem, cx, cy, length=0.022, top_lift=0.007, inset=0.004))
    hem2 = [p + Vector((0, 0, -0.012)) for p in hem]
    made.append(frill('Lower_SkirtFrill2', hem2, cx, cy, length=0.024, top_lift=0.004, inset=-0.004,
                      weight=short_w, wl=0.040, amp=0.013, flare=0.020))
    for o in made:
        L.skin_from(o, refs['Bottoms'], 0.15, smooth=10)
        drop_leg_weights(o)
    return made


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
    shorts = build_shorts()
    made = [shorts, build_shorts_seams(shorts)]
    made += build_belt(ws)
    made += build_skirt(refs, body_bvh)
    made.append(build_pouch())
    repaint_thighs()
    return made
