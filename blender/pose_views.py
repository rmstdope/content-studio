# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Henrik Kurelid. See LICENSE in this folder.
"""Renders a rigged humanoid (rig_humanoid.py) in eight stress poses, to see clothes that tear and
joints that bend wrongly.

The sheet is eight tiles wide, one pose each in the order of POSES, and two high: seen from the
front above, from the back below. Every pose is wholly inside its tile, at one scale that goes by
the height alone unless a pose needs more, so two takes of one mesh are drawn alike.

Usage: blender --background --python pose_views.py -- <rigged.glb> <sheet.png>
"""

import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sheet  # noqa: E402

# Where the front and the back are seen from: a little to the side, so that a forward bend shows.
SIDES = [25.0, 205.0]
# The tile's height in the mesh's heights, with room for raised hands.
FRAME = 1.5
# The room left around the furthest point of a pose.
MARGIN = 1.04

# The stress poses: bone, world axis and degrees.
POSES = [
    ("rest", []),
    ("arms up", [("LeftUpperArm", "Y", -80.0), ("RightUpperArm", "Y", 80.0)]),
    ("arms down", [("LeftUpperArm", "Y", 40.0), ("RightUpperArm", "Y", -40.0)]),
    ("arms forward", [("LeftUpperArm", "Z", -80.0), ("RightUpperArm", "Z", 80.0)]),
    ("elbows", [("LeftLowerArm", "Z", -90.0), ("RightLowerArm", "Z", 90.0)]),
    ("step", [("LeftUpperLeg", "X", 60.0), ("LeftLowerLeg", "X", -70.0), ("RightUpperLeg", "X", -30.0)]),
    ("crouch", [("LeftUpperLeg", "X", 80.0), ("RightUpperLeg", "X", 80.0),
                ("LeftLowerLeg", "X", -100.0), ("RightLowerLeg", "X", -100.0)]),
    ("twist and bow", [("Spine", "X", 30.0), ("Chest", "Z", 40.0), ("Head", "Z", -40.0)]),
]


def turn(skeleton: bpy.types.Object, bone_name: str, axis: str, degrees: float) -> None:
    """Turns a bone about a world axis through its own head."""
    bone = skeleton.pose.bones[bone_name]
    pivot = skeleton.matrix_world @ bone.head
    spin = (
        Matrix.Translation(pivot)
        @ Matrix.Rotation(math.radians(degrees), 4, axis)
        @ Matrix.Translation(-pivot)
    )
    bone.matrix = skeleton.matrix_world.inverted() @ spin @ skeleton.matrix_world @ bone.matrix
    bpy.context.view_layer.update()


def strike(skeleton: bpy.types.Object, turns: list) -> None:
    """Puts the skeleton in one pose."""
    for bone in skeleton.pose.bones:
        bone.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()
    for bone_name, axis, degrees in turns:
        turn(skeleton, bone_name, axis, degrees)


def posed_points(body: bpy.types.Object) -> list[Vector]:
    """Where the skin's vertices are in the pose struck now."""
    seen = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = seen.to_mesh()
    points = [seen.matrix_world @ vertex.co for vertex in mesh.vertices]
    seen.to_mesh_clear()
    return points


def reach(points: list[Vector], centre: Vector, degrees: float) -> float:
    """The width and height a tile needs to hold the points seen from that side."""
    angle = math.radians(degrees)
    across = Vector((math.cos(angle), math.sin(angle), 0.0))
    return 2.0 * max(max(abs((p - centre).dot(across)), abs(p.z - centre.z)) for p in points)


def main() -> None:
    source, target = sys.argv[sys.argv.index("--") + 1 :][:2]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=source)
    skeleton = next(item for item in bpy.context.scene.objects if item.type == "ARMATURE")
    # The importer adds a shape to draw the bones with; the skin is the mesh the skeleton moves.
    body = next(
        item
        for item in bpy.context.scene.objects
        if item.type == "MESH" and any(m.type == "ARMATURE" for m in item.modifiers)
    )
    for item in bpy.context.scene.objects:
        item.hide_render = item not in (body, skeleton)

    height = max(point.z for point in posed_points(body))
    centre = Vector((0.0, 0.0, height * 0.6))
    size = height * FRAME
    for _name, turns in POSES:
        strike(skeleton, turns)
        points = posed_points(body)
        size = max([size] + [reach(points, centre, side) * MARGIN for side in SIDES])

    camera = sheet.set_up_render(bpy.context.scene, size)
    tiles = []
    for degrees in SIDES:
        for name, turns in POSES:
            strike(skeleton, turns)
            path = "%s.%s.%d.png" % (target, name.replace(" ", "_"), int(degrees))
            tiles.append(sheet.render_tile(camera, centre, degrees, path))
    sheet.save_sheet(tiles, len(POSES), target)


if __name__ == "__main__":
    main()
