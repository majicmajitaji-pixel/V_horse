#!/usr/bin/env python3
"""
Extracts 4 pixel-aligned neck-down full-body RGBA textures (832x1248) into
public/avatar/live2d_bodies/ for the Hybrid WebGL2 Live2D Engine:
  - body_default.png
  - body_point.png
  - body_guts.png
  - body_think.png

Reads ONLY from existing read-only assets and never touches any existing files.
Also generates scratch verification composites checking exact alignment between
the 39-part 1024x1024 Live2D head rig and all 4 full-body textures.
"""

import json
import math
import os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "public", "avatar", "live2d_bodies")
os.makedirs(OUT_DIR, exist_ok=True)

W, H = 832, 1248


def smoothstep(e0: float, e1: float, x: float) -> float:
    if e1 == e0:
        return 1.0 if x >= e1 else 0.0
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def load_rgba(rel: str) -> Image.Image:
    return Image.open(os.path.join(ROOT, rel)).convert("RGBA")


def build_headless_neck_body(
    full_img: Image.Image,
    rig_torso: Image.Image,
    keep_hand_boxes=(),
) -> Image.Image:
    """
    Remove head/hair/earrings cleanly above the collar while preserving any raised hands
    (e.g. pointing finger, guts fists), then composite the clean hairless white stand
    collar + smoothly extended neck from body_rig/torso.png.
    """
    out = full_img.copy()
    px = out.load()

    # 1. Clear head, cap, bangs, back hair, earrings (x: 288..544, y: 0..294)
    # Use a gentle V-shaped lower boundary right at the top of the jacket shoulders (y=282..294)
    for y in range(0, 302):
        for x in range(278, 554):
            # Never erase raised gloved hands inside keep_hand_boxes
            in_hand = False
            for hx0, hy0, hx1, hy1 in keep_hand_boxes:
                if hx0 <= x < hx1 and hy0 <= y < hy1:
                    in_hand = True
                    break
            if in_hand:
                continue

            # Above y=268: everything in head box is hair/head/hat -> erase completely
            if y < 268:
                px[x, y] = (0, 0, 0, 0)
            else:
                # Between y=268..302: collar/shoulders sit inside y >= 282;
                # hair tips hang down around x: 295..380 and 452..537 down to y=288
                dx = abs(x - 416)
                if dx < 54:
                    # Center collar zone: erase above y=274 (will be cleanly replaced by rig_torso collar+neck)
                    if y < 286:
                        px[x, y] = (0, 0, 0, 0)
                else:
                    # Outer hair tips flanking neck: erase above y=292 (shoulders start below y=292)
                    if y < 292:
                        px[x, y] = (0, 0, 0, 0)
                    elif y < 298:
                        # Soft feather check: only remove milk-tea hair pixels (warm beige)
                        r, g, b, a = px[x, y]
                        is_beige_hair = a > 0 and r > 155 and g > 115 and b < 150 and (r - b) > 35 and r < 235
                        if is_beige_hair:
                            px[x, y] = (0, 0, 0, 0)

    # 2. Composite pristine hairless white stand collar + neck from rig_torso (y: 256..312, x: 356..476)
    t_px = rig_torso.load()
    collar_patch = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    cp_px = collar_patch.load()
    for y in range(254, 314):
        for x in range(358, 474):
            r, g, b, a = t_px[x, y]
            if a == 0:
                continue
            # Feather bottom edge y=300..314 smoothly into existing jacket neckline
            w_bot = 1.0 - smoothstep(300, 314, y)
            cp_px[x, y] = (r, g, b, int(round(a * w_bot)))

    # 3. Paint clean smooth neck cylinder strictly within inner neck width (x=393..439)
    # and blend smoothly into rig_torso's neck skin over y=272..280
    nx0, nx1 = 393, 439
    for y in range(234, 274):
        for x in range(384, 448):
            cp_px[x, y] = (0, 0, 0, 0)

    for y in range(234, 281):
        t = max(0.0, (280 - y) / 46.0)
        inset = int(round(t * 2.0))
        fade_top = smoothstep(234, 242, y)
        blend_bot = 1.0 - smoothstep(273, 280, y)
        # Subtle warm anime chin-cast shadow under jawline
        shadow_k = 1.0 - smoothstep(278, 254, y) * 0.05
        for x in range(nx0 + inset, nx1 - inset + 1):
            u = (x - (nx0 + inset)) / max(1.0, (nx1 - inset) - (nx0 + inset))
            if u < 0.05 or u > 0.95:
                sr, sg, sb = 114, 72, 66
            else:
                side_shade = 1.0 - ((u - 0.5) * 2.0) ** 2 * 0.05
                sr = int(round(244 * side_shade))
                sg = int(round(202 * side_shade))
                sb = int(round(186 * side_shade))
            nr = int(round(sr * shadow_k))
            ng = int(round(sg * shadow_k))
            nb = int(round(sb * shadow_k))
            na = int(round(255 * fade_top))
            if y >= 273:
                er, eg, eb, ea = cp_px[x, y]
                if ea > 200:
                    nr = int(round(nr * blend_bot + er * (1.0 - blend_bot)))
                    ng = int(round(ng * blend_bot + eg * (1.0 - blend_bot)))
                    nb = int(round(nb * blend_bot + eb * (1.0 - blend_bot)))
                    na = ea
            cp_px[x, y] = (nr, ng, nb, na)

    out.alpha_composite(collar_patch)
    return out


def build_body_think(
    body_default: Image.Image,
    body_guts: Image.Image,
) -> Image.Image:
    """
    Create a clean asymmetric thinking pose body (body_think.png):
      - Character's right arm (viewer's left) raised naturally bent (from body_guts)
      - Character's left arm (viewer's right) resting calmly near side/waist (from body_default)
      - Same pixel-exact torso, collar, belt, wrap skirt, striped knee-highs, and riding boots!
    """
    out = body_default.copy()
    o_px = out.load()
    g_px = body_guts.load()

    # Clear the entire downward right arm + cuff + forearm (viewer's left) cleanly outside torso & skirt
    for y in range(280, 720):
        for x in range(120, 344):
            if y < 508:
                if x < 338:
                    o_px[x, y] = (0, 0, 0, 0)
            else:
                # Below y=508: skirt flares out smoothly from x=290 (at y=508) down to x=248 (at y=620)
                t = min(1.0, (y - 508) / 92.0)
                skirt_edge = 304 - 56 * t if y < 600 else 255
                if x < skirt_edge:
                    o_px[x, y] = (0, 0, 0, 0)

    # Composite crisp bent right arm from body_guts cleanly with feathered shoulder join
    arm_patch = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ap_px = arm_patch.load()
    for y in range(262, 500):
        for x in range(210, 348):
            r, g, b, a = g_px[x, y]
            if a == 0:
                continue
            wk = 1.0 - smoothstep(336, 348, x)
            ap_px[x, y] = (r, g, b, int(round(a * wk)))

    out.alpha_composite(arm_patch)
    return out


def main():
    nc = load_rgba("public/avatar/neutral_closed.png")
    pt = load_rgba("public/avatar/poses/point_closed.png")
    gt = load_rgba("public/avatar/poses/guts_closed.png")
    rig_torso = load_rgba("public/avatar/body_rig/torso.png")

    body_default = build_headless_neck_body(nc, rig_torso)
    body_point = build_headless_neck_body(pt, rig_torso, keep_hand_boxes=[(200, 210, 286, 345)])
    body_guts = build_headless_neck_body(
        gt, rig_torso, keep_hand_boxes=[(215, 260, 290, 360), (540, 260, 615, 360)]
    )
    body_think = build_body_think(body_default, body_guts)

    bodies = {
        "body_default": body_default,
        "body_point": body_point,
        "body_guts": body_guts,
        "body_think": body_think,
    }

    for name, im in bodies.items():
        path = os.path.join(OUT_DIR, f"{name}.png")
        im.save(path)
        print(f"Saved {path} size={im.size} bbox={im.getbbox()}")

    # --- Visual Verification with TRUE Live2D z-order: back_hair -> body_full -> front head ---
    rig = json.load(open(os.path.join(ROOT, "public/avatar/live2d/rig.json"), encoding="utf-8"))
    parts_dir = os.path.join(ROOT, "public/avatar/live2d/parts")

    back_hair_1024 = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    front_head_1024 = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    BODY_SKIP = {
        "body_inner",
        "arm_R",
        "arm_L",
        "chest_ribbon",
        "neck_shadow",
        "eye_R_closed",
        "eye_L_closed",
        "mouth_cavity",
        "mouth_tongue",
        "mouth_teeth",
        "mouth_lip_open",
    }
    for p in rig["parts"]:
        pid = p["id"]
        if pid in BODY_SKIP:
            continue
        pim = Image.open(os.path.join(parts_dir, f"{pid}.png")).convert("RGBA")
        b = p["bounds"]
        if pid == "back_hair":
            back_hair_1024.alpha_composite(pim, (b["x"], b["y"]))
        else:
            front_head_1024.alpha_composite(pim, (b["x"], b["y"]))

    head_scale = 0.404
    attach_x = 416.0
    attach_y = 252.0
    hw = int(round(1024 * head_scale))
    hh = int(round(1024 * head_scale))
    bh_scaled = back_hair_1024.resize((hw, hh), Image.LANCZOS)
    fh_scaled = front_head_1024.resize((hw, hh), Image.LANCZOS)
    hx = int(round(attach_x - 512 * head_scale))
    hy = int(round(attach_y - 562 * head_scale))
    print(f"Hybrid head placement: scale={head_scale}, attach=({attach_x},{attach_y}), topLeft=({hx},{hy})")

    scratch = "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/0e765069-78f0-4e61-9e1b-42bca5be64a0/scratch"
    os.makedirs(scratch, exist_ok=True)

    tw, th = 260, 390
    sheet = Image.new("RGB", (tw * 4, th * 2), (34, 96, 58))
    for i, (name, bim) in enumerate(bodies.items()):
        sheet.paste(bim.resize((tw, th), Image.LANCZOS), (i * tw, 0), bim.resize((tw, th), Image.LANCZOS))
        comp = Image.new("RGBA", (W, H), (34, 96, 58, 255))
        comp.alpha_composite(bh_scaled, (hx, hy))
        comp.alpha_composite(bim)
        comp.alpha_composite(fh_scaled, (hx, hy))
        sheet.paste(comp.resize((tw, th), Image.LANCZOS).convert("RGB"), (i * tw, th))
    sheet.save(os.path.join(scratch, "live2d_fullbody_4poses_check.png"))

    comp0 = Image.new("RGBA", (W, H), (34, 96, 58, 255))
    comp0.alpha_composite(bh_scaled, (hx, hy))
    comp0.alpha_composite(body_default)
    comp0.alpha_composite(fh_scaled, (hx, hy))
    seam = comp0.crop((290, 170, 542, 370)).resize((504, 400), Image.LANCZOS)
    seam.save(os.path.join(scratch, "live2d_neck_seam_check.png"))
    print("Saved updated verification checks.")


if __name__ == "__main__":
    main()
