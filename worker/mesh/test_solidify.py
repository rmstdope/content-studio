"""Tests of the solid step. Run with: python3 -m unittest discover -s worker/mesh

They need numpy, scipy, trimesh and scikit-image and are skipped without them; test/meshPipeline.test.ts
runs them with those libraries.
"""

import unittest

try:
    import numpy as np
    from scipy import ndimage

    import solidify
except ImportError:
    solidify = None

LOWEST = solidify.PADDING if solidify else 0


def empty() -> "np.ndarray":
    return np.zeros((40, 40, 40), dtype=bool)


def box_open_underneath() -> "np.ndarray":
    """The shell of a box that stands on the ground and has no underside. Y is up."""
    grid = empty()
    grid[10:30, LOWEST:20, 10:30] = True
    grid[11:29, LOWEST:19, 11:29] = False
    return grid


def table(clearance: int) -> "np.ndarray":
    """A filled top on four filled legs that stand apart, the top so far above the ground."""
    grid = empty()
    top = LOWEST + clearance
    for x in (8, 28):
        for z in (8, 28):
            grid[x : x + 4, LOWEST:top, z : z + 4] = True
    grid[8:32, top : top + 3, 8:32] = True
    return grid


@unittest.skipIf(solidify is None, "needs numpy, scipy, trimesh and scikit-image")
class StoodOnTheGround(unittest.TestCase):
    def test_a_box_with_no_underside_is_filled_to_the_ground(self) -> None:
        open_box = box_open_underneath()
        self.assertEqual(ndimage.binary_fill_holes(open_box).sum(), open_box.sum())

        solid = solidify.stood_on_the_ground(open_box, LOWEST)

        whole = empty()
        whole[10:30, LOWEST:20, 10:30] = True
        self.assertTrue(np.array_equal(solid, whole))

    def test_a_box_whose_rim_is_a_layer_short_of_the_ground_in_places_is_filled(self) -> None:
        ragged = box_open_underneath()
        ragged[10:20, LOWEST, :] = False

        solid = solidify.stood_on_the_ground(ragged, LOWEST)

        self.assertTrue(solid[11:29, LOWEST + 1 : 19, 11:29].all())

    def test_the_space_under_a_table_stays_open_however_low_the_table(self) -> None:
        for clearance in (1, 2, 3, 6, 14):
            with self.subTest(clearance=clearance):
                low = table(clearance)

                self.assertTrue(np.array_equal(solidify.stood_on_the_ground(low, LOWEST), low))

    def test_a_solid_that_is_closed_already_is_left_as_it_is(self) -> None:
        block = empty()
        block[10:30, LOWEST:20, 10:30] = True

        self.assertTrue(np.array_equal(solidify.stood_on_the_ground(block, LOWEST), block))


@unittest.skipIf(solidify is None, "needs numpy, scipy, trimesh and scikit-image")
class Closed(unittest.TestCase):
    def test_closing_gaps_does_not_fill_under_a_low_table(self) -> None:
        low = table(3)

        solid = solidify.closed(low, 4)

        self.assertFalse(solid[14:26, LOWEST : LOWEST + 3, 14:26].any())

    def test_a_shell_with_a_small_hole_is_filled_once_the_hole_is_closed(self) -> None:
        shell = empty()
        shell[10:30, 10:30, 10:30] = True
        shell[11:29, 11:29, 11:29] = False
        shell[20, 29, 20] = False

        self.assertFalse(ndimage.binary_fill_holes(shell)[11:29, 11:29, 11:29].any())
        self.assertTrue(solidify.closed(shell, 1)[11:29, 11:29, 11:29].all())


def boot() -> "np.ndarray":
    """A block that stands on the ground, taller than the ground band."""
    grid = empty()
    grid[10:30, LOWEST : LOWEST + 20, 10:30] = True
    return grid


@unittest.skipIf(solidify is None, "needs numpy, scipy, trimesh and scikit-image")
class WithoutGroundScraps(unittest.TestCase):
    def test_a_thin_fin_that_floats_beside_a_foot_is_dropped(self) -> None:
        with_fin = boot()
        with_fin[2:10, LOWEST + 1 : LOWEST + 4, 16:24] = True

        self.assertTrue(np.array_equal(solidify.without_ground_scraps(with_fin, LOWEST), boot()))

    def test_what_rests_on_the_ground_is_kept_however_thin(self) -> None:
        with_plate = boot()
        with_plate[6:34, LOWEST : LOWEST + 2, 6:34] = True

        kept = solidify.without_ground_scraps(with_plate, LOWEST)

        self.assertTrue(np.array_equal(kept, with_plate))

    def test_what_goes_on_above_the_ground_band_is_kept(self) -> None:
        with_hem = boot()
        # A hem that hangs a layer above the ground, under cloth that goes on up.
        with_hem[2:10, LOWEST + 1 : LOWEST + 30, 16:24] = True

        kept = solidify.without_ground_scraps(with_hem, LOWEST)

        self.assertTrue(np.array_equal(kept, with_hem))

    def test_a_thick_part_that_floats_low_is_kept(self) -> None:
        with_tail = boot()
        thick = solidify.SCRAP_THICKNESS + 1
        with_tail[2:10, LOWEST + 1 : LOWEST + 1 + thick, 16:24] = True

        kept = solidify.without_ground_scraps(with_tail, LOWEST)

        self.assertTrue(np.array_equal(kept, with_tail))

    def test_a_low_table_keeps_its_top(self) -> None:
        for clearance in (1, 2, 3):
            with self.subTest(clearance=clearance):
                low = table(clearance)

                kept = solidify.without_ground_scraps(low, LOWEST)

                self.assertTrue(np.array_equal(kept, low))

    def test_a_blade_that_lies_flat_beside_its_hilt_is_kept(self) -> None:
        sword = empty()
        sword[6:10, LOWEST : LOWEST + 4, 18:22] = True
        sword[10:34, LOWEST + 1 : LOWEST + 3, 19:21] = True

        kept = solidify.without_ground_scraps(sword, LOWEST)

        self.assertTrue(np.array_equal(kept, sword))

    def test_a_fin_is_dropped_whichever_way_it_sticks_out(self) -> None:
        with_fins = boot()
        with_fins[16:24, LOWEST + 2 : LOWEST + 4, 30:35] = True
        with_fins[30:33, LOWEST + 1 : LOWEST + 2, 14:26] = True

        self.assertTrue(np.array_equal(solidify.without_ground_scraps(with_fins, LOWEST), boot()))

    def test_a_low_bar_that_joins_two_parts_is_kept_and_a_fin_beside_them_dropped(self) -> None:
        joined = empty()
        joined[8:16, LOWEST : LOWEST + 20, 10:30] = True
        joined[24:32, LOWEST : LOWEST + 20, 10:30] = True
        joined[16:24, LOWEST + 1 : LOWEST + 3, 18:22] = True
        with_fin = joined.copy()
        with_fin[32:36, LOWEST + 1 : LOWEST + 3, 18:22] = True

        kept = solidify.without_ground_scraps(with_fin, LOWEST)

        self.assertTrue(np.array_equal(kept, joined))

    def test_a_fin_is_dropped_though_a_crumb_of_it_is_left_loose(self) -> None:
        with_fin = boot()
        with_fin[2:10, LOWEST + 1 : LOWEST + 4, 16:24] = True
        # The fin's tip is a little thicker than a scrap, so it stays, cut off from the rest.
        with_fin[2, LOWEST + 1 : LOWEST + 6, 20] = True

        kept = solidify.without_ground_scraps(with_fin, LOWEST)

        self.assertFalse(kept[3:10, LOWEST : LOWEST + 6, 16:24].any())
        self.assertTrue(kept[10:30, LOWEST : LOWEST + 20, 10:30].all())

    def test_a_thin_part_above_the_ground_band_is_kept(self) -> None:
        with_brim = boot()
        with_brim[6:34, LOWEST + 12 : LOWEST + 14, 6:34] = True

        kept = solidify.without_ground_scraps(with_brim, LOWEST)

        self.assertTrue(np.array_equal(kept, with_brim))


@unittest.skipIf(solidify is None, "needs numpy, scipy, trimesh and scikit-image")
class Solidify(unittest.TestCase):
    def test_the_solid_of_a_mesh_with_a_fin_beside_it_has_no_fin(self) -> None:
        import pathlib
        import tempfile

        import trimesh

        # A block two high that stands on the ground, and a thin plate just above the ground
        # that sticks out of its side.
        block = trimesh.creation.box(extents=(1.0, 2.0, 1.0))
        block.apply_translation((0.0, 1.0, 0.0))
        fin = trimesh.creation.box(extents=(0.3, 0.06, 0.4))
        fin.apply_translation((0.6, 0.08, 0.0))
        with tempfile.TemporaryDirectory(prefix="content-studio-test-") as folder:
            source = str(pathlib.Path(folder) / "mesh.glb")
            target = str(pathlib.Path(folder) / "solid.ply")
            trimesh.util.concatenate([block, fin]).export(source)

            solidify.solidify(source, target, 64)

            solid = trimesh.load(target)
        pitch = 2.0 / 64
        self.assertLess(solid.vertices[:, 0].max(), 0.5 + 2 * pitch)
        self.assertGreater(solid.vertices[:, 1].max(), 2.0 - 2 * pitch)


@unittest.skipIf(solidify is None, "needs numpy, scipy, trimesh and scikit-image")
class FilledAt(unittest.TestCase):
    def test_the_first_width_is_used_when_wider_ones_only_round_the_shape_off(self) -> None:
        self.assertEqual(solidify.filled_at([1960, 1967, 1973, 1980, 1987, 1993, 1994, 1994]), 0)

    def test_a_width_that_leaves_one_part_hollow_is_passed_over(self) -> None:
        """A broad figure's belly: nineteen twentieths of the volume is there without it."""
        self.assertEqual(solidify.filled_at([1866, 1967, 1973, 1980, 1987, 1993, 1994, 1994]), 1)

    def test_widths_that_fill_nothing_are_passed_over(self) -> None:
        self.assertEqual(solidify.filled_at([30, 31, 900, 1000, 1004]), 3)

    def test_the_widest_is_used_when_the_volume_is_still_growing_at_the_end(self) -> None:
        self.assertEqual(solidify.filled_at([100, 200, 400, 800]), 3)

    def test_a_mesh_gives_the_same_solid_every_time(self) -> None:
        import pathlib
        import tempfile

        import trimesh

        with tempfile.TemporaryDirectory(prefix="content-studio-test-") as folder:
            source = str(pathlib.Path(folder) / "mesh.glb")
            trimesh.creation.icosphere(subdivisions=3).export(source)
            solids = []
            for name in ("one.ply", "two.ply"):
                solidify.solidify(source, str(pathlib.Path(folder) / name), 48)
                solids.append((pathlib.Path(folder) / name).read_bytes())
        self.assertEqual(solids[0], solids[1])


if __name__ == "__main__":
    unittest.main()
