"""Tests of the sheet the sides are drawn over. Run with: python3 -m unittest discover -s worker/mesh

They need numpy, scipy, pillow and scikit-image and are skipped without them;
test/meshPipeline.test.ts runs them with those libraries.
"""

import contextlib
import io
import json
import pathlib
import re
import tempfile
import unittest
from unittest import mock

import sides_to_draw as sides

try:
    import numpy as np
    import skimage  # noqa: F401
    from PIL import Image
except ImportError:
    np = None

BLACK = (0, 0, 0)
BROWN, GREY, SKIN = (150, 90, 50), (130, 130, 130), (230, 180, 140)
DARK = (60, 30, 20)
NEEDS = "needs numpy, scipy, pillow and scikit-image"


def figure(left: int, right: int, top: int, bottom: int, upper: tuple = BROWN, lower: tuple = GREY) -> "np.ndarray":
    """A render-sized picture of a rectangle, one colour above its middle row and one below."""
    picture = np.zeros((sides.SIDE, sides.SIDE, 4))
    middle = (top + bottom) // 2
    picture[top:middle, left:right] = (*upper, 255)
    picture[middle:bottom, left:right] = (*lower, 255)
    return picture


def save(picture: "np.ndarray", path: pathlib.Path) -> None:
    Image.fromarray(picture.astype(np.uint8), "RGBA").save(path)


def middle_of(dark: "np.ndarray") -> tuple[float, float]:
    rows, columns = np.nonzero(dark)
    return float(columns.mean()), float(rows.mean())


class Layout(unittest.TestCase):
    def test_the_tiles_fill_the_sheet_side_by_side_in_order(self) -> None:
        tiles = sides.layout([(260, 770), (420, 600), (250, 760), (430, 610)])
        self.assertEqual(tiles[0].left, 0)
        for one, next_one in zip(tiles, tiles[1:]):
            self.assertEqual(one.left + one.width, next_one.left)
        self.assertEqual(tiles[-1].left + tiles[-1].width, sides.SHEET[0])

    def test_a_tile_holds_its_figure_with_white_beside_it_at_its_own_size(self) -> None:
        spans = [(260, 770), (420, 600), (250, 760), (430, 610)]
        for (first, last), tile in zip(spans, sides.layout(spans)):
            self.assertEqual(tile.scale, 1.0)
            self.assertEqual(tile.middle, (first + last) / 2)
            self.assertGreaterEqual(tile.width, last - first + 1 + 2 * sides.BESIDE)

    def test_figures_too_wide_for_the_sheet_are_all_made_smaller_alike(self) -> None:
        spans = [(10, 1010), (300, 700), (10, 1010), (300, 700)]
        tiles = sides.layout(spans)
        self.assertLess(tiles[0].scale, 1.0)
        self.assertEqual({tile.scale for tile in tiles}, {tiles[0].scale})
        self.assertEqual(tiles[-1].left + tiles[-1].width, sides.SHEET[0])
        for (first, last), tile in zip(spans, tiles):
            self.assertGreaterEqual(tile.width + 1, (last - first + 1 + 2 * sides.BESIDE) * tile.scale)


@unittest.skipIf(np is None, NEEDS)
class OnTheSheet(unittest.TestCase):
    def there_and_back(self, spans: list) -> None:
        tiles = sides.layout(spans)
        sheet = Image.new("RGB", sides.SHEET, "white")
        marks = []
        for (first, last), tile in zip(spans, tiles):
            picture = np.full((sides.SIDE, sides.SIDE, 3), 255, dtype=np.uint8)
            picture[100:900, first : last + 1] = BROWN
            mark = (first + 30, 400)
            picture[mark[1] - 15 : mark[1] + 15, mark[0] - 15 : mark[0] + 15] = BLACK
            marks.append(mark)
            sides.onto_sheet(sheet, Image.fromarray(picture), tile)
        for (first, last), tile, mark in zip(spans, tiles, marks):
            back = np.asarray(sides.from_sheet(sheet, tile)).astype(int)
            found = middle_of(back.sum(axis=2) < 150)
            self.assertLess(abs(found[0] - mark[0]) + abs(found[1] - mark[1]), 3, (found, mark))
            figure_columns = np.flatnonzero((np.abs(back - BROWN).sum(axis=2) < 60).any(axis=0))
            self.assertLess(abs(figure_columns[0] - first) + abs(figure_columns[-1] - last), 6)

    def test_a_figure_taken_back_from_the_sheet_lies_where_it_lay(self) -> None:
        self.there_and_back([(260, 770), (420, 600), (250, 760), (430, 610)])

    def test_so_does_one_that_was_made_smaller_for_the_sheet(self) -> None:
        self.there_and_back([(40, 980), (300, 700), (40, 980), (300, 700)])

    def test_a_tile_shows_nothing_of_the_figure_beside_it(self) -> None:
        spans = [(260, 770), (420, 600), (250, 760), (430, 610)]
        tiles = sides.layout(spans)
        sheet = Image.new("RGB", sides.SHEET, "white")
        brown = np.full((sides.SIDE, sides.SIDE, 3), BROWN, dtype=np.uint8)
        sides.onto_sheet(sheet, Image.fromarray(brown), tiles[0])
        self.assertEqual(np.asarray(sides.from_sheet(sheet, tiles[1])).min(), 255)


@unittest.skipIf(np is None, NEEDS)
class Bending(unittest.TestCase):
    """A picture of a figure narrower and shorter than the mesh, with a mark on it."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.render = figure(312, 712, 150, 900)
        cls.picture = figure(362, 642, 220, 820)
        # A tenth of the figure's width and height in from a quarter of the way.
        cls.picture[370:430, 432:460] = (*BLACK, 255)
        cls.bent = sides.bent_onto(cls.picture, cls.render)

    def test_the_picture_comes_to_lie_on_the_mesh(self) -> None:
        self.assertGreater(sides.overlap_of(self.bent[..., 3], self.render[..., 3]), 0.97)
        self.assertLess(sides.overlap_of(self.picture[..., 3], self.render[..., 3]), 0.7)

    def test_what_it_draws_lands_where_the_mesh_has_that_place(self) -> None:
        dark = (self.bent[..., :3].sum(axis=2) < 150) & (self.bent[..., 3] > 127)
        found = middle_of(dark)
        # The mark's middle is 0.3 of the way across and 0.3 of the way down the picture's figure.
        self.assertLess(abs(found[0] - (312 + 0.3 * 400)), 12, found)
        self.assertLess(abs(found[1] - (150 + 0.3 * 750)), 12, found)

    def test_its_colours_are_not_changed(self) -> None:
        # Left of the mark.
        inside = self.bent[200:500, 330:395, :3].reshape(-1, 3)
        self.assertLessEqual(np.abs(inside - BROWN).max(), 2)

    def test_a_part_that_lies_aside_is_moved_onto_the_mesh_by_more_than_the_boxes_alone(self) -> None:
        """The upper half of the picture's figure stands to the right of its lower half."""
        picture = np.zeros((sides.SIDE, sides.SIDE, 4))
        picture[150:525, 352:752] = (*BROWN, 255)
        picture[525:900, 312:712] = (*GREY, 255)
        with mock.patch.object(sides, "SMOOTHED", ()):
            boxes_alone = sides.bent_onto(picture, self.render)
        by_boxes = sides.overlap_of(boxes_alone[..., 3], self.render[..., 3])
        bent = sides.overlap_of(sides.bent_onto(picture, self.render)[..., 3], self.render[..., 3])
        self.assertGreater(bent, by_boxes + 0.03, (bent, by_boxes))

    def test_an_empty_picture_is_refused(self) -> None:
        with self.assertRaises(SystemExit) as stopped:
            sides.bent_onto(np.zeros((sides.SIDE, sides.SIDE, 4)), self.render)
        self.assertIn("empty", str(stopped.exception))


@unittest.skipIf(np is None, NEEDS)
class Starts(unittest.TestCase):
    def test_speckles_and_thin_lines_are_cleaned_off_and_the_parts_keep_their_edge(self) -> None:
        render = figure(312, 712, 150, 900)
        render[200:850, 500:504, :3] = DARK
        speckled = np.random.default_rng(3).random((sides.SIDE, sides.SIDE)) < 0.03
        render[speckled & (render[..., 3] > 0), :3] = DARK
        cleaned = sides.cleaned(render)
        self.assertLessEqual(np.abs(cleaned[170:500, 330:690] - BROWN).max(), 2)
        self.assertLessEqual(np.abs(cleaned[550:880, 330:690] - GREY).max(), 2)
        # Nor does the ground grey the figure's rim.
        self.assertLessEqual(np.abs(cleaned[300, 313] - BROWN).max(), 2)

    def test_a_side_takes_the_colours_the_picture_shows_on_the_front(self) -> None:
        """The mesh is darker than its picture; its side has the front's colours."""
        front, side = figure(312, 712, 150, 900, DARK, GREY), figure(432, 592, 150, 900, DARK, GREY)
        bent = figure(312, 712, 150, 900, BROWN, SKIN)
        moved = sides.in_the_pictures_colours([front, side], bent)[1]
        self.assertLessEqual(np.abs(moved[200:480, 450:570] - BROWN).max(), 12)
        self.assertLessEqual(np.abs(moved[570:880, 450:570] - SKIN).max(), 12)
        self.assertEqual(moved[10, 10].tolist(), [255, 255, 255])

    def test_with_too_little_to_compare_the_sides_keep_their_own_colours(self) -> None:
        front, side = figure(312, 712, 150, 900, DARK, GREY), figure(432, 592, 150, 900, DARK, GREY)
        aside = figure(20, 60, 20, 60, BROWN, SKIN)
        moved = sides.in_the_pictures_colours([front, side], aside)[1]
        self.assertLessEqual(np.abs(moved[200:480, 450:570] - DARK).max(), 2)


@unittest.skipIf(np is None, NEEDS)
class Made(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.work = pathlib.Path(self.temporary.name)
        self.addCleanup(self.temporary.cleanup)
        for side, (left, right) in zip(sides.SIDES, [(312, 712), (432, 592), (312, 712), (432, 592)]):
            save(figure(left, right, 150, 900), self.work / ("side_%d.png" % side))
        picture = figure(181, 321, 110, 410)[:512, :512]
        Image.fromarray(picture.astype(np.uint8), "RGBA").save(self.work / "cutout.png")

    def make(self) -> str:
        said = io.StringIO()
        with contextlib.redirect_stdout(said):
            sides.make(str(self.work / "cutout.png"), str(self.work))
        return said.getvalue()

    def test_the_bent_picture_and_the_sheet_are_written(self) -> None:
        said = self.make()
        bent = np.asarray(Image.open(self.work / "bent.png"))
        self.assertEqual(bent.shape, (sides.SIDE, sides.SIDE, 4))
        self.assertGreater(sides.overlap_of(bent[..., 3], figure(312, 712, 150, 900)[..., 3]), 0.97)
        with Image.open(self.work / "sides_start.png") as sheet:
            self.assertEqual((sheet.size, sheet.mode), (sides.SHEET, "RGB"))
        self.assertRegex(said, r"SIDES the picture bent onto the mesh shares \d+% of its outline")

    def make_aside(self) -> str:
        """Makes with a picture that, bent, lies on little of the front."""
        aside = np.zeros((sides.SIDE, sides.SIDE, 4))
        aside[100:400, 100:300] = (*BROWN, 255)
        with mock.patch.object(sides, "bent_onto", return_value=aside):
            return self.make()

    def test_a_picture_that_does_not_lie_on_the_front_is_not_laid_out_and_is_said_not_to_be_painted(self) -> None:
        said = self.make_aside()
        self.assertFalse((self.work / "sides_start.png").exists())
        self.assertEqual(json.loads((self.work / "paint.json").read_text()), {"unpainted": "all"})
        self.assertRegex(said, r"PAINT nothing painted: the picture bent onto the mesh shares \d+% of its outline")

    def test_a_picture_that_fits_is_not_reported_on_before_it_is_painted(self) -> None:
        self.make()
        self.assertFalse((self.work / "paint.json").exists())

    def test_the_sheet_shows_four_figures_on_white(self) -> None:
        self.make()
        sheet = np.asarray(Image.open(self.work / "sides_start.png")).astype(int)
        figures = (sheet.sum(axis=2) < 700).any(axis=0)
        starts = np.flatnonzero(figures[1:] & ~figures[:-1])
        self.assertEqual(len(starts), 4)
        self.assertEqual(sheet[5, 5].tolist(), [255, 255, 255])

    def test_a_picture_of_another_size_is_read_at_the_renders_size(self) -> None:
        self.assertEqual(sides.read(self.work / "cutout.png").shape, (sides.SIDE, sides.SIDE, 4))

    def test_renders_that_are_missing_are_said_to_be(self) -> None:
        (self.work / "side_180.png").unlink()
        with self.assertRaises(SystemExit) as stopped:
            self.make()
        self.assertEqual(str(stopped.exception), "The mesh was not rendered from its four sides.")


class TheSameNumbers(unittest.TestCase):
    def test_the_sides_and_their_size_are_as_blender_renders_them(self) -> None:
        script = (pathlib.Path(__file__).parents[2] / "blender/render_sides.py").read_text()
        self.assertEqual(re.search(r"^SIDES = \((.*)\)$", script, re.M).group(1), "0, 90, 180, 270")
        self.assertEqual(sides.SIDES, (0, 90, 180, 270))
        self.assertEqual(int(re.search(r"^SIDE = (\d+)$", script, re.M).group(1)), sides.SIDE)


if __name__ == "__main__":
    unittest.main()
