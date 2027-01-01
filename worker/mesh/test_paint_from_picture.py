"""Tests of the painting from the picture. Run with: python3 -m unittest discover -s worker/mesh

The tests of the whole tool need numpy, scipy, pillow and pygltflib and are skipped without
them; test/meshPipeline.test.ts runs them with those libraries.
"""

import contextlib
import io
import pathlib
import tempfile
import unittest

import paint_from_picture
from test_colour_from_picture import FACES, GREEN, OCHRE, TILE, box, texture_in

try:
    import numpy as np
    import pygltflib
    from PIL import Image
except ImportError:
    np = None

BLACK = (0, 0, 0)
# The square of the picture the box's front fills, and the mark drawn on it, as columns and rows.
FRONT = (68, 188, 28, 228)
MARK = (92, 116, 48, 68)


def picture_with_a_mark(path: pathlib.Path) -> None:
    """The box from the front, green above and ochre below, with a black mark on the green."""
    picture = np.zeros((256, 256, 4), dtype=np.uint8)
    picture[28:128, 68:188] = (*GREEN, 255)
    picture[128:228, 68:188] = (*OCHRE, 255)
    picture[MARK[2] : MARK[3], MARK[0] : MARK[1]] = (*BLACK, 255)
    Image.fromarray(picture, "RGBA").save(path)


def side(texture: "np.ndarray", name: str) -> "np.ndarray":
    """One side's tile of the texture."""
    number = list(FACES).index(name)
    column, row = number % 3 * TILE, number // 3 * TILE
    return texture[row : row + TILE, column : column + TILE, :3]


def in_the_tile(box_of_picture: tuple, shrink: int) -> tuple:
    """The texels of the front's tile a square of the picture falls on, less a rim."""
    left, right, top, bottom = FRONT
    across, down = TILE / (right - left), TILE / (bottom - top)
    return (
        slice(round((box_of_picture[2] - top) * down) + shrink, round((box_of_picture[3] - top) * down) - shrink),
        slice(round((box_of_picture[0] - left) * across) + shrink, round((box_of_picture[1] - left) * across) - shrink),
    )


def run(folder: pathlib.Path, target: str = "out.glb") -> str:
    """Runs the tool on the folder's files. Returns what it printed."""
    said = io.StringIO()
    with contextlib.redirect_stdout(said):
        paint_from_picture.paint(*(str(folder / name) for name in ("mesh.glb", "cutout.png", target)))
    return said.getvalue()


@unittest.skipIf(np is None, "needs numpy, scipy, pillow and pygltflib")
class Painting(unittest.TestCase):
    """A box already in its picture's colours, whose picture has a mark the texture lacks."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.temporary = tempfile.TemporaryDirectory()
        cls.folder = pathlib.Path(cls.temporary.name)
        # The back has the front's colours the other way up, so only the front agrees.
        box(cls.folder, front=(GREEN, OCHRE), back=(OCHRE, GREEN))
        picture_with_a_mark(cls.folder / "cutout.png")
        cls.before = texture_in(cls.folder / "mesh.glb")
        cls.said = run(cls.folder)
        cls.after = texture_in(cls.folder / "out.glb")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.temporary.cleanup()

    def test_what_the_picture_draws_is_painted_where_the_picture_has_it(self) -> None:
        mark = side(self.after, "front")[in_the_tile(MARK, 2)]
        self.assertGreater(mark.size, 0)
        self.assertLess(mark.max(), 60, mark.reshape(-1, 3).max(axis=0))

    def test_beside_what_is_drawn_the_side_keeps_the_pictures_colour(self) -> None:
        beside = side(self.after, "front")[6:26, 34:58].reshape(-1, 3)
        self.assertLessEqual(np.abs(beside - GREEN).max(), 8)
        below = side(self.after, "front")[38:58, 6:58].reshape(-1, 3)
        self.assertLessEqual(np.abs(below - OCHRE).max(), 8)

    def test_the_sides_the_picture_does_not_show_are_left_as_they_were(self) -> None:
        for name in ("back", "right", "left", "top", "bottom"):
            changed = np.abs(side(self.after, name) - side(self.before, name))
            # A texel at the very rim of a tile may take a little of its neighbour.
            self.assertLessEqual(changed[2:-2, 2:-2].max(), 2, name)

    def test_what_no_face_uses_is_left_alone(self) -> None:
        np.testing.assert_array_equal(self.after[:, 3 * TILE :], self.before[:, 3 * TILE :])

    def test_the_shape_of_the_mesh_is_not_touched(self) -> None:
        def shape(name: str) -> bytes:
            scene = pygltflib.GLTF2().load(str(self.folder / name))
            view = scene.bufferViews[scene.accessors[0].bufferView]
            return scene.binary_blob()[view.byteOffset : view.byteOffset + view.byteLength]

        self.assertEqual(shape("out.glb"), shape("mesh.glb"))

    def test_how_much_was_painted_is_printed(self) -> None:
        self.assertRegex(self.said, r"PAINT overlap \d\.\d\d, turned \d+ degrees and tipped -?\d+ degrees")
        self.assertRegex(self.said, r"PAINT \d+% of the texture painted")

    def test_the_mesh_may_be_written_over_itself(self) -> None:
        with tempfile.TemporaryDirectory() as name:
            folder = pathlib.Path(name)
            box(folder, front=(GREEN, OCHRE), back=(OCHRE, GREEN))
            picture_with_a_mark(folder / "cutout.png")
            run(folder, target="mesh.glb")
            mark = side(texture_in(folder / "mesh.glb"), "front")[in_the_tile(MARK, 2)]
            self.assertLess(mark.max(), 60)


@unittest.skipIf(np is None, "needs numpy, scipy, pillow and pygltflib")
class NotLinedUp(unittest.TestCase):
    def test_a_picture_of_another_shape_leaves_the_mesh_as_it_was_and_says_so(self) -> None:
        with tempfile.TemporaryDirectory() as name:
            folder = pathlib.Path(name)
            box(folder, front=(GREEN, OCHRE), back=(OCHRE, GREEN))
            picture = np.zeros((256, 256, 4), dtype=np.uint8)
            picture[120:136, 10:246] = (*BLACK, 255)
            Image.fromarray(picture, "RGBA").save(folder / "cutout.png")
            said = run(folder)
            np.testing.assert_array_equal(texture_in(folder / "out.glb"), texture_in(folder / "mesh.glb"))
            self.assertIn("PAINT nothing painted", said)


@unittest.skipIf(np is None, "needs numpy, scipy, pillow and pygltflib")
class Share(unittest.TestCase):
    """How much of the picture's colour a texel takes, by how squarely the picture shows it."""

    def test_a_texel_seen_squarely_takes_the_pictures_colour_whole(self) -> None:
        self.assertEqual(paint_from_picture.share_for(1.0), 1.0)
        self.assertEqual(paint_from_picture.share_for(paint_from_picture.WHOLLY), 1.0)

    def test_a_texel_hardly_seen_keeps_its_own(self) -> None:
        self.assertEqual(paint_from_picture.share_for(0.0), 0.0)
        self.assertEqual(paint_from_picture.share_for(paint_from_picture.NOT_AT_ALL), 0.0)

    def test_between_the_two_it_takes_part(self) -> None:
        middle = (paint_from_picture.WHOLLY + paint_from_picture.NOT_AT_ALL) / 2
        self.assertAlmostEqual(paint_from_picture.share_for(middle), 0.5)


if __name__ == "__main__":
    unittest.main()
