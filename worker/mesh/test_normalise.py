# SPDX-License-Identifier: GPL-3.0-or-later
"""Which faces blender/normalise.py finds lying on texture that belongs to another part of the
mesh, and which way the corners of the mesh it writes face, without Blender: its modules are
stood in for."""

import importlib.util
import pathlib
import sys
import types
import unittest
from unittest import mock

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


def vertex(*co):
    return types.SimpleNamespace(co=co)


@unittest.skipIf(np is None, "needs numpy")
class CleanedMesh(unittest.TestCase):
    def setUp(self) -> None:
        self.normalise = load()

    def written_normals(self, places, faces):
        """Runs the clean step on a mesh, every Blender step before the writing stood in for, and
        returns the normals the mesh had been given when it was written."""
        body = mock.MagicMock()
        body.data.vertices = [vertex(*place) for place in places]
        body.data.loop_triangles = [types.SimpleNamespace(vertices=face) for face in faces]
        given, written = [], []
        body.data.normals_split_custom_set_from_vertices.side_effect = given.append
        bpy = mock.MagicMock()
        bpy.ops.export_scene.gltf.side_effect = lambda **_: written.extend(given)
        stood_in = {
            name: mock.DEFAULT
            for name in ("arguments", "import_as_one_object", "remove_fragments", "place")
            + ("reduce", "bake_colour", "count_open_edges")
        }
        with mock.patch.multiple(self.normalise, bpy=bpy, **stood_in) as steps, mock.patch.object(
            self.normalise, "import_solid", return_value=body
        ):
            steps["remove_fragments"].return_value = 0

            def bake(*_):
                # The bake reaches out from the surface along its normals, so it is done first.
                self.assertFalse(given, "the normals were changed before the bake")
                return 0

            steps["bake_colour"].side_effect = bake
            steps["count_open_edges"].return_value = 0
            with mock.patch("builtins.print"):
                self.normalise.main()
        self.assertTrue(written, "the mesh was written with Blender's own smooth normals")
        return written[-1]

    def test_a_broad_face_is_not_shaded_by_the_narrow_one_at_its_edge(self) -> None:
        # A broad face looking up (+z) and a narrow one at 90 degrees to it, sharing an edge.
        places = [(0, 0, 0), (10, 0, 0), (0, 10, 0), (0, 0, -1)]
        found = self.written_normals(places, [(0, 1, 2), (0, 3, 1)])

        for corner in (0, 1):
            np.testing.assert_allclose(found[corner], (0.0, -0.0995, 0.995), atol=1e-3)
        np.testing.assert_allclose(found[2], (0.0, 0.0, 1.0), atol=1e-6)
        np.testing.assert_allclose(found[3], (0.0, -1.0, 0.0), atol=1e-6)

    def test_a_corner_of_no_face_with_an_area_is_left_to_blender(self) -> None:
        places = [(0, 0, 0), (1, 0, 0), (2, 0, 0)]
        found = self.written_normals(places, [(0, 1, 2)])

        # Blender (5.3.1) takes a normal of no length as "keep your own".
        np.testing.assert_allclose(found, np.zeros((3, 3)))


if __name__ == "__main__":
    unittest.main()
