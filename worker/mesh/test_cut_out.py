"""Tests of the cut-out. Run with: python3 -m unittest discover -s worker/mesh

They need numpy, scipy and scikit-image and are skipped without them; test/meshPipeline.test.ts runs them with those.
"""

import unittest

import cut_out

try:
    import numpy as np
    import scipy  # noqa: F401
    import skimage  # noqa: F401
except ImportError:
    np = None

WHITE = (255, 255, 255)
SHADOW = (215, 214, 216)
OLIVE = (90, 110, 60)
PALE_SHIRT = (225, 224, 226)


def picture() -> "np.ndarray":
    """A white picture with an olive subject in the middle."""
    image = np.full((40, 40, 3), 255, dtype=np.uint8)
    image[10:30, 15:25] = OLIVE
    return image


def aproned() -> "np.ndarray":
    """A subject in a white apron that is wider than the rest of it, on a backdrop nearly as white."""
    image = picture()
    image[(image == 255).all(axis=2)] = (254, 254, 254)
    image[16:26, 12:28] = (247, 247, 247)
    return image


def tall_picture() -> "np.ndarray":
    """A subject tall enough that what is beside it is clear of its soles, on a nearly white backdrop."""
    image = np.full((400, 400, 3), 254, dtype=np.uint8)
    image[40:360, 160:240] = OLIVE
    return image


@unittest.skipIf(np is None, "numpy, scipy and scikit-image are not installed")
class CutOut(unittest.TestCase):
    def test_the_white_round_the_subject_is_background_and_the_subject_is_not(self) -> None:
        background = cut_out.background_of(picture())
        self.assertTrue(background[2, 2])
        self.assertFalse(background[20, 20])

    def test_a_pale_shadow_on_the_ground_goes_with_the_background(self) -> None:
        image = picture()
        image[30:34, 8:32] = SHADOW
        background = cut_out.background_of(image)
        self.assertTrue(background[32, 10])
        self.assertTrue(background[31, 20])

    def test_pale_grey_higher_up_is_kept_though_it_touches_the_background(self) -> None:
        image = picture()
        image[12:16, 15:25] = SHADOW
        background = cut_out.background_of(image)
        self.assertFalse(background[14, 20])

    def test_white_behind_pale_grey_higher_up_is_kept(self) -> None:
        image = picture()
        image[12:14, 15:25] = SHADOW
        image[14:18, 17:23] = WHITE
        self.assertFalse(cut_out.background_of(image)[16, 20])

    def test_a_picture_without_a_white_background_is_refused(self) -> None:
        import pathlib
        import tempfile

        from PIL import Image

        with tempfile.TemporaryDirectory() as name:
            source = pathlib.Path(name) / "in.png"
            Image.fromarray(np.full((40, 40, 3), 228, dtype=np.uint8), "RGB").save(source)
            with self.assertRaises(SystemExit):
                cut_out.cut_out(str(source), str(pathlib.Path(name) / "out.png"))
            self.assertFalse((pathlib.Path(name) / "out.png").exists())

    def test_a_grey_backdrop_with_a_little_white_at_the_edge_is_refused(self) -> None:
        import pathlib
        import tempfile

        from PIL import Image

        image = np.full((40, 40, 3), 228, dtype=np.uint8)
        image[10:30, 15:25] = OLIVE
        image[38:, :2] = WHITE
        with tempfile.TemporaryDirectory() as name:
            source = pathlib.Path(name) / "in.png"
            Image.fromarray(image, "RGB").save(source)
            with self.assertRaises(SystemExit):
                cut_out.cut_out(str(source), str(pathlib.Path(name) / "out.png"))
            self.assertFalse((pathlib.Path(name) / "out.png").exists())

    def test_pale_grey_inside_the_subject_is_kept(self) -> None:
        image = picture()
        image[14:20, 18:22] = PALE_SHIRT
        self.assertFalse(cut_out.background_of(image)[16, 20])

    def test_white_inside_the_subject_is_kept(self) -> None:
        image = picture()
        image[14:20, 18:22] = WHITE
        self.assertFalse(cut_out.background_of(image)[16, 20])

    def test_a_coloured_pale_part_that_touches_the_background_is_kept(self) -> None:
        image = picture()
        skin = (240, 205, 190)
        image[6:10, 17:23] = skin
        self.assertFalse(cut_out.background_of(image)[7, 20])

    def test_white_clothing_that_touches_the_white_background_is_kept(self) -> None:
        image = aproned()
        background = cut_out.background_of(image)
        self.assertTrue(background[18, 5])
        self.assertFalse(background[18:24, 13:27].any())

    def test_a_crease_inside_white_clothing_does_not_open_it_to_a_fainter_outline(self) -> None:
        image = aproned()
        image[16:26, 20:28] = (238, 238, 238)
        self.assertFalse(cut_out.background_of(image)[18:24, 13:19].any())

    def test_a_backdrop_that_is_not_quite_white_is_still_background(self) -> None:
        image = picture()
        image[(image == 255).all(axis=2)] = (244, 244, 244)
        background = cut_out.background_of(image)
        self.assertTrue(background[2, 2])
        self.assertFalse(background[20, 20])

    def test_a_soft_shadow_nearly_as_white_as_the_backdrop_goes_with_the_background(self) -> None:
        image = picture()
        image[(image == 255).all(axis=2)] = (254, 254, 254)
        image[30:34, 8:32] = (244, 244, 244)
        background = cut_out.background_of(image)
        self.assertTrue(background[32, 10])
        self.assertTrue(background[31, 20])

    def test_a_grey_shadow_beside_the_subject_and_above_its_soles_goes(self) -> None:
        image = tall_picture()
        image[300:360, 240:320] = (215, 214, 216)
        background = cut_out.background_of(image)
        self.assertTrue(background[310:338, 245:315].all())

    def test_a_shadow_that_fades_into_the_backdrop_goes_though_it_lies_high_up(self) -> None:
        image = tall_picture()
        # A floor shadow seen from above: darkest beside the subject, gone 60 points away.
        fade = np.linspace(238, 254, 60).round().astype(np.uint8)
        image[150:260, 240:300] = fade[None, :, None]
        background = cut_out.background_of(image)
        self.assertTrue(background[170:240, 245:300].all())

    def test_a_fading_shadow_goes_when_the_subjects_edge_is_soft_too(self) -> None:
        from scipy import ndimage

        image = tall_picture()
        fade = np.linspace(238, 254, 60).round().astype(np.uint8)
        image[150:260, 240:300] = fade[None, :, None]
        for softness in (0.8, 1.0, 1.5, 2.0):
            soft = ndimage.gaussian_filter(image.astype(float), (softness, softness, 0))
            background = cut_out.background_of(soft.round().astype(np.uint8))
            self.assertTrue(background[170:240, 250:300].all(), softness)

    def test_a_narrow_white_hem_between_darker_parts_is_kept(self) -> None:
        image = picture()
        image[(image == 255).all(axis=2)] = (254, 254, 254)
        # A strip of white clothing three points high, with the subject above and below it.
        image[18:21, 11:29] = (247, 247, 247)
        image[10:18, 12:28] = OLIVE
        image[21:30, 12:28] = OLIVE
        self.assertFalse(cut_out.background_of(image)[19, 12:28].any())

    def test_an_outlined_apron_with_a_soft_gap_in_its_outline_is_kept(self) -> None:
        from scipy import ndimage

        image = np.full((600, 500, 3), 254, dtype=np.uint8)
        image[80:520, 200:300] = OLIVE
        # A white apron drawn with a thin darker line round it, broken on the left.
        image[200:420, 130:200] = (200, 200, 200)
        image[203:417, 133:200] = (244, 244, 244)
        image[280:300, 130:133] = (244, 244, 244)
        for softness in (1.5, 2.0):
            soft = ndimage.gaussian_filter(image.astype(float), (softness, softness, 0))
            background = cut_out.background_of(soft.round().astype(np.uint8))
            self.assertFalse(background[210:410, 140:195].any(), softness)

    def test_only_one_pixel_of_the_subjects_edge_is_taken(self) -> None:
        background = cut_out.background_of(picture())
        self.assertTrue(background[10, 20])
        self.assertFalse(background[11, 20])


if __name__ == "__main__":
    unittest.main()
