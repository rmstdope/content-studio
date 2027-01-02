# SPDX-License-Identifier: GPL-3.0-or-later
"""Which way blender/sheet.py has each corner of a mesh face, without Blender: its modules are
stood in for. The mesh is the one `src/core/glb.test.ts` gives the page."""

import importlib.util
import pathlib
import sys
import types
import unittest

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

    def test_a_corner_of_no_face_with_an_area_keeps_the_way_it_had(self):
        places = [(0, 0, 0), (1, 0, 0), (2, 0, 0), (9, 9, 9)]
        had = [(0.0, 0.0, 1.0), (0.0, 1.0, 0.0), (1.0, 0.0, 0.0), (0.0, 0.0, -1.0)]
        found = self.sheet.even_normals(places, [(0, 1, 2)], had)
        np.testing.assert_allclose(found, had)


if __name__ == "__main__":
    unittest.main()
