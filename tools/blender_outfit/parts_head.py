"""Jockey helmet + wraparound goggles (port of the web preview's hat.js), built in Blender."""
import math

import bpy

import outfit_lib as L
from outfit_lib import MeshBuilder, P, parent_to_bone, human_bone, orient_outward

D = math.radians


def build_helmet(center=(0.0, 1.50, -0.018), rx=0.130, ry=0.142, rz=0.140):
    cx, cy, cz = center

    def theta_max(a):
        f = ((1 + math.cos(a)) / 2) ** 1.3
        return D(117 - 33 * f)

    def shell_pt(theta, a, s=1.0):
        return P(cx + math.sin(theta) * math.sin(a) * rx * s,
                 cy + math.cos(theta) * ry * s,
                 cz + math.sin(theta) * math.cos(a) * rz * s)

    mb = MeshBuilder('JockeyHelmet')
    OL = dict(outline=0.0014)
    OPEN_W, OPEN_H = 0.44, 0.34   # back opening: half-width (rad of azimuth) and height (rad of polar angle)

    def arch(a):
        """How far the lower edge is pushed up at azimuth a (0 outside the opening)."""
        b = math.atan2(math.sin(a - math.pi), math.cos(a - math.pi))
        return OPEN_H * math.sqrt(max(0.0, 1 - (b / OPEN_W) ** 2)) if abs(b) < OPEN_W else 0.0

    # 1. pink shell
    def shell(u, v):
        a = u * 2 * math.pi - math.pi
        return shell_pt(v * (theta_max(a) - arch(a)), a)
    mb.grid(L.res(144, 96), L.res(40, 28), shell, lambda uc, vc: 'pink', closed_u=False, **OL)

    # 1b. white centre panel, front edge -> over the top -> back edge
    def meridian(psi, x, s):
        k = math.sqrt(max(0.0, 1 - (x / rx) ** 2))
        return P(cx + x * s, cy + math.cos(psi) * ry * k * s, cz + math.sin(psi) * rz * k * s)
    psi_f, psi_b = theta_max(0) - 0.02, -(theta_max(math.pi) - OPEN_H - 0.004)

    def panel(u, v):
        psi = psi_b + (psi_f - psi_b) * v
        w = 0.056 * (0.70 + 0.30 * math.cos(psi))
        return meridian(psi, (u * 2 - 1) * w, 1.006)
    mb.grid(L.res(25, 13), L.res(60, 30), panel, lambda uc, vc: 'white_shade' if abs(uc - 0.5) < 0.022 else 'white', outline=0)

    # 2. band: orange / green / white stripes around the lower edge
    BAND_A = D(128)  # the strap stops where the back opening starts

    def band(u, v):
        a = (u * 2 - 1) * BAND_A
        return shell_pt(theta_max(a) - 0.30 * (1 - v), a, 1.012)
    mb.grid(L.res(72, 40), 20, band, lambda uc, vc: 'orange' if vc < 0.2 else 'green' if vc < 0.75 else 'white', outline=0)

    # 3. top button (squashed sphere)
    def button(u, v):
        a, t = u * 2 * math.pi, v * math.pi
        r = 0.016
        return P(cx + math.sin(t) * math.cos(a) * r, cy + ry - 0.004 + math.cos(t) * r * 0.55, cz + math.sin(t) * math.sin(a) * r)
    mb.grid(16, 10, button, lambda uc, vc: 'pink_dark', outline=0)

    # back opening: the shell above already stops at the arch; add its rim and the adjuster strap

    back = MeshBuilder('JockeyHelmetBack')

    # a dark-pink rim just outside the arch
    def rim(u, v):
        b = (u * 2 - 1) * OPEN_W * 1.04
        a = math.pi + b
        k = math.sqrt(max(0.0, 1 - (b / (OPEN_W * 1.04)) ** 2))
        th = theta_max(a) - OPEN_H * 1.04 * k - 0.016 * v
        return shell_pt(th, a, 1.004)
    back.grid(40, 2, rim, lambda uc, vc: 'pink_dark', outline=0)
    # strap across the bottom of the opening, with an adjuster tab on one side
    def strap(u, v):
        b = (u * 2 - 1) * OPEN_W * 1.08
        a = math.pi + b
        th = theta_max(a) - 0.050 + 0.026 * v
        return shell_pt(th, a, 1.030)
    back.grid(L.res(30, 20), 3, strap, lambda uc, vc: 'pink_dark' if uc < 0.70 else 'pink', outline=0.0008)
    def tab(u, v):
        b = OPEN_W * (0.30 + 0.30 * u)
        a = math.pi + b
        th = theta_max(a) - 0.054 + 0.034 * v
        return shell_pt(th, a, 1.036)
    back.grid(4, 3, tab, lambda uc, vc: 'white', outline=0.0006)

    # 4. brim
    def brim(u, v):
        a = (u - 0.5) * D(170)
        e = shell_pt(theta_max(a), a, 1.0)
        reach = 0.072 * max(0.0, math.cos(a)) ** 2.4 * v
        # e is a Blender vector: x, -z, y  ->  move along (sin a, 0, cos a) in three.js space
        return e + P(math.sin(a) * reach, -reach * 0.22, math.cos(a) * reach)
    mb.grid(L.res(48, 36), 8, brim, lambda uc, vc: 'pink_dark' if vc > 0.85 else 'pink', outline=0.0012)

    # 5. goggles
    SPAN = D(74)
    H_TOP, H_BOT, RIM, RIM_U = 0.092, 0.017, 0.0135, 0.05

    def shape(x, d):
        """Goggle outline at normalised position x in [-1, 1]; d=0 outer edge, d=1 inner edge of the rim.
        Returns (bottom, top) heights above the helmet centre."""
        ax = abs(x)
        top = H_TOP - 0.012 * ax ** 4 - RIM * d
        bot = H_BOT + 0.006 * ax ** 4 + 0.030 * max(0.0, 1 - (x * (1 - RIM_U * d) / 0.22) ** 2) ** 1.5 + RIM * d
        if ax > 0.80:
            t = min(1.0, (ax - 0.80) / 0.20)
            mid, half = (top + bot) / 2, (top - bot) / 2 * math.sqrt(max(0.0, 1 - t * t))
            top, bot = mid + half, mid - half
        return bot, top

    def gp(x, h, d, sc):
        u = x * (1 - RIM_U * d)
        th = math.acos(max(-1.0, min(1.0, h / ry)))
        return shell_pt(th, u * SPAN, sc)

    def rim_scale(d):
        return 1.052 + 0.020 * math.sin(math.pi * max(0.0, min(1.0, d)))

    NX = L.res(120, 72)
    xs = [-math.cos(math.pi * i / NX) for i in range(NX + 1)]  # denser near the rounded ends
    loop = [(x, 1) for x in xs] + [(x, 0) for x in reversed(xs[1:-1])]  # along the top, back along the bottom

    def ring(k, d):
        x, is_top = loop[k % len(loop)]
        b, t = shape(x, d)
        return gp(x, t if is_top else b, d, rim_scale(d))

    ND = 6
    for j in range(ND):
        d0, d1 = j / ND, (j + 1) / ND
        key = 'frame_shade' if d0 >= 0.80 else 'frame'
        for k in range(len(loop)):
            mb.add_face([ring(k, d0), ring(k + 1, d0), ring(k + 1, d1), ring(k, d1)], key, outline=0.0012)

    # see-through lens inside the rim, with two diagonal highlight streaks
    NT = L.res(24, 8)
    for j in range(NT):
        for i in range(NX):
            x0, x1 = xs[i], xs[i + 1]
            def lp(x, t):
                b, tp = shape(x, 1.0)
                return gp(x, b + (tp - b) * t, 1.0, 1.056)
            pts = [lp(x0, j / NT), lp(x1, j / NT), lp(x1, (j + 1) / NT), lp(x0, (j + 1) / NT)]
            mb.add_face(pts, 'lens', outline=0, alpha=0.45)

    # highlight streaks: thin slanted strips just in front of the lens
    for c, w in ((0.10, 0.065), (0.36, 0.030)):
        NS = 10
        for j in range(NS):
            t0, t1 = 0.38 + 0.52 * j / NS, 0.38 + 0.52 * (j + 1) / NS
            def sp(t, side, c=c, w=w):
                x = (c - 0.55 * t) / 0.9 + side * w
                b, tp = shape(x, 1.0)
                return gp(x, b + (tp - b) * t, 1.0, 1.0585)
            mb.add_face([sp(t0, -1), sp(t0, 1), sp(t1, 1), sp(t1, -1)], 'shine', outline=0, alpha=0.8)

    # orange pads at both ends of the goggles
    for sgn in (-1, 1):
        def pad(a, b, sgn=sgn):
            u = sgn * (0.96 + 0.16 * a)
            hm = (H_TOP + H_BOT) / 2 + 0.006
            h = hm - 0.016 + 0.032 * b
            bulge = math.sin(math.pi * a) * math.sin(math.pi * b)
            th = math.acos(max(-1.0, min(1.0, h / ry)))
            return shell_pt(th, u * SPAN, 1.030 + 0.012 * bulge)
        mb.grid(10, 6, pad, lambda uc, vc: 'orange', outline=0.0010)

    obj = mb.build(merge=1e-6)
    orient_outward(obj, P(cx, cy - 0.03, cz - 0.02))
    extra = back.build(merge=1e-6)
    orient_outward(extra, P(cx, cy - 0.03, cz - 0.02))
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    obj.select_set(True)
    extra.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = 'JockeyHelmet'
    parent_to_bone(obj, human_bone('head'))
    return obj
