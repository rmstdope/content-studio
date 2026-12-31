# SPDX-License-Identifier: GPL-3.0-or-later
"""Where blender/pose_views.py aims the arms, without Blender: its modules are stood in for, and
only the directions are worked out."""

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


if __name__ == "__main__":
    unittest.main()
