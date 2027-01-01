# SPDX-License-Identifier: GPL-3.0-or-later
"""Which faces blender/normalise.py finds lying on texture that belongs to another part of the
mesh, without Blender: its modules are stood in for, and only the finding is run."""

import importlib.util
import pathlib
import sys
import types
import unittest

try:
    import numpy as np
except ImportError:
    np = None

SCRIPT = pathlib.Path(__file__).parents[2] / "blender" / "normalise.py"


def load():
    stands = {name: types.ModuleType(name) for name in ("bmesh", "bpy", "mathutils")}
    stands["bpy"].types = types.SimpleNamespace(Object=object)
    stands["mathutils"].Matrix = stands["mathutils"].Vector = object
    before = {name: sys.modules.get(name) for name in stands}
    sys.modules.update(stands)
    try:
        spec = importlib.util.spec_from_file_location("normalise", SCRIPT)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
    finally:
        for name, was in before.items():
            if was is None:
                del sys.modules[name]
            else:
                sys.modules[name] = was
    return module


def square(left: float, low: float, side: float = 0.2):
    """Two faces that fill a square of the texture."""
    right, high = left + side, low + side
    return [
        [(left, low), (right, low), (right, high)],
        [(left, low), (right, high), (left, high)],
    ]


@unittest.skipIf(np is None, "needs numpy")
class FoldedFaces(unittest.TestCase):
    def setUp(self) -> None:
        self.normalise = load()

    def folded(self, places, middles) -> list[int]:
        found = self.normalise.folded_faces(np.array(places), np.array(middles), apart=0.03)
        return sorted(found)

    def test_faces_side_by_side_in_the_texture_are_not_folded(self) -> None:
        places = square(0.1, 0.1) + square(0.5, 0.1)
        middles = [(0.0, 0.0, 0.0), (0.0, 0.01, 0.0), (0.5, 0.0, 0.0), (0.5, 0.01, 0.0)]

        self.assertEqual(self.folded(places, middles), [])

    def test_a_part_laid_on_the_texture_of_a_part_far_away_is_folded(self) -> None:
        # A hand's two faces on the same square as a hip's, half a metre away.
        places = square(0.1, 0.1) + square(0.1, 0.1)
        middles = [(0.0, 0.0, 0.0), (0.0, 0.01, 0.0), (0.5, 0.0, 0.0), (0.5, 0.01, 0.0)]

        self.assertEqual(self.folded(places, middles), [2, 3])

    def test_a_part_that_only_partly_covers_another_is_folded(self) -> None:
        places = square(0.1, 0.1) + square(0.2, 0.2)
        middles = [(0.0, 0.0, 0.0), (0.0, 0.01, 0.0), (0.5, 0.0, 0.0), (0.5, 0.01, 0.0)]

        self.assertEqual(self.folded(places, middles), [2, 3])

    def test_neighbours_that_touch_along_an_edge_are_not_folded(self) -> None:
        # Far apart on the mesh, so that only their not lying on each other keeps them apart.
        places = square(0.1, 0.1) + square(0.3, 0.1)
        middles = [(0.0, 0.0, 0.0), (0.0, 0.01, 0.0), (0.5, 0.0, 0.0), (0.5, 0.01, 0.0)]

        self.assertEqual(self.folded(places, middles), [])

    def test_a_face_counts_whichever_way_round_its_corners_go(self) -> None:
        turned = [list(reversed(face)) for face in square(0.1, 0.1)]
        places = square(0.1, 0.1) + turned
        middles = [(0.0, 0.0, 0.0), (0.0, 0.01, 0.0), (0.5, 0.0, 0.0), (0.5, 0.01, 0.0)]

        self.assertEqual(self.folded(places, middles), [2, 3])

    def test_a_tall_face_is_found_under_a_wide_one(self) -> None:
        wide = [[(0.1, 0.40), (0.9, 0.40), (0.9, 0.45)]]
        tall = [[(0.50, 0.1), (0.55, 0.1), (0.55, 0.9)]]
        elsewhere = [[(0.1, 0.8), (0.2, 0.8), (0.2, 0.9)]]
        middles = [(0.0, 0.0, 0.0), (0.5, 0.0, 0.0), (1.0, 0.0, 0.0)]

        self.assertEqual(self.folded(wide + tall + elsewhere, middles), [1])

    def test_faces_close_together_on_the_mesh_may_share_texture(self) -> None:
        # A sliver folded onto its neighbour has the neighbour's colour anyway.
        places = square(0.1, 0.1) + square(0.1, 0.1)
        middles = [(0.0, 0.0, 0.0), (0.0, 0.01, 0.0), (0.01, 0.0, 0.0), (0.01, 0.01, 0.0)]

        self.assertEqual(self.folded(places, middles), [])


if __name__ == "__main__":
    unittest.main()
