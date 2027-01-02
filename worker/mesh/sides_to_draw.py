"""Makes the picture an image model draws a mesh's right side, back and left side over.

A mesh's picture shows its front alone, and the mesh model gives the other sides colours with
nothing drawn in them. blender/render_sides.py has rendered the cleaned mesh from four sides.
Here those become one sheet, four figures side by side on white, for the image model to draw
over in one go: drawn together, the sides get the same hair, skin and clothes as the front.

1. The mesh's own picture is bent onto the front render. A generated mesh is never quite its
   picture's shape, so first each is laid on the other by its outline's box, and then a smooth
   flow moves what is inside: a face then lies on the mesh's face. That is the sheet's first
   figure, and paint_all_round.py paints it on the mesh's front as it is.
2. The three other renders are cleaned of what the mesh's texture has and a drawing should not
   start from (speckles, thin lines), and each colour is moved to the colour the bent picture
   shows where the front render has it.
3. The four are laid out on the sheet, each as wide as it needs. Together too wide, they are all
   made smaller by the same share.

When the bent picture does not lie on the front render, nothing will be painted, so the sheet is
not made and no side is drawn: this prints that, leaves {"unpainted": "all"} in the work folder's
paint.json for the studio to say of the take, and it is no failure.

Usage: uv run --with numpy --with scipy --with pillow --with scikit-image
           python sides_to_draw.py <cutout.png> <work folder>
Reads the folder's side_0.png, side_90.png, side_180.png and side_270.png; writes bent.png there,
and sides_start.png or, for a picture that does not fit, paint.json.
"""

import contextlib
import dataclasses
import io
import json
import pathlib
import sys

import colour_from_picture as colours

# The sides rendered, as degrees round the up axis, and the side of a render in pixels: as
# blender/render_sides.py has them.
SIDES = (0, 90, 180, 270)
SIDE = 1024
# The sheet the image model draws, across and down, in pixels.
SHEET = (2048, 1024)
# The white left on either side of a figure on the sheet, in pixels of a render.
BESIDE = 40
# How far the flow that bends the picture is smoothed, in pixels: first coarsely, then finer.
SMOOTHED = (24.0, 12.0)
# The side of the square whose middle colour each point of a cleaned render takes, in pixels.
CLEANED = 21
# The rim of the two outlines left out when the colours are compared, in pixels.
RIM = 6
# How much of the two outlines the bent picture and the front render must share for the mesh to
# be painted.
LEAST_FRONT = 0.85


@dataclasses.dataclass
class Tile:
    """Where one side's figure stands on the sheet."""

    # The tile's left edge and width on the sheet, in pixels.
    left: int
    width: int
    # The column of the render that lies in the tile's middle.
    middle: float
    # How many sheet pixels one pixel of the render is.
    scale: float


def span_of(alpha) -> tuple[int, int]:
    """The first and last column a render's mesh is in."""
    import numpy as np

    columns = np.flatnonzero((alpha > 127).any(axis=0))
    if not len(columns):
        sys.exit("A render of the mesh is empty.")
    return int(columns[0]), int(columns[-1])


def layout(spans: list[tuple[int, int]]) -> list[Tile]:
    """A tile for each side, in order, that together fill the sheet's width."""
    needed = [last - first + 1 + 2 * BESIDE for first, last in spans]
    scale = min(1.0, SHEET[0] / sum(needed))
    spare = (SHEET[0] - sum(needed) * scale) / len(needed)
    tiles, left = [], 0.0
    for (first, last), width in zip(spans, needed):
        right = left + width * scale + spare
        tiles.append(Tile(round(left), round(right) - round(left), (first + last) / 2, scale))
        left = right
    return tiles


def onto_sheet(sheet, picture, tile: Tile) -> None:
    """Draws a render-sized picture, which has no clear parts, on its tile of the sheet."""
    from PIL import Image

    # For each pixel of the tile, the pixel of the picture shown there.
    across = (1 / tile.scale, 0, tile.middle - tile.width / 2 / tile.scale)
    down = (0, 1 / tile.scale, SIDE / 2 - SHEET[1] / 2 / tile.scale)
    part = picture.transform(
        (tile.width, SHEET[1]), Image.Transform.AFFINE, across + down, Image.Resampling.BICUBIC, fillcolor="white"
    )
    sheet.paste(part, (tile.left, 0))


def from_sheet(sheet, tile: Tile):
    """A tile of the sheet as a render-sized picture, white where the tile does not reach."""
    from PIL import Image

    part = sheet.crop((tile.left, 0, tile.left + tile.width, SHEET[1]))
    across = (tile.scale, 0, tile.width / 2 - tile.middle * tile.scale)
    down = (0, tile.scale, SHEET[1] / 2 - SIDE / 2 * tile.scale)
    return part.transform(
        (SIDE, SIDE), Image.Transform.AFFINE, across + down, Image.Resampling.BICUBIC, fillcolor="white"
    )


def box_of(alpha) -> tuple[int, int, int, int]:
    """The first and last column, and the first and last row, that an outline is in."""
    import numpy as np

    rows, columns = np.flatnonzero((alpha > 127).any(axis=1)), np.flatnonzero((alpha > 127).any(axis=0))
    if not len(rows):
        sys.exit("There is nothing to paint from: the picture or the render is empty.")
    return int(columns[0]), int(columns[-1]), int(rows[0]), int(rows[-1])


def on_white(picture):
    """A picture with clear parts, as red, green and blue on white."""
    shown = picture[..., 3:] / 255.0
    return picture[..., :3] * shown + 255.0 * (1.0 - shown)


def bent_onto(picture, render):
    """The picture moved so that it lies on the render: both are rows of red, green, blue, alpha."""
    import numpy as np
    from scipy import ndimage
    from skimage.registration import optical_flow_tvl1

    def told(image):
        # The outline counts as much as what is drawn inside it, which the render has little of.
        grey = on_white(image) @ np.array(colours.WEIGHTS)
        return (0.5 * grey + 0.5 * image[..., 3]) / 255.0

    def moved(x, y):
        parts = [ndimage.map_coordinates(picture[..., part], [y, x], order=1, mode="constant") for part in range(4)]
        return np.stack(parts, axis=2)

    here, there = box_of(render[..., 3]), box_of(picture[..., 3])
    rows, columns = np.mgrid[0 : render.shape[0], 0 : render.shape[1]].astype(np.float64)
    # Where in the picture each point of the render is looked for: first by the two boxes.
    x = there[0] + (columns - here[0]) * (there[1] - there[0]) / max(here[1] - here[0], 1)
    y = there[2] + (rows - here[2]) * (there[3] - there[2]) / max(here[3] - here[2], 1)
    for smoothed in SMOOTHED:
        # The flow is found at half the size, which is quicker and no worse once it is smoothed.
        down, across = optical_flow_tvl1(told(render)[::2, ::2], told(moved(x, y))[::2, ::2])
        across = ndimage.zoom(ndimage.gaussian_filter(across, smoothed / 2), 2, order=1) * 2
        down = ndimage.zoom(ndimage.gaussian_filter(down, smoothed / 2), 2, order=1) * 2
        at = [rows + down, columns + across]
        x = ndimage.map_coordinates(x, at, order=1, mode="nearest")
        y = ndimage.map_coordinates(y, at, order=1, mode="nearest")
    return np.clip(moved(x, y), 0, 255)


def overlap_of(one, other) -> float:
    """The share of two outlines, given as alpha, that both cover."""
    either = ((one > 127) | (other > 127)).sum()
    return float(((one > 127) & (other > 127)).sum() / max(either, 1))


def cleaned(render):
    """A render's colours without speckles and thin lines: each point the middle colour around it."""
    import numpy as np
    from PIL import Image, ImageFilter
    from scipy import ndimage

    # The ground takes the nearest colour of the mesh first, so that it does not grey the edge.
    row, column = ndimage.distance_transform_edt(render[..., 3] < 128, return_indices=True)[1]
    spread = Image.fromarray(render[row, column, :3].astype(np.uint8))
    return np.asarray(spread.filter(ImageFilter.MedianFilter(CLEANED))).astype(np.float64)


def in_the_pictures_colours(renders: list, bent) -> list:
    """The renders cleaned, each colour moved to the one the bent picture shows for it, on white.

    The first render is the front, which the bent picture lies on: the two are compared there.
    """
    import numpy as np
    from scipy import ndimage

    front = cleaned(renders[0])
    soft = np.stack([ndimage.median_filter(bent[..., part], 9) for part in range(3)], axis=2)
    both = ndimage.binary_erosion((renders[0][..., 3] > 250) & (bent[..., 3] > 250), iterations=RIM)
    try:
        # It says why on the way out, which here is no reason to give.
        with contextlib.redirect_stderr(io.StringIO()):
            table = colours.Table(front[both], soft[both])
    except SystemExit:
        # Too little of the colours to compare: the sides keep their own.
        table = None
    moved = []
    for render in renders:
        colour = cleaned(render)
        if table:
            colour = table.colours_for(colour.reshape(-1, 3)).reshape(colour.shape)
        moved.append(on_white(np.dstack([colour, render[..., 3]])))
    return moved


def read(path: pathlib.Path):
    """A picture as rows of red, green, blue and alpha, at the size of a render."""
    import numpy as np
    from PIL import Image

    picture = Image.open(path).convert("RGBA")
    if picture.size != (SIDE, SIDE):
        picture = picture.resize((SIDE, SIDE), Image.Resampling.LANCZOS)
    return np.asarray(picture).astype(np.float64)


def renders_in(work: pathlib.Path) -> list:
    """The renders of the four sides, front first."""
    files = [work / ("side_%d.png" % side) for side in SIDES]
    if not all(file.is_file() for file in files):
        # Blender can end with no word and no error before it has rendered them.
        sys.exit("The mesh was not rendered from its four sides.")
    return [read(file) for file in files]


def make(cutout: str, folder: str) -> None:
    import numpy as np
    from PIL import Image

    work = pathlib.Path(folder)
    renders = renders_in(work)
    bent = bent_onto(read(pathlib.Path(cutout)), renders[0])
    saved = bent.astype(np.uint8)
    Image.fromarray(saved, "RGBA").save(work / "bent.png")
    # Judged as the painter reads it, from whole numbers.
    shared = overlap_of(saved[..., 3], renders[0][..., 3])
    print("SIDES the picture bent onto the mesh shares %.0f%% of its outline" % (shared * 100))
    if shared < LEAST_FRONT:
        (work / "paint.json").write_text(json.dumps({"unpainted": "all"}) + "\n")
        print(
            "PAINT nothing painted: the picture bent onto the mesh shares %.0f%% of its outline, "
            "and %.0f%% is needed." % (shared * 100, LEAST_FRONT * 100)
        )
        return
    starts = in_the_pictures_colours(renders, bent)
    starts[0] = on_white(bent)
    tiles = layout([span_of(render[..., 3]) for render in renders])
    sheet = Image.new("RGB", SHEET, "white")
    for start, tile in zip(starts, tiles):
        onto_sheet(sheet, Image.fromarray(start.astype(np.uint8), "RGB"), tile)
    sheet.save(work / "sides_start.png")
    print("SIDES laid out at %.0f%% of their size" % (tiles[0].scale * 100))


if __name__ == "__main__":
    make(sys.argv[1], sys.argv[2])
