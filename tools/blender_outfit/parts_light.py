"""Last step: lighten the model once the design is fixed.
Single-material textured parts (skirts, top, sleeves, boots, hair ...) are decimated with Blender's
edge-collapse decimation, which keeps the UVs and the skin weights. Flat-colour parts whose colours
follow grid cells (cap, bow, earrings) are lightened in their own builders instead (coarser grids),
because collapsing across colour boundaries would blur the stripes. Face and Finish_Blush keep their
shape keys and are left alone."""
import bpy

RATIO = {
    'Hair': 0.45,
    'Lower_Skirt': 0.50,
    'Limb_Boot_L': 0.45, 'Limb_Boot_R': 0.45,
    'Top_Body': 0.60, 'Top_Sleeve_L': 0.55, 'Top_Sleeve_R': 0.55,
    'Top_Cuff_L': 0.55, 'Top_Cuff_R': 0.55,
    'Top_ForearmSkin_L': 0.50, 'Top_ForearmSkin_R': 0.50,
}


def tri_count(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def lighten():
    before = after = 0
    for name, ratio in RATIO.items():
        o = bpy.data.objects.get(name)
        if o is None or o.type != 'MESH' or o.data.shape_keys:
            continue
        n0 = tri_count(o)
        m = o.modifiers.new('Lighten', 'DECIMATE')
        m.decimate_type = 'COLLAPSE'
        m.ratio = ratio
        m.use_collapse_triangulate = False
        while o.modifiers[0] != m:                      # decimate before the armature deform
            with bpy.context.temp_override(object=o, active_object=o):
                bpy.ops.object.modifier_move_up(modifier=m.name)
        with bpy.context.temp_override(object=o, active_object=o):
            bpy.ops.object.modifier_apply(modifier=m.name)
        n1 = tri_count(o)
        before += n0
        after += n1
        print('LIGHT %-24s %6d -> %6d' % (name, n0, n1))
    print('LIGHT decimated parts %d -> %d' % (before, after))
