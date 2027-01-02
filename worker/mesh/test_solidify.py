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


def shell(grid: "np.ndarray", low: tuple, high: tuple) -> None:
    """Draws the walls of a closed box, one voxel thick, from `low` up to but not including `high`."""
    (x, y, z), (a, b, c) = low, high
    grid[x:a, y:b, z:c] = True
    grid[x + 1 : a - 1, y + 1 : b - 1, z + 1 : c - 1] = False


@unittest.skipIf(solidify is None, "needs numpy, scipy, trimesh and scikit-image")
class FilledAt(unittest.TestCase):
    """The volume at each closing width, and how much of the inside filled only at the next."""

    def test_the_first_width_is_used_when_wider_ones_only_round_the_shape_off(self) -> None:
        self.assertEqual(solidify.filled_at([1960, 1966, 1973, 1980], [0, 0, 0]), 0)

    def test_a_width_that_leaves_one_part_hollow_is_passed_over(self) -> None:
        """A broad figure's belly: nineteen twentieths of the volume is there without it."""
        self.assertEqual(solidify.filled_at([1865, 1966, 1973, 1980], [81, 0, 0]), 1)

    def test_so_is_one_whose_hollow_part_fills_only_several_widths_on(self) -> None:
        self.assertEqual(solidify.filled_at([4097, 4097, 4311, 4311, 4313], [0, 212, 0, 0]), 2)

    def test_a_slot_that_a_wider_closing_bridges_is_no_reason_to_close_wider(self) -> None:
        """Two legs that stand close: the volume grows, and nothing inside filled."""
        self.assertEqual(solidify.filled_at([729, 766, 769, 774], [0, 0, 0]), 0)

    def test_widths_that_fill_nothing_are_passed_over(self) -> None:
        self.assertEqual(solidify.filled_at([270, 271, 271, 8915, 8915], [0, 0, 8643, 0]), 3)

    def test_the_widest_is_used_when_the_inside_is_still_filling_at_the_end(self) -> None:
        self.assertEqual(solidify.filled_at([100, 200, 400, 800], [90, 190, 390]), 3)

    def test_one_width_is_that_width(self) -> None:
        self.assertEqual(solidify.filled_at([5], []), 0)


@unittest.skipIf(solidify is None, "needs numpy, scipy, trimesh and scikit-image")
class Filled(unittest.TestCase):
    def setUp(self) -> None:
        self.grid = np.zeros((64, 64, 64), dtype=bool)

    def test_a_small_part_that_is_open_through_a_gap_is_filled_with_the_rest(self) -> None:
        """Without it the solid has nine tenths of its volume, and the part is a thin shell."""
        grid = np.zeros((96, 96, 96), dtype=bool)
        shell(grid, (12, 20, 12), (60, 68, 60))
        shell(grid, (59, 26, 20), (75, 50, 44))
        grid[74, 36:41, 30:35] = False
        self.assertLess(16 * 24 * 24, 0.1 * 48**3)
        solid, closing = solidify.filled(grid)
        self.assertTrue(solid[36, 44, 36], "the body")
        self.assertTrue(solid[67, 38, 32], "the part")
        self.assertEqual(closing, 3)

    def test_a_hollow_hand_too_small_to_tell_by_its_volume_is_filled(self) -> None:
        grid = np.zeros((96, 96, 96), dtype=bool)
        shell(grid, (12, 20, 12), (60, 68, 60))
        shell(grid, (59, 34, 30), (69, 48, 36))
        grid[68, 40:43, 32:35] = False
        self.assertLess(8 * 12 * 4, solidify.STILL_FILLING * 48**3)

        solid, closing = solidify.filled(grid)

        self.assertEqual(closing, 1)
        # All of it but the layer just inside the gap.
        self.assertTrue(solid[60:67, 35:47, 31:35].all(), "the hand")

    def test_a_sleeve_open_as_wide_as_it_is_hollow_is_filled(self) -> None:
        for bore in (5, 7):
            with self.subTest(bore=bore):
                grid = np.zeros((96, 96, 96), dtype=bool)
                shell(grid, (12, 20, 12), (60, 68, 60))
                shell(grid, (59, 34, 30), (80, 36 + bore, 32 + bore))
                # The wrist: the whole end of the tube is open.
                grid[79, 35 : 35 + bore, 31 : 31 + bore] = False

                solid, closing = solidify.filled(grid)

                self.assertEqual(closing, 1)
                self.assertTrue(solid[61:76, 35 : 35 + bore, 31 : 31 + bore].all())

    def test_a_deep_well_too_wide_for_any_closing_stays_open(self) -> None:
        """Its middle is never filled, and must not pass for open air behind the ring around it."""
        grid = np.zeros((96, 96, 96), dtype=bool)
        shell(grid, (12, 20, 20), (68, 68, 68))
        x, y, z = np.indices(grid.shape)
        from_axis = np.hypot(y - 44, z - 44)
        bore = (x >= 22) & (x < 68)
        grid[bore & (from_axis <= 10)] = True
        grid[(x >= 23) & (x < 68) & (from_axis <= 9)] = False

        solid, closing = solidify.filled(grid)

        plain = solidify.stood_on_the_ground(solidify.closed(grid, closing), solidify.PADDING)
        inside = (x >= 23) & (x < 67) & (from_axis <= 9)
        self.assertTrue(np.array_equal(solid[inside], plain[inside]))

    def test_a_short_wide_sleeve_is_filled_to_its_middle(self) -> None:
        for bore in (13, 14):
            with self.subTest(bore=bore):
                grid = np.zeros((96, 96, 96), dtype=bool)
                shell(grid, (12, 20, 12), (40, 68, 60))
                shell(grid, (39, 34, 28), (65, 36 + bore, 30 + bore))
                grid[64, 35 : 35 + bore, 29 : 29 + bore] = False

                solid, closing = solidify.filled(grid)

                self.assertEqual(closing, 1)
                self.assertTrue(solid[41:56, 35 : 35 + bore, 29 : 29 + bore].all())

    def test_filling_an_open_sleeve_does_not_join_the_legs_of_the_same_figure(self) -> None:
        for gap in (4, 6, 8):
            with self.subTest(gap=gap):
                grid = np.zeros((96, 96, 96), dtype=bool)
                shell(grid, (14, 14, 20), (34, 60, 44))
                shell(grid, (34 + gap, 14, 20), (54 + gap, 60, 44))
                shell(grid, (14, 59, 20), (54 + gap, 80, 44))
                shell(grid, (53 + gap, 64, 28), (84, 71, 35))
                grid[83, 65:70, 29:34] = False

                solid, _closing = solidify.filled(grid)

                self.assertTrue(solid[55 + gap : 80, 65:70, 29:34].all(), "the sleeve")
                self.assertFalse(solid[35 : 33 + gap, 16:55, 22:42].any(), "between the legs")

    def test_a_well_or_a_tunnel_in_a_solid_part_stays_open(self) -> None:
        """Their walls are thick: nothing there is a thin shell that could tear."""
        recesses = (
            ("well", (8, 8), 20),
            ("wide well", (10, 10), 24),
            ("cup", (12, 12), 20),
            ("wide cup", (14, 14), 24),
            ("tunnel", (6, 12), 24),
        )
        for name, size, depth in recesses:
            with self.subTest(name):
                grid = np.zeros((96, 96, 96), dtype=bool)
                shell(grid, (20, 20, 20), (44, 68, 68))
                (wide, deep), end = size, 44
                bottom = end - depth
                y, z = 38, 38
                # The walls of the recess, cut into the block from its face at x = 43.
                grid[bottom:end, y : y + deep + 2, z : z + wide + 2] = True
                grid[bottom + 1 : end, y + 1 : y + deep + 1, z + 1 : z + wide + 1] = False
                if name == "tunnel":
                    grid[20, y + 1 : y + deep + 1, z + 1 : z + wide + 1] = False

                solid, closing = solidify.filled(grid)

                # All of the recess is as the closing width left it: nothing is added to it.
                plain = solidify.stood_on_the_ground(
                    solidify.closed(grid, closing), solidify.PADDING
                )
                inside = np.s_[bottom + 1 : end, y + 1 : y + deep + 1, z + 1 : z + wide + 1]
                self.assertTrue(np.array_equal(solid[inside], plain[inside]))
                self.assertFalse(solid[32, y + deep // 2 + 1, z + wide // 2 + 1])

    def test_legs_close_to_each_other_are_not_joined(self) -> None:
        for gap in (2, 3, 4, 6):
            with self.subTest(gap=gap):
                grid = np.zeros((96, 96, 96), dtype=bool)
                shell(grid, (14, 14, 20), (34, 60, 44))
                shell(grid, (34 + gap, 14, 20), (54 + gap, 60, 44))
                shell(grid, (14, 59, 20), (54 + gap, 80, 44))

                solid, closing = solidify.filled(grid)

                self.assertEqual(closing, 1)
                self.assertFalse(solid[35 : 33 + gap, 16:55, 22:42].any())

    def test_an_arm_close_along_the_body_is_not_joined_to_it(self) -> None:
        grid = np.zeros((96, 96, 96), dtype=bool)
        shell(grid, (30, 10, 30), (60, 70, 50))
        shell(grid, (64, 30, 34), (72, 69, 46))
        shell(grid, (59, 62, 34), (65, 70, 46))

        solid, closing = solidify.filled(grid)

        self.assertEqual(closing, 1)
        self.assertFalse(solid[61:63, 30:60, 36:44].any())

    def test_a_closed_shape_has_its_gaps_closed_by_the_least(self) -> None:
        shell(self.grid, (12, 20, 12), (36, 44, 36))
        solid, closing = solidify.filled(self.grid)
        self.assertEqual(closing, 1)
        self.assertEqual(int(solid.sum()), 24**3)

    def test_legs_that_stand_close_are_not_joined(self) -> None:
        shell(self.grid, (14, 14, 20), (24, 34, 30))
        shell(self.grid, (28, 14, 20), (38, 34, 30))
        shell(self.grid, (14, 33, 20), (38, 50, 30))
        solid, closing = solidify.filled(self.grid)
        self.assertEqual(closing, 1)
        self.assertFalse(solid[24:28, 14:30, 20:30].any())
        self.assertTrue(solid[18, 24, 25] and solid[32, 24, 25] and solid[26, 42, 25])

    def test_the_widest_closing_is_not_cut_short_at_the_grid_s_edge(self) -> None:
        """Cut short, it ate a layer or two off every side of the solid."""
        low, high = solidify.PADDING, 64 - solidify.PADDING
        shell(self.grid, (low, low, low), (high, high, high))
        whole = solidify.closed(self.grid, solidify.MOST_CLOSING)
        self.assertEqual(int(whole.sum()), (high - low) ** 3)

    def test_a_surface_that_never_closes_is_refused(self) -> None:
        self.grid[20:40, 30, 20:40] = True
        with self.assertRaises(SystemExit):
            solidify.filled(self.grid)


@unittest.skipIf(solidify is None, "needs numpy, scipy, trimesh and scikit-image")
class TheSameEveryTime(unittest.TestCase):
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
