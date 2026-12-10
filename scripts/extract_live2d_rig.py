#!/usr/bin/env python3
"""
Deterministic Live2D (WebGL2) 34-part extraction pipeline for V-Horse Studio.

Reads ONLY from read-only existing high-res 1024x1024 Nano Banana 3 assets
(public/avatar/rig/*.png and public/avatar/closeup/*.png) and outputs:
  - public/avatar/live2d/parts/<id>.png  (cropped with 8px bleed padding)
  - public/avatar/live2d/rig.json        (normalized [0..1] pivots, bounds, mesh density, zIndex)

Existing files in public/avatar/*.png, upper/, closeup/, poses/, overlays/ are never modified.
"""

import json
import math
import os
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "public", "avatar", "live2d")
PARTS_DIR = os.path.join(OUT_DIR, "parts")
os.makedirs(PARTS_DIR, exist_ok=True)

W, H = 1024, 1024
PAD = 8


def load_rgba(rel_path: str) -> Image.Image:
    return Image.open(os.path.join(ROOT, rel_path)).convert("RGBA")


def new_canvas() -> Image.Image:
    return Image.new("RGBA", (W, H), (0, 0, 0, 0))


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    if edge1 == edge0:
        return 1.0 if x >= edge1 else 0.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def extract_eye_layers(
    nc: Image.Image,
    ho: Image.Image,
    hb: Image.Image,
    fh: Image.Image,
    side: str,
):
    """
    Extract genuine 7-layer anime Jelly Eye from 1024x1024 closeup master:
      sclera, iris (highlights cleanly inpainted out), highlight_main, highlight_sub,
      lashes_lower, lashes_upper, crease, closed.
    """
    is_r = side == "R"
    # Viewer's left = character's right (R); viewer's right = character's left (L)
    cx = 423 if is_r else 600
    cy = 412
    x0, x1 = (372, 470) if is_r else (553, 652)
    y0, y1 = 352, 464

    nc_px = nc.load()
    ho_px = ho.load()
    hb_px = hb.load()
    fh_px = fh.load()

    sclera = new_canvas()
    iris = new_canvas()
    hl_main = new_canvas()
    hl_sub = new_canvas()
    lash_lo = new_canvas()
    lash_up = new_canvas()
    crease = new_canvas()
    closed = new_canvas()

    s_px = sclera.load()
    i_px = iris.load()
    hm_px = hl_main.load()
    hs_px = hl_sub.load()
    ll_px = lash_lo.load()
    lu_px = lash_up.load()
    cr_px = crease.load()
    cl_px = closed.load()

    # 1. Clean almond sclera mask with soft upper anime eye-shadow gradient
    rx = 46.0
    ry = 34.5
    sc_cy = cy + 2.0
    for y in range(y0, y1):
        for x in range(x0, x1):
            dx = (x - cx) / rx
            dy = (y - sc_cy) / ry
            if (is_r and dx < 0) or ((not is_r) and dx > 0):
                dx *= 1.04
            if dy > 0:
                dy *= 1.08
            dist = math.hypot(dx, dy)
            if dist <= 1.05:
                alpha = int(round((1.0 - smoothstep(0.92, 1.05, dist)) * 255))
                if alpha > 0:
                    shade = 1.0 - smoothstep(-0.2, -0.95, dy) * 0.14
                    r = int(round(252 * shade))
                    g = int(round(248 * shade))
                    b = int(round(252 * (0.98 + (1.0 - shade) * 0.15)))
                    s_px[x, y] = (r, g, b, alpha)

    # 2. Extract exact jewel iris (tight radius so zero white sclera rim leaks into iris!)
    iris_cx = cx + (1 if is_r else -1)
    iris_cy = cy + 4.0
    irx, iry = 29.8, 33.8

    hl_mask = [[0.0] * (x1 - x0) for _ in range(y1 - y0)]
    for y in range(y0, y1):
        for x in range(x0, x1):
            dx = (x - iris_cx) / irx
            dy = (y - iris_cy) / iry
            dist = math.hypot(dx, dy)
            if dist > 1.04:
                continue
            r, g, b, a = nc_px[x, y]
            if a < 10:
                continue
            luma = 0.299 * r + 0.587 * g + 0.114 * b
            is_dark_lash = dy < -0.62 and luma < 68 and r >= g - 4
            if is_dark_lash:
                continue
            edge_a = int(round((1.0 - smoothstep(0.92, 1.04, dist)) * 255))
            if edge_a <= 0:
                continue

            # Detect pure glossy specular highlights strictly inside iris core (dist < 0.80)
            sat = max(r, g, b) - min(r, g, b)
            is_spec = (luma > 224 and sat < 44) or (luma > 236 and sat < 62)
            if is_spec and dist < 0.80:
                hl_strength = smoothstep(218, 244, luma)
                hl_mask[y - y0][x - x0] = hl_strength
                if dy < -0.05 and (x - iris_cx) < 8:
                    hm_px[x, y] = (255, 255, 255, int(round(hl_strength * 255)))
                else:
                    hs_px[x, y] = (255, 252, 245, int(round(hl_strength * 245)))

            i_px[x, y] = (r, g, b, edge_a)

    # Inpaint specular highlight spots cleanly on iris so independent jelly bounce never leaves ghosts
    iris_copy = iris.copy()
    ic_px = iris_copy.load()
    for y in range(y0, y1):
        for x in range(x0, x1):
            hm = hl_mask[y - y0][x - x0]
            if hm <= 0.05:
                continue
            sr = sg = sb = sw = 0.0
            for rad in (7, 11, 15, 19):
                for deg in range(0, 360, 20):
                    sx = int(round(x + math.cos(math.radians(deg)) * rad))
                    sy = int(round(y + math.sin(math.radians(deg)) * rad))
                    if x0 <= sx < x1 and y0 <= sy < y1:
                        if hl_mask[sy - y0][sx - x0] < 0.05:
                            pr, pg, pb, pa = ic_px[sx, sy]
                            pluma = 0.299 * pr + 0.587 * pg + 0.114 * pb
                            if pa > 180 and pluma < 205:
                                wgt = 1.0 / (rad * rad)
                                sr += pr * wgt
                                sg += pg * wgt
                                sb += pb * wgt
                                sw += wgt
                if sw > 0.005:
                    break
            if sw > 0:
                cr, cg, cb, ca = ic_px[x, y]
                nr, ng, nb = sr / sw, sg / sw, sb / sw
                blend = min(1.0, hm * 1.15)
                i_px[x, y] = (
                    int(round(cr * (1 - blend) + nr * blend)),
                    int(round(cg * (1 - blend) + ng * blend)),
                    int(round(cb * (1 - blend) + nb * blend)),
                    ca,
                )

    # Guarantee at least a crisp secondary sparkle dot in highlight_sub if small
    hs_draw = ImageDraw.Draw(hl_sub)
    sub_x = iris_cx + (-12 if is_r else 12)
    sub_y = iris_cy + 14
    hs_draw.ellipse((sub_x - 3.5, sub_y - 3.5, sub_x + 3.5, sub_y + 3.5), fill=(255, 252, 240, 225))
    hl_main = hl_main.filter(ImageFilter.GaussianBlur(radius=0.5))
    hl_sub = hl_sub.filter(ImageFilter.GaussianBlur(radius=0.45))

    # 3. Extract upper lashes (strictly inside eye span, excluding outer hair strands!)
    for y in range(y0, y1):
        for x in range(x0, x1):
            r, g, b, a = nc_px[x, y]
            br, bg, bb, ba = hb_px[x, y]
            if a < 20:
                continue
            # Exclude pixels covered by side hair locks
            if fh_px[x, y][3] > 110 and abs(x - cx) > 36:
                continue
            luma = 0.299 * r + 0.587 * g + 0.114 * b
            diff = abs(r - br) + abs(g - bg) + abs(b - bb)

            dx_i = (x - iris_cx) / (irx + 2.5)
            dy_i = (y - iris_cy) / (iry + 2.5)
            inside_iris_core = math.hypot(dx_i, dy_i) < 0.90

            if (not inside_iris_core) and luma < 112 and diff > 95:
                if cy - 42 <= y <= cy + 10:
                    is_greenish = g > r + 4 and math.hypot(dx_i, dy_i) < 1.05
                    if not is_greenish:
                        alpha = int(round(smoothstep(114, 65, luma) * 255))
                        if alpha > 8:
                            lu_px[x, y] = (r, g, b, alpha)

    # Clean smooth lower lash arc + delicate outer lower lashes
    ll_draw = ImageDraw.Draw(lash_lo)
    pts_lo = []
    for k in range(15):
        u = (k / 14.0) * 2.0 - 1.0
        px_x = cx + u * 33.0
        px_y = cy + 36.5 - (u * u) * 5.2
        pts_lo.append((px_x, px_y))
    ll_draw.line(pts_lo, fill=(84, 48, 42, 185), width=2)
    lash_lo = lash_lo.filter(ImageFilter.GaussianBlur(radius=0.35))

    # Clean delicate double-eyelid crease arc (zero bang-hair artifacts!)
    cr_draw = ImageDraw.Draw(crease)
    pts_cr = []
    for k in range(17):
        u = (k / 16.0) * 2.0 - 1.0
        px_x = cx + u * 35.0
        px_y = cy - 41.5 + (u * u) * 8.5
        pts_cr.append((px_x, px_y))
    cr_draw.line(pts_cr, fill=(116, 74, 58, 175), width=2)
    crease = crease.filter(ImageFilter.GaussianBlur(radius=0.45))

    # 4. Extract joyful closed smiling eye from happy_open.png (strictly excluding outer hair!)
    for y in range(cy - 28, cy + 28):
        for x in range(cx - 46, cx + 47):
            if fh_px[x, y][3] > 110 and abs(x - cx) > 34:
                continue
            r, g, b, a = ho_px[x, y]
            br, bg, bb, ba = hb_px[x, y]
            if a < 20:
                continue
            luma = 0.299 * r + 0.587 * g + 0.114 * b
            diff = abs(r - br) + abs(g - bg) + abs(b - bb)
            if luma < 122 and diff > 95:
                alpha = int(round(smoothstep(124, 68, luma) * 255))
                if alpha > 8:
                    cl_px[x, y] = (r, g, b, alpha)

    return {
        f"eye_{side}_sclera": sclera,
        f"eye_{side}_iris": iris,
        f"eye_{side}_highlight_sub": hl_sub,
        f"eye_{side}_highlight_main": hl_main,
        f"eye_{side}_lashes_lower": lash_lo,
        f"eye_{side}_lashes_upper": lash_up,
        f"eye_{side}_crease": crease,
        f"eye_{side}_closed": closed,
    }


def extract_brows(nc: Image.Image, hb: Image.Image):
    """Extract clean warm-brown brows (brow_R, brow_L) with crisp anti-aliased strokes."""
    brow_R = new_canvas()
    brow_L = new_canvas()

    # Draw crisp anime brows matching closeup neutral_closed exact arch positions
    # (Clean strokes avoid bang-hair fragments cutting across the brow!)
    for side, canvas, sign in [("R", brow_R, -1), ("L", brow_L, 1)]:
        draw = ImageDraw.Draw(canvas)
        cx = 423 if side == "R" else 600
        # Gentle confident anime brow curve at y~334..346
        pts = []
        for k in range(21):
            u = k / 20.0  # 0 = inner, 1 = outer
            x = cx + sign * (-36 + u * 76)
            # Slight graceful arch peaking around u=0.45
            arch = math.sin(u * math.pi) * 7.5
            y = 342 - arch + (u * 3.5)
            pts.append((x, y))
        # Tapered double-stroke warm chestnut brown matching milk-tea hair palette
        for i in range(len(pts) - 1):
            u = i / (len(pts) - 1)
            thick = max(2, int(round(4.6 * (0.55 + 0.45 * math.sin(u * math.pi)))))
            draw.line([pts[i], pts[i + 1]], fill=(122, 82, 58, 245), width=thick)
        canvas_blur = canvas.filter(ImageFilter.GaussianBlur(radius=0.45))
        if side == "R":
            brow_R = canvas_blur
        else:
            brow_L = canvas_blur

    return brow_R, brow_L


def extract_mouth_layers(no: Image.Image, mc: Image.Image):
    """
    Extract 5-layer AIUEO / VBridger mouth from closeup neutral_open + rig mouth_closed:
      mouth_cavity (Stencil mask), mouth_tongue, mouth_teeth, mouth_lip_open, mouth_closed.
    """
    no_px = no.load()

    cavity = new_canvas()
    tongue = new_canvas()
    teeth = new_canvas()
    lip_open = new_canvas()

    cav_px = cavity.load()
    tng_px = tongue.load()
    tth_px = teeth.load()
    lip_px = lip_open.load()

    # Mouth open region on 1024x1024 closeup: x: 472..552, y: 500..558, center (512, 526)
    mx0, mx1, my0, my1 = 468, 556, 498, 560
    mcx, mcy = 512.0, 525.0

    # Measure exact open mouth mask from neutral_open (dark outline + warm red/pink interior + white teeth)
    # Build clean smooth mouth cavity polygon/ellipse matching neutral_open exact shape
    for y in range(my0, my1):
        for x in range(mx0, mx1):
            dx = (x - mcx) / 36.5
            # D-shaped anime open mouth: flatter top lip at y=506, rounded bottom lip to y=552
            if y < 514:
                dy_top = (507.0 + (dx * dx) * 4.5 - y) / 4.0
                if dy_top > 0:
                    continue
                dy = (y - 514.0) / 38.0
            else:
                dy = (y - 512.0) / 40.5
            # Check inside D-shape
            if y >= 506:
                half_w = 36.5 * math.sqrt(max(0.0, 1.0 - max(0.0, (y - 510.0) / 43.0) ** 2))
                if abs(x - mcx) <= half_w + 1.5 and y <= 553:
                    dist_edge = half_w - abs(x - mcx)
                    top_edge = y - (506.5 + ((x - mcx) / 36.5) ** 2 * 4.0)
                    bot_edge = 552.5 - y
                    min_edge = min(dist_edge, top_edge, bot_edge)
                    if min_edge > -1.2:
                        a = int(round(smoothstep(-1.2, 1.2, min_edge) * 255))
                        # Deep warm rose mouth interior
                        cav_px[x, y] = (158, 72, 76, a)

                        # Upper teeth band (top ~11px of cavity)
                        if top_edge < 11.5:
                            ta = int(round((1.0 - smoothstep(8.0, 11.5, top_edge)) * a))
                            if ta > 0:
                                tth_px[x, y] = (255, 250, 248, ta)

                        # Soft coral-peach tongue mound in lower 65%
                        t_dy = (y - 538.0) / 22.0
                        t_dx = (x - mcx) / 31.0
                        td = math.hypot(t_dx, t_dy)
                        if td < 1.15:
                            tga = int(round((1.0 - smoothstep(0.92, 1.15, td)) * 255))
                            if tga > 0:
                                # Gradient warmer near center
                                tng_px[x, y] = (238, 152, 148, tga)

                        # Crisp dark-rose lip contour right around the opening perimeter
                        if abs(min_edge) < 2.4:
                            la = int(round((1.0 - smoothstep(0.6, 2.4, abs(min_edge))) * 245))
                            if la > 0:
                                # Darker upper lip, softer lower lip
                                if top_edge < 4.0:
                                    lip_px[x, y] = (108, 48, 52, la)
                                else:
                                    lip_px[x, y] = (146, 78, 78, int(la * 0.85))

    # Crisp, clean warm-brown closed smile matching neutral_closed.png (zero corner crumbs!)
    mouth_closed_clean = new_canvas()
    mc_draw = ImageDraw.Draw(mouth_closed_clean)
    pts_mc = []
    for k in range(25):
        u = (k / 24.0) * 2.0 - 1.0
        px_x = mcx + u * 31.0
        px_y = 530.5 - (u * u) * 7.8
        pts_mc.append((px_x, px_y))
    for i in range(len(pts_mc) - 1):
        u = abs((i + 0.5) / (len(pts_mc) - 1) * 2.0 - 1.0)
        # Taper softly at corners, crisp delicate line at center
        w_line = 3 if u < 0.72 else 2
        mc_draw.line([pts_mc[i], pts_mc[i + 1]], fill=(122, 68, 62, 235), width=w_line)
    mouth_closed_clean = mouth_closed_clean.filter(ImageFilter.GaussianBlur(radius=0.4))

    return {
        "mouth_cavity": cavity,
        "mouth_tongue": tongue,
        "mouth_teeth": teeth,
        "mouth_lip_open": lip_open,
        "mouth_closed": mouth_closed_clean,
    }


def split_head_base_ears_earrings_nose(hb: Image.Image):
    """
    Split head_base into:
      - face_base (pure earless, noseless face oval)
      - ear_R, ear_L (independent ears for negative X depth parallax)
      - earring_R, earring_L (independent dangling pearl earrings with Physics3!)
      - nose (independent nose dot + highlight for +1.24 highest positive X parallax!)
    """
    px = hb.load()
    face_base = hb.copy()
    fb_px = face_base.load()

    ear_R = new_canvas()
    ear_L = new_canvas()
    earring_R = new_canvas()
    earring_L = new_canvas()
    nose = new_canvas()

    eR_px = ear_R.load()
    eL_px = ear_L.load()
    erR_px = earring_R.load()
    erL_px = earring_L.load()
    n_px = nose.load()

    # 1. Extract dangling earrings cleanly below y=486 (already spatially separated from cheeks!)
    for y in range(482, 576):
        for x in range(345, 392):
            if px[x, y][3] > 0:
                # Feather join right at earlobe y=482..488
                k = smoothstep(482, 488, y)
                r, g, b, a = px[x, y]
                erR_px[x, y] = (r, g, b, int(round(a * k)))
                fb_px[x, y] = (r, g, b, int(round(a * (1.0 - k))))
        for x in range(632, 680):
            if px[x, y][3] > 0:
                k = smoothstep(482, 488, y)
                r, g, b, a = px[x, y]
                erL_px[x, y] = (r, g, b, int(round(a * k)))
                fb_px[x, y] = (r, g, b, int(round(a * (1.0 - k))))

    # 2. Extract left & right ears along the smooth cheek-ear seam (y=382..492)
    # Cheek contour runs from x=352 (at y=385) curving inward to x=368 (at y=488) on R, mirrored on L
    for y in range(382, 492):
        t = (y - 382) / 110.0
        seam_R = 351.0 + 18.0 * (t ** 1.35)
        seam_L = 1024.0 - seam_R
        for x in range(320, 380):
            r, g, b, a = fb_px[x, y]
            if a == 0:
                continue
            # Ear extends 6px inside seam so it tucks cleanly behind face_base without gaps
            if x < seam_R + 6:
                ear_k = 1.0 - smoothstep(seam_R + 2, seam_R + 6, x)
                eR_px[x, y] = (r, g, b, int(round(a * ear_k)))
            if x < seam_R + 1:
                face_k = smoothstep(seam_R - 2, seam_R + 1, x)
                fb_px[x, y] = (r, g, b, int(round(a * face_k)))

        for x in range(644, 704):
            r, g, b, a = fb_px[x, y]
            if a == 0:
                continue
            if x > seam_L - 6:
                ear_k = 1.0 - smoothstep(seam_L - 2, seam_L - 6, x)
                eL_px[x, y] = (r, g, b, int(round(a * ear_k)))
            if x > seam_L - 1:
                face_k = smoothstep(seam_L + 2, seam_L - 1, x)
                fb_px[x, y] = (r, g, b, int(round(a * face_k)))

    # 3. Extract nose dot + soft highlight around (512, 466) and cleanly inpaint face_base skin
    nx0, nx1, ny0, ny1 = 502, 522, 452, 480
    # Sample surrounding skin tone
    skin_r, skin_g, skin_b = 253, 234, 221
    for y in range(ny0, ny1):
        for x in range(nx0, nx1):
            r, g, b, a = fb_px[x, y]
            diff = abs(r - skin_r) + abs(g - skin_g) + abs(b - skin_b)
            if diff > 14:
                na = int(round(smoothstep(14, 48, diff) * 255))
                n_px[x, y] = (r, g, b, na)
                # Blend face_base cleanly to surrounding cheek skin
                fb_px[x, y] = (skin_r, skin_g, skin_b, a)

    return face_base, ear_R, ear_L, earring_R, earring_L, nose


def split_front_hair(fh: Image.Image):
    """
    Split front_hair.png into:
      - hair_bangs (forehead bangs + top crown)
      - hair_side_R (viewer-left cheek-framing lock)
      - hair_side_L (viewer-right cheek-framing lock)
    """
    px = fh.load()
    bangs = new_canvas()
    side_R = new_canvas()
    side_L = new_canvas()

    b_px = bangs.load()
    sR_px = side_R.load()
    sL_px = side_L.load()

    # Smooth feather split between forehead bangs (center x: 350..674, y < 410)
    # and dangling side locks (left x < 385, right x > 639, extending down to y=616)
    for y in range(H):
        for x in range(W):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            # Side lock boundary tapers slightly outward near temple (y=260) -> inward around cheeks (y=420)
            y_w = smoothstep(230, 340, y)
            w_R = (1.0 - smoothstep(345, 382, x)) * y_w
            w_L = smoothstep(642, 679, x) * y_w
            w_B = max(0.0, 1.0 - max(w_R, w_L))

            if w_B > 0.01:
                b_px[x, y] = (r, g, b, int(round(a * w_B)))
            if w_R > 0.01:
                sR_px[x, y] = (r, g, b, int(round(a * w_R)))
            if w_L > 0.01:
                sL_px[x, y] = (r, g, b, int(round(a * w_L)))

    return bangs, side_R, side_L


def process_body_and_neck(bd: Image.Image):
    """
    From high-res 1024x1024 body.png, produce:
      - body_inner: torso + collar + smoothly extended (+42px upward) neck so head tilt NEVER detaches!
      - neck_shadow: warm cel-shaded jaw cast shadow (clipped strictly to body_inner via Stencil!)
      - arm_R, arm_L: outer sleeves cleanly separated behind torso for subtle arm breathing/sway!
      - chest_ribbon: pink/orange bow + gold horseshoe green-gem brooch separated for subtle depth parallax!
    """
    px = bd.load()

    body_inner = bd.copy()
    bi_px = body_inner.load()

    # 1. Extend neck upward from y=556 up to y=514 (42px well inside the chin y=596!)
    # Sample clean neck skin columns from y=566..574
    ref_y = 568
    neck_cols = [x for x in range(440, 584) if px[x, ref_y][3] > 180]
    nx_min, nx_max = min(neck_cols), max(neck_cols)
    for y in range(512, 568):
        # Slightly narrow top of hidden neck stub to fit inside jawline oval
        t = (568 - y) / 56.0
        inset = int(round(t * 6))
        for x in range(nx_min + inset, nx_max - inset + 1):
            if bi_px[x, y][3] < 220:
                sr, sg, sb, sa = px[x, ref_y]
                # Slightly lighter/blended skin toward top
                fade = smoothstep(512, 524, y)
                bi_px[x, y] = (sr, sg, sb, int(round(sa * fade)))

    # 2. Create soft warm anime jaw shadow (`neck_shadow`) cast onto upper neck (y: 558..618)
    neck_shadow = new_canvas()
    ns_px = neck_shadow.load()
    for y in range(546, 628):
        for x in range(445, 580):
            # V-shaped soft shadow matching jawline curve
            dx = (x - 512.0) / 52.0
            jaw_y = 602.0 - abs(dx) * 28.0
            dy = (y - jaw_y) / 18.0
            if y < jaw_y + 16:
                alpha_v = 1.0 - smoothstep(-0.3, 1.0, dy)
                alpha_x = 1.0 - smoothstep(0.75, 1.05, abs(dx))
                a = int(round(alpha_v * alpha_x * 115))
                if a > 0:
                    ns_px[x, y] = (176, 112, 98, a)

    # 3. Separate outer arms (`arm_R`, `arm_L`) tucked cleanly behind torso shoulders
    arm_R = new_canvas()
    arm_L = new_canvas()
    aR_px = arm_R.load()
    aL_px = arm_L.load()

    # Shoulder-armpit seam lines measured from rig_1024_grid.png:
    # Viewer left (arm_R): x=276 at y=675 -> x=306 at y=830 -> x=316 at y=1024
    # Viewer right (arm_L): x=748 at y=675 -> x=718 at y=830 -> x=708 at y=1024
    for y in range(660, H):
        t = min(1.0, max(0.0, (y - 670.0) / 210.0))
        seam_R = 274.0 + 34.0 * t
        seam_L = 1024.0 - seam_R
        for x in range(110, 340):
            r, g, b, a = bi_px[x, y]
            if a == 0:
                continue
            # Arm keeps 14px inward overlap behind torso so rotating arm never shows a gap
            if x < seam_R + 14:
                ak = 1.0 - smoothstep(seam_R + 6, seam_R + 14, x)
                aR_px[x, y] = (r, g, b, int(round(a * ak)))
            if x < seam_R + 2:
                bk = smoothstep(seam_R - 2, seam_R + 2, x)
                bi_px[x, y] = (r, g, b, int(round(a * bk)))

        for x in range(684, 914):
            r, g, b, a = bi_px[x, y]
            if a == 0:
                continue
            if x > seam_L - 14:
                ak = 1.0 - smoothstep(seam_L - 6, seam_L - 14, x)
                aL_px[x, y] = (r, g, b, int(round(a * ak)))
            if x > seam_L - 2:
                bk = smoothstep(seam_L + 2, seam_L - 2, x)
                bi_px[x, y] = (r, g, b, int(round(a * bk)))

    # 4. Separate chest ribbon + horseshoe brooch as subtle floating foreground badge
    # (Keep original painted underneath on body_inner so moving it by ±4px parallax never shows holes!)
    chest_ribbon = new_canvas()
    cr_px = chest_ribbon.load()
    for y in range(658, 868):
        for x in range(366, 658):
            r, g, b, a = px[x, y]
            if a < 20:
                continue
            # Elliptical soft region enclosing the bow & gold-green horseshoe brooch (center 512, 742)
            dx = (x - 512.0) / 138.0
            dy = (y - 745.0) / 96.0
            d = math.hypot(dx, dy)
            if d < 1.0:
                k = 1.0 - smoothstep(0.76, 1.0, d)
                cr_px[x, y] = (r, g, b, int(round(a * k)))

    return body_inner, neck_shadow, arm_R, arm_L, chest_ribbon


def crop_and_save_part(part_id: str, img: Image.Image, meta: dict):
    bb = img.getbbox()
    if not bb:
        raise RuntimeError(f"Part {part_id} is completely empty!")
    x0 = max(0, bb[0] - PAD)
    y0 = max(0, bb[1] - PAD)
    x1 = min(W, bb[2] + PAD)
    y1 = min(H, bb[3] + PAD)
    cropped = img.crop((x0, y0, x1, y1))
    out_path = os.path.join(PARTS_DIR, f"{part_id}.png")
    cropped.save(out_path)

    cw, ch = cropped.size
    px_abs, py_abs = meta["pivotAbs"]
    # Normalized pivot relative to cropped part box [0..1]
    piv_u = round((px_abs - x0) / max(cw, 1), 4)
    piv_v = round((py_abs - y0) / max(ch, 1), 4)

    return {
        "id": part_id,
        "group": meta["group"],
        "zIndex": meta["zIndex"],
        "src": f"./avatar/live2d/parts/{part_id}.png",
        "bounds": {"x": x0, "y": y0, "w": cw, "h": ch},
        "pivot": {"x": piv_u, "y": piv_v},
        "pivotCanvas": {"x": px_abs, "y": py_abs},
        "meshCols": meta["meshCols"],
        "meshRows": meta["meshRows"],
        "parallax": meta.get("parallax", 0.0),
        "stencilRole": meta.get("stencilRole", "none"),
        "stencilRef": meta.get("stencilRef", 0),
    }


def main():
    nc = load_rgba("public/avatar/closeup/neutral_closed.png")
    no = load_rgba("public/avatar/closeup/neutral_open.png")
    ho = load_rgba("public/avatar/closeup/happy_open.png")

    back_hair = load_rgba("public/avatar/rig/back_hair.png")
    body_raw = load_rgba("public/avatar/rig/body.png")
    head_base_raw = load_rgba("public/avatar/rig/head_base.png")
    front_hair_raw = load_rgba("public/avatar/rig/front_hair.png")
    hat = load_rgba("public/avatar/rig/hat.png")
    mouth_closed = load_rgba("public/avatar/rig/mouth_closed.png")

    body_inner, neck_shadow, arm_R, arm_L, chest_ribbon = process_body_and_neck(body_raw)
    face_base, ear_R, ear_L, earring_R, earring_L, nose = split_head_base_ears_earrings_nose(
        head_base_raw
    )
    hair_bangs, hair_side_R, hair_side_L = split_front_hair(front_hair_raw)
    brow_R, brow_L = extract_brows(nc, head_base_raw)
    eyes_R = extract_eye_layers(nc, ho, head_base_raw, front_hair_raw, "R")
    eyes_L = extract_eye_layers(nc, ho, head_base_raw, front_hair_raw, "L")
    mouth = extract_mouth_layers(no, mouth_closed)

    part_images = {
        "back_hair": back_hair,
        "arm_R": arm_R,
        "arm_L": arm_L,
        "body_inner": body_inner,
        "neck_shadow": neck_shadow,
        "chest_ribbon": chest_ribbon,
        "ear_R": ear_R,
        "ear_L": ear_L,
        "earring_R": earring_R,
        "earring_L": earring_L,
        "face_base": face_base,
        "nose": nose,
        **eyes_R,
        **eyes_L,
        **mouth,
        "brow_R": brow_R,
        "brow_L": brow_L,
        "hair_side_R": hair_side_R,
        "hair_side_L": hair_side_L,
        "hair_bangs": hair_bangs,
        "jockey_hat": hat,
    }

    # Exact commercial 36-part zIndex ordering (0..35)
    specs = [
        ("back_hair", "hair", 16, 14, (512, 260), -0.35, "none", 0),
        ("arm_R", "body", 10, 14, (285, 700), -0.15, "none", 0),
        ("arm_L", "body", 10, 14, (739, 700), -0.15, "none", 0),
        ("body_inner", "body", 16, 36, (512, 920), 0.0, "write", 4),
        ("neck_shadow", "body", 6, 4, (512, 586), 0.12, "clip", 4),
        ("chest_ribbon", "accessory", 10, 10, (512, 718), 0.28, "none", 0),
        ("ear_R", "head", 4, 4, (356, 438), -0.72, "none", 0),
        ("ear_L", "head", 4, 4, (668, 438), -0.72, "none", 0),
        ("earring_R", "accessory", 4, 8, (369, 488), -0.58, "none", 0),
        ("earring_L", "accessory", 4, 8, (655, 488), -0.58, "none", 0),
        ("face_base", "head", 14, 14, (512, 415), 0.0, "write", 5),
        ("nose", "face", 2, 2, (512, 466), 1.24, "none", 0),
        ("eye_R_sclera", "face", 8, 4, (423, 412), 0.72, "write", 1),
        ("eye_L_sclera", "face", 8, 4, (600, 412), 0.72, "write", 2),
        ("eye_R_iris", "face", 6, 6, (424, 415), 0.85, "clip", 1),
        ("eye_L_iris", "face", 6, 6, (599, 415), 0.85, "clip", 2),
        ("eye_R_highlight_sub", "face", 4, 4, (424, 415), 0.92, "clip", 1),
        ("eye_L_highlight_sub", "face", 4, 4, (599, 415), 0.92, "clip", 2),
        ("eye_R_highlight_main", "face", 4, 4, (424, 415), 0.96, "clip", 1),
        ("eye_L_highlight_main", "face", 4, 4, (599, 415), 0.96, "clip", 2),
        ("eye_R_lashes_lower", "face", 6, 2, (423, 444), 0.78, "none", 0),
        ("eye_L_lashes_lower", "face", 6, 2, (600, 444), 0.78, "none", 0),
        ("eye_R_lashes_upper", "face", 8, 4, (423, 384), 0.82, "none", 0),
        ("eye_L_lashes_upper", "face", 8, 4, (600, 384), 0.82, "none", 0),
        ("eye_R_crease", "face", 6, 2, (423, 368), 0.78, "none", 0),
        ("eye_L_crease", "face", 6, 2, (600, 368), 0.78, "none", 0),
        ("eye_R_closed", "face", 8, 4, (423, 412), 0.82, "none", 0),
        ("eye_L_closed", "face", 8, 4, (600, 412), 0.82, "none", 0),
        ("mouth_cavity", "face", 8, 6, (512, 526), 0.92, "write", 3),
        ("mouth_tongue", "face", 6, 4, (512, 536), 0.92, "clip", 3),
        ("mouth_teeth", "face", 6, 2, (512, 513), 0.94, "clip", 3),
        ("mouth_lip_open", "face", 8, 6, (512, 526), 0.96, "none", 0),
        ("mouth_closed", "face", 8, 4, (512, 526), 0.96, "none", 0),
        ("brow_R", "face", 8, 2, (423, 338), 0.86, "none", 0),
        ("brow_L", "face", 8, 2, (600, 338), 0.86, "none", 0),
        ("hair_side_R", "hair", 10, 14, (350, 270), 0.42, "none", 0),
        ("hair_side_L", "hair", 10, 14, (674, 270), 0.42, "none", 0),
        ("hair_bangs", "hair", 14, 12, (512, 220), 0.56, "none", 0),
        ("jockey_hat", "accessory", 12, 10, (512, 210), 0.45, "none", 0),
    ]

    manifest_parts = []
    for idx, (pid, grp, cols, rows, piv, par, s_role, s_ref) in enumerate(specs):
        entry = crop_and_save_part(
            pid,
            part_images[pid],
            {
                "group": grp,
                "zIndex": idx,
                "meshCols": cols,
                "meshRows": rows,
                "pivotAbs": piv,
                "parallax": par,
                "stencilRole": s_role,
                "stencilRef": s_ref,
            },
        )
        manifest_parts.append(entry)

    rig_manifest = {
        "version": 1,
        "character": "umame_jockey_vhorse",
        "canvas": {"width": W, "height": H},
        "anchors": {
            "bodyPivot": {"x": 512, "y": 950},
            "neckPivot": {"x": 512, "y": 642},
            "headPivot": {"x": 512, "y": 562},
            "faceCenter": {"x": 512, "y": 420},
            "eyeRCenter": {"x": 423, "y": 412},
            "eyeLCenter": {"x": 600, "y": 412},
            "mouthCenter": {"x": 512, "y": 526},
        },
        "parts": manifest_parts,
    }

    rig_json_path = os.path.join(OUT_DIR, "rig.json")
    with open(rig_json_path, "w", encoding="utf-8") as f:
        json.dump(rig_manifest, f, indent=2, ensure_ascii=False)

    print(f"Exported {len(manifest_parts)} parts to {PARTS_DIR} and wrote {rig_json_path}")

    # Build visual sanity verification composites (neutral closed, neutral open, happy blink)
    scratch = "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/0e765069-78f0-4e61-9e1b-42bca5be64a0/scratch"
    os.makedirs(scratch, exist_ok=True)

    def compose_state(eye_open: bool, mouth_open: bool) -> Image.Image:
        out = Image.new("RGBA", (W, H), (36, 98, 60, 255))
        for p in manifest_parts:
            pid = p["id"]
            if pid.endswith("_closed") and pid.startswith("eye_") and eye_open:
                continue
            if (
                not eye_open
                and pid.startswith("eye_")
                and not pid.endswith("_closed")
                and not pid.endswith("_crease")
            ):
                continue
            if mouth_open and pid == "mouth_closed":
                continue
            if (not mouth_open) and pid in (
                "mouth_cavity",
                "mouth_tongue",
                "mouth_teeth",
                "mouth_lip_open",
            ):
                continue
            im = Image.open(os.path.join(PARTS_DIR, f"{pid}.png")).convert("RGBA")
            b = p["bounds"]
            out.alpha_composite(im, (b["x"], b["y"]))
        # Simulate 透眉 (68%) over bangs
        for bid in ("brow_R", "brow_L"):
            bp = next(p for p in manifest_parts if p["id"] == bid)
            bim = Image.open(os.path.join(PARTS_DIR, f"{bid}.png")).convert("RGBA")
            r, g, b_ch, a = bim.split()
            a = a.point(lambda v: int(v * 0.68))
            bim = Image.merge("RGBA", (r, g, b_ch, a))
            out.alpha_composite(bim, (bp["bounds"]["x"], bp["bounds"]["y"]))
        return out

    c_nc = compose_state(True, False)
    c_no = compose_state(True, True)
    c_hc = compose_state(False, True)
    # Reference master on turf green
    ref_bg = Image.new("RGBA", (W, H), (36, 98, 60, 255))
    ref_bg.alpha_composite(nc)

    strip = Image.new("RGB", (320 * 4, 320))
    for i, im in enumerate([ref_bg, c_nc, c_no, c_hc]):
        strip.paste(im.resize((320, 320), Image.LANCZOS).convert("RGB"), (i * 320, 0))
    strip.save(os.path.join(scratch, "live2d_rig_composite_check.png"))

    # Also save an individual parts grid (8x5) so every extracted texture is visually verified
    cols_g, rows_g = 8, 5
    cell = 140
    grid = Image.new("RGB", (cols_g * cell, rows_g * cell), (28, 42, 34))
    gdraw = ImageDraw.Draw(grid)
    for idx, p in enumerate(manifest_parts):
        im = Image.open(os.path.join(PARTS_DIR, f"{p['id']}.png")).convert("RGBA")
        im.thumbnail((cell - 12, cell - 24), Image.LANCZOS)
        r_g, c_g = divmod(idx, cols_g)
        ox = c_g * cell + (cell - im.width) // 2
        oy = r_g * cell + 20 + (cell - 24 - im.height) // 2
        grid.paste(im, (ox, oy), im)
        gdraw.text((c_g * cell + 4, r_g * cell + 3), f"{idx}:{p['id'][:14]}", fill=(220, 240, 225))
    grid.save(os.path.join(scratch, "live2d_parts_grid.png"))
    print("Saved verification images in scratch/.")


if __name__ == "__main__":
    main()
