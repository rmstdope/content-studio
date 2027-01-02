# SPDX-License-Identifier: GPL-3.0-or-later
"""What blender/rig_humanoid.py says of a figure with a leg that stops short, without Blender:
its modules are stood in for, and only the slicing is run."""

import contextlib
import importlib.util
import io
import pathlib
import sys
import types
import unittest

SCRIPT = pathlib.Path(__file__).parents[2] / "blender" / "rig_humanoid.py"


class Point:
    def __init__(self, x, y=None, z=None):
        self.x, self.y, self.z = x if y is None else (x, y, z)

    def __getitem__(self, axis):
        return (self.x, self.y, self.z)[axis]

    def __add__(self, other):
        return Point(self.x + other.x, self.y + other.y, self.z + other.z)

    def __truediv__(self, by):
        return Point(self.x / by, self.y / by, self.z / by)


def load():
    stands = {name: types.ModuleType(name) for name in ("bmesh", "bpy", "mathutils")}
    stands["bpy"].types = types.SimpleNamespace(Object=object)
    stands["mathutils"].Vector = Point
    before = {name: sys.modules.get(name) for name in stands}
    sys.modules.update(stands)
    try:
        spec = importlib.util.spec_from_file_location("rig_humanoid", SCRIPT)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
    finally:
        for name, was in before.items():
            if was is None:
                del sys.modules[name]
            else:
                sys.modules[name] = was
    return module


class LegTest(unittest.TestCase):
    def test_a_side_with_no_limb_at_a_height_is_a_missing_foot(self):
        rig = load()
        # One leg to the ground on the left, the other only down to the knee.
        left = [Point(0.2, 0.0, i / 100) for i in range(0, 101)]
        right = [Point(-0.2, 0.0, i / 100) for i in range(30, 101)]
        shape = rig.Shape(left + right)
        said = io.StringIO()
        with contextlib.redirect_stderr(said), self.assertRaises(SystemExit) as ended:
            rig.leg_points(shape, 0.05, -1.0, 0.4)
        self.assertEqual(ended.exception.code, rig.REFUSED)
        self.assertIn("One of its feet could not be found.", said.getvalue())


class HeldClothesTest(unittest.TestCase):
    """Long clothes: the leg weights of the cloth, on a figure 2 m tall."""

    JOINTS = {"hips": 1.0, "knee": 0.55, "ankle": 0.1}

    def held(self, x, z, weights):
        return load().held_weights(weights, x, z, 2.0, **self.JOINTS)

    def test_the_cloth_in_the_middle_follows_both_legs_alike(self):
        held = self.held(0.0, 0.55, {"LeftLowerLeg": 1.0})
        self.assertAlmostEqual(held["LeftLowerLeg"], held["RightLowerLeg"])
        self.assertAlmostEqual(held["LeftLowerLeg"], 0.4)
        self.assertAlmostEqual(held["Hips"], 0.2)

    def test_the_cloth_near_the_hips_mostly_stays_with_them(self):
        held = self.held(0.0, 1.0, {"LeftUpperLeg": 0.5, "Spine": 0.5})
        self.assertAlmostEqual(held["LeftUpperLeg"] + held["RightUpperLeg"], 0.15)
        self.assertAlmostEqual(held["Hips"], 0.35)
        self.assertAlmostEqual(held.get("Spine", 0.5), 0.5)

    def test_a_side_of_the_cloth_goes_more_with_its_own_leg(self):
        held = self.held(0.3, 0.55, {"LeftLowerLeg": 1.0})
        self.assertGreater(held["LeftLowerLeg"], held["RightLowerLeg"])
        self.assertGreater(held["RightLowerLeg"], 0.0)

    def test_the_weights_add_up_as_they_did(self):
        before = {"LeftUpperLeg": 0.4, "RightUpperLeg": 0.2, "Hips": 0.3, "Spine": 0.1}
        for z in (0.2, 0.4, 0.7, 0.9, 1.2):
            after = {**before, **self.held(0.1, z, before)}
            self.assertAlmostEqual(sum(after.values()), 1.0)

    def test_the_feet_keep_their_own_weights(self):
        self.assertEqual(self.held(0.0, 0.12, {"LeftFoot": 1.0}), {})

    def test_what_no_leg_moves_is_left_alone(self):
        self.assertEqual(self.held(0.0, 0.55, {"LeftHand": 1.0}), {})


if __name__ == "__main__":
    unittest.main()
