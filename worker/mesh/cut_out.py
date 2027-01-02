"""Makes the plain background of a concept image transparent, without a model.

The background is the near-white that joins the edge of the picture, as far as the subject's
outline. White clothing runs into a white backdrop with no more than a faint step between them, so
the two sides grow towards each other, the background from the whitest points at the edge and the
subject from everything that is not near-white, and meet where the brightness steps. What the
subject reaches that way is its own only where it ends in a sharp step, as clothing does and the rim
of a soft shadow does not. Low down, where the subject stands, the pale grey that runs on from the
background is background too: the image model often lays a soft shadow on the ground, and the mesh
model would build a slab from it. White inside the subject is kept, and so is pale grey higher up. A
pale grey subject loses what it has low down and next to the background, such as its feet. White
whose outline against the backdrop is mostly faint or missing is still lost.
Usage: cut_out.py <in.png> <out.png>
"""

import sys

NEAR_WHITE = 236
# A ground shadow is pale and has no colour of its own: its darkest part of red, green and blue
# is at least PALE, and the three lie within COLOURLESS of each other.
PALE = 180
COLOURLESS = 14
# A shadow is looked for only in this lowest share of the subject's height, and below it.
LOW = 0.2
# In this lowest share, by the soles, a step between near-whites is the ground's, not an outline.
SOLES = 0.08
# Clothing ends at the backdrop in a step of at least this many levels of brightness; the rim of a
# soft shadow fades by one or two.
SHARP = 6
# Nearer the subject's darker parts than this, a step is the subject's own edge, softened, and says
# nothing of what lies against the backdrop.
CLEAR = 4
# A darker part no wider than twice this is a line drawn round or on clothing, not one of the
# subject's darker parts.
LINE = 3
# A picture with less white joined to its edge than this share was not drawn on plain white.
LEAST_BACKGROUND = 0.05


def joined_to_the_edge(plain, white):
    """The parts of `plain` that hold a `white` point of the picture's edge."""
    import numpy as np
    from scipy import ndimage

    labels, _count = ndimage.label(plain)
    edge = np.zeros(plain.shape, bool)
    edge[0], edge[-1], edge[:, 0], edge[:, -1] = True, True, True, True
    return np.isin(labels, np.unique(labels[edge & white & plain]))


def white_background_of(image):
    """Which points of a picture are the near-white that touches its edge, before any shadow."""
    white = image.min(axis=2).astype(int) >= NEAR_WHITE
    return joined_to_the_edge(white, white)


def short_of_the_outline(darkest, shadow, ground):
    """Which points the background reaches before the subject does, both growing towards each other.

    `ground` is background to start from, besides the backdrop at the edge.

    Only the steps between near-whites count, and they count for more the nearer to white: the dark
    of the subject beside its white clothing is no higher a step than the clothing's own shading,
    and the faint outline of that clothing against the backdrop is higher than its creases.
    """
    import numpy as np
    from scipy import ndimage
    from skimage.segmentation import watershed

    white = darkest >= NEAR_WHITE
    shade = np.log(256.0 - np.clip(darkest, NEAR_WHITE, 255))
    steps = np.hypot(ndimage.sobel(shade, 0), ndimage.sobel(shade, 1))
    # The backdrop is not always pure white, so how white it is is read off the edge.
    edge = np.concatenate([darkest[0], darkest[-1], darkest[:, 0], darkest[:, -1]])
    backdrop = darkest >= np.median(edge[edge >= NEAR_WHITE])
    markers = np.zeros(darkest.shape, np.int32)
    markers[~white & ~shadow] = 2
    markers[joined_to_the_edge(backdrop, backdrop) | ground] = 1
    return watershed(steps, markers) == 1


def but_the_faded(parts, background, darkest):
    """`parts` but for those that fade into the near-white `background`: those whose edge clear of the
    subject's darker parts is no sharp step. A part with no such edge stays."""
    import numpy as np
    from scipy import ndimage

    near = np.clip(darkest, NEAR_WHITE, 255)
    step = ndimage.maximum_filter(near, 5) - ndimage.minimum_filter(near, 5)
    labels, _count = ndimage.label(parts)
    # Each point of the background beside a part, numbered as that part.
    beside = ndimage.grey_dilation(labels, footprint=ndimage.generate_binary_structure(2, 1))
    beside[~(background & (darkest >= NEAR_WHITE))] = 0
    darker = ndimage.binary_opening(darkest < NEAR_WHITE, iterations=LINE)
    beside[ndimage.binary_dilation(darker, iterations=CLEAR)] = 0
    numbers = np.unique(beside[beside > 0])
    if not len(numbers):
        return parts
    middle = ndimage.median(step, beside, numbers)
    return parts & ~np.isin(labels, numbers[np.asarray(middle) < SHARP])


def background_of(image):
    """Which points of a picture, given as rows of red, green and blue, are its background."""
    import numpy as np
    from scipy import ndimage

    darkest = image.min(axis=2).astype(int)
    lightest = image.max(axis=2).astype(int)
    white = darkest >= NEAR_WHITE
    background = white_background_of(image)
    rows = np.nonzero((~background).any(axis=1))[0]
    if len(rows):

        def lowest(share):
            band = np.zeros(white.shape, bool)
            band[int(rows[-1] - (rows[-1] - rows[0]) * share) :] = True
            return band

        # The shadow: pale grey low down that runs on from the background.
        grey = (darkest >= PALE) & (lightest - darkest <= COLOURLESS) & lowest(LOW)
        background = joined_to_the_edge(white | grey, white)
        shadow = grey & ~white & background
        reached = short_of_the_outline(darkest, shadow, background & lowest(SOLES))
        # The subject gets back what it reached first, but for a shadow: pale grey is the ground's
        # as before, and so is a part with no sharp edge.
        clothing = background & ~reached & ~shadow
        background &= ~but_the_faded(clothing, background & ~clothing, darkest)
    # One pixel more, to take the pale fringe around the subject with it.
    return ndimage.binary_dilation(background, iterations=1)


def cut_out(source: str, target: str) -> None:
    import numpy as np
    from PIL import Image

    image = np.array(Image.open(source).convert("RGB"))
    # Measured before the shadow rule, which would count a grey backdrop as shadow.
    if white_background_of(image).mean() < LEAST_BACKGROUND:
        sys.exit("The picture has no plain white background to cut away.")
    background = background_of(image)
    print("CUTOUT background %.0f%% of the picture" % (background.mean() * 100))
    alpha = np.where(background, 0, 255).astype(np.uint8)
    Image.fromarray(np.dstack([image, alpha]), "RGBA").save(target)


if __name__ == "__main__":
    cut_out(sys.argv[1], sys.argv[2])
