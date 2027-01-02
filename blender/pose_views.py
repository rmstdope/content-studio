# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Henrik Kurelid. See LICENSE in this folder.
"""Renders a rigged humanoid (rig_humanoid.py) in eight stress poses, to see clothes that tear and
joints that bend wrongly.

The sheet is eight tiles wide, one pose each in the order of POSES, and three high: seen from the
front above, from the character's left in the middle, from the back below. Every pose is wholly inside its tile, at one scale that goes by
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

# Where the front, the character's left and the back are seen from. The front and the back are a
# little to the side, so that a forward bend shows.
SIDES = [25.0, 90.0, 205.0]
# The tile's height in the mesh's heights, with room for raised hands.
FRAME = 1.5
# The room left around the furthest point of a pose.
MARGIN = 1.04

# The stress poses: name, and the bones turned as bone, world axis and degrees. The arm poses turn
# nothing here: how the arms stand differs from mesh to mesh, so arm_aims says where they end.
# The character faces -Y, so about X a bone that hangs, as a leg does, swings to the front by a turn
# below zero, and a bone that stands, as the spine does, by one above. A knee bends by a turn above.
POSES = [
    ("rest", []),
    ("arms up", []),
    ("arms down", []),
    ("arms forward", []),
    ("elbows", []),
    ("step", [("LeftUpperLeg", "X", -60.0), ("LeftLowerLeg", "X", 70.0), ("RightUpperLeg", "X", 30.0)]),
    ("crouch", [("LeftUpperLeg", "X", -80.0), ("RightUpperLeg", "X", -80.0),
                ("LeftLowerLeg", "X", 100.0), ("RightLowerLeg", "X", 100.0),
                # The shins lean back, so the feet are turned back to lie flat.
                ("LeftFoot", "X", -20.0), ("RightFoot", "X", -20.0)]),
    ("twist and bow", [("Spine", "X", 30.0), ("Chest", "Z", 40.0), ("Head", "Z", -40.0)]),
]

SIDE_SIGNS = [("Left", 1.0), ("Right", -1.0)]
# How far from straight out an arm raised or reaching forward ends, so the two do not meet.
ARM_OUT = 10.0
# How far out from hanging the arms are brought down to: closer and they would enter the body.
ARM_DOWN = 20.0
# How far the elbows bend: past a right angle, so that it shows from the front on hanging arms.
ELBOW_BEND = 110.0


def arm_aims(pose: str, arms: dict) -> list[tuple[str, tuple[float, float, float]]]:
    """Where a pose points the arm bones, as bone and world direction, turned in this order.

    `arms` is how the arms stand at rest: for "Left" and "Right", the unit directions of the upper
    arm and of the whole arm. The character faces -Y and its left is +X.
    """
    aims = []
    out, level = math.sin(math.radians(ARM_OUT)), math.cos(math.radians(ARM_OUT))
    for side, sign in SIDE_SIGNS:
        upper, whole = arms[side]
        straight = []
        if pose == "arms up":
            # By way of straight out, so that the arm is raised beside the body and not through it.
            aims.append((side + "UpperArm", (sign, 0.0, 0.0)))
            straight = [(sign * out, 0.0, level)]
        elif pose == "arms down":
            # An arm that already hangs is left as modelled: brought closer it enters the body.
            if math.degrees(math.acos(max(-1.0, min(1.0, -whole[2])))) > ARM_DOWN:
                down = math.radians(ARM_DOWN)
                straight = [(sign * math.sin(down), 0.0, -math.cos(down))]
        elif pose == "arms forward":
            straight = [(sign * out, -level, 0.0)]
        elif pose == "elbows":
            aims.append((side + "LowerArm", bent_toward_front(upper, ELBOW_BEND)))
        for way in straight:
            aims += [(side + "UpperArm", way), (side + "LowerArm", way)]
    return aims


def bent_toward_front(upper: tuple, degrees: float) -> tuple[float, float, float]:
    """The direction that many degrees from the upper arm's, turned toward the front."""
    front = (0.0, -1.0, 0.0)
    along = sum(a * b for a, b in zip(front, upper))
    across = [f - along * u for f, u in zip(front, upper)]
    length = math.hypot(*across)
    if length < 1e-6:
        # The arm points straight to the front or the back, so there is no forward to turn to.
        across, length = [0.0, 0.0, 1.0], 1.0
    angle = math.radians(degrees)
    return tuple(math.cos(angle) * u + math.sin(angle) * a / length for u, a in zip(upper, across))


def turn(skeleton: bpy.types.Object, bone_name: str, rotation: Matrix) -> None:
    """Turns a bone by a rotation in the world, about its own head."""
    bone = skeleton.pose.bones[bone_name]
    pivot = skeleton.matrix_world @ bone.head
    spin = Matrix.Translation(pivot) @ rotation @ Matrix.Translation(-pivot)
    bone.matrix = skeleton.matrix_world.inverted() @ spin @ skeleton.matrix_world @ bone.matrix
    bpy.context.view_layer.update()


def pointing(skeleton: bpy.types.Object, bone_name: str, end: str) -> Vector:
    """The world direction from one joint to another, each the head of the bone named.

    A GLB keeps no bone tails, so the importer's are not to be relied on.
    """
    bones = skeleton.pose.bones
    head, tail = bones[bone_name].head, bones[end].head
    return (skeleton.matrix_world @ tail - skeleton.matrix_world @ head).normalized()


def rest_arms(skeleton: bpy.types.Object) -> dict:
    """How the arms stand before any pose, as arm_aims takes them."""
    return {
        side: (
            tuple(pointing(skeleton, side + "UpperArm", side + "LowerArm")),
            tuple(pointing(skeleton, side + "UpperArm", side + "Hand")),
        )
        for side, _sign in SIDE_SIGNS
    }


def ankle_heights(skeleton: bpy.types.Object) -> list[float]:
    """How high each ankle is in the world."""
    bones = skeleton.pose.bones
    return [(skeleton.matrix_world @ bones[side + "Foot"].head).z for side, _sign in SIDE_SIGNS]


def strike(skeleton: bpy.types.Object, name: str, turns: list, arms: dict) -> None:
    """Puts the skeleton in one pose."""
    for bone in skeleton.pose.bones:
        bone.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()
    standing = ankle_heights(skeleton)
    for bone_name, axis, degrees in turns:
        turn(skeleton, bone_name, Matrix.Rotation(math.radians(degrees), 4, axis))
    for bone_name, way in arm_aims(name, arms):
        end = bone_name.replace("LowerArm", "Hand").replace("UpperArm", "LowerArm")
        swing = pointing(skeleton, bone_name, end).rotation_difference(Vector(way))
        turn(skeleton, bone_name, swing.to_matrix().to_4x4())
    if name == "crouch":
        # Bent legs lift the feet. The hips come down by what the lower foot rose, so that neither
        # foot goes through the ground.
        drop = min(now - was for now, was in zip(ankle_heights(skeleton), standing))
        turn(skeleton, "Hips", Matrix.Translation(Vector((0.0, 0.0, -drop))))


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
    # Taken while the skeleton still stands as it was imported.
    arms = rest_arms(skeleton)
    for name, turns in POSES:
        strike(skeleton, name, turns, arms)
        points = posed_points(body)
        size = max([size] + [reach(points, centre, side) * MARGIN for side in SIDES])

    camera = sheet.set_up_render(bpy.context.scene, size)
    tiles = []
    for degrees in SIDES:
        for name, turns in POSES:
            strike(skeleton, name, turns, arms)
            path = "%s.%s.%d.png" % (target, name.replace(" ", "_"), int(degrees))
            tiles.append(sheet.render_tile(camera, centre, degrees, path))
    sheet.save_sheet(tiles, len(POSES), target)


if __name__ == "__main__":
    main()
