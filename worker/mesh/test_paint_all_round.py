"""Tests of the painting all round. Run with: python3 -m unittest discover -s worker/mesh

They need numpy, scipy, pillow, pygltflib and scikit-image and are skipped without them;
test/meshPipeline.test.ts runs them with those libraries.
"""

import contextlib
import io
import json
import pathlib
import re
import tempfile
import unittest
import unittest.mock

import paint_all_round
import sides_to_draw as sides
from test_colour_from_picture import DARK_BLUE, DARK_RED, FACES, GREEN, HALF, OCHRE, TILE, box, texture_in

try:
    import numpy as np
    import pygltflib
    import skimage  # noqa: F401
    from PIL import Image
except ImportError:
    np = None

NEEDS = "needs numpy, scipy, pillow, pygltflib and scikit-image"
BLACK = (0, 0, 0)
# What is drawn on the right side, the back and the left side, and what they were drawn over.
DRAWN = {90: (200, 60, 60), 180: (60, 60, 200), 270: (200, 200, 60)}
# The box's side that each render shows: its own right side is the one at the viewer's left.
SHOWN = {0: "front", 90: "left", 180: "back", 270: "right"}
# A mark on the front and one on the back: left, top, right and bottom as shares of the side.
# The one on the back is a thin line, as what an image model draws is.
FRONT_MARK, BACK_MARK = (0.6, 0.2, 0.8, 0.35), (0.15, 0.6, 0.4, 0.64)


def rectangle(side: int) -> tuple[int, int, int, int]:
    """Where a render from that side shows the box: left, top, right, bottom in pixels."""
    diagonal = 2 * float(np.linalg.norm(HALF))
    across = HALF[0] if side % 180 == 0 else HALF[2]
    wide, tall = (half / diagonal / paint_all_round.FRAME * sides.SIDE for half in (across, HALF[1]))
    middle = sides.SIDE / 2
    return round(middle - wide), round(middle - tall), round(middle + wide), round(middle + tall)


def part_of(side: int, mark: tuple) -> tuple[slice, slice]:
    """The rows and columns of a render that a mark, given as shares of the side, covers."""
    left, top, right, bottom = rectangle(side)
    wide, tall = right - left, bottom - top
    return (
        slice(round(top + mark[1] * tall), round(top + mark[3] * tall)),
        slice(round(left + mark[0] * wide), round(left + mark[2] * wide)),
    )


def in_the_tile(mark: tuple, inset: int = 0) -> tuple[slice, slice]:
    """The rows and columns of a side's tile of the texture that such a mark covers."""
    return (
        slice(round(mark[1] * TILE) + inset, round(mark[3] * TILE) - inset),
        slice(round(mark[0] * TILE) + inset, round(mark[2] * TILE) - inset),
    )


def side_of(texture: "np.ndarray", name: str) -> "np.ndarray":
    """One side's tile of the texture, as rows of red, green and blue."""
    number = list(FACES).index(name)
    column, row = number % 3 * TILE, number // 3 * TILE
    return texture[row : row + TILE, column : column + TILE, :3]


def shown(side: int, colour: tuple, upper: tuple | None = None) -> "np.ndarray":
    """A render-sized picture of the box from that side, in one colour or with another above."""
    left, top, right, bottom = rectangle(side)
    picture = np.zeros((sides.SIDE, sides.SIDE, 4))
    picture[top:bottom, left:right] = (*colour, 255)
    if upper:
        picture[top : (top + bottom) // 2, left:right] = (*upper, 255)
    return picture


def sheet_of(pictures: list) -> "Image.Image":
    """The sheet with those four render-sized pictures on it, on white."""
    tiles = sides.layout([sides.span_of(shown(side, BLACK)[..., 3]) for side in sides.SIDES])
    sheet = Image.new("RGB", sides.SHEET, "white")
    for picture, tile in zip(pictures, tiles):
        sides.onto_sheet(sheet, Image.fromarray(sides.on_white(picture).astype(np.uint8), "RGB"), tile)
    return sheet


def work_of(folder: pathlib.Path, cast: int = 0, drawn: dict | None = None) -> None:
    """Writes what the painter reads: the renders, the bent picture and the two sheets.

    What is drawn is lighter than what it was drawn over by `cast`, and has a mark on the back.
    `drawn` replaces the drawn pictures of the sides it names.
    """
    box(folder, front=(DARK_RED, DARK_RED), back=(DARK_RED, DARK_RED), turned=0)
    for side in sides.SIDES:
        Image.fromarray(shown(side, DARK_RED).astype(np.uint8), "RGBA").save(folder / ("side_%d.png" % side))
    bent = shown(0, OCHRE, GREEN)
    bent[part_of(0, FRONT_MARK)] = (*BLACK, 255)
    Image.fromarray(bent.astype(np.uint8), "RGBA").save(folder / "bent.png")
    starts = [bent] + [shown(side, colour) for side, colour in DRAWN.items()]
    sheet_of(starts).save(folder / "sides_start.png")
    pictures = [bent]
    for side, colour in DRAWN.items():
        picture = shown(side, tuple(part + cast for part in colour))
        if side == 180:
            picture[part_of(180, BACK_MARK)] = (*BLACK, 255)
        pictures.append((drawn or {}).get(side, picture))
    sheet_of(pictures).save(folder / "sides_drawn.png")


def run(folder: pathlib.Path, target: str = "out.glb") -> str:
    said = io.StringIO()
    with contextlib.redirect_stdout(said):
        paint_all_round.paint(str(folder / "mesh.glb"), str(folder), str(folder / target))
    return said.getvalue()


def report(folder: pathlib.Path) -> object:
    """What the painter left for the studio to say of the take."""
    return json.loads((folder / "paint.json").read_text())


@unittest.skipIf(np is None, NEEDS)
class Painting(unittest.TestCase):
    """A dark box, its picture bent onto its front, and its three other sides drawn."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.temporary = tempfile.TemporaryDirectory()
        cls.folder = pathlib.Path(cls.temporary.name)
        work_of(cls.folder, cast=30)
        cls.before = texture_in(cls.folder / "mesh.glb")
        cls.said = run(cls.folder)
        cls.after = texture_in(cls.folder / "out.glb")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.temporary.cleanup()

    def test_the_front_takes_the_mesh_s_own_picture(self) -> None:
        front = side_of(self.after, "front")
        self.assertLessEqual(np.abs(front[6:26, 6:32] - GREEN).max(), 8)
        self.assertLessEqual(np.abs(front[38:58, 6:58] - OCHRE).max(), 8)

    def test_what_the_picture_draws_is_painted_where_the_picture_has_it(self) -> None:
        front = side_of(self.after, "front")
        self.assertLess(front[in_the_tile(FRONT_MARK, 2)].max(), 60)
        self.assertGreater(front[in_the_tile((0.15, 0.2, 0.35, 0.35), 2)].min(), 100)

    def test_each_other_side_takes_what_was_drawn_of_it(self) -> None:
        for side, colour in DRAWN.items():
            inside = side_of(self.after, SHOWN[side])[8:34, 8:56]
            self.assertLessEqual(np.abs(inside - colour).max(), 12, (side, inside.reshape(-1, 3).mean(axis=0)))

    def test_what_is_drawn_on_the_back_is_not_mirrored(self) -> None:
        back = side_of(self.after, "back")
        self.assertLess(back[in_the_tile(BACK_MARK, 1)].max(), 90)
        mirrored = (1 - BACK_MARK[2], BACK_MARK[1], 1 - BACK_MARK[0], BACK_MARK[3])
        self.assertGreater(back[in_the_tile(mirrored, 1)].max(axis=2).min(), 150)

    def test_a_drawn_side_keeps_the_broad_colours_of_what_it_was_drawn_over(self) -> None:
        """It was drawn 30 lighter; the sides must go on agreeing with the front."""
        inside = side_of(self.after, SHOWN[90])[8:56, 8:56].reshape(-1, 3).mean(axis=0)
        self.assertLessEqual(np.abs(inside - DRAWN[90]).max(), 6)

    def test_the_sides_no_picture_shows_take_the_painted_colours_nearest_to_them(self) -> None:
        painted = np.array([GREEN, OCHRE, *DRAWN.values()], dtype=float)
        for name, old in (("top", DARK_RED), ("bottom", DARK_BLUE)):
            inside = side_of(self.after, name)[4:-4, 4:-4].reshape(-1, 3)
            self.assertGreater(np.abs(inside - old).sum(axis=1).min(), 100, name)
            # Where two of them meet, a texel may lie between the two.
            far = np.abs(inside[:, None] - painted[None]).sum(axis=2).min(axis=1) > 40
            self.assertLess(far.mean(), 0.05, name)

    def test_what_no_face_uses_is_left_alone_but_for_the_margin(self) -> None:
        far = 3 * TILE + paint_all_round.MARGIN + 1
        np.testing.assert_array_equal(self.after[:, far:], self.before[:, far:])
        beside = self.after[8 : TILE - 8, 3 * TILE : 3 * TILE + paint_all_round.MARGIN - 1, :3]
        np.testing.assert_array_equal(beside, np.repeat(self.after[8 : TILE - 8, 3 * TILE - 1 : 3 * TILE, :3], 7, 1))

    def test_the_shape_of_the_mesh_is_not_touched(self) -> None:
        def shape(name: str) -> bytes:
            scene = pygltflib.GLTF2().load(str(self.folder / name))
            view = scene.bufferViews[scene.accessors[0].bufferView]
            return scene.binary_blob()[view.byteOffset : view.byteOffset + view.byteLength]

        self.assertEqual(shape("out.glb"), shape("mesh.glb"))

    def test_how_much_was_painted_is_printed(self) -> None:
        self.assertRegex(self.said, r"PAINT 4 pictures: \d+% of the texture painted wholly, \d+% in part")

    def test_a_mesh_painted_all_round_is_reported_with_nothing_left_out(self) -> None:
        self.assertEqual(report(self.folder), {"unpainted": []})

    def test_a_mesh_is_painted_the_same_way_every_time(self) -> None:
        run(self.folder, target="again.glb")
        np.testing.assert_array_equal(texture_in(self.folder / "again.glb"), self.after)


@unittest.skipIf(np is None, NEEDS)
class NotLyingOnTheMesh(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.folder = pathlib.Path(self.temporary.name)
        self.addCleanup(self.temporary.cleanup)

    def test_a_side_drawn_much_smaller_than_the_mesh_is_left_out_and_said_to_be(self) -> None:
        left, top, right, bottom = rectangle(90)
        small = np.zeros((sides.SIDE, sides.SIDE, 4))
        small[top + 200 : bottom - 200, left + 40 : right - 40] = (*DRAWN[90], 255)
        work_of(self.folder, drawn={90: small})
        said = run(self.folder)
        self.assertRegex(said, r"PAINT the side at 90 degrees is left out: what was drawn shares \d+% of its outline")
        self.assertIn("PAINT 3 pictures", said)
        self.assertEqual(report(self.folder), {"unpainted": ["right"]})
        after = side_of(texture_in(self.folder / "out.glb"), SHOWN[90])
        # Nothing of it, not even where it was drawn: the side is filled from what is near.
        self.assertGreater(np.abs(after[24:40, 24:40] - DRAWN[90]).sum(axis=2).min(), 100)
        self.assertGreater(np.abs(after[24:40, 24:40] - DARK_RED).sum(axis=2).min(), 100)

    def test_the_white_left_inside_the_outline_by_a_side_drawn_a_little_smaller_is_not_painted(self) -> None:
        left, top, right, bottom = rectangle(270)
        smaller = np.zeros((sides.SIDE, sides.SIDE, 4))
        smaller[top : bottom - 40, left:right] = (*DRAWN[270], 255)
        work_of(self.folder, drawn={270: smaller})
        self.assertIn("PAINT 4 pictures", run(self.folder))
        after = side_of(texture_in(self.folder / "out.glb"), SHOWN[270])
        self.assertLess(after.min(axis=2).max(), 235, "no white anywhere on the side")

    def test_a_picture_that_does_not_lie_on_the_front_leaves_the_mesh_as_it_was_and_says_so(self) -> None:
        work_of(self.folder)
        aside = np.zeros((sides.SIDE, sides.SIDE, 4), dtype=np.uint8)
        aside[100:400, 100:300] = (*GREEN, 255)
        Image.fromarray(aside, "RGBA").save(self.folder / "bent.png")
        said = run(self.folder)
        np.testing.assert_array_equal(texture_in(self.folder / "out.glb"), texture_in(self.folder / "mesh.glb"))
        self.assertRegex(said, r"PAINT nothing painted: the picture bent onto the mesh shares \d+% of its outline")
        self.assertEqual(report(self.folder), {"unpainted": "all"})

    def test_the_sides_left_out_are_reported_by_the_mesh_s_own_names_left_right_and_back(self) -> None:
        # 270 degrees is the side the Left view shows, 90 the other, and 180 the back.
        nothing = np.zeros((sides.SIDE, sides.SIDE, 4))
        work_of(self.folder, drawn={90: nothing, 180: nothing, 270: nothing})
        run(self.folder)
        self.assertEqual(report(self.folder), {"unpainted": ["left", "right", "back"]})

    def test_sides_that_were_not_drawn_are_said_not_to_be(self) -> None:
        work_of(self.folder)
        (self.folder / "sides_drawn.png").unlink()
        with self.assertRaises(SystemExit) as stopped:
            run(self.folder)
        self.assertEqual(str(stopped.exception), "The sides of the mesh were not drawn.")

    def test_a_white_side_is_not_taken_for_the_ground(self) -> None:
        white = (250, 250, 250)
        with unittest.mock.patch.dict(DRAWN, {90: white}):
            work_of(self.folder)
            self.assertIn("PAINT 4 pictures", run(self.folder))
        after = side_of(texture_in(self.folder / "out.glb"), SHOWN[90])
        self.assertGreater(after[8:56, 8:56].min(), 235)

    def test_the_mesh_may_be_written_over_itself(self) -> None:
        work_of(self.folder)
        run(self.folder, target="mesh.glb")
        front = side_of(texture_in(self.folder / "mesh.glb"), "front")
        self.assertLess(front[in_the_tile(FRONT_MARK, 2)].max(), 60)


@unittest.skipIf(np is None, NEEDS)
class OnePartBeforeAnother(unittest.TestCase):
    """The nearness of a render's squares: a wall, and a bar that stands before it."""

    def setUp(self) -> None:
        self.nearest = np.full((100, 100), -np.inf)
        self.nearest[10:90, 10:90] = 0.0
        self.nearest[10:90, 40:50] = 0.2

    def test_the_places_beside_the_edge_of_the_nearer_part_are_left_out(self) -> None:
        left_out = paint_all_round.by_a_step(self.nearest)
        self.assertTrue(left_out[20:80, 38:52].all())

    def test_the_places_away_from_it_are_kept(self) -> None:
        left_out = paint_all_round.by_a_step(self.nearest)
        self.assertFalse(left_out[:, :30].any())
        self.assertFalse(left_out[:, 60:].any())

    def test_a_slope_and_a_square_no_point_fell_in_are_no_step(self) -> None:
        slope = np.full((100, 100), -np.inf)
        slope[10:90, 10:90] = np.linspace(0, 0.3, 80)[None, :]
        slope[30, 30] = slope[55, 70] = -np.inf
        self.assertFalse(paint_all_round.by_a_step(slope).any())

    def test_the_outline_of_the_mesh_is_no_step(self) -> None:
        wall = np.full((100, 100), -np.inf)
        wall[10:90, 10:90] = 0.1
        self.assertFalse(paint_all_round.by_a_step(wall).any())


@unittest.skipIf(np is None, NEEDS)
class Squares(unittest.TestCase):
    """How finely a picture is divided to tell what is in front."""

    def setUp(self) -> None:
        self.shown = np.zeros((512, 512), bool)
        self.shown[100:400, 100:400] = True

    def test_points_that_fall_everywhere_give_the_smallest_squares(self) -> None:
        y, x = (part.ravel() for part in np.mgrid[100:400, 100:400])
        self.assertEqual(paint_all_round.square_for(x, y, self.shown), paint_all_round.SQUARE)

    def test_few_points_give_squares_large_enough_to_hold_them(self) -> None:
        y, x = (part.ravel() for part in np.mgrid[100:400:7, 100:400:7])
        self.assertEqual(paint_all_round.square_for(x, y, self.shown), 8)

    def test_a_flat_side_with_few_points_is_painted_all_over(self) -> None:
        """Through the gaps between them the far side would show, and be taken for a step."""
        with tempfile.TemporaryDirectory() as name:
            folder = pathlib.Path(name)
            work_of(folder)
            self.assertRegex(run(folder), r"PAINT 4 pictures: [6-9]\d% of the texture painted wholly")


@unittest.skipIf(np is None, NEEDS)
class BroadColours(unittest.TestCase):
    def test_a_picture_keeps_what_it_draws_and_takes_the_other_s_broad_colours(self) -> None:
        picture = np.zeros((300, 300, 4))
        picture[50:250, 50:250] = (180, 120, 90, 255)
        picture[143:147, 60:240, :3] = 60
        start = np.full((300, 300, 3), 255.0)
        start[50:250, 50:250] = (150, 90, 60)
        found = paint_all_round.with_broad_colours_of(picture, start)
        self.assertLessEqual(np.abs(found[70:100, 80:220, :3] - (150, 90, 60)).max(), 10)
        # The line is still as much darker than what is around it.
        self.assertLess(found[145, 150, 0], found[90, 150, 0] - 80)
        np.testing.assert_array_equal(found[..., 3], picture[..., 3])


class TheSameNumbers(unittest.TestCase):
    def test_a_render_is_as_wide_as_blender_makes_it(self) -> None:
        script = (pathlib.Path(__file__).parents[2] / "blender/render_sides.py").read_text()
        self.assertEqual(float(re.search(r"^FRAME = ([\d.]+)$", script, re.M).group(1)), paint_all_round.FRAME)


if __name__ == "__main__":
    unittest.main()
