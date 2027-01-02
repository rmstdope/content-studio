# SPDX-License-Identifier: GPL-3.0-or-later
"""Which way blender/sheet.py has each corner of a mesh face, without Blender: its modules are
stood in for. The mesh is the one `src/core/glb.test.ts` gives the page."""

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

SCRIPT = pathlib.Path(__file__).parents[2] / "blender" / "sheet.py"


def load():
    stands = {name: types.ModuleType(name) for name in ("bpy", "mathutils")}
    stands["bpy"].types = types.SimpleNamespace(Object=object, Material=object, Scene=object)
    stands["mathutils"].Vector = object
    before = {name: sys.modules.get(name) for name in stands}
    sys.modules.update(stands)
    try:
        spec = importlib.util.spec_from_file_location("sheet", SCRIPT)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
    finally:
        for name, was in before.items():
            if was is None:
                del sys.modules[name]
            else:
                sys.modules[name] = was
    return module


@unittest.skipIf(np is None, "needs numpy")
class EvenNormals(unittest.TestCase):
    def setUp(self):
        self.sheet = load()

    def test_a_broad_face_is_not_shaded_by_the_narrow_one_at_its_edge(self):
        places = [(0, 0, 0), (10, 0, 0), (0, 10, 0), (10, 0, 0), (0, 0, 0), (0, 0, 1)]
        found = self.sheet.even_normals(places, [(0, 1, 2), (3, 4, 5)], [(0, 0, 1)] * 6)
        for corner in (0, 1, 3, 4):
            np.testing.assert_allclose(found[corner], (0.0, 0.0995, 0.995), atol=1e-3)
        np.testing.assert_allclose(found[2], (0.0, 0.0, 1.0), atol=1e-6)
        np.testing.assert_allclose(found[5], (0.0, 1.0, 0.0), atol=1e-6)

    def test_a_triangle_wound_the_other_way_counts_by_the_side_it_had(self):
        places = [(0, 0, 0), (10, 0, 0), (0, 10, 0), (10, 0, 0), (0, 0, 0), (0, 0, 1)]
        had = [(0, 0, 1)] * 3 + [(0, 1, 0)] * 3
        found = self.sheet.even_normals(places, [(0, 1, 2), (3, 5, 4)], had)
        np.testing.assert_allclose(found[0], (0.0, 0.0995, 0.995), atol=1e-3)
        np.testing.assert_allclose(found[5], (0.0, 1.0, 0.0), atol=1e-6)

    def test_a_mesh_as_fine_as_the_generator_s_raw_one_is_left_as_it_was(self):
        places = [(0, 0, 0), (10, 0, 0), (0, 10, 0), (10, 0, 0), (0, 0, 0), (0, 0, 1)]
        had = [(0.0, 0.6, 0.8)] * 6
        found = self.sheet.even_normals(places, [(0, 1, 2), (3, 4, 5)] * 30_000, had)
        np.testing.assert_allclose(found, had)

    def test_the_scene_is_given_them_by_the_file_s_normals(self):
        vertex = lambda *co: types.SimpleNamespace(co=co)
        mesh = mock.MagicMock()
        mesh.vertices = [vertex(0, 0, 0), vertex(1, 0, 0), vertex(0, 1, 0)]
        mesh.loop_triangles = [types.SimpleNamespace(vertices=(0, 2, 1))]
        mesh.loops = [types.SimpleNamespace(vertex_index=at) for at in (0, 2, 1)]
        mesh.corner_normals = [types.SimpleNamespace(vector=(0.0, 0.0, 1.0))] * 3
        self.sheet.bpy.context = mock.MagicMock()
        self.sheet.bpy.context.scene.objects = [types.SimpleNamespace(type="MESH", data=mesh)]
        self.sheet.even_out()
        (given,), _ = mesh.normals_split_custom_set_from_vertices.call_args
        np.testing.assert_allclose(given, [(0, 0, 1)] * 3)

    def test_a_scene_to_be_rendered_is_evened(self):
        with mock.patch.object(self.sheet, "light_materials"), mock.patch.object(
            self.sheet, "even_out"
        ) as evened:
            self.sheet.bpy.data = mock.MagicMock()
            self.sheet.set_up_render(mock.MagicMock(), 1.0)
        evened.assert_called_once_with()

    def test_a_corner_of_no_face_with_an_area_keeps_the_way_it_had(self):
        places = [(0, 0, 0), (1, 0, 0), (2, 0, 0), (9, 9, 9)]
        had = [(0.0, 0.0, 1.0), (0.0, 1.0, 0.0), (1.0, 0.0, 0.0), (0.0, 0.0, -1.0)]
        found = self.sheet.even_normals(places, [(0, 1, 2)], had)
        np.testing.assert_allclose(found, had)


if __name__ == "__main__":
    unittest.main()
