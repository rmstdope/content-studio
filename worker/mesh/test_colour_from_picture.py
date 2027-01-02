"""Tests of the colouring from the picture. Run with: python3 -m unittest discover -s worker/mesh

The tests of the whole tool need numpy, scipy, pillow and pygltflib and are skipped without
them; test/meshPipeline.test.ts runs them with those libraries.
"""

import contextlib
import io
import math
import pathlib
import tempfile
import unittest

import colour_from_picture

try:
    import numpy as np
    import pygltflib
    import scipy  # noqa: F401
    from PIL import Image
except ImportError:
    np = None

# The colours the mesh model gave the test's box, and the colours its picture shows there.
DARK_RED, DARK_BLUE = (60, 10, 10), (10, 10, 60)
GREEN, OCHRE = (120, 200, 120), (120, 100, 30)
FILLER = (200, 0, 200)
# The colour of a dark strip the mesh model painted, and the one the picture shows it with.
NEAR_BLACK, IRON = (3, 3, 3), (30, 25, 20)
TILE = 64
SQUARES = 8
# How far the box is turned away from its picture in the file, in degrees about the upright.
TURNED = 40
# The box's faces by the way they look, each with its two edges as seen from outside.
FACES = {
    "front": ((0, 0, 1), (1, 0, 0), (0, 1, 0)),
    "back": ((0, 0, -1), (-1, 0, 0), (0, 1, 0)),
    "right": ((1, 0, 0), (0, 0, -1), (0, 1, 0)),
    "left": ((-1, 0, 0), (0, 0, 1), (0, 1, 0)),
    "top": ((0, 1, 0), (1, 0, 0), (0, 0, -1)),
    "bottom": ((0, -1, 0), (1, 0, 0), (0, 0, 1)),
}
HALF = (0.3, 0.5, 0.15)


class Turns(unittest.TestCase):
    def test_the_first_search_goes_all_the_way_round_and_a_little_up_and_down(self) -> None:
        turns = colour_from_picture.coarse_turns()
        self.assertEqual(sorted({yaw for yaw, _ in turns}), list(range(0, 360, 15)))
        self.assertEqual(sorted({pitch for _, pitch in turns}), [-30, -20, -10, 0, 10, 20, 30])
        self.assertEqual(len(turns), 24 * 7)

    def test_the_second_search_lies_closely_around_the_first_ones_best(self) -> None:
        turns = colour_from_picture.fine_turns((90, -10))
        self.assertIn((90, -10), turns)
        self.assertEqual(sorted({yaw for yaw, _ in turns}), list(range(78, 103, 3)))
        self.assertEqual(sorted({pitch for _, pitch in turns}), list(range(-19, 0, 3)))

    def test_a_turn_is_always_written_as_less_than_a_full_one(self) -> None:
        self.assertIn((354, 0), colour_from_picture.fine_turns((0, 0)))
        self.assertNotIn((-6, 0), colour_from_picture.fine_turns((0, 0)))

    def test_the_twin_of_a_turn_shows_the_other_side_in_the_same_outline(self) -> None:
        self.assertEqual(colour_from_picture.twin((30, 10)), (210, -10))
        self.assertEqual(colour_from_picture.twin((270, -6)), (90, 6))
        self.assertEqual(colour_from_picture.twin(colour_from_picture.twin((45, 3))), (45, 3))

    def test_only_a_few_of_many_equally_good_turns_are_looked_at_closely(self) -> None:
        found = [(0.9 - 0.001 * number, (number, 0)) for number in range(18)]
        chosen = colour_from_picture.few_of_the_best(found)
        self.assertEqual(chosen, [(0, 0), (3, 0), (6, 0), (9, 0), (12, 0), (15, 0)])

    def test_a_turn_that_fits_clearly_worse_than_the_best_is_left_out(self) -> None:
        found = [(0.9, (0, 0)), (0.89, (3, 0)), (0.6, (6, 0))]
        self.assertEqual(colour_from_picture.few_of_the_best(found), [(0, 0), (3, 0)])

    def test_of_turns_that_fit_alike_the_one_that_agrees_best_is_used(self) -> None:
        self.assertEqual(colour_from_picture.chosen([(0.93, 0.2), (0.92, 0.6), (0.93, 0.1)]), 1)

    def test_a_mirrored_outline_that_fits_worse_cannot_win_by_agreeing_better(self) -> None:
        self.assertEqual(colour_from_picture.chosen([(0.93, -0.07), (0.79, 0.21)]), 0)


class Reporting(unittest.TestCase):
    def test_the_lines_say_how_it_lined_up_and_what_the_colours_were_and_are(self) -> None:
        lines = colour_from_picture.report(
            0.9049, (183, -3), [55.0, 26.0, 8.0], [128.0, 121.0, 82.0], [128.0, 129.0, 93.0]
        )
        self.assertEqual(
            lines,
            [
                "COLOUR overlap 0.90, turned 183 degrees and tipped -3 degrees",
                "COLOUR median before 55, 26, 8 after 128, 121, 82 picture 128, 129, 93",
            ],
        )


def box(
    folder: pathlib.Path, front: tuple, back: tuple, turned: float = TURNED, band: bool = False
) -> None:
    """Writes a box as mesh.glb, each side a grid of squares with a tile of the texture its own.

    `front` and `back` are the old colours of the upper and the lower half of those two sides.
    The other sides are dark red, but for the bottom, which is dark blue. The box is stored
    turned about the upright, so it has to be turned back to line up with its picture. With
    `band` a near black strip runs down the upper half of the front, a quarter of the way in.
    """
    texture = np.zeros((2 * TILE, 4 * TILE, 4), dtype=np.uint8)
    texture[..., :3] = FILLER
    texture[..., 3] = 255
    halves = {"front": front, "back": back, "bottom": (DARK_BLUE, DARK_BLUE)}
    points, places, corners = [], [], []
    for number, (name, (out, along, up)) in enumerate(FACES.items()):
        column, row = number % 3 * TILE, number // 3 * TILE
        upper, lower = halves.get(name, (DARK_RED, DARK_RED))
        texture[row : row + TILE // 2, column : column + TILE] = (*upper, 255)
        texture[row + TILE // 2 : row + TILE, column : column + TILE] = (*lower, 255)
        out, along, up = (np.array(way, dtype=float) * HALF for way in (out, along, up))
        first = len(points)
        for j in range(SQUARES + 1):
            for i in range(SQUARES + 1):
                s, t = i / SQUARES, j / SQUARES
                points.append(out + along * (2 * s - 1) + up * (2 * t - 1))
                places.append(((column + s * TILE) / (4 * TILE), (row + (1 - t) * TILE) / (2 * TILE)))
        for j in range(SQUARES):
            for i in range(SQUARES):
                a = first + j * (SQUARES + 1) + i
                b, c, d = a + 1, a + SQUARES + 2, a + SQUARES + 1
                corners += [a, b, c, a, c, d]
    if band:
        texture[: TILE // 2, TILE // 4 : TILE // 2] = (*NEAR_BLACK, 255)
    angle = math.radians(turned)
    turn = np.array(
        [[math.cos(angle), 0, math.sin(angle)], [0, 1, 0], [-math.sin(angle), 0, math.cos(angle)]]
    )
    stored = (np.array(points) @ turn.T).astype("<f4")
    picture = io.BytesIO()
    Image.fromarray(texture, "RGBA").save(picture, "PNG")
    parts = [
        stored.tobytes(),
        np.array(places, dtype="<f4").tobytes(),
        np.array(corners, dtype="<u2").tobytes(),
        picture.getvalue(),
    ]
    views, data = [], b""
    for part in parts:
        data += b"\0" * (-len(data) % 4)
        views.append(pygltflib.BufferView(buffer=0, byteOffset=len(data), byteLength=len(part)))
        data += part
    scene = pygltflib.GLTF2(
        scene=0,
        scenes=[pygltflib.Scene(nodes=[0])],
        nodes=[pygltflib.Node(mesh=0)],
        meshes=[
            pygltflib.Mesh(
                primitives=[
                    pygltflib.Primitive(
                        attributes=pygltflib.Attributes(POSITION=0, TEXCOORD_0=1), indices=2, material=0
                    )
                ]
            )
        ],
        materials=[
            pygltflib.Material(
                pbrMetallicRoughness=pygltflib.PbrMetallicRoughness(
                    baseColorTexture=pygltflib.TextureInfo(index=0)
                )
            )
        ],
        textures=[pygltflib.Texture(source=0)],
        images=[pygltflib.Image(bufferView=3, mimeType="image/png")],
        accessors=[
            pygltflib.Accessor(
                bufferView=0,
                componentType=5126,
                count=len(stored),
                type="VEC3",
                min=stored.min(axis=0).tolist(),
                max=stored.max(axis=0).tolist(),
            ),
            pygltflib.Accessor(bufferView=1, componentType=5126, count=len(places), type="VEC2"),
            pygltflib.Accessor(bufferView=2, componentType=5123, count=len(corners), type="SCALAR"),
        ],
        bufferViews=views,
        buffers=[pygltflib.Buffer(byteLength=len(data))],
    )
    scene.set_binary_blob(data)
    scene.save(str(folder / "mesh.glb"))


def picture_of_the_front(path: pathlib.Path) -> None:
    """The box from the front, as its picture shows it: green above, ochre below."""
    picture = np.zeros((256, 256, 4), dtype=np.uint8)
    picture[28:128, 68:188] = (*GREEN, 255)
    picture[128:228, 68:188] = (*OCHRE, 255)
    Image.fromarray(picture, "RGBA").save(path)


def texture_in(path: pathlib.Path) -> "np.ndarray":
    scene = pygltflib.GLTF2().load(str(path))
    view = scene.bufferViews[scene.images[0].bufferView]
    stored = scene.binary_blob()[view.byteOffset : view.byteOffset + view.byteLength]
    return np.asarray(Image.open(io.BytesIO(stored)).convert("RGBA")).astype(float)


def tile(texture: "np.ndarray", name: str, upper: bool) -> "np.ndarray":
    """The colours of the inside of the upper or the lower half of one side's tile."""
    number = list(FACES).index(name)
    column, row = number % 3 * TILE, number // 3 * TILE + (0 if upper else TILE // 2)
    return texture[row + 6 : row + TILE // 2 - 6, column + 6 : column + TILE - 6, :3].reshape(-1, 3)


def run(folder: pathlib.Path, mesh: str = "mesh.glb", target: str = "out.glb") -> str:
    """Runs the tool on the folder's files. Returns what it printed."""
    said = io.StringIO()
    with contextlib.redirect_stdout(said):
        colour_from_picture.colour(*(str(folder / name) for name in (mesh, "cutout.png", target)))
    return said.getvalue()


@unittest.skipIf(np is None, "needs numpy, scipy, pillow and pygltflib")
class RoundedLooks(unittest.TestCase):
    """Two square faces that meet at a right angle along an edge, each of two triangles."""

    def setUp(self) -> None:
        floor = [[(0, 0, 0), (1, 0, 0), (1, 0, -1)], [(0, 0, 0), (1, 0, -1), (0, 0, -1)]]
        wall = [[(0, 0, 0), (0, 1, 0), (1, 1, 0)], [(0, 0, 0), (1, 1, 0), (1, 0, 0)]]
        self.corners = np.array(floor + wall, dtype=float)
        self.places = np.tile(np.array([[2.0, 2.0], [60.0, 2.0], [60.0, 60.0]]), (4, 1, 1))

    def test_at_a_corner_the_faces_that_meet_there_are_met_halfway(self) -> None:
        looks = colour_from_picture.rounded_looks(self.corners)
        halfway = np.array([0, 1, -1]) / math.sqrt(2)
        # The first corner of every triangle is on the edge the two squares share.
        np.testing.assert_allclose(looks[:, 0], np.tile(halfway, (4, 1)), atol=1e-9)
        # The far corner of the floor belongs to the floor alone.
        np.testing.assert_allclose(looks[0, 2], (0, 1, 0), atol=1e-9)

    def test_points_asked_for_rounded_turn_from_one_face_to_the_next_without_a_step(self) -> None:
        flat = colour_from_picture.Points(self.corners, self.places, 64, 64)
        self.assertEqual(len(np.unique(np.round(flat.looks, 6), axis=0)), 2)
        rounded = colour_from_picture.Points(self.corners, self.places, 64, 64, rounded=True)
        np.testing.assert_allclose(np.linalg.norm(rounded.looks, axis=1), 1)
        self.assertGreater(len(np.unique(np.round(rounded.looks, 3), axis=0)), 20)
        self.assertEqual(rounded.looks[:, 0].max(), 0)


@unittest.skipIf(np is None, "needs numpy, scipy, pillow and pygltflib")
class Colouring(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.temporary = tempfile.TemporaryDirectory()
        cls.folder = pathlib.Path(cls.temporary.name)
        # The back has the front's colours the other way up, so only the front agrees with the
        # picture in brightness: the picture is light above and dark below, as dark red is to
        # dark blue.
        box(cls.folder, front=(DARK_RED, DARK_BLUE), back=(DARK_BLUE, DARK_RED))
        picture_of_the_front(cls.folder / "cutout.png")
        cls.before = texture_in(cls.folder / "mesh.glb")
        cls.said = run(cls.folder)
        cls.after = texture_in(cls.folder / "out.glb")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.temporary.cleanup()

    def assert_coloured(self, name: str, upper: bool, colour: tuple) -> None:
        found = np.median(tile(self.after, name, upper), axis=0)
        self.assertLessEqual(np.abs(found - colour).max(), 6, "%s: %s" % (name, found))

    def test_the_side_the_picture_shows_is_given_the_pictures_colours(self) -> None:
        self.assert_coloured("front", True, GREEN)
        self.assert_coloured("front", False, OCHRE)

    def test_a_side_never_shown_takes_the_colour_of_like_coloured_places_that_were(self) -> None:
        self.assert_coloured("back", True, OCHRE)
        self.assert_coloured("back", False, GREEN)
        self.assert_coloured("left", True, GREEN)
        self.assert_coloured("top", False, GREEN)
        self.assert_coloured("bottom", True, OCHRE)

    def test_a_dark_strip_that_lands_beside_its_place_in_the_picture_does_not_turn_pale(self) -> None:
        # A generated mesh never meets its picture to the pixel: here two thirds of the strip
        # fall on the light green beside the strip the picture draws.
        with tempfile.TemporaryDirectory() as name:
            folder = pathlib.Path(name)
            box(folder, front=(DARK_RED, DARK_BLUE), back=(DARK_BLUE, DARK_RED), band=True)
            picture_of_the_front(folder / "cutout.png")
            picture = np.array(Image.open(folder / "cutout.png"))
            picture[28:128, 118:148] = (*IRON, 255)
            Image.fromarray(picture, "RGBA").save(folder / "cutout.png")
            run(folder)
            strip = texture_in(folder / "out.glb")[4 : TILE // 2 - 4, TILE // 4 + 4 : TILE // 2 - 4, :3]
            found = np.median(strip.reshape(-1, 3), axis=0)
            self.assertLessEqual(np.abs(found - IRON).max(), 12, found)

    def test_the_mesh_is_turned_to_face_as_its_picture_does(self) -> None:
        line = self.said.splitlines()[0]
        self.assertTrue(line.startswith("COLOUR overlap "), line)
        self.assertGreaterEqual(float(line.split("overlap ")[1].split(",")[0]), 0.9, line)
        yaw = int(line.split("turned ")[1].split(" ")[0])
        self.assertLessEqual(abs(yaw - (360 - TURNED)), 4, line)

    def test_the_colours_before_and_after_and_of_the_picture_are_printed(self) -> None:
        line = self.said.splitlines()[1]
        self.assertTrue(line.startswith("COLOUR median before 60, 10, 10 after "), line)
        # Half of the picture's subject is green and half ochre.
        self.assertTrue(line.endswith(" picture 120, 150, 75"), line)

    def test_what_no_face_uses_is_left_alone(self) -> None:
        self.assertTrue((self.after[:, 3 * TILE + 2 :] == self.before[:, 3 * TILE + 2 :]).all())

    def test_the_shape_of_the_mesh_is_not_touched(self) -> None:
        first = pygltflib.GLTF2().load(str(self.folder / "mesh.glb"))
        second = pygltflib.GLTF2().load(str(self.folder / "out.glb"))
        for index in range(3):
            one, two = first.bufferViews[index], second.bufferViews[index]
            self.assertEqual(
                first.binary_blob()[one.byteOffset : one.byteOffset + one.byteLength],
                second.binary_blob()[two.byteOffset : two.byteOffset + two.byteLength],
            )

    def test_a_picture_of_another_shape_is_refused_and_nothing_is_written(self) -> None:
        with tempfile.TemporaryDirectory() as name:
            folder = pathlib.Path(name)
            box(folder, front=(DARK_RED, DARK_BLUE), back=(DARK_BLUE, DARK_RED))
            bar = np.zeros((256, 256, 4), dtype=np.uint8)
            bar[118:138, 8:248] = (*GREEN, 255)
            Image.fromarray(bar, "RGBA").save(folder / "cutout.png")
            with self.assertRaises(SystemExit) as stopped, contextlib.redirect_stderr(io.StringIO()) as said:
                run(folder)
            self.assertIn("does not line up", said.getvalue())
            self.assertEqual(stopped.exception.code, colour_from_picture.REFUSED)
            self.assertFalse((folder / "out.glb").exists())

    def test_an_empty_picture_is_refused(self) -> None:
        with tempfile.TemporaryDirectory() as name:
            folder = pathlib.Path(name)
            box(folder, front=(DARK_RED, DARK_BLUE), back=(DARK_BLUE, DARK_RED))
            Image.fromarray(np.zeros((64, 64, 4), dtype=np.uint8), "RGBA").save(folder / "cutout.png")
            with self.assertRaises(SystemExit):
                run(folder)

    def test_a_picture_that_is_not_square_is_refused(self) -> None:
        with tempfile.TemporaryDirectory() as name:
            folder = pathlib.Path(name)
            box(folder, front=(DARK_RED, DARK_BLUE), back=(DARK_BLUE, DARK_RED))
            wide = np.zeros((64, 128, 4), dtype=np.uint8)
            wide[16:48, 32:96] = (*GREEN, 255)
            Image.fromarray(wide, "RGBA").save(folder / "cutout.png")
            with self.assertRaises(SystemExit):
                run(folder)

    def test_a_picture_that_was_not_cut_out_is_refused(self) -> None:
        with tempfile.TemporaryDirectory() as name:
            folder = pathlib.Path(name)
            box(folder, front=(DARK_RED, DARK_BLUE), back=(DARK_BLUE, DARK_RED))
            whole = np.full((64, 64, 4), 255, dtype=np.uint8)
            Image.fromarray(whole, "RGBA").save(folder / "cutout.png")
            with self.assertRaises(SystemExit):
                run(folder)

    def test_a_mesh_without_a_colour_picture_is_refused(self) -> None:
        scene = pygltflib.GLTF2().load(str(self.folder / "mesh.glb"))
        scene.materials[0].pbrMetallicRoughness.baseColorTexture = None
        scene.save(str(self.folder / "plain.glb"))
        with self.assertRaises(SystemExit):
            run(self.folder, "plain.glb", "out2.glb")


@unittest.skipIf(np is None, "needs numpy, scipy, pillow and pygltflib")
class FarPaler(unittest.TestCase):
    def test_only_a_dark_texel_on_a_far_lighter_pixel_is_marked_not_the_other_way_round(self) -> None:
        # Ten points in the order of their texels, the first and last of which swap pixels.
        old = np.arange(10.0)
        new = old.copy()
        new[0], new[9] = 9, 0
        self.assertEqual(np.flatnonzero(colour_from_picture.far_paler(old, new)).tolist(), [0])


@unittest.skipIf(np is None, "needs numpy, scipy, pillow and pygltflib")
class Table(unittest.TestCase):
    def setUp(self) -> None:
        # Sixty shown texels of one old colour, and the picture's colours for them: most of one
        # green, a few of a far lighter one, as where a highlight crosses the place.
        self.old = np.array([[60.0, 10.0, 10.0]] * 60)
        self.new = np.array([[120.0, 200.0, 120.0]] * 50 + [[250.0, 250.0, 250.0]] * 10)

    def test_a_cell_takes_the_colours_near_its_middle_brightness(self) -> None:
        table = colour_from_picture.Table(self.old, self.new)
        given = table.colours_for(np.array([[60.0, 10.0, 10.0]]))
        self.assertLessEqual(np.abs(given[0] - (120, 200, 120)).max(), 1, given)

    def test_an_old_colour_never_shown_takes_the_nearest_one_that_was(self) -> None:
        table = colour_from_picture.Table(self.old, self.new)
        given = table.colours_for(np.array([[200.0, 190.0, 180.0]]))
        # It is far lighter than the cell it borrows from, and is lightened as far as is allowed.
        self.assertAlmostEqual(given[0, 0], 120 * 1.6, delta=1)
        self.assertAlmostEqual(given[0, 2], given[0, 0], delta=1)
        self.assertGreater(given[0, 1], given[0, 0])

    def test_a_texel_lighter_or_darker_than_its_cell_stays_so_within_limits(self) -> None:
        table = colour_from_picture.Table(self.old, self.new)
        same, lighter, far_lighter, far_darker = table.colours_for(
            np.array([[60.0, 10.0, 10.0], [63.0, 11.0, 11.0], [250.0, 250.0, 250.0], [0.0, 0.0, 0.0]])
        )
        self.assertGreater(lighter[1], same[1])
        self.assertLess(lighter[1], same[1] * 1.2)
        self.assertAlmostEqual(far_lighter[0], same[0] * 1.6, delta=1)
        self.assertEqual(far_lighter[1], 255, "no colour goes past full")
        self.assertAlmostEqual(far_darker[1], same[1] * 0.6, delta=1)

    def test_too_few_shown_texels_make_no_table(self) -> None:
        with self.assertRaises(SystemExit) as stopped, contextlib.redirect_stderr(io.StringIO()) as said:
            colour_from_picture.Table(self.old[:5], self.new[:5])
        self.assertIn("too little", said.getvalue())
        self.assertEqual(stopped.exception.code, colour_from_picture.REFUSED)


if __name__ == "__main__":
    unittest.main()
