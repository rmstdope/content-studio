"""Makes the plain background of a concept image transparent, without a model.

The background is whatever near-white area touches the edge of the picture. Low down, where the
subject stands, the pale grey that runs on from it is background too: the image model often lays
a soft shadow on the ground, and the mesh model would build a slab from it. White inside the
subject is kept, and so is pale grey higher up. A pale grey subject loses what it has low down
and next to the background, such as its feet.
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
        # The shadow: pale grey low down that runs on from the background.
        low = np.zeros(white.shape, bool)
        low[int(rows[-1] - (rows[-1] - rows[0]) * LOW) :] = True
        grey = (darkest >= PALE) & (lightest - darkest <= COLOURLESS) & low
        background = joined_to_the_edge(white | grey, white)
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
