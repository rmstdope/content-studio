# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Henrik Kurelid. See LICENSE in this folder.
"""Renders a contact sheet of a GLB from four sides, for review without opening Blender.

Usage: blender --background --python render_views.py -- <in.glb> <out.png>
"""

import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sheet  # noqa: E402

# Name, degrees round the up axis, degrees looked down on from; as `core/meshTurn.ts` has them.
VIEWS = [("front", 0.0, 0.0), ("left", 90.0, 0.0), ("back", 180.0, 0.0), ("three-quarter", 35.0, 45.0)]


def main() -> None:
    source, target = sys.argv[sys.argv.index("--") + 1 :][:2]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=source)
    meshes = [item for item in bpy.context.scene.objects if item.type == "MESH"]
    corners = [item.matrix_world @ Vector(corner) for item in meshes for corner in item.bound_box]
    low = Vector([min(corner[axis] for corner in corners) for axis in range(3)])
    high = Vector([max(corner[axis] for corner in corners) for axis in range(3)])
    print("BOUNDS", [round(value, 3) for value in (high - low)])
    print(
        "COUNTS",
        sum(len(item.data.vertices) for item in meshes),
        sum(len(item.data.polygons) for item in meshes),
    )
    camera = sheet.set_up_render(bpy.context.scene, (high - low).length * 1.05)
    tiles = [
        sheet.render_tile(camera, (low + high) / 2.0, degrees, "%s.%s.png" % (target, name), elevation)
        for name, degrees, elevation in VIEWS
    ]
    sheet.save_sheet(tiles, len(tiles), target)


if __name__ == "__main__":
    main()
