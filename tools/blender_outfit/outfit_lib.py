"""Shared helpers for building the V_horse jockey outfit in Blender (bpy + VRM Add-on for Blender).

Coordinates: helpers take "glTF/three.js" coordinates (Y up, the model faces +Z) and convert them to
Blender (Z up, the model faces -Y), so numbers measured in the web preview can be reused as-is.
"""
import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector


# ---------------------------------------------------------------- coordinates
def P(x, y, z):
    """three.js (x, y, z) -> Blender Vector."""
    return Vector((x, -z, y))


# ---------------------------------------------------------------- colours / materials
def _s2l(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hexlin(h):
    h = h.lstrip('#')
    return tuple(_s2l(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4))


# OUTFIT_LIGHT=0 builds the full-detail model (finer grids, no decimation), e.g. for before/after pictures.
LIGHT = os.environ.get('OUTFIT_LIGHT', '1') != '0'


def res(full, light):
    """Grid size: the light value for the shipped model, the full one when OUTFIT_LIGHT=0."""
    return light if LIGHT else full


PALETTE = {
    'pink': '#f58fa6', 'pink_dark': '#e06d89', 'pink_shoe': '#ee86a0',
    'white': '#fbf7f8', 'white_shade': '#e9e1e8',
    'cream': '#fbf5e8', 'cream_dark': '#ddcdb0',
    'green': '#2e9a5a', 'orange': '#f39a5c', 'orange_dark': '#e98546',
    'red': '#e8546e', 'brown': '#7a4a2a', 'brown_dark': '#5a341c',
    'gold': '#e2b04a', 'gold_dark': '#b98a2c',
    'frame': '#f4f1f3', 'frame_shade': '#c9c3cc', 'lens': '#cfe8e4', 'shine': '#ffffff',
    'pearl': '#fffaf3', 'emerald': '#2f9b62', 'grey_dark': '#3a3438',
}
OUTLINE = hexlin('#5a2a35')
_mats = {}


def _lin2srgb(c):
    return c * 12.92 if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


def anime_shade(rgb_lin):
    """Shade colour for a base colour (linear): darker, a little more saturated, pulled toward violet,
    so shadows read as coloured light instead of grey. Pale colours get a soft lavender shade."""
    r, g, b = (_lin2srgb(c) for c in rgb_lin)
    light = (r + g + b) / 3
    if light > 0.86:      # whites / near whites
        sr, sg, sb = r * 0.90, g * 0.86, b * 0.93
    else:
        sr, sg, sb = r * 0.84, g * 0.72, b * 0.84 + 0.02
    return tuple(_s2l(max(0.0, min(1.0, c))) for c in (sr, sg, sb))


def apply_style(mt, rgb_lin, outline=None):
    """Shared look for every outfit material: coloured shade, soft rim light, outline tinted from the base colour."""
    mt.shade_color_factor = anime_shade(rgb_lin)
    mt.shading_toony_factor = 0.88
    mt.shading_shift_factor = -0.12
    mt.gi_equalization_factor = 0.85
    mt.parametric_rim_color_factor = (0.22, 0.18, 0.22)
    mt.parametric_rim_fresnel_power_factor = 4.0
    mt.parametric_rim_lift_factor = 0.04
    mt.rim_lighting_mix_factor = 0.7
    if outline is not None and outline > 0:
        mt.outline_width_mode = 'worldCoordinates'
        mt.outline_width_factor = outline
        r, g, b = rgb_lin
        mt.outline_color_factor = (r * 0.22 + 0.02, g * 0.14 + 0.005, b * 0.20 + 0.012)
        mt.outline_lighting_mix_factor = 0.6


def mtoon(key, outline=0.0012, alpha=1.0, color=None, double_sided=True, texture=None):
    """A flat-colour MToon material (optionally with an image texture). Cached by key."""
    name = f'Outfit_{key}' + ('' if outline > 0 else '_noOL') + ('' if alpha >= 1 else f'_a{int(alpha*100)}')
    if name in _mats:
        return _mats[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.vrm_addon_extension.mtoon1
    t.enabled = True
    r, g, b = hexlin(color or PALETTE[key])
    t.pbr_metallic_roughness.base_color_factor = (r, g, b, alpha)
    if alpha < 1.0:
        t.alpha_mode = 'BLEND'
    mt = t.extensions.vrmc_materials_mtoon
    apply_style(mt, (r, g, b), outline if outline > 0 else None)
    t.double_sided = double_sided
    if texture:
        img = bpy.data.images.load(texture, check_existing=True)
        t.pbr_metallic_roughness.base_color_texture.index.source = img
        t.pbr_metallic_roughness.base_color_factor = (1, 1, 1, alpha)
        mt.shade_multiply_texture.index.source = img
        mt.shade_color_factor = (0.82, 0.76, 0.82)
    _mats[name] = m
    return m


# ---------------------------------------------------------------- mesh building
class MeshBuilder:
    """Collects quads/triangles with a material key per face and turns them into one object."""

    def __init__(self, name):
        self.name = name
        self.verts = []
        self.faces = []
        self.mats = []
        self.mat_index = {}
        self.uvs = []  # per face list of (u, v) or None

    def _mi(self, key, **mat_kw):
        k = (key, tuple(sorted(mat_kw.items())))
        if k not in self.mat_index:
            self.mat_index[k] = (len(self.mat_index), mat_kw)
        return self.mat_index[k][0]

    def add_face(self, pts, key, uv=None, **mat_kw):
        base = len(self.verts)
        self.verts.extend(pts)
        self.faces.append(tuple(range(base, base + len(pts))))
        self.mats.append(self._mi(key, **mat_kw))
        self.uvs.append(uv)

    def grid(self, nu, nv, fn, key_fn, uv_fn=None, closed_u=False, **mat_kw):
        """fn(u, v) -> Blender point; key_fn(uc, vc) -> material key (or None to skip) per cell."""
        cache = {}

        def pt(i, j):
            if (i, j) not in cache:
                cache[(i, j)] = fn(i / nu, j / nv)
            return cache[(i, j)]

        for j in range(nv):
            for i in range(nu):
                key = key_fn((i + 0.5) / nu, (j + 0.5) / nv)
                if key is None:
                    continue
                i1 = (i + 1) % nu if closed_u else i + 1
                quad = [pt(i, j), pt(i1 if closed_u else i + 1, j), pt(i1 if closed_u else i + 1, j + 1), pt(i, j + 1)]
                uv = None
                if uv_fn:
                    uv = [uv_fn(i / nu, j / nv), uv_fn((i + 1) / nu, j / nv), uv_fn((i + 1) / nu, (j + 1) / nv), uv_fn(i / nu, (j + 1) / nv)]
                if isinstance(key, tuple):
                    self.add_face(quad, key[0], uv, **key[1])
                else:
                    self.add_face(quad, key, uv, **mat_kw)

    def build(self, merge=1e-6, keep=None):
        """keep(centroid) -> bool drops faces (e.g. to cut an opening) before the mesh is made."""
        if keep is not None:
            kept = [(f, m, uv) for f, m, uv in zip(self.faces, self.mats, self.uvs)
                    if keep(sum((self.verts[i] for i in f), Vector((0, 0, 0))) / len(f))]
            self.faces = [k[0] for k in kept]
            self.mats = [k[1] for k in kept]
            self.uvs = [k[2] for k in kept]
        me = bpy.data.meshes.new(self.name)
        me.from_pydata([tuple(v) for v in self.verts], [], self.faces)
        me.update()
        for key, (idx, kw) in sorted(self.mat_index.items(), key=lambda kv: kv[1][0]):
            me.materials.append(mtoon(key[0], **kw))
        for p, mi in zip(me.polygons, self.mats):
            p.material_index = mi
        if any(self.uvs):
            uvl = me.uv_layers.new(name='UVMap')
            for p, uv in zip(me.polygons, self.uvs):
                for k, li in enumerate(p.loop_indices):
                    uvl.data[li].uv = uv[k] if uv else (0.5, 0.5)
        obj = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(obj)
        if merge:
            bm = bmesh.new()
            bm.from_mesh(me)
            loose = [v for v in bm.verts if not v.link_faces]
            bmesh.ops.delete(bm, geom=loose, context='VERTS')
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=merge)
            bm.to_mesh(me)
            bm.free()
        for p in me.polygons:
            p.use_smooth = True
        return obj


# ---------------------------------------------------------------- rigging helpers
def armature():
    return next(o for o in bpy.data.objects if o.type == 'ARMATURE')


def human_bone(name):
    hb = armature().data.vrm_addon_extension.vrm1.humanoid.human_bones
    return getattr(hb, name).node.bone_name


def parent_to_bone(obj, bone_name):
    """Rigid parenting to one bone, keeping the world position."""
    arm = armature()
    mw = obj.matrix_world.copy()
    obj.parent = arm
    obj.parent_type = 'BONE'
    obj.parent_bone = bone_name
    obj.matrix_world = mw


def skin_from(obj, source, max_dist=0.2, smooth=0):
    """Give obj the vertex groups of `source` (nearest surface, interpolated) and an Armature modifier."""
    arm = armature()
    for g in source.vertex_groups:
        if g.name not in obj.vertex_groups:
            obj.vertex_groups.new(name=g.name)
    mod = obj.modifiers.new('wt', 'DATA_TRANSFER')
    mod.object = source
    mod.use_vert_data = True
    mod.data_types_verts = {'VGROUP_WEIGHTS'}
    mod.vert_mapping = 'POLYINTERP_NEAREST'
    mod.layers_vgroup_select_src = 'ALL'
    mod.layers_vgroup_select_dst = 'NAME'
    mod.use_max_distance = True
    mod.max_distance = max_dist
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)
    if smooth:
        bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
        obj.data.use_paint_mask_vertex = False
        bpy.ops.object.vertex_group_smooth(group_select_mode='ALL', factor=0.5, repeat=smooth)
        bpy.ops.object.mode_set(mode='OBJECT')
    # normalise and keep the 4 strongest weights per vertex (glTF limit)
    bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
    # drop empty groups
    used = set()
    for v in obj.data.vertices:
        for g in v.groups:
            if g.weight > 1e-4:
                used.add(g.group)
    for g in reversed(list(obj.vertex_groups)):
        if g.index not in used:
            obj.vertex_groups.remove(g)
    obj.parent = arm
    obj.parent_type = 'OBJECT'
    am = obj.modifiers.new('Armature', 'ARMATURE')
    am.object = arm
    return obj


def split_by_material(src_obj, name_pattern, new_name):
    """Copy the faces of src_obj whose material name contains name_pattern into a new object."""
    me = src_obj.data.copy()
    obj = bpy.data.objects.new(new_name, me)
    bpy.context.scene.collection.objects.link(obj)
    obj.matrix_world = src_obj.matrix_world.copy()
    for g in src_obj.vertex_groups:
        obj.vertex_groups.new(name=g.name)
    # vertex group weights are stored on the mesh, so the copy keeps them
    bm = bmesh.new()
    bm.from_mesh(me)
    kill = [f for f in bm.faces if name_pattern not in me.materials[f.material_index].name]
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bm.to_mesh(me)
    bm.free()
    return obj


def delete_faces_by_material(obj, patterns):
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    kill = [f for f in bm.faces if any(p in me.materials[f.material_index].name for p in patterns)]
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bm.to_mesh(me)
    bm.free()


def body_object():
    return next(o for o in bpy.data.objects if o.type == 'MESH' and any('Body_00_SKIN' in m.name for m in o.data.materials if m))


def orient_outward(obj, center):
    """Flip faces so their normals point away from `center` (Blender coords). Needed for MToon outlines."""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    flip = [f for f in bm.faces if f.normal.dot(f.calc_center_median() - center) < 0]
    bmesh.ops.reverse_faces(bm, faces=flip)
    bm.to_mesh(me)
    bm.free()


def import_base(path):
    import addon_utils
    bpy.ops.wm.read_factory_settings(use_empty=True)
    addon_utils.enable('io_scene_vrm', default_set=True, handle_error=None)
    bpy.ops.import_scene.vrm(filepath=path)


def export_vrm(path):
    for o in list(bpy.data.objects):
        if o.name.startswith('REF_'):
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.ops.export_scene.vrm(filepath=path)
