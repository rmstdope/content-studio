"""Paints a cleaned mesh with its picture on the front and drawn pictures on the other sides.

colour_from_picture.py gives a mesh the picture's colours but not what the picture draws: a seam,
a pocket, a face. Here pictures are laid on the mesh. A texel is one point of its texture.

blender/render_sides.py rendered the mesh from its front, right side, back and left side.
sides_to_draw.py bent the mesh's own picture onto the front render and laid that and the three
other renders out on a sheet, and the image model drew over the sheet. So each of the four
pictures lies where its render does, and a point of the mesh is found in it by the render's
camera: nothing is lined up by guessing.

1. Each drawn side is taken from the sheet and shown only where its render shows the mesh. It
   keeps what it draws, and takes its broad colours from the sheet it was drawn over: the image
   model drifts in colour, and the sides must agree with the front.
2. For each picture, the points it shows are found: nearest to the eye, facing it, inside the
   picture and away from any place where one part of the mesh stands in front of another (a
   hand before the hip), since the picture's edge between the two is seldom where the mesh's is.
3. A texel takes the pictures that show it, each counting for more the more squarely it sees the
   texel, and the mesh's own picture for more than a drawn one.
4. A texel no picture shows (the crown of a head, under an arm) takes the painted colours nearest
   to it on the mesh.

When the bent picture does not lie on the mesh, nothing is painted: this prints that, and it is
no failure. A drawn side that does not lie on its render is left out. The shape is never touched.
What was not painted is also left in the work folder's paint.json, for the studio to say of the
take: {"unpainted": "all"}, or the sides left out, of "left", "right" and "back" (none: []).

The texels beside a painted one that no face uses take its colour, as the bake's margin gave them
the old one: a renderer blends them in along the texture's seams.

Usage: uv run --with numpy --with scipy --with pillow --with pygltflib --with scikit-image
           python paint_all_round.py <clean.glb> <work folder> <out.glb>
Reads the folder's side_<degrees>.png, bent.png, sides_start.png and sides_drawn.png, and writes
its paint.json.
"""

import json
import pathlib
import sys

import colour_from_picture as colours
import cut_out
import sides_to_draw as sides

# How many times the diagonal of the mesh's box a render is across: as blender/render_sides.py.
FRAME = 1.15
# How much of the two outlines the bent picture and the front render must share for the mesh to
# be painted, and a drawn side and its render for that side to be used.
LEAST_FRONT, LEAST_SIDE = 0.85, 0.8
# How much more the mesh's own picture counts than a drawn one.
OWN_SAY = 3.0
# How much more a picture counts that sees a texel more squarely: the power its share is raised to.
SHARPLY = 3.0
# How squarely a point must face the eye to be painted at all, and to count in full.
FACING_LEAST, FACING_FULL = 0.2, 0.7
# How squarely a texel must be shown to take none and all of a picture's colour.
NOT_AT_ALL, WHOLLY = 0.15, 0.65
# A point is in front when no further behind the nearest at its place than this share of the
# mesh's depth.
BEHIND = 0.03
# A picture's edge, in pixels, is left out: there its colour is mixed with the ground's.
EDGE = 6
# What is in front is told by the nearest point in each square of a picture. A square is this
# many pixels wide, or twice that as many times as it takes for the points to fall in this share
# of the squares the mesh fills: a mesh with a small texture has few points.
SQUARE, FILLED = 2, 0.8
# One part stands in front of another where the nearest points of neighbouring squares lie
# further apart in depth than this share of the mesh's size; so many squares around such a place
# are left out.
STEP, BY_A_STEP = 0.035, 4
# How far a picture's colour is spread to texels no point fell on, in texels.
SPREAD = 0.8
# How far from the rim of what a picture shows it fades in, in 512ths of the texture's side.
FADE = 1.5
# A point of the sheet the sides were drawn over is pale when its darkest part is at least this.
PALE = 215
# How broad the colours are that a drawn side takes from what it was drawn over, in pixels.
BROAD = 30.0
# A texel counts as painted, to take colours from, when the pictures give it this share.
PAINTED = 0.9
# How many of the nearest painted points an unpainted one takes its colour from, and the most
# painted points looked among.
NEAREST, AMONG = 24, 300000
# How far from a used texel the texels no face uses take its colour, in texels: the margin
# blender/normalise.py bakes.
MARGIN = 8
# The mesh's own names for the drawn sides, by the degrees they are rendered from, in the order
# they are reported: 90 is the mesh's right side (blender/render_sides.py).
NAMES = {270: "left", 90: "right", 180: "back"}


def share_for(squarely):
    """How much of a picture's colour a texel takes: 0 is none, 1 all of it."""
    import numpy as np

    return np.clip((squarely - NOT_AT_ALL) / (WHOLLY - NOT_AT_ALL), 0, 1)


def with_margin(changed, used, reach: int):
    """`changed` with the unused texels within `reach` of a used one given that one's colour."""
    from scipy import ndimage

    distance, (row, column) = ndimage.distance_transform_edt(~used, return_indices=True)
    beside = ~used & (distance <= reach)
    result = changed.copy()
    result[beside] = changed[row[beside], column[beside]]
    return result


def with_broad_colours_of(picture, start):
    """The picture's own fine drawing on the broad colours of `start`, where the picture shows."""
    import numpy as np
    from scipy import ndimage

    inside = (picture[..., 3] > 0).astype(np.float64)
    weight = np.maximum(ndimage.gaussian_filter(inside, BROAD), 1e-6)

    def broad(colour):
        parts = [ndimage.gaussian_filter(colour[..., part] * inside, BROAD) for part in range(3)]
        return np.stack(parts, axis=2) / weight[..., None]

    result = picture.copy()
    result[..., :3] = np.clip(broad(start) + picture[..., :3] - broad(picture[..., :3]), 0, 255)
    return result


def drawn_side(drawn, start, render):
    """A drawn side as it is painted: red, green, blue and alpha, clear where it is not to be used.

    `drawn` and `start` are the side's tile of the drawn sheet and of the sheet it was drawn over.
    """
    import numpy as np

    colour = np.asarray(drawn).astype(np.float64)
    # A figure drawn smaller than the mesh leaves white inside the render's outline. What was
    # pale before it was drawn over is the figure's own (a white shirt), and stays.
    pale = (np.asarray(start).min(axis=2) >= PALE) & (render[..., 3] > 127)
    ground = cut_out.background_of(np.asarray(drawn)) & ~pale
    alpha = np.where(ground, 0.0, render[..., 3])
    return with_broad_colours_of(np.dstack([colour, alpha]), np.asarray(start).astype(np.float64))


class View:
    """What one picture, taken from `side` degrees round, gives each texel of the mesh."""

    def __init__(self, points: colours.Points, width: int, height: int, side: int, picture) -> None:
        import numpy as np
        from scipy import ndimage

        tall, wide = picture.shape[:2]
        turn = colours.turning((side % 360, 0))
        turned = points.where @ turn.T
        # Points scales the mesh by its box's diagonal times MARGIN, a render by it times FRAME.
        scale = colours.MARGIN / FRAME
        x = np.clip(((0.5 + turned[:, 0] * scale) * wide).astype(int), 0, wide - 1)
        y = np.clip(((0.5 - turned[:, 1] * scale) * tall).astype(int), 0, tall - 1)
        nearness = turned[:, 2]
        facing = (points.looks @ turn.T)[:, 2]
        # The nearest point in each square of a few pixels hides what lies behind it.
        towards = facing > 0
        square = square_for(x[towards], y[towards], picture[..., 3] > 250)
        nearest = np.full((tall // square + 1, wide // square + 1), -np.inf)
        np.maximum.at(nearest, (y // square, x // square), nearness)
        in_front = nearness >= nearest[y // square, x // square] - (nearness.max() - nearness.min()) * BEHIND
        inside = ndimage.binary_erosion(picture[..., 3] > 250, iterations=EDGE)[y, x]
        inside &= ~by_a_step(nearest)[y // square, x // square]
        self.square = square
        weight = np.clip((facing - FACING_LEAST) / (FACING_FULL - FACING_LEAST), 0, 1) * in_front * inside

        texel = points.row * width + points.column

        def over_the_texture(values):
            summed = np.bincount(texel, values, width * height).reshape(height, width)
            return ndimage.gaussian_filter(summed, SPREAD)

        painted = over_the_texture(weight)
        squarely = painted / np.maximum(over_the_texture(np.ones(len(weight))), 1e-9)
        self.colour = np.stack(
            [over_the_texture(picture[y, x, part] * weight) for part in range(3)], axis=2
        ) / np.maximum(painted, 1e-9)[..., None]
        share = share_for(squarely) * (painted > 1e-6)
        # Towards the rim of what is shown the share falls off, so that no edge is seen there.
        share = np.minimum(share, ndimage.gaussian_filter(share, FADE * width / 512) * 1.3)
        self.share = np.clip(share, 0, 1)


def square_for(x, y, shown) -> int:
    """The side of the squares a picture is divided into to tell what is in front, in pixels.

    As small as the points fill: through a square no near point fell in, a far one would show.
    `x` and `y` say where each point that faces the eye falls in the picture, and `shown` where
    the picture shows the mesh.
    """
    import numpy as np

    tall, wide = shown.shape
    square = SQUARE
    while square < min(tall, wide) // 8:
        rows, columns = tall // square, wide // square
        whole = shown[: rows * square, : columns * square].reshape(rows, square, columns, square).all(axis=(1, 3))
        hit = np.zeros((rows + 1, columns + 1), bool)
        hit[y // square, x // square] = True
        if not whole.any() or hit[:rows, :columns][whole].mean() >= FILLED:
            break
        square *= 2
    return square


def by_a_step(nearest):
    """The squares of a render at or near a place where one part of the mesh stands before another.

    `nearest` holds the nearness of the nearest point in each square, and no number where no
    point fell.
    """
    import numpy as np
    from scipy import ndimage

    # The squares no point fell in are closed first, or each would count as a step.
    closed = ndimage.grey_closing(np.where(np.isfinite(nearest), nearest, -9.0), size=5)
    shown = closed > -8
    high = ndimage.maximum_filter(closed, 5)
    low = ndimage.minimum_filter(np.where(shown, closed, 9.0), 5)
    return ndimage.binary_dilation(shown & (high - low > STEP), iterations=BY_A_STEP)


def mixed(views: list[tuple[View, float]], used):
    """The colour the views give each texel, and the share of the texel they paint.

    Each view comes with how much it counts.
    """
    import numpy as np

    scores, colour, most = np.zeros(used.shape), np.zeros((*used.shape, 3)), np.zeros(used.shape)
    for view, say in views:
        score = view.share**SHARPLY * say
        scores += score
        colour += view.colour * score[..., None]
        most = np.maximum(most, view.share)
    return colour / np.maximum(scores, 1e-9)[..., None], most * used


def near_colours(colour, most, points: colours.Points, used, old):
    """What each texel shows where the pictures do not paint it: the painted colours nearest on the mesh.

    `colour` and `most` are what `mixed` gave. The points of the mesh say what is near, and a
    texel none of them fell on takes what the nearest texel in the texture has. No texel a face
    uses keeps its `old` colour, unless nothing is painted.
    """
    import numpy as np
    from scipy import ndimage, spatial

    height, width = most.shape
    known = most[points.row, points.column] > PAINTED
    source, rest = np.flatnonzero(known), np.flatnonzero(~known)
    if not len(source) or not len(rest):
        return old
    # The same points every time, so a mesh is painted the same way every time.
    source = np.random.default_rng(1).choice(source, min(len(source), AMONG), replace=False)
    near = spatial.cKDTree(points.where[source]).query(points.where[rest], k=min(NEAREST, len(source)))[1]
    # The middle colour of them, so that a line drawn nearby is not smeared over the place.
    guessed = np.median(colour[points.row[source], points.column[source]][near.reshape(len(rest), -1)], axis=1)
    texel = points.row[rest] * width + points.column[rest]
    count = np.bincount(texel, None, width * height).reshape(height, width)
    guess = np.stack(
        [np.bincount(texel, guessed[:, part], width * height).reshape(height, width) for part in range(3)], axis=2
    ) / np.maximum(count, 1)[..., None]
    # A painted texel stands for itself.
    found = np.where((count > 0)[..., None], guess, colour)
    told = (count > 0) | (most > PAINTED)
    row, column = ndimage.distance_transform_edt(~told, return_indices=True)[1]
    return np.where(used[..., None], found[row, column], old)


def report(work: pathlib.Path, unpainted: str | list[str]) -> None:
    """Leaves what was not painted for the studio."""
    (work / "paint.json").write_text(json.dumps({"unpainted": unpainted}) + "\n")


def paint(mesh: str, folder: str, target: str) -> None:
    import numpy as np
    from PIL import Image

    work = pathlib.Path(folder)
    file = colours.Mesh(mesh)
    texture, width, height = file.texture, file.width, file.height
    renders = sides.renders_in(work)
    bent = sides.read(work / "bent.png")
    shared = sides.overlap_of(bent[..., 3], renders[0][..., 3])
    if shared < LEAST_FRONT:
        file.save(target, texture)
        report(work, "all")
        print(
            "PAINT nothing painted: the picture bent onto the mesh shares %.0f%% of its outline, "
            "and %.0f%% is needed." % (shared * 100, LEAST_FRONT * 100)
        )
        return
    points = file.points(rounded=True)
    used = file.used()
    bent[..., 3] = np.minimum(bent[..., 3], renders[0][..., 3])
    views = [(View(points, width, height, sides.SIDES[0], bent), OWN_SAY)]
    tiles = sides.layout([sides.span_of(render[..., 3]) for render in renders])
    if not (work / "sides_drawn.png").is_file():
        # The picture model can end well without a picture.
        sys.exit("The sides of the mesh were not drawn.")
    drawn = Image.open(work / "sides_drawn.png").convert("RGB").resize(sides.SHEET, Image.Resampling.LANCZOS)
    start = Image.open(work / "sides_start.png").convert("RGB")
    left_out = []
    for side, render, tile in list(zip(sides.SIDES, renders, tiles))[1:]:
        picture = drawn_side(sides.from_sheet(drawn, tile), sides.from_sheet(start, tile), render)
        shared = sides.overlap_of(picture[..., 3], render[..., 3])
        if shared < LEAST_SIDE:
            print(
                "PAINT the side at %d degrees is left out: what was drawn shares %.0f%% of its outline"
                % (side, shared * 100)
            )
            left_out.append(side)
            continue
        views.append((View(points, width, height, side, picture), 1.0))
    colour, most = mixed(views, used)
    near = near_colours(colour, most, points, used, texture[..., :3])
    changed = texture.copy()
    changed[..., :3] = near * (1 - most[..., None]) + colour * most[..., None]
    changed[..., :3] = with_margin(changed[..., :3], used, MARGIN)
    file.save(target, changed)
    report(work, [name for side, name in NAMES.items() if side in left_out])
    print(
        "PAINT %d pictures: %.0f%% of the texture painted wholly, %.0f%% in part"
        % (len(views), 100 * (most[used] > 0.95).mean(), 100 * ((most[used] > 0.05) & (most[used] <= 0.95)).mean())
    )


if __name__ == "__main__":
    paint(sys.argv[1], sys.argv[2], sys.argv[3])
