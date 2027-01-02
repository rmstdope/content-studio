# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Henrik Kurelid. See LICENSE in this folder.
"""Rigs a cleaned humanoid mesh: finds the joints from the mesh's shape, builds a skeleton with
Godot's humanoid bone names and skins the mesh with automatic weights. pose_views.py tries it.

The mesh must come from normalise.py: one closed surface in an A-pose, facing -Y, standing on the
ground. The character's left is +X.

A mesh no skeleton fits, because a foot or an arm cannot be found, ends with status 3 and says
which on the last line of its errors.

Long clothes (a robe, a dress, a long skirt) are given with --long-clothes, which the studio tells
by the mesh's shape: their cloth then moves as one piece and is not parted into two legs.

Usage: blender --background --python rig_humanoid.py -- <clean.glb> <rigged.glb> [--long-clothes]
"""

import math
import random
import sys

import bmesh
import bpy
from mathutils import Vector

# The status that says no skeleton fits the mesh (make_mesh.py's REFUSED).
REFUSED = 3
SLICES = 140
# Where the shoulder joint sits, as shares of the height.
SHOULDER_BELOW_NECK = 0.06
SHOULDER_INSET = 0.03
# Where the crotch is put, as a share of the height, when a robe or a skirt hides the legs.
CROTCH_UNDER_A_ROBE = 0.47
# The heights, as shares, between which two legs are looked for to tell a robe from trousers.
SHIN_FROM = 0.1
SHIN_TO = 0.2
# How far apart the points sampled on the surface are, in metres.
SAMPLE_SPACING = 0.004
# Vertices further apart than this along X, as a share of the height, are separate limbs.
LIMB_GAP = 0.006
SIDES = [("Left", 1.0), ("Right", -1.0)]
LEG_BONES = ["UpperLeg", "LowerLeg", "Foot", "Toes"]
# Long clothes. How far out from the middle, as a share of the height, the cloth goes over from
# following both legs alike to following its own side's.
CLOTH_BLEND = 0.4
# How much of the cloth's leg weight follows the legs, at the hips, the knees and the ankles; the
# rest stays with the hips, so that the lap does not swallow the belt in a crouch.
FOLLOW_HIPS = 0.3
FOLLOW_KNEE = 0.8
FOLLOW_ANKLE = 1.0
# The feet, up to this far above the ankles, keep their own weights, and the cloth's come in over
# this share of the height above them.
FEET_TO = 1.3
CLOTH_FADE = 0.06

class Shape:
    """The mesh as horizontal slices, each a list of limbs: runs of vertices along X."""

    def __init__(self, points: list[Vector]) -> None:
        self.height = max(point.z for point in points)
        self.legs_hidden = False
        self.step = self.height / SLICES
        self.slices: list[list[list[Vector]]] = [[] for _ in range(SLICES + 1)]
        rows: list[list[Vector]] = [[] for _ in range(SLICES + 1)]
        for point in points:
            rows[min(int(point.z / self.step), SLICES)].append(point)
        gap = self.height * LIMB_GAP
        for index, row in enumerate(rows):
            row.sort(key=lambda point: point.x)
            limbs: list[list[Vector]] = []
            for point in row:
                if limbs and point.x - limbs[-1][-1].x <= gap:
                    limbs[-1].append(point)
                else:
                    limbs.append([point])
            self.slices[index] = limbs

    def limbs_at(self, z: float) -> list[list[Vector]]:
        return self.slices[min(max(int(z / self.step), 0), SLICES)]

    def central(self, z: float) -> list[Vector]:
        """The limb that crosses the middle, or the one nearest to it."""
        limbs = self.limbs_at(z)
        return min(limbs, key=lambda limb: 0.0 if limb[0].x <= 0.0 <= limb[-1].x
                   else min(abs(limb[0].x), abs(limb[-1].x)))

    def limb_on(self, z: float, side: float, within: float) -> list[Vector]:
        """The limb on one side whose centre is nearest the middle but not across it.

        Under a robe to the ankles there is one limb, across the middle: its half on that side is
        the leg. That is done only once `legs_hidden` has been set.
        """
        middle = self.central(z)
        if self.legs_hidden and middle[0].x <= 0.0 <= middle[-1].x:
            half = [point for point in middle if 0.0 < point.x * side < within]
            if half:
                return half
        limbs = [limb for limb in self.limbs_at(z) if centre_of(limb).x * side > 0.0]
        limbs = [limb for limb in limbs if abs(centre_of(limb).x) < within] or limbs
        return min(limbs, key=lambda limb: abs(centre_of(limb).x), default=[])


def sample_surface(body: bpy.types.Object) -> list[Vector]:
    """Points spread evenly over the surface, close enough together to slice it.

    The mesh's own vertices are too far apart for that once it has been reduced.
    """
    chooser = random.Random(1)
    vertices = body.data.vertices
    body.data.calc_loop_triangles()
    points = [vertex.co.copy() for vertex in vertices]
    for triangle in body.data.loop_triangles:
        a, b, c = [vertices[index].co for index in triangle.vertices]
        for _ in range(int(triangle.area / (SAMPLE_SPACING * SAMPLE_SPACING)) + 1):
            u = chooser.random()
            v = chooser.random()
            if u + v > 1.0:
                u, v = 1.0 - u, 1.0 - v
            points.append(a + (b - a) * u + (c - a) * v)
    return points


def centre_of(points: list[Vector]) -> Vector:
    low = Vector([min(point[axis] for point in points) for axis in range(3)])
    high = Vector([max(point[axis] for point in points) for axis in range(3)])
    return (low + high) / 2.0


def no_skeleton(part: str) -> None:
    """Ends with the status that says no skeleton fits, naming what could not be found."""
    said = "One of its %s could not be found. Both feet and both arms must show, apart from the body."
    print(said % part, file=sys.stderr)
    sys.exit(REFUSED)


def leg_points(shape: Shape, z: float, side: float, within: float) -> list[Vector]:
    """One side's leg at a height. A leg that does not reach it has no foot a skeleton fits."""
    limb = shape.limb_on(z, side, within)
    if not limb:
        no_skeleton("feet")
    return limb


def arm_shows(shape: Shape, side: float) -> bool:
    """Whether some slice from half height to the shoulders has a limb beside the body there."""
    for index in range(int(SLICES * 0.5), int(SLICES * 0.86)):
        z = (index + 0.5) * shape.step
        if not shape.limbs_at(z):
            continue
        middle = shape.central(z)
        for limb in shape.limbs_at(z):
            if limb is not middle and centre_of(limb).x * side > abs(centre_of(middle).x):
                return True
    return False


def find_joints(points: list[Vector]) -> dict[str, Vector]:
    shape = Shape(points)
    height = shape.height
    step = shape.step

    def near_the_middle(z: float) -> list[list[Vector]]:
        return [limb for limb in shape.limbs_at(z) if abs(centre_of(limb).x) < height * 0.12
                or limb[0].x <= 0.0 <= limb[-1].x]

    # The crotch: going up from the knees, where the two legs become one limb.
    crotch = height * 0.5
    for index in range(int(SLICES * 0.25), int(SLICES * 0.65)):
        z = (index + 0.5) * step
        if len(near_the_middle(z)) == 1:
            crotch = z
            break
    # A robe to the ankles shows one limb at the shins as well, in most of the slices there: one
    # slice alone could be two boots that touch. The crotch is then put where it is on most
    # bodies, and each leg is taken to be its half of the robe.
    shins = range(int(SLICES * SHIN_FROM), int(SLICES * SHIN_TO))
    single = [index for index in shins if len(near_the_middle((index + 0.5) * step)) == 1]
    if len(single) > len(shins) * 0.5:
        shape.legs_hidden = True
        crotch = height * CROTCH_UNDER_A_ROBE
    print("LEGS %s" % ("hidden: the crotch is placed by proportion" if shape.legs_hidden else "seen"))

    # The armpits: going down from the shoulders, where the arms come away from the chest.
    armpit = height * 0.72
    for index in range(int(SLICES * 0.86), int(SLICES * 0.55), -1):
        z = (index + 0.5) * step
        if len(shape.limbs_at(z)) >= 3:
            armpit = z
            break

    if not all(arm_shows(shape, side) for _name, side in SIDES):
        no_skeleton("arms")

    # The neck: the narrowest slice between the armpits and the top of the head.
    neck = armpit
    narrowest = math.inf
    for index in range(int((armpit + height * 0.04) / step), int(SLICES * 0.9)):
        limb = shape.central((index + 0.5) * step)
        width = limb[-1].x - limb[0].x
        if width < narrowest:
            narrowest = width
            neck = (index + 0.5) * step

    joints: dict[str, Vector] = {}
    hips_z = crotch + height * 0.035
    trunk = neck - height * SHOULDER_BELOW_NECK - hips_z
    for name, share in [("Hips", 0.0), ("Spine", 0.22), ("Chest", 0.48), ("UpperChest", 0.74)]:
        z = hips_z + trunk * share
        middle = centre_of(shape.central(z))
        joints[name] = Vector((0.0, middle.y, z))
    neck_middle = centre_of(shape.central(neck))
    joints["Neck"] = Vector((0.0, neck_middle.y, neck))
    joints["Head"] = Vector((0.0, neck_middle.y, neck + (height - neck) * 0.3))
    joints["HeadTop"] = Vector((0.0, neck_middle.y, height))

    # Clothes hide the armpit, so the shoulder is placed from the neck: a little below it, and
    # a little inside the outline at that height.
    shoulder_z = neck - height * SHOULDER_BELOW_NECK
    outline = shape.central(shoulder_z)
    ankle_z = height * 0.055
    for side_name, side in SIDES:
        # Arm: from the shoulder to the hand, which is the part furthest out to that side.
        edge = outline[-1].x if side > 0.0 else outline[0].x
        shoulder = Vector((edge - side * height * SHOULDER_INSET, neck_middle.y, shoulder_z))
        tip = max(points, key=lambda point: point.x * side)
        hand = centre_of([point for point in points if (point - tip).length < height * 0.07])
        wrist = hand + (shoulder - hand).normalized() * height * 0.03
        elbow = (shoulder + wrist) / 2.0
        elbow = centre_of([point for point in points if (point - elbow).length < height * 0.05])
        joints[side_name + "Shoulder"] = Vector(
            (shoulder.x * 0.3, shoulder.y, shoulder.z + height * 0.01)
        )
        joints[side_name + "UpperArm"] = shoulder
        joints[side_name + "LowerArm"] = elbow
        joints[side_name + "Hand"] = wrist
        joints[side_name + "HandTip"] = wrist + (wrist - elbow).normalized() * height * 0.09

        # Leg: each joint in the middle of the leg at its height.
        within = height * 0.2
        hip = centre_of(leg_points(shape, crotch - step * 2.0, side, within))
        ankle = centre_of(leg_points(shape, ankle_z, side, within))
        knee_z = (hips_z + ankle_z) / 2.0
        knee = centre_of(leg_points(shape, knee_z, side, within))
        foot = [point for point in points if point.z < ankle_z and point.x * side > 0.0
                and abs(point.x - ankle.x) < height * 0.1]
        if not foot:
            no_skeleton("feet")
        front = min(point.y for point in foot)
        back = max(point.y for point in foot)
        joints[side_name + "UpperLeg"] = Vector((hip.x, joints["Hips"].y, hips_z))
        joints[side_name + "LowerLeg"] = Vector((knee.x, knee.y, knee_z))
        # The ankle sits over the heel, not over the middle of the foot.
        ankle_y = back + (front - back) * 0.25
        joints[side_name + "Foot"] = Vector((ankle.x, ankle_y, ankle_z))
        joints[side_name + "Toes"] = Vector((ankle.x, back + (front - back) * 0.7, height * 0.015))
        joints[side_name + "ToesTip"] = Vector((ankle.x, front, height * 0.015))

    for name, at in joints.items():
        print("JOINT %-16s %6.3f %6.3f %6.3f" % (name, at.x, at.y, at.z))
    print("JOINTS crotch %.3f armpit %.3f neck %.3f of height %.3f" % (crotch, armpit, neck, height))
    return joints


def bone_table() -> list[tuple[str, str, str, str]]:
    """Each bone as (name, parent, joint at its head, joint at its tail)."""
    table = [
        ("Hips", "", "Hips", "Spine"),
        ("Spine", "Hips", "Spine", "Chest"),
        ("Chest", "Spine", "Chest", "UpperChest"),
        ("UpperChest", "Chest", "UpperChest", "Neck"),
        ("Neck", "UpperChest", "Neck", "Head"),
        ("Head", "Neck", "Head", "HeadTop"),
    ]
    for side, _sign in SIDES:
        table += [
            (side + "Shoulder", "UpperChest", side + "Shoulder", side + "UpperArm"),
            (side + "UpperArm", side + "Shoulder", side + "UpperArm", side + "LowerArm"),
            (side + "LowerArm", side + "UpperArm", side + "LowerArm", side + "Hand"),
            (side + "Hand", side + "LowerArm", side + "Hand", side + "HandTip"),
            (side + "UpperLeg", "Hips", side + "UpperLeg", side + "LowerLeg"),
            (side + "LowerLeg", side + "UpperLeg", side + "LowerLeg", side + "Foot"),
            (side + "Foot", side + "LowerLeg", side + "Foot", side + "Toes"),
            (side + "Toes", side + "Foot", side + "Toes", side + "ToesTip"),
        ]
    return table


def build_skeleton(joints: dict[str, Vector]) -> bpy.types.Object:
    data = bpy.data.armatures.new("Skeleton")
    skeleton = bpy.data.objects.new("Skeleton", data)
    bpy.context.scene.collection.objects.link(skeleton)
    bpy.context.view_layer.objects.active = skeleton
    bpy.ops.object.mode_set(mode="EDIT")
    for name, parent, head, tail in bone_table():
        bone = data.edit_bones.new(name)
        bone.head = joints[head]
        bone.tail = joints[tail]
        if parent:
            bone.parent = data.edit_bones[parent]
            bone.use_connect = (bone.head - bone.parent.tail).length < 1e-4
    bpy.ops.object.mode_set(mode="OBJECT")
    return skeleton


def smooth(share: float) -> float:
    """Eases a share, held to 0..1, in and out."""
    share = min(max(share, 0.0), 1.0)
    return share * share * (3.0 - 2.0 * share)


def held_weights(weights: dict[str, float], x: float, z: float, height: float,
                 hips: float, knee: float, ankle: float) -> dict[str, float]:
    """The new weights of the leg bones and the hips for a point of long clothes, from its
    automatic ones by bone name; `hips`, `knee` and `ankle` are those joints' heights. Only what
    changes is given.

    The two legs pull the cloth in the middle alike, so that it is not parted between them. A point
    near a knee can be left with five bones, both legs' two and the hips; a skinned mesh holds four,
    so `skin` drops the least, and the sides are then a little uneven there.
    """
    legs = {part: weights.get("Left" + part, 0.0) + weights.get("Right" + part, 0.0) for part in LEG_BONES}
    total = sum(legs.values())
    if z <= ankle * FEET_TO or total <= 0.0:
        return {}
    left = smooth(0.5 + x / (2.0 * CLOTH_BLEND * height))
    if z >= knee:
        follow = FOLLOW_KNEE + (FOLLOW_HIPS - FOLLOW_KNEE) * smooth((z - knee) / (hips - knee))
    else:
        follow = FOLLOW_ANKLE + (FOLLOW_KNEE - FOLLOW_ANKLE) * smooth((z - ankle) / (knee - ankle))
    fade = smooth((z - ankle * FEET_TO) / (height * CLOTH_FADE))
    held = {}
    for part in LEG_BONES:
        for side, share in (("Left", left), ("Right", 1.0 - left)):
            name = side + part
            held[name] = weights.get(name, 0.0) * (1.0 - fade) + legs[part] * share * follow * fade
    held["Hips"] = weights.get("Hips", 0.0) + total * (1.0 - follow) * fade
    return held


def hold_clothes(body: bpy.types.Object, joints: dict[str, Vector]) -> None:
    """Gives long clothes the weights of `held_weights`."""
    groups = {group.name: group for group in body.vertex_groups}
    names = {group.index: group.name for group in body.vertex_groups}
    height = max(vertex.co.z for vertex in body.data.vertices)
    for vertex in body.data.vertices:
        weights = {names[element.group]: element.weight for element in vertex.groups}
        held = held_weights(weights, vertex.co.x, vertex.co.z, height, joints["Hips"].z,
                            joints["LeftLowerLeg"].z, joints["LeftFoot"].z)
        for name, weight in held.items():
            if name in groups:
                groups[name].add([vertex.index], weight, "REPLACE")


def skin(body: bpy.types.Object, skeleton: bpy.types.Object, joints: dict[str, Vector],
         long_clothes: bool) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    body.select_set(True)
    skeleton.select_set(True)
    bpy.context.view_layer.objects.active = skeleton
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    bpy.context.view_layer.objects.active = body
    if long_clothes:
        hold_clothes(body, joints)
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)


def count_parts(body: bpy.types.Object) -> int:
    mesh = bmesh.new()
    mesh.from_mesh(body.data)
    seen: set[int] = set()
    parts = 0
    for start in mesh.verts:
        if start.index in seen:
            continue
        parts += 1
        stack = [start]
        seen.add(start.index)
        while stack:
            vertex = stack.pop()
            for edge in vertex.link_edges:
                other = edge.other_vert(vertex)
                if other.index not in seen:
                    seen.add(other.index)
                    stack.append(other)
    mesh.free()
    return parts


def report_weights(body: bpy.types.Object) -> None:
    names = {group.index: group.name for group in body.vertex_groups}
    unweighted = 0
    crossing = 0.0
    total = 0.0
    for vertex in body.data.vertices:
        if not vertex.groups:
            unweighted += 1
        for element in vertex.groups:
            name = names[element.group]
            total += element.weight
            if any(limb in name for limb in ("Arm", "Hand", "Leg", "Foot", "Toes")):
                wrong = vertex.co.x < -0.02 if name.startswith("Left") else vertex.co.x > 0.02
                if wrong:
                    crossing += element.weight
    print(
        "WEIGHTS vertices %d, unweighted %d, limb weight on the wrong side %.2f%%"
        % (len(body.data.vertices), unweighted, 100.0 * crossing / max(total, 1e-9))
    )


def main() -> None:
    given = sys.argv[sys.argv.index("--") + 1 :]
    source, target = given[:2]
    long_clothes = "--long-clothes" in given
    bpy.ops.wm.read_factory_settings(use_empty=True)
    # A GLB stores the surface cut along every texture seam. It is welded on import, because
    # automatic weights need one connected surface.
    bpy.ops.import_scene.gltf(filepath=source, merge_vertices=True)
    body = next(item for item in bpy.context.scene.objects if item.type == "MESH")
    bpy.ops.object.select_all(action="DESELECT")
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    world = body.matrix_world.copy()
    body.parent = None
    body.matrix_world = world
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for item in list(bpy.context.scene.objects):
        if item != body:
            bpy.data.objects.remove(item)

    print("SURFACE vertices %d in %d connected parts" % (len(body.data.vertices), count_parts(body)))
    points = sample_surface(body)
    joints = find_joints(points)
    skeleton = build_skeleton(joints)
    skin(body, skeleton, joints, long_clothes)
    report_weights(body)

    bpy.ops.object.select_all(action="DESELECT")
    body.select_set(True)
    skeleton.select_set(True)
    bpy.ops.export_scene.gltf(filepath=target, export_format="GLB", use_selection=True)


if __name__ == "__main__":
    main()
