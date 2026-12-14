"""Stage 5b: repaint the VRoid face and hair textures to match the character sheet:
round anime eyes (green top -> amber bottom, round pupil, big highlights), a soft permanent cheek blush,
and honey-blonde hair with strand lines, a jagged 'angel ring' highlight and real toon shading.
Texture work is done top-down (row 0 = top of the image, as when viewed) and flipped when written back.
"""
import math

import bpy
import numpy as np
from mathutils import Vector

import outfit_lib as L


# ------------------------------------------------------------------ image helpers
def read_img(img):
    W, H = img.size
    a = np.array(img.pixels[:], dtype=np.float32).reshape(H, W, 4)
    return a[::-1].copy()          # top-down


def write_img(img, a):
    img.pixels.foreach_set(np.ascontiguousarray(a[::-1]).astype(np.float32).ravel())
    img.pack()


def lin(h):
    """Hex colour as stored in image pixels (sRGB-encoded 0..1; Blender's byte images are not linearised)."""
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def ramp(t, stops):
    """Piecewise-linear colour ramp; stops = [(t, linear rgb), ...] sorted by t."""
    t = np.clip(t, 0, 1)
    out = np.zeros(t.shape + (3,))
    for (t0, c0), (t1, c1) in zip(stops, stops[1:]):
        m = (t >= t0) & (t <= t1)
        f = ((t - t0) / max(1e-6, t1 - t0))[..., None]
        out[m] = (c0 * (1 - f) + c1 * f)[m]
    return out


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def face_material(part):
    face = bpy.data.objects['Face']
    for m in face.data.materials:
        if part in m.name:
            return m
    return None


def tex_of(m):
    return m.vrm_addon_extension.mtoon1.pbr_metallic_roughness.base_color_texture.index.source


# ------------------------------------------------------------------ eyes
def eye_boxes(alpha):
    """Centre and radii of the two iris islands (left / right halves of the texture)."""
    H, W = alpha.shape
    boxes = []
    for x0 in (0, W // 2):
        ys, xs = np.nonzero(alpha[:, x0:x0 + W // 2] > 0.08)
        xs = xs + x0
        boxes.append(((xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2, (xs.max() - xs.min()) / 2, (ys.max() - ys.min()) / 2))
    return boxes


def repaint_iris():
    m = face_material('EyeIris')
    img = tex_of(m)
    a = read_img(img)
    H, W = a.shape[:2]
    gy, gx = np.mgrid[0:H, 0:W].astype(np.float64) + 0.5
    rgb = a[..., :3].astype(np.float64)
    stops = [(0.00, lin('#173d2c')), (0.30, lin('#2c7451')), (0.50, lin('#4c9a66')),
             (0.66, lin('#a4ad62')), (0.82, lin('#e0a067')), (1.00, lin('#f3b986'))]
    for cx, cy, rx, ry in eye_boxes(a[..., 3]):
        u = (gx - cx) / rx
        v = (gy - cy) / ry                      # +v = down
        r = np.sqrt(u * u + v * v)
        inside = (r < 1.02) & (a[..., 3] > 0.01)
        col = ramp((v + 1) / 2, stops)
        th = np.arctan2(v, u)
        streak = 0.09 * np.sin(th * 46 + 3 * np.sin(th * 7)) * smooth(0.30, 0.85, r)
        col = col * (1 + streak[..., None])
        # warm glow crescent in the lower half
        glow = smooth(0.25, 0.55, v) * smooth(0.95, 0.55, r) * smooth(0.30, 0.50, r)
        col = col * (1 - 0.35 * glow[..., None]) + lin('#ffe2b0') * (0.35 * glow[..., None])
        # upper-lid shadow and dark rim
        col = col * (1 - 0.55 * smooth(-0.25, -0.95, v))[..., None]
        rim = smooth(0.80, 0.98, r)
        col = col * (1 - rim[..., None]) + lin('#122a20') * rim[..., None]
        # round pupil, a little above centre, with a soft edge
        pr = np.sqrt(u * u + ((v + 0.06) / 1.05) ** 2)
        pupil = smooth(0.33, 0.27, pr)
        col = col * (1 - pupil[..., None]) + lin('#0e1c16') * pupil[..., None]
        rgb[inside] = col[inside]
    a[..., :3] = rgb
    write_img(img, a)


def repaint_highlights():
    m = face_material('EyeHighlight')
    img = tex_of(m)
    a = read_img(img)
    H, W = a.shape[:2]
    gy, gx = np.mgrid[0:H, 0:W].astype(np.float64) + 0.5
    iris = read_img(tex_of(face_material('EyeIris')))
    boxes = eye_boxes(iris[..., 3])
    # the highlight layer covers the same place as the iris in its own texture: reuse the iris boxes
    out = np.zeros_like(a)
    out[..., :3] = 1.0
    alpha = np.zeros((H, W))
    for cx, cy, rx, ry in boxes:
        sx = (W / iris.shape[1])
        sy = (H / iris.shape[0])
        cx, cy, rx, ry = cx * sx, cy * sy, rx * sx, ry * sy
        for (du, dv, ru, rv, k) in ((-0.34, -0.40, 0.30, 0.23, 0.97), (0.38, 0.30, 0.12, 0.12, 0.92),
                                    (0.02, 0.52, 0.07, 0.05, 0.60)):
            e = ((gx - (cx + du * rx)) / (ru * rx)) ** 2 + ((gy - (cy + dv * ry)) / (rv * ry)) ** 2
            alpha = np.maximum(alpha, k * smooth(1.0, 0.75, e))
    out[..., 3] = alpha
    write_img(img, out)


def repaint_cheeks():
    """Soft permanent blush painted into the face skin texture, at the cheek points under the eyes."""
    from parts_top import bvh_of
    face = bpy.data.objects['Face']
    m = face_material('Face_00_SKIN')
    img = tex_of(m)
    a = read_img(img)
    H, W = a.shape[:2]
    me = face.data
    bvh = bvh_of(face)
    uvl = me.uv_layers.active.data
    gy, gx = np.mgrid[0:H, 0:W].astype(np.float64) + 0.5
    for s in (-1, 1):
        hit = bvh.ray_cast(Vector((s * 0.043, -0.20, 1.425)), Vector((0, 1, 0)), 0.4)
        if hit[0] is None:
            continue
        poly = me.polygons[hit[2]]
        if me.materials[poly.material_index] != m:
            continue
        loops = list(poly.loop_indices)
        vs = [face.matrix_world @ me.vertices[me.loops[li].vertex_index].co for li in loops]
        ws = [1.0 / max(1e-6, (hit[0] - v).length) for v in vs]
        uv = sum((Vector(uvl[li].uv) * w for li, w in zip(loops, ws)), Vector((0, 0))) / sum(ws)
        px, py = uv.x * W, (1 - uv.y) * H
        e = ((gx - px) / 46) ** 2 + ((gy - py) / 26) ** 2
        k = 0.30 * np.exp(-e * 1.6)
        a[..., :3] = a[..., :3] * (1 - k[..., None]) + lin('#f39aa4') * k[..., None]
    write_img(img, a)


# ------------------------------------------------------------------ hair
def repaint_hair():
    hair = bpy.data.objects['Hair']
    m = hair.data.materials[0]
    img = tex_of(m)
    a = read_img(img)
    H, W = a.shape[:2]
    rgb = a[..., :3].astype(np.float64)
    lum = rgb @ np.array([0.30, 0.55, 0.15])
    lo, hi = np.percentile(lum, 3), np.percentile(lum, 97)
    t = np.clip((lum - lo) / max(1e-6, hi - lo), 0, 1)
    col = ramp(t, [(0.0, lin('#a8754a')), (0.45, lin('#ddb07a')), (0.8, lin('#efcf9b')), (1.0, lin('#f7e2b8'))])
    gy, gx = np.mgrid[0:H, 0:W].astype(np.float64)
    vv = gy / H
    # strand lines: thin darker lines running along the strands (down the texture), fading in and out
    rng = np.random.default_rng(3)
    lines = np.zeros((H, W))
    for _ in range(46):
        x0 = rng.uniform(0, W)
        v0, v1 = sorted(rng.uniform(0.05, 1.0, 2))
        wob = rng.uniform(2, 6)
        xc = x0 + wob * np.sin(vv * rng.uniform(3, 7) + rng.uniform(0, 6))
        prof = np.exp(-((gx - xc) / rng.uniform(0.8, 1.8)) ** 2)
        fade = smooth(v0, v0 + 0.08, vv) * smooth(v1, v1 - 0.08, vv)
        lines = np.maximum(lines, prof * fade * rng.uniform(0.10, 0.22))
    col = col * (1 - lines[..., None])
    # soft sheen band across the bangs, just under the cap brim (kept faint: a strong band reads as a stripe)
    vc = 0.64 + 0.006 * np.sin(gx * 0.05 + 1.3)
    ring = smooth(vc - 0.035, vc - 0.010, vv) * smooth(vc + 0.030, vc + 0.004, vv)
    col = col * (1 - 0.26 * ring[..., None]) + lin('#fff2d6') * (0.26 * ring[..., None])
    a[..., :3] = col
    write_img(img, a)
    # the back-of-head hair cap on the body uses its own texture: give it the same colour ramp
    body = L.body_object()
    for bm_ in body.data.materials:
        if 'HairBack' in bm_.name:
            bimg = tex_of(bm_)
            b = read_img(bimg)
            bl = b[..., :3] @ np.array([0.30, 0.55, 0.15])
            bt = np.clip((bl - lo) / max(1e-6, hi - lo), 0, 1)
            b[..., :3] = ramp(bt, [(0.0, lin('#a8754a')), (0.45, lin('#ddb07a')), (0.8, lin('#efcf9b')), (1.0, lin('#f7e2b8'))])
            write_img(bimg, b)
    # real toon shading on the hair (VRoid left it flat): warm shade, soft rim
    mt = m.vrm_addon_extension.mtoon1.extensions.vrmc_materials_mtoon
    mt.shade_color_factor = (0.70, 0.55, 0.56)
    mt.shading_toony_factor = 0.86
    mt.shading_shift_factor = -0.18
    mt.parametric_rim_color_factor = (0.20, 0.16, 0.12)
    mt.parametric_rim_fresnel_power_factor = 4.5
    mt.parametric_rim_lift_factor = 0.03


def shape_hair():
    """Give the VRoid bob the sheet's silhouette: volume at the sides and back below the cap,
    and tips that flick out (most locks) or tuck in (a few). Bangs in front of the face stay put.
    Every lock is moved by a rule of its own position only, so the back-to-back duplicate faces stay together."""
    from parts_top import bvh_of
    hair = bpy.data.objects['Hair']
    me = hair.data
    mw = hair.matrix_world
    mi = mw.inverted()
    co = np.array([tuple(mw @ v.co) for v in me.vertices])
    n = len(co)
    parent = list(range(n))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    for e in me.edges:
        ra, rb = find(e.vertices[0]), find(e.vertices[1])
        if ra != rb:
            parent[ra] = rb
    root = np.array([find(i) for i in range(n)])
    zmin = {}
    for i in range(n):
        r = root[i]
        if r not in zmin or co[i, 2] < co[zmin[r], 2]:
            zmin[r] = i
    tip_z = np.array([co[zmin[r], 2] for r in root])
    tip_xy = np.array([co[zmin[r], :2] for r in root])
    h = np.modf(np.abs(np.sin(np.round(tip_xy[:, 0], 3) * 917.3 + np.round(tip_xy[:, 1], 3) * 433.1) * 43758.5))[0]

    yc = 0.02
    dx, dy = co[:, 0], co[:, 1] - yc
    r = np.sqrt(dx * dx + dy * dy) + 1e-9
    ux, uy = dx / r, dy / r
    front = np.clip(-uy, 0, 1)
    w_side = 1 - smooth(0.55, 0.93, front)                       # 0 for the bangs straight in front
    # the volume grows gradually from the cap's lower edge (found per direction), so no shelf forms under the cap
    hat = bpy.data.objects.get('JockeyHelmet')
    az = np.arctan2(uy, ux)
    edge = np.full(72, 1.50)
    if hat is not None:
        hv = np.array([tuple(hat.matrix_world @ v.co) for v in hat.data.vertices])
        hr = np.hypot(hv[:, 0], hv[:, 1] - yc)
        hv = hv[(hr > 0.07) & (hr < 0.17)]
        hb_ = ((np.arctan2(hv[:, 1] - yc, hv[:, 0]) + np.pi) / (2 * np.pi) * 72).astype(int) % 72
        for k in range(72):
            sel = hv[hb_ == k]
            if len(sel):
                edge[k] = sel[:, 2].min()
    ez = edge[((az + np.pi) / (2 * np.pi) * 72).astype(int) % 72]
    hz = smooth(ez + 0.004, ez - 0.055, co[:, 2])
    bulge = 0.010 * hz * w_side
    t = smooth(tip_z + 0.040, tip_z, co[:, 2])                    # 1 at the tip of each lock
    flick_out = h < 0.70
    radial = bulge + np.where(flick_out, 0.006, -0.004) * t * t * w_side
    lift = np.where(flick_out, 0.004, 0.0) * t * t * w_side
    # never push hair through the cap
    if hat is not None:
        hb = bvh_of(hat)
        for i in np.nonzero((radial > 1e-4) & (co[:, 2] > 1.46))[0]:
            d = Vector((ux[i], uy[i], 0))
            hit = hb.ray_cast(Vector((0, yc, co[i, 2])), d, 0.3)
            if hit[0] is not None:
                room = (hit[0] - Vector((0, yc, co[i, 2]))).length - 0.004 - r[i]
                radial[i] = max(0.0, min(radial[i], room))
    # tuck the locks that cover the ears behind them, as in the sheet's side view (the ear and earring show)
    band = (co[:, 2] > 1.415) & (co[:, 2] < 1.455)
    ear_w = np.zeros(n)
    for rt in np.unique(root[band]):
        sel = band & (root == rt)
        mx, my = np.abs(co[sel, 0]).mean(), co[sel, 1].mean()
        w = smooth(0.058, 0.070, mx) * smooth(-0.012, 0.004, my) * smooth(0.066, 0.052, my)
        if w > 0:
            ear_w[root == rt] = w
    tuck = 0.040 * ear_w * smooth(1.482, 1.452, co[:, 2]) * smooth(ez - 0.004, ez - 0.022, co[:, 2])  # stays under the cap edge
    new = co.copy()
    new[:, 1] += tuck
    new[:, 0] += ux * radial
    new[:, 1] += uy * radial
    new[:, 2] += lift
    for v, p in zip(me.vertices, new):
        v.co = mi @ Vector(tuple(p))
    me.update()
    print('HAIR: max push %.4f, locks %d, tucked %d' % (radial.max(), len(zmin), len(np.unique(root[ear_w > 0.5]))))


def build_face():
    shape_hair()
    repaint_iris()
    repaint_highlights()
    repaint_cheeks()
    repaint_hair()
    print('FACE: eyes, highlights, cheeks and hair repainted')
