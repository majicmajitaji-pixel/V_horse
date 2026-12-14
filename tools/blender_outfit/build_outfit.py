"""Build the V_horse jockey outfit on top of the VRoid base body.

Run with the Blender `bpy` module and the VRM Add-on for Blender enabled:
    BLENDER_USER_SCRIPTS=<dir with addons/io_scene_vrm> python -I build_outfit.py <base.vrm> <out.vrm> [stage]

The base VRM keeps VRoid's face, hair, body, bones, expressions and spring bones.
VRoid's own clothes (Tops / Bottoms / Shoes materials on the Body mesh) are removed and kept only as
hidden REF_* objects, used as weight sources for the new clothes, then deleted before export.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402

import outfit_lib as L  # noqa: E402
from parts_head import build_helmet  # noqa: E402
from parts_top import build_top  # noqa: E402
from parts_lower import build_lower  # noqa: E402
from parts_limbs import build_limbs  # noqa: E402
from parts_finish import build_finish  # noqa: E402
from parts_heel import apply_heels  # noqa: E402

CLOTH_PARTS = ('Tops', 'Bottoms', 'Shoes')


def strip_vroid_clothes():
    body = L.body_object()
    refs = {}
    for part in CLOTH_PARTS:
        ref = L.split_by_material(body, part, f'REF_{part}')
        ref.hide_render = True
        ref.hide_viewport = True
        refs[part] = ref
    L.delete_faces_by_material(body, CLOTH_PARTS)
    # drop the now unused material slots
    me = body.data
    used = {p.material_index for p in me.polygons}
    for i in reversed(range(len(me.materials))):
        if i not in used:
            me.materials.pop(index=i)
    return refs


def main(src, out, stage=1):
    L.import_base(src)
    refs = strip_vroid_clothes()
    build_helmet()
    if stage >= 2:
        build_top(refs)
    if stage >= 3:
        build_lower(refs)
    if stage >= 4:
        build_limbs(refs)
    if stage >= 5:
        build_finish(refs)
        apply_heels()  # last: changes the feet's rest pose and lifts the model
    print('REFS', {k: len(v.data.polygons) for k, v in refs.items()})
    L.export_vrm(out)
    print('EXPORTED', out, os.path.getsize(out))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 5)
