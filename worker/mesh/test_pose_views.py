# SPDX-License-Identifier: GPL-3.0-or-later
"""Where blender/pose_views.py aims the arms and the legs, without Blender: its modules are stood
in for, and only the directions are worked out."""

import importlib.util
import math
import pathlib
import sys
import types
import unittest

SCRIPT = pathlib.Path(__file__).parents[2] / "blender" / "pose_views.py"
SIDES = {"Left": 1.0, "Right": -1.0}


def load():
    stands = {name: types.ModuleType(name) for name in ("bpy", "mathutils", "sheet")}
    stands["bpy"].types = types.SimpleNamespace(Object=object)
    stands["mathutils"].Vector = stands["mathutils"].Matrix = object
    before = {name: sys.modules.get(name) for name in stands}
    sys.modules.update(stands)
    try:
        spec = importlib.util.spec_from_file_location("pose_views", SCRIPT)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
    finally:
        for name, was in before.items():
            if was is None:
                del sys.modules[name]
            else:
                sys.modules[name] = was
    return module


def standing(from_down):
    """Both arms straight, that many degrees out from hanging: as (upper arm, whole arm)."""
    angle = math.radians(from_down)
    arms = {}
    for side, sign in SIDES.items():
        arm = (sign * math.sin(angle), 0.0, -math.cos(angle))
        arms[side] = (arm, arm)
    return arms


def apart(a, b):
    """The degrees between two directions."""
    dot = sum(x * y for x, y in zip(a, b)) / (math.hypot(*a) * math.hypot(*b))
    return math.degrees(math.acos(max(-1.0, min(1.0, dot))))


class ArmTest(unittest.TestCase):
    """A mesh's arms hang (15 degrees out), stand in an A (45) or are held straight out (90)."""

    def setUp(self):
        self.poses = load()

    def ends(self, name, arms):
        """The direction each arm bone is left pointing in by a pose."""
        return dict(self.poses.arm_aims(name, arms))

    def both(self, ends, *parts):
        for side, sign in SIDES.items():
            for part in parts:
                yield sign, ends[side + part]

    def test_arms_up_end_overhead_whatever_they_stood_like(self):
        for from_down in (15.0, 45.0, 90.0):
            turns = self.poses.arm_aims("arms up", standing(from_down))
            for sign, way in self.both(dict(turns), "UpperArm", "LowerArm"):
                self.assertLess(apart(way, (0.0, 0.0, 1.0)), 11.0)
                self.assertGreater(way[0] * sign, 0.0)
            # Raised out to the side, not through the body.
            self.assertEqual(turns[0], ("LeftUpperArm", (1.0, 0.0, 0.0)))

    def test_arms_down_come_to_the_sides_without_entering_the_body(self):
        for from_down in (45.0, 90.0):
            ends = self.ends("arms down", standing(from_down))
            for sign, way in self.both(ends, "UpperArm", "LowerArm"):
                self.assertAlmostEqual(apart(way, (0.0, 0.0, -1.0)), 20.0)
                self.assertGreater(way[0] * sign, 0.0)

    def test_arms_that_already_hang_are_left_as_modelled_for_arms_down(self):
        for from_down in (13.0, 19.0):
            self.assertEqual(self.poses.arm_aims("arms down", standing(from_down)), [])

    def test_arms_forward_end_level_in_front(self):
        for from_down in (15.0, 90.0):
            ends = self.ends("arms forward", standing(from_down))
            for sign, way in self.both(ends, "UpperArm", "LowerArm"):
                self.assertLess(apart(way, (0.0, -1.0, 0.0)), 11.0)
                self.assertGreater(way[0] * sign, 0.0)

    def test_elbows_bend_toward_the_front_and_the_upper_arms_stay(self):
        for from_down in (15.0, 45.0, 90.0):
            arms = standing(from_down)
            ends = self.ends("elbows", arms)
            self.assertEqual(sorted(ends), ["LeftLowerArm", "RightLowerArm"])
            for side in SIDES:
                way = ends[side + "LowerArm"]
                self.assertAlmostEqual(apart(way, arms[side][0]), 110.0)
                self.assertLess(way[1], 0.0)

    def test_an_upper_arm_already_pointing_to_the_front_bends_upward(self):
        arm = (0.0, -1.0, 0.0)
        ends = self.ends("elbows", {side: (arm, arm) for side in SIDES})
        for side in SIDES:
            way = ends[side + "LowerArm"]
            self.assertAlmostEqual(apart(way, arm), 110.0)
            self.assertGreater(way[2], 0.0)

    def test_the_other_poses_leave_the_arms_alone(self):
        for name in ("rest", "step", "crouch", "twist and bow"):
            self.assertEqual(self.poses.arm_aims(name, standing(15.0)), [])


def turned_about_x(way, degrees):
    """A direction turned about the world's X axis, as Blender turns it."""
    angle = math.radians(degrees)
    _x, y, z = way
    return (0.0, y * math.cos(angle) - z * math.sin(angle), y * math.sin(angle) + z * math.cos(angle))


class LegTest(unittest.TestCase):
    """The legs hang straight down at rest. The character faces -Y, so the front is where Y falls."""

    def setUp(self):
        poses = load()
        self.turns = {name: turns for name, turns in poses.POSES}

    def legs(self, name):
        """Where a pose leaves each thigh and each shin pointing. A shin turns with its thigh."""
        for bone, axis, _degrees in self.turns[name]:
            if "Leg" in bone:
                self.assertEqual(axis, "X")
        turn = {bone: degrees for bone, _axis, degrees in self.turns[name]}
        ways = {}
        for side in SIDES:
            upper = turn.get(side + "UpperLeg", 0.0)
            down = (0.0, 0.0, -1.0)
            thigh = turned_about_x(down, upper)
            shin = turned_about_x(down, upper + turn.get(side + "LowerLeg", 0.0))
            ways[side] = (thigh, shin)
        return ways

    def test_no_knee_bends_backwards(self):
        for name in self.turns:
            for side, (thigh, shin) in self.legs(name).items():
                # Thigh cross shin along X: above zero when the foot is brought behind the thigh.
                bend = thigh[1] * shin[2] - thigh[2] * shin[1]
                self.assertGreaterEqual(bend, -1e-9, "%s, %s knee" % (name, side))

    def test_a_step_brings_one_bent_knee_forward_and_leaves_the_other_leg_behind(self):
        legs = self.legs("step")
        thigh, shin = legs["Left"]
        self.assertLess(thigh[1], -0.5)
        self.assertGreater(apart(thigh, shin), 45.0)
        behind, behind_shin = legs["Right"]
        self.assertGreater(behind[1], 0.3)
        self.assertLess(apart(behind, behind_shin), 1.0)

    def test_a_crouch_brings_both_knees_forward_and_the_feet_back_under_the_body(self):
        for side, (thigh, shin) in self.legs("crouch").items():
            self.assertLess(thigh[1], -0.9, side)
            self.assertGreater(apart(thigh, shin), 80.0, side)
            self.assertGreater(shin[1], 0.0, side)
            self.assertLess(shin[2], -0.8, side)


class Legs:
    """Stands in for a rigged skeleton's hips and legs, for strike: where each bone's head is. A
    turn or a move of a bone carries the bones that hang from it."""

    PARENTS = {"Hips": None}
    AT = {"Hips": (0.0, 0.0, 0.95)}
    for side, sign in SIDES.items():
        for name, parent, y, z in (("UpperLeg", "Hips", 0.0, 0.9), ("LowerLeg", "UpperLeg", 0.0, 0.5),
                                   ("Foot", "LowerLeg", 0.0, 0.1), ("Toes", "Foot", -0.15, 0.02)):
            PARENTS[side + name] = parent if parent == "Hips" else side + parent
            AT[side + name] = (0.1 * sign, y, z)

    def __init__(self):
        self.at = dict(self.AT)
        self.pose = types.SimpleNamespace(bones=[types.SimpleNamespace() for _ in self.AT])

    def hangs_from(self, bone, other):
        while bone is not None and bone != other:
            bone = self.PARENTS[bone]
        return bone == other

    def turn(self, _skeleton, bone, change):
        kind, value = change
        pivot = self.at[bone]
        for name, at in self.at.items():
            if not self.hangs_from(name, bone):
                continue
            if kind == "move":
                self.at[name] = tuple(a + v for a, v in zip(at, value))
            else:
                _x, y, z = turned_about_x(tuple(a - p for a, p in zip(at, pivot)), value)
                self.at[name] = (at[0], pivot[1] + y, pivot[2] + z)


class CrouchTest(unittest.TestCase):
    """Bent legs reach less far down, so a crouch is the hips coming down and not the feet up."""

    def struck(self, name, legs=None):
        poses = load()
        legs = legs or Legs()
        poses.bpy = types.SimpleNamespace(
            context=types.SimpleNamespace(view_layer=types.SimpleNamespace(update=lambda: None)))
        poses.Vector = tuple
        poses.Matrix = types.SimpleNamespace(
            Identity=lambda _size: None,
            Rotation=lambda angle, _size, _axis: ("turn", math.degrees(angle)),
            Translation=lambda way: ("move", way))
        poses.turn = legs.turn
        poses.ankle_heights = lambda _skeleton: [legs.at[side + "Foot"][2] for side in SIDES]
        poses.strike(legs, name, dict(poses.POSES)[name], standing(15.0))
        return legs.at

    def test_a_crouch_lowers_the_hips_and_leaves_the_feet_flat_on_the_ground(self):
        at = self.struck("crouch")
        self.assertLess(at["Hips"][2], Legs.AT["Hips"][2] - 0.2)
        for side in SIDES:
            for part in ("Foot", "Toes"):
                self.assertAlmostEqual(at[side + part][2], Legs.AT[side + part][2], msg=side + part)

    def test_legs_that_differ_put_neither_foot_through_the_ground(self):
        legs = Legs()
        legs.at["RightLowerLeg"] = (-0.1, 0.0, 0.45)
        at = self.struck("crouch", legs)
        above = [at[side + "Foot"][2] - Legs.AT[side + "Foot"][2] for side in SIDES]
        self.assertAlmostEqual(min(above), 0.0)
        self.assertGreater(max(above), 0.01)

    def test_the_hips_of_a_pose_that_is_no_crouch_stay(self):
        self.assertEqual(self.struck("step")["Hips"], Legs.AT["Hips"])


def camera_at(degrees):
    """Where blender/sheet.py stands the camera to look at the origin from `degrees`."""

    class Way(tuple):
        def __add__(self, other):
            return Way(a + b for a, b in zip(self, other))

        def __sub__(self, other):
            return Way(a - b for a, b in zip(self, other))

        def __mul__(self, by):
            return Way(a * by for a in self)

        def to_track_quat(self, *_axes):
            return types.SimpleNamespace(to_euler=lambda: None)

    stands = {name: types.ModuleType(name) for name in ("bpy", "mathutils")}
    stands["bpy"].types = types.SimpleNamespace(Object=object, Material=object, Scene=object)
    stands["mathutils"].Vector = Way
    scene = types.SimpleNamespace(render=types.SimpleNamespace())
    stands["bpy"].context = types.SimpleNamespace(scene=scene)
    stands["bpy"].ops = types.SimpleNamespace(
        render=types.SimpleNamespace(render=lambda **_: None))
    stands["bpy"].data = types.SimpleNamespace(
        images=types.SimpleNamespace(load=lambda path: path))
    before = {name: sys.modules.get(name) for name in stands}
    sys.modules.update(stands)
    try:
        spec = importlib.util.spec_from_file_location("sheet_for_camera", SCRIPT.parent / "sheet.py")
        sheet = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(sheet)
        sheet.aim_sun = lambda *_: None
        camera = types.SimpleNamespace(data=types.SimpleNamespace(ortho_scale=1.0))
        sheet.render_tile(camera, Way((0.0, 0.0, 0.0)), degrees, "tile")
    finally:
        for name, was in before.items():
            if was is None:
                del sys.modules[name]
            else:
                sys.modules[name] = was
    return camera.location


class SheetTest(unittest.TestCase):
    """The character faces -Y, so its left is +X."""

    def test_the_rows_are_seen_from_the_front_the_characters_left_and_behind(self):
        front, side, back = (camera_at(degrees) for degrees in load().SIDES)
        self.assertLess(front[1], 0.0)
        self.assertAlmostEqual(side[1], 0.0)
        self.assertGreater(side[0], 0.0)
        self.assertGreater(back[1], 0.0)


if __name__ == "__main__":
    unittest.main()
