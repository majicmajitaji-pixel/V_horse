"""Stage 2: the jockey top — cropped body, elbow sleeves with frills, stand collar, ribbon bow + brooch.

Shapes are measured from VRoid's old top (REF_Tops) by ray casting, so the new top fits the body,
but the mesh, the pattern texture and every detail are generated here.
All positions in this file are Blender coordinates: x = model's left, -y = front, z = up.
"""
import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import outfit_lib as L

TEX_DIR = os.environ.get('OUTFIT_TEX_DIR', '/tmp/outfit_tex')
FRONT = Vector((0, -1, 0))
UP = Vector((0, 0, 1))


# ------------------------------------------------------------------ helpers
def bvh_of(obj, min_part_faces=0):
    """BVH of obj in world space. With min_part_faces, small loose parts (collars, ribbons) are dropped."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.transform(obj.matrix_world)
    if min_part_faces:
        seen, drop = set(), []
        for f in bm.faces:
            if f.index in seen:
                continue
            comp, stack = [], [f]
            seen.add(f.index)
            while stack:
                g = stack.pop()
                comp.append(g)
                for e in g.edges:
                    for h in e.link_faces:
                        if h.index not in seen:
                            seen.add(h.index)
                            stack.append(h)
            if len(comp) < min_part_faces:
                drop += comp
        bmesh.ops.delete(bm, geom=drop, context='FACES')
    t = BVHTree.FromBMesh(bm)
    bm.free()
    return t


def fill_ring(vals, valid):
    """Fill invalid entries of a circular list by linear interpolation between valid neighbours."""
    n = len(vals)
    idx = [i for i in range(n) if valid[i]]
    if not idx:
        return vals
    out = list(vals)
    for i in range(n):
        if valid[i]:
            continue
        prev = max([k for k in idx if k < i], default=idx[-1] - n)
        nxt = min([k for k in idx if k > i], default=idx[0] + n)
        t = (i - prev) / (nxt - prev)
        out[i] = vals[prev % n] * (1 - t) + vals[nxt % n] * t
    return out


def smooth_ring(vals, passes=2):
    n = len(vals)
    for _ in range(passes):
        vals = [(vals[i - 1] + 2 * vals[i] + vals[(i + 1) % n]) / 4 for i in range(n)]
    return vals


def grid_texture(G, width, height, pattern, name, ss=2, lines=True, grain=False):
    """Render a texture for a param grid G[row][col] -> 3D point.
    Texture column ~ grid column (u), texture row 0 = last grid row (v=1, image top)."""
    A = np.array([[tuple(p) for p in row] for row in G], dtype=np.float64)  # (R+1, C+1, 3)
    R, C = A.shape[0] - 1, A.shape[1] - 1
    W, H = width * ss, height * ss
    u = (np.arange(W) + 0.5) / W * C
    v = (1 - (np.arange(H) + 0.5) / H) * R
    i0 = np.clip(np.floor(u).astype(int), 0, C - 1)
    j0 = np.clip(np.floor(v).astype(int), 0, R - 1)
    fu = (u - i0)[None, :, None]
    fv = (v - j0)[:, None, None]
    P = (A[j0][:, i0] * (1 - fu) * (1 - fv) + A[j0][:, i0 + 1] * fu * (1 - fv)
         + A[j0 + 1][:, i0] * (1 - fu) * fv + A[j0 + 1][:, i0 + 1] * fu * fv)
    U = np.broadcast_to((u / C)[None, :], (H, W))
    V = np.broadcast_to((v / R)[:, None], (H, W))
    rgb = pattern(P[..., 0], P[..., 1], P[..., 2], U, V)  # (H, W, 3) sRGB 0..1
    if lines:
        rgb = line_art(rgb)
    if grain:
        rng = np.random.default_rng(7)
        rgb = rgb * (1 + (rng.standard_normal(rgb.shape[:2]) * 0.012)[..., None])
    rgb = np.clip(rgb, 0, 1).reshape(height, ss, width, ss, 3).mean(axis=(1, 3))
    os.makedirs(TEX_DIR, exist_ok=True)
    path = os.path.join(TEX_DIR, name + '.png')
    img = bpy.data.images.new(name, width, height, alpha=False)
    rgba = np.concatenate([rgb[::-1], np.ones((height, width, 1))], axis=2)  # Blender pixel rows start at the bottom
    img.pixels.foreach_set(rgba.astype(np.float32).ravel())
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    img.pack()
    return path, img


def line_art(rgb, strength=0.24, thresh=0.10):
    """Thin darker lines where one colour meets another, like the line art on the character sheet."""
    diff = np.zeros(rgb.shape[:2])
    for axis in (0, 1):
        d = np.abs(np.diff(rgb, axis=axis)).sum(axis=2)
        if axis == 0:
            diff[1:] = np.maximum(diff[1:], d)
            diff[:-1] = np.maximum(diff[:-1], d)
        else:
            diff[:, 1:] = np.maximum(diff[:, 1:], d)
            diff[:, :-1] = np.maximum(diff[:, :-1], d)
    edge = np.clip((diff - thresh) / 0.25, 0, 1)
    return rgb * (1 - strength * edge)[..., None]


def stitches(along, dist, half=0.0009, period=0.0065, duty=0.55):
    """Dashed stitch line: `dist` = signed distance to the line, `along` = position along it (metres)."""
    return (np.abs(dist) < half) & (((along / period) % 1) < duty)


def shade_band(rgb, amount):
    """Multiply-darken by amount (0..1 array): baked soft shading."""
    return rgb * (1 - np.clip(amount, 0, 1)[..., None])


def hexrgb(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


COL = {k: hexrgb(v) for k, v in {
    'pink': '#f58fa6', 'pink_dark': '#e57891', 'pink_light': '#fbc2cf', 'white': '#fbf7f8',
    'orange': '#f39a5c', 'orange_light': '#f8b98a', 'green': '#2e9a5a',
}.items()}


def paint(base, mask, color):
    """Blend `color` over `base` where mask (0..1 float or bool) is set."""
    m = np.asarray(mask, dtype=np.float64)[..., None]
    return base * (1 - m) + color * m


def band(d, half):
    """Antialiased-ish band mask (supersampling does the rest)."""
    return (np.abs(d) < half).astype(np.float64)


def textured_material(name, img, outline=0.0012):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.vrm_addon_extension.mtoon1
    t.enabled = True
    t.pbr_metallic_roughness.base_color_factor = (1, 1, 1, 1)
    t.pbr_metallic_roughness.base_color_texture.index.source = img
    mt = t.extensions.vrmc_materials_mtoon
    mt.shade_multiply_texture.index.source = img
    px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)[:, :3]
    srgb = px.mean(axis=0)                                   # image pixels are sRGB-encoded
    avg = tuple(float(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4) for c in srgb)
    L.apply_style(mt, avg, outline if outline > 0 else None)
    # the shade is (texture x shade factor): use the style's ratio to the average colour
    sh = L.anime_shade(avg)
    mt.shade_color_factor = tuple(min(1.0, s_ / max(1e-4, a)) for s_, a in zip(sh, avg))
    t.double_sided = True
    return m


def grid_object(name, G, closed_u, material):
    """Mesh from a param grid G[row][col] with UVs (u = col/C, v = row/R)."""
    R, C = len(G) - 1, len(G[0]) - 1
    verts, faces, uvs = [], [], []
    for j in range(R):
        for i in range(C):
            base = len(verts)
            verts += [G[j][i], G[j][i + 1], G[j + 1][i + 1], G[j + 1][i]]
            faces.append((base, base + 1, base + 2, base + 3))
            uvs.append([(i / C, j / R), ((i + 1) / C, j / R), ((i + 1) / C, (j + 1) / R), (i / C, (j + 1) / R)])
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    uvl = me.uv_layers.new(name='UVMap')
    for p, uv in zip(me.polygons, uvs):
        for k, li in enumerate(p.loop_indices):
            uvl.data[li].uv = uv[k]
    me.materials.append(material)
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    return obj


def orient_from_axis(obj, a, b):
    """Flip faces so normals point away from the segment a-b."""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    ab = b - a
    flip = []
    for f in bm.faces:
        c = f.calc_center_median()
        t = max(0.0, min(1.0, (c - a).dot(ab) / ab.length_squared))
        if f.normal.dot(c - (a + ab * t)) < 0:
            flip.append(f)
    bmesh.ops.reverse_faces(bm, faces=flip)
    bm.to_mesh(me)
    bm.free()


def weight_source(refs):
    """Body + old top joined (copies), so new clothes get arm/shoulder weights where the body has holes."""
    body = L.body_object()
    objs = []
    for src in (body, refs['Tops']):
        o = src.copy()
        o.data = src.data.copy()
        o.modifiers.clear()
        bpy.context.scene.collection.objects.link(o)
        objs.append(o)
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objs:
        o.hide_viewport = False
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    ws = bpy.context.view_layer.objects.active
    ws.name = 'REF_WeightSource'
    ws.hide_render = True
    return ws


# ------------------------------------------------------------------ torso
HEM_Z = 1.088
CENTER = Vector((0.0, -0.02, 1.22))
NECK_Z = 1.350


def torso_grid(tops_bvh, na=96, n_low=10, n_up=16):
    """Rows: horizontal rays from the hem up to CENTER height, then rays tilting up to the neckline."""
    def cast(o, d):
        hit = tops_bvh.ray_cast(o, d, 0.30)
        return (hit[0], (hit[0] - o).length) if hit[0] is not None else (None, None)

    def dir_a(a, e=0.0):
        return Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))

    angles = [2 * math.pi * i / na for i in range(na)]
    rows = []
    # lower rows (cylindrical)
    for j in range(n_low + 1):
        z = HEM_Z + (CENTER.z - HEM_Z) * j / n_low
        o = Vector((CENTER.x, CENTER.y, z))
        rows.append(('cyl', o, [dir_a(a) for a in angles]))
    # upper rows: per column, find the elevation where the hit reaches the neckline height
    # target neckline: a ring around the neck, ~1 cm outside the skin, slightly lower at the front
    body_bvh = bvh_of(L.body_object())
    neck = []
    for a in angles:
        o = Vector((0.0, 0.03, 1.350))
        d = Vector((math.sin(a), -math.cos(a), 0))
        hit = body_bvh.ray_cast(o, d, 0.12)
        r = (hit[0] - o).length if hit[0] is not None else 0.036
        neck.append(r + 0.010)
    neck = smooth_ring(neck, 2)
    NL = [Vector((r * math.sin(a), 0.03 - r * math.cos(a), 1.350 - 0.012 * max(0.0, math.cos(a)))) for a, r in zip(angles, neck)]
    G = []
    for kind, o, dirs in rows:
        dists, valid = [], []
        for d in dirs:
            p, dist = cast(o, d)
            ok = p is not None and dist < 0.19
            dists.append(dist if ok else 0.0)
            valid.append(ok)
        dists = smooth_ring(fill_ring(dists, valid), 1)
        G.append([o + d * (r + 0.004) for d, r in zip(dirs, dists)])
    for j in range(1, n_up):
        t = j / n_up
        dirs = [(dir_a(a) * (1 - t) + (n - CENTER).normalized() * t).normalized() for a, n in zip(angles, NL)]
        dists, valid = [], []
        for d in dirs:
            hit = tops_bvh.ray_cast(CENTER, d, 0.30)
            ok = False
            if hit[0] is not None:
                p = hit[0]
                ok = (p - CENTER).length < 0.19 and math.hypot(p.x, p.y - 0.03) > 0.045 and hit[1].dot(d) > 0
            dists.append((hit[0] - CENTER).length if ok else 0.0)
            valid.append(ok)
        # rows close to the neckline lean toward the neckline ring
        nd = [(n - CENTER).length for n in NL]
        dists = fill_ring(dists, valid)
        w = max(0.0, (t - 0.6) / 0.4) ** 2
        dists = smooth_ring([dd * (1 - w) + n * w for dd, n in zip(dists, nd)], 1)
        G.append([CENTER + d * (r + 0.004) for d, r in zip(dirs, dists)])
    G.append([n + (n - CENTER).normalized() * 0.004 for n in NL])
    # close the ring (duplicate first column at the end, for UVs)
    return [row + [row[0]] for row in G]


def torso_pattern(x, y, z, U, V):
    front = y < 0
    rgb = np.broadcast_to(COL['pink'], x.shape + (3,)).copy()
    # harlequin diamonds (projected onto the front/back plane), taller than wide as on the sheet
    sx, sz = 0.052, 0.074
    zz = z - 1.235
    xs_ = x + sx / 2   # half a cell over, so the placket runs between two columns of diamonds
    du, dv = xs_ / sx + zz / sz, xs_ / sx - zz / sz
    i, j = np.floor(du), np.floor(dv)
    odd = ((i + j) % 2) == 1
    alt = (i % 2) == 0
    rgb = paint(rgb, odd & alt, COL['white'])
    rgb = paint(rgb, odd & ~alt, COL['orange_light'])
    # side panels: plain pink under the arms
    side = (np.abs(x) > 0.105) | ((np.abs(x) > 0.080) & (z > 1.245))  # under the sleeve roots: plain pink
    rgb = paint(rgb, side, COL['pink'])
    # centre front: a narrow white zip line with a fine darker edge
    rgb = paint(rgb, front & (np.abs(x) < 0.0105), COL['pink_dark'])
    rgb = paint(rgb, front & (np.abs(x) < 0.0085), COL['white'])
    # sash over the right shoulder to the left waist: orange with white edges
    n = np.array([0.27, 0.21])
    n = n / np.linalg.norm(n)
    d = (x - (-0.10)) * n[0] + (z - 1.37) * n[1]
    rgb = paint(rgb, band(d, 0.028), COL['white'])
    rgb = paint(rgb, band(d, 0.021), COL['orange'])
    # hem: white band with an orange line above it
    rgb = paint(rgb, (z > HEM_Z + 0.012) & (z < HEM_Z + 0.017), COL['orange'])
    rgb = paint(rgb, z < HEM_Z + 0.012, COL['white'])
    # stitches: hem band, both edges of the zip line, inside both edges of the sash
    stitch_light = hexrgb('#e2c6cf')
    rgb = paint(rgb, stitches(x, z - (HEM_Z + 0.0062)), stitch_light)
    rgb = paint(rgb, front & stitches(z, np.abs(x) - 0.0062), stitch_light)
    along = (x - (-0.10)) * n[1] - (z - 1.37) * n[0]
    rgb = paint(rgb, stitches(along, np.abs(d) - 0.0170) & (np.abs(d) < 0.02), hexrgb('#f9c7a0'))
    # baked volume: the sides turn away from the light, the hem band sits in the top's shadow
    rgb = shade_band(rgb, 0.10 * np.clip((np.abs(x) - 0.065) / 0.065, 0, 1))
    rgb = shade_band(rgb, 0.06 * np.clip((HEM_Z + 0.016 - z) / 0.016, 0, 1))
    return rgb


# ------------------------------------------------------------------ sleeves
SLEEVE_X0, SLEEVE_X1 = 0.070, 0.350
ARM_Z, ARM_Y = 1.289, 0.025


def sleeve_grid(side, tops_bvh, nphi=48, nt=26):
    a = Vector((side * SLEEVE_X0, ARM_Y, ARM_Z))
    b = Vector((side * SLEEVE_X1, ARM_Y, ARM_Z))
    G = []
    prev = None
    for j in range(nt + 1):
        t = j / nt
        o = a.lerp(b, t)
        dirs = [UP * math.cos(2 * math.pi * k / nphi) + FRONT * math.sin(2 * math.pi * k / nphi) for k in range(nphi)]
        dists, valid = [], []
        for d in dirs:
            hit = tops_bvh.ray_cast(o, d, 0.12)
            ok = hit[0] is not None and (hit[0] - o).length < 0.085
            dists.append((hit[0] - o).length if ok else 0.0)
            valid.append(ok)
        if not any(valid):
            dists = prev
        else:
            dists = smooth_ring(fill_ring(dists, valid), 2)
        prev = dists
        puff = 1.0 + 0.10 * math.sin(math.pi * min(1.0, t * 1.1)) ** 1.5 + 0.06 * t ** 3
        G.append([o + d * (r * puff + 0.006) for d, r in zip(dirs, dists)])
    return [row + [row[0]] for row in G], a, b


def sleeve_pattern(x, y, z, U, V):
    rgb = np.broadcast_to(COL['pink'], x.shape + (3,)).copy()
    # U: 0 = top of the arm, going round; white stripe along the top (outer side when the arm hangs)
    ang = np.minimum(U, 1 - U) * 2 * math.pi
    rgb = paint(rgb, ang < 0.46, COL['orange'])
    rgb = paint(rgb, ang < 0.36, COL['white'])
    # orange piping at the shoulder seam and above the cuff
    rgb = paint(rgb, (V > 0.90) & (V < 0.935), COL['orange'])
    rgb = paint(rgb, V >= 0.935, COL['white'])
    # stitches either side of the stripe (sleeve radius ~5 cm: 1 rad ~ 5 cm)
    rgb = paint(rgb, stitches(x, (ang - 0.52) * 0.05) & (V < 0.90), hexrgb('#f6b7c6'))
    rgb = paint(rgb, stitches(np.abs(x) + ang * 0.05, V - 0.965) & (V > 0.935), hexrgb('#e2c6cf'))
    # underside of the arm in soft shadow, and a gentle fold shadow toward the cuff
    rgb = shade_band(rgb, 0.12 * np.clip((ang - 1.9) / 1.2, 0, 1))
    rgb = shade_band(rgb, 0.05 * np.clip((V - 0.70) / 0.2, 0, 1) * (0.5 + 0.5 * np.cos(ang * 6)))
    return rgb


def frill_ring(name, centre_fn, n=96, rows=4, key='white'):
    """A ruffled ring. centre_fn(phi, s) -> point, s in 0..1 across the ruffle."""
    mb = L.MeshBuilder(name)
    mb.grid(n, rows, lambda u, v: centre_fn(u * 2 * math.pi, v), lambda uc, vc: key, closed_u=True, outline=0.0010)
    return mb.build()


# ------------------------------------------------------------------ build
def build_top(refs):
    tops_bvh = bvh_of(refs['Tops'], min_part_faces=300)
    ws = weight_source(refs)
    made = []

    # torso
    G = torso_grid(tops_bvh)
    _, img = grid_texture(G, 1024, 512, torso_pattern, 'Top_Body')
    torso = grid_object('Top_Body', G, True, textured_material('Outfit_TopBody', img))
    L.orient_outward(torso, CENTER)
    made.append(torso)

    # sleeves + cuff frills
    for side, tag in ((1, 'L'), (-1, 'R')):
        SG, a, b = sleeve_grid(side, tops_bvh)
        _, simg = grid_texture(SG, 512, 512, sleeve_pattern, f'Top_Sleeve_{tag}')
        sl = grid_object(f'Top_Sleeve_{tag}', SG, True, textured_material(f'Outfit_Sleeve_{tag}', simg))
        orient_from_axis(sl, a, b)
        made.append(sl)
        end = SG[-1]
        nphi = len(end) - 1
        axis_end = b

        def cuff(phi, s, end=end, nphi=nphi, axis_end=axis_end, side=side):
            k = phi / (2 * math.pi) * nphi
            i0 = int(k) % nphi
            f = k - int(k)
            p = end[i0].lerp(end[(i0 + 1) % nphi], f)
            radial = (p - axis_end)
            radial.x = 0
            radial.normalize()
            wave = math.sin(phi * 14)
            out = radial * (0.002 + 0.014 * s + 0.004 * wave * s)
            along = Vector((side, 0, 0)) * (0.022 * s + 0.004 * wave * s)
            return p + out + along
        fr = frill_ring(f'Top_Cuff_{tag}', cuff)
        orient_from_axis(fr, a, b + Vector((side * 0.05, 0, 0)))
        made.append(fr)

    # stand collar on the neckline (white, open at the front for the brooch)
    top_row = G[-1][:-1]
    na = len(top_row)
    neck_axis = Vector((0.0, 0.03, 0.0))
    body_bvh = bvh_of(L.body_object())
    fixed = []
    for p in top_row:
        o = Vector((neck_axis.x, neck_axis.y, p.z + 0.015))
        d = (p - Vector((o.x, o.y, p.z)))
        d.z = 0
        d.normalize()
        hit = body_bvh.ray_cast(o, d, 0.15)
        need = (hit[0] - o).length + 0.009 if hit[0] is not None else 0
        have = (Vector((p.x, p.y, 0)) - Vector((o.x, o.y, 0))).length
        fixed.append(p + d * max(0.0, need - have))
    top_row = fixed

    def collar(u, v):
        k = u * na
        i0 = int(k) % na
        p = top_row[i0].lerp(top_row[(i0 + 1) % na], k - int(k))
        radial = p - Vector((neck_axis.x, neck_axis.y, p.z))
        radial.z = 0
        radial.normalize()
        return p + UP * (0.040 * v) + radial * (0.001 + 0.006 * v * v)
    mb = L.MeshBuilder('Top_Collar')
    mb.grid(na, 5, collar, lambda uc, vc: None if (uc < 0.035 or uc > 0.965) else ('pink' if vc > 0.8 else 'white'), outline=0.0012)
    col = mb.build()
    L.orient_outward(col, Vector((0, 0.03, 1.36)))
    made.append(col)

    for o in made:
        L.skin_from(o, ws, 0.25, smooth=6 if 'Sleeve' in o.name or 'Body' in o.name else 0)

    # forearm skin where VRoid removed the arm under its long sleeve
    for side in (1, -1):
        patch = forearm_patch(side)
        L.skin_from(patch, ws, 0.25)
        made.append(patch)

    # bow + brooch (rigid on the upper chest), placed on the chest surface below the collar
    col0 = [row[0] for row in G]
    chest = min(col0, key=lambda p: abs(p.z - 1.322))
    zs = sorted(col0, key=lambda p: p.z)

    def front_y(z):
        for p, q in zip(zs, zs[1:]):
            if p.z <= z <= q.z:
                t = (z - p.z) / max(1e-6, q.z - p.z)
                return p.y * (1 - t) + q.y * t
        return zs[-1].y if z > zs[-1].z else zs[0].y
    bow = build_bow(chest + Vector((0, -0.008, 0)), front_y)
    L.parent_to_bone(bow, 'J_Bip_C_UpperChest')
    made.append(bow)
    return made


def build_bow(c, front_y=None):
    """Ribbon bow: two puffy loops, two tails, a knot and a green brooch. c = knot centre."""
    mb = L.MeshBuilder('Top_Bow')
    OL = dict(outline=0.0008)
    for s in (-1, 1):
        def wing(u, v, s=s):
            # u: from the knot (0) to the tip (1); v: around the loop's cross-section
            th = v * 2 * math.pi
            span = 0.074 * u
            h = 0.006 + 0.030 * math.sin(math.pi * min(1.0, 0.08 + 0.95 * u)) ** 0.6 * (0.55 + 0.45 * u)
            thick = 0.003 + 0.008 * math.sin(math.pi * u)
            return c + Vector((s * span, -thick * math.sin(th) - 0.006 * u, h * math.cos(th) + 0.008 * u))
        mb.grid(16, 16, wing, lambda uc, vc: 'orange' if uc > 0.84 else 'pink', **OL)
        def tail(u, v, s=s):
            # u across the ribbon, v down the tail; V-cut at the end
            w = 0.021
            x = s * (0.006 + 0.030 * v) + (u - 0.5) * w
            cut = 0.010 * abs(u - 0.5) * 2
            zdown = -0.014 - 0.068 * v + cut * v ** 6
            y = c.y - 0.008 if front_y is None else min(c.y - 0.008, front_y(c.z + zdown) - 0.005)
            return Vector((c.x + x, y, c.z + zdown))
        mb.grid(4, 8, tail, lambda uc, vc: 'orange' if (uc < 0.2 or uc > 0.8) else 'pink', **OL)
    def knot(u, v):
        th, ph = u * 2 * math.pi, v * math.pi
        return c + Vector((0.014 * math.sin(ph) * math.cos(th), -0.009 * math.sin(ph) * math.sin(th) - 0.004, 0.018 * math.cos(ph)))
    mb.grid(16, 10, knot, lambda uc, vc: 'pink_dark', **OL)
    # brooch: gold ring + emerald dome
    def ring(u, v):
        th = u * 2 * math.pi
        r = 0.0120 + 0.0028 * math.cos(v * 2 * math.pi)
        return c + Vector((r * math.cos(th), -0.0155 - 0.0028 * math.sin(v * 2 * math.pi), r * math.sin(th)))
    mb.grid(24, 8, ring, lambda uc, vc: 'gold', outline=0.0006)
    def gem(u, v):
        th, ph = u * 2 * math.pi, v * math.pi / 2
        r = 0.0108
        return c + Vector((r * math.sin(ph) * math.cos(th), -0.0155 - r * 0.9 * math.cos(ph), r * math.sin(ph) * math.sin(th)))
    mb.grid(20, 8, gem, lambda uc, vc: 'emerald', outline=0.0006)
    obj = mb.build()
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    return obj


def forearm_patch(side, x0=0.300, x1=0.478, nphi=32, nt=10):
    """Skin-coloured tube over the forearm gap, using the body's own skin material and a skin texel."""
    body = L.body_object()
    me = body.data
    skin_idx = next(i for i, m in enumerate(me.materials) if 'SKIN' in m.name)
    body_bvh = bvh_of(body)
    axis = lambda x: Vector((side * x, ARM_Y, ARM_Z))
    dirs = [UP * math.cos(2 * math.pi * k / nphi) + FRONT * math.sin(2 * math.pi * k / nphi) for k in range(nphi)]
    ref = []
    for d in dirs:
        hit = body_bvh.ray_cast(axis(0.478), d, 0.1)
        ref.append((hit[0] - axis(0.478)).length if hit[0] is not None else 0.035)
    # a skin texel: UV of the body face hit on top of the forearm
    hit = body_bvh.ray_cast(axis(0.462), UP, 0.1)
    poly = me.polygons[hit[2]]
    uv = tuple(me.uv_layers.active.data[poly.loop_indices[0]].uv)
    # radius per angle: the body's own forearm where it exists, smoothly thickening toward the elbow where it doesn't
    def body_r(x):
        out = []
        for d in dirs:
            hit = body_bvh.ray_cast(axis(x), d, 0.1)
            out.append((hit[0] - axis(x)).length if hit[0] is not None else None)
        return out
    r45 = [r if r is not None else rr for r, rr in zip(body_r(0.452), ref)]
    G = []
    for j in range(nt + 1):
        x = x0 + (x1 - x0) * j / nt
        rb = body_r(x) if x >= 0.400 else [None] * nphi
        row = []
        for d, r_ref, r_b in zip(dirs, r45, rb):
            if r_b is not None:
                r = r_b * (1.012 if x < 0.462 else 0.990)
            else:
                r = r_ref * (1.012 + 0.14 * max(0.0, (0.452 - x) / 0.152))
            row.append(axis(x) + d * r)
        G.append(row)
    G = [row + [row[0]] for row in G]
    # per-angle UVs sampled from the body's forearm ring just past the gap
    ring_uv = []
    for d in dirs:
        o_ = axis(0.490)
        hit = body_bvh.ray_cast(o_, d, 0.1)
        if hit[0] is None:
            ring_uv.append(Vector(uv))
            continue
        poly = me.polygons[hit[2]]
        loops = list(poly.loop_indices)
        vs = [body.matrix_world @ me.vertices[me.loops[li].vertex_index].co for li in loops]
        # inverse-distance blend of the face's corner UVs
        ws = [1.0 / max(1e-6, (hit[0] - v).length) for v in vs]
        tot = sum(ws)
        ring_uv.append(sum((Vector(me.uv_layers.active.data[li].uv) * w for li, w in zip(loops, ws)), Vector((0, 0))) / tot)
    ring_uv.append(ring_uv[0])
    o = grid_object(f'Top_ForearmSkin_{"L" if side > 0 else "R"}', G, True, me.materials[skin_idx])
    uvl = o.data.uv_layers.active.data
    C_ = len(G[0]) - 1
    for p in o.data.polygons:
        for li in p.loop_indices:
            u = uvl[li].uv[0]
            k = min(C_, max(0, int(round(u * C_))))
            uvl[li].uv = ring_uv[k]
    orient_from_axis(o, axis(x0), axis(x1))
    return o
