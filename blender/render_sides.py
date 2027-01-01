# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Henrik Kurelid. See LICENSE in this folder.
"""Renders a GLB straight on from its front, right side, back and left side, for the painting.

Each picture shows the mesh's colours as they are, with no light on them, on a clear ground.
worker/mesh/paint_all_round.py lays pictures drawn over these back on the mesh, and finds each
point of the mesh in them from SIDE and FRAME: it has the same two numbers.

Usage: blender --background --python render_sides.py -- <in.glb> <out>
Writes <out>0.png, <out>90.png, <out>180.png and <out>270.png.
"""

import math
import sys

import bpy
from mathutils import Vector

# The degrees round the up axis each picture is taken from: 0 looks at the front, which faces -Y,
# and 90 at the mesh's right side. As worker/mesh/colour_from_picture.py counts a turn.
SIDES = (0, 90, 180, 270)
# The side of a picture, in pixels.
SIDE = 1024
# How many times the diagonal of the mesh's box a picture is across.
FRAME = 1.15


def main() -> None:
    source, target = sys.argv[sys.argv.index("--") + 1 :][:2]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=source)
    scene = bpy.context.scene
    meshes = [item for item in scene.objects if item.type == "MESH"]
    corners = [item.matrix_world @ Vector(corner) for item in meshes for corner in item.bound_box]
    low = Vector([min(corner[axis] for corner in corners) for axis in range(3)])
    high = Vector([max(corner[axis] for corner in corners) for axis in range(3)])
    centre, size = (low + high) / 2.0, (high - low).length

    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "FLAT"
    scene.display.shading.color_type = "TEXTURE"
    scene.render.film_transparent = True
    scene.render.resolution_x = scene.render.resolution_y = SIDE
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = "Standard"
    camera_data = bpy.data.cameras.new("camera")
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = size * FRAME
    camera = bpy.data.objects.new("camera", camera_data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    for degrees in SIDES:
        angle = math.radians(degrees)
        camera.location = centre + Vector((-math.sin(angle), -math.cos(angle), 0.0)) * size * 3.0
        camera.rotation_euler = (centre - camera.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = "%s%d.png" % (target, degrees)
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main()
