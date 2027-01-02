"""Gives a generated mesh the colours of the picture it was made from.

The mesh model paints the right pattern in the wrong colours: often many times too dark, and
with the hues shifted. The concept picture is what was approved, so its colours are carried
over to the mesh's texture. A texel is one point of that texture.

1. Points are scattered over every face of the mesh.
2. The mesh is lined up with the picture. It is looked at from far away, turned all the way
   round and tipped a little up and down, and its outline is laid on the outline of the
   picture's subject by their middles and their areas. The turn whose outline overlaps the
   picture's best is searched around more closely. Of the best few turns, and the turns that
   show the other side in the same outline, the one is taken where the picture is light where
   the texture is light.
3. The points the picture shows are found: nearest to the eye, facing it, and well inside the
   subject.
4. From the texels under those points a table is made, from the texture's old colour to the
   picture's colour. A point where a dark texel meets a far lighter pixel takes no part, since
   the two do not meet there. Every texel the faces use is given the table's colour for its old
   colour, a little lighter or darker as the texel was among others of its old colour.

So the picture's details are not painted onto the mesh. Only its colours are carried over, and
a side the picture never shows gets its colours from like-coloured places that were shown.

A mesh that does not line up with its picture, or that the picture shows too little of, is
refused: there is no second way to colour it, and the program ends with status 3. Anything else
that stops it ends with status 1.

Usage: uv run --with numpy --with scipy --with pillow --with pygltflib
           python colour_from_picture.py <mesh.glb> <cutout.png> <out.glb>
"""

import io
import math
import sys

# How much of the two outlines must be shared for the mesh to count as lined up.
LEAST_OVERLAP = 0.75
# How bright a colour is to the eye, by its red, green and blue.
WEIGHTS = (0.2126, 0.7152, 0.0722)
# The outlines are compared on a grid of this many cells a side.
GRID = 256
# The mesh is scaled so that, however it is turned, its outline fits the grid with a margin.
MARGIN = 1.04
# No more points than this are used to find an outline.
OUTLINE_POINTS = 300000
# The table has this many levels of red, of green and of blue. They lie closer in the dark,
# where the mesh model's colours crowd.
LEVELS = 24
# A cell of the table takes part when at least this many shown texels fall in it. After the
# smoothing a cell that stands alone needs about half as many again to count as filled.
LEAST_IN_A_CELL = 20
# A turn is in the running only if its overlap is within this of the best turn's.
NEAR_THE_BEST = 0.03
# A point is left out of the table when its texel's place in the order of brightness is this much
# lower than its pixel's, each as a share of all the points looked at.
MOST_PALER = 0.5
# A texel is given at least and at most this much of its cell's brightness.
DARKEST, LIGHTEST = 0.6, 1.6
# glTF's numbers for the kinds of whole numbers a list of corners can be stored as.
WHOLE_NUMBERS = {5121: "u1", 5123: "<u2", 5125: "<u4"}
FLOAT = 5126

# The status of a mesh that is refused, which the studio tells from a failure by it.
REFUSED = 3

Turn = tuple[int, int]


def refuse(why: str) -> None:
    """Ends the program for a mesh that cannot be coloured from its picture."""
    print(why, file=sys.stderr)
    raise SystemExit(REFUSED)


def coarse_turns() -> list[Turn]:
    """The turns of the first search, in degrees: about the upright, and tipped up or down."""
    return [(yaw, pitch) for yaw in range(0, 360, 15) for pitch in range(-30, 31, 10)]


def fine_turns(around: Turn) -> list[Turn]:
    """The turns of the second search, close around the best of the first."""
    yaw, pitch = around
    return [
        (near % 360, tipped)
        for near in range(yaw - 12, yaw + 13, 3)
        for tipped in range(pitch - 9, pitch + 10, 3)
    ]


def twin(turn: Turn) -> Turn:
    """The turn that shows the other side of the mesh in the same outline, left and right swapped."""
    yaw, pitch = turn
    return ((yaw + 180) % 360, -pitch)


def few_of_the_best(found: list[tuple[float, Turn]]) -> list[Turn]:
    """At most six turns spread over those that overlap nearly as well as the best, best first."""
    ordered = sorted(found, reverse=True)
    good = [turn for overlap, turn in ordered if overlap >= ordered[0][0] - 0.02]
    return good[:: max(1, len(good) // 6)][:6]


def report(overlap: float, turn: Turn, before: list, after: list, picture: list) -> list[str]:
    """The lines printed about a mesh that was coloured."""

    def colour(median: list) -> str:
        return ", ".join("%.0f" % part for part in median)

    return [
        "COLOUR overlap %.2f, turned %d degrees and tipped %d degrees" % (overlap, *turn),
        "COLOUR median before %s after %s picture %s" % (colour(before), colour(after), colour(picture)),
    ]


def numbers(scene, data: bytes, index: int):
    """The numbers of one of the file's lists, as rows."""
    import numpy as np

    accessor = scene.accessors[index]
    view = scene.bufferViews[accessor.bufferView]
    width = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[accessor.type]
    if accessor.componentType == FLOAT:
        kind = np.dtype("<f4")
    elif accessor.componentType in WHOLE_NUMBERS:
        kind = np.dtype(WHOLE_NUMBERS[accessor.componentType])
    else:
        sys.exit("The mesh stores its numbers in a way this does not read.")
    start = (view.byteOffset or 0) + (accessor.byteOffset or 0)
    step = view.byteStride or kind.itemsize * width
    rows = np.ndarray((accessor.count, width), kind, data, start, (step, kind.itemsize))
    return np.array(rows)


def used_texels(places, width: int, height: int):
    """Which texels the mesh's faces use. `places` holds each face's three places in the texture."""
    import numpy as np
    from PIL import Image, ImageDraw

    mask = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(mask)
    for face in places.reshape(-1, 6):
        draw.polygon(face.tolist(), fill=255, outline=255)
    return np.asarray(mask) > 0


class Points:
    """Points scattered over every face of a mesh, enough to hit each texel a face covers.

    The mesh is moved to the middle and scaled to fit the outline grid. Each point knows where
    it is, the way its face looks, and the column and row of its texel.
    """

    def __init__(self, corners, places, width: int, height: int, rounded: bool = False) -> None:
        """`corners` holds each face's three corners in space, `places` their places in the texture.

        With `rounded` (paint_all_round.py) the way a point's face looks is rounded over the
        face's edges, as a renderer shades it: a value that goes by it then has no step from one
        face to the next.
        """
        import numpy as np

        low, high = corners.min(axis=(0, 1)), corners.max(axis=(0, 1))
        corners = (corners - (low + high) / 2) / (np.linalg.norm(high - low) * MARGIN)
        first, second, third = corners[:, 0], corners[:, 1], corners[:, 2]
        faces_look = np.cross(second - first, third - first)
        faces_look /= np.maximum(np.linalg.norm(faces_look, axis=1, keepdims=True), 1e-12)
        one, other = places[:, 1] - places[:, 0], places[:, 2] - places[:, 0]
        texels = np.abs(one[:, 0] * other[:, 1] - one[:, 1] * other[:, 0]) / 2
        # The same points every time, so a mesh is coloured the same way every time.
        chance = np.random.default_rng(1)
        face = np.repeat(np.arange(len(corners)), np.minimum(np.ceil(texels * 4).astype(int) + 4, 400))
        along, across = chance.random(len(face)), chance.random(len(face))
        beyond = along + across > 1
        along[beyond], across[beyond] = 1 - along[beyond], 1 - across[beyond]
        shares = np.stack([1 - along - across, along, across], axis=1)[:, :, None]
        self.where = (corners[face] * shares).sum(axis=1)
        if rounded:
            looks = (rounded_looks(corners)[face] * shares).sum(axis=1)
            self.looks = looks / np.maximum(np.linalg.norm(looks, axis=1, keepdims=True), 1e-12)
        else:
            self.looks = faces_look[face]
        column, row = (places[face] * shares).sum(axis=1).astype(int).T
        self.column, self.row = np.clip(column, 0, width - 1), np.clip(row, 0, height - 1)
        some = min(len(face), OUTLINE_POINTS)
        self.for_outline = self.where[chance.choice(len(face), some, replace=False)]


def rounded_looks(corners):
    """The way the surface looks at each face's three corners: the mean of the faces that meet there.

    A larger face counts for more. Corners are the same when they are at the same place.
    """
    import numpy as np

    by_area = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
    span = max(float(np.abs(corners).max()), 1e-12)
    at = np.rint(corners.reshape(-1, 3) / span * 100000).astype(np.int64)
    _, corner = np.unique(at, axis=0, return_inverse=True)
    corner = corner.reshape(-1, 3)
    summed = np.zeros((corner.max() + 1, 3))
    for which in range(3):
        np.add.at(summed, corner[:, which], by_area)
    summed /= np.maximum(np.linalg.norm(summed, axis=1, keepdims=True), 1e-12)
    return summed[corner]


def turning(turn: Turn):
    """What turns the mesh so that the eye looks at it along the third direction."""
    import numpy as np

    yaw, pitch = math.radians(turn[0]), math.radians(turn[1])
    about_upright = np.array(
        [[math.cos(yaw), 0, math.sin(yaw)], [0, 1, 0], [-math.sin(yaw), 0, math.cos(yaw)]]
    )
    tipped = np.array(
        [[1, 0, 0], [0, math.cos(pitch), -math.sin(pitch)], [0, math.sin(pitch), math.cos(pitch)]]
    )
    return tipped @ about_upright


class Subject:
    """The outline of the picture's subject on the grid, with its middle and its area."""

    def __init__(self, opaque) -> None:
        import numpy as np
        from PIL import Image

        if opaque.shape[0] != opaque.shape[1]:
            sys.exit("The picture must be square: this one is %d by %d." % opaque.shape[::-1])
        if opaque.all():
            sys.exit("The picture has no clear background: it has to be cut out first.")
        small = Image.fromarray((opaque * 255).astype(np.uint8)).resize((GRID, GRID), Image.BILINEAR)
        self.outline = np.asarray(small) > 127
        if not self.outline.any():
            sys.exit("There is nothing to colour from: the picture is empty.")
        self.middle, self.area = middle_and_area(self.outline)


def middle_and_area(outline) -> tuple:
    import numpy as np

    rows, columns = np.nonzero(outline)
    return np.array([columns.mean(), rows.mean()]), float(len(rows))


def filled(columns, rows):
    """The outline of points on the grid: the cells they fall in, with the gaps between closed."""
    import numpy as np
    from scipy import ndimage

    cells = np.zeros((GRID, GRID), bool)
    inside = (columns >= 0) & (columns < GRID) & (rows >= 0) & (rows < GRID)
    cells[rows[inside].astype(int), columns[inside].astype(int)] = True
    return ndimage.binary_fill_holes(ndimage.binary_closing(cells, iterations=2))


def placed(where, turn: Turn, subject: Subject) -> tuple:
    """Where points fall on the subject's grid when the mesh is turned, and how well it fits.

    The mesh's outline is laid on the subject's by their middles and their areas. Their
    extremes are not used: a stray bit, or a slab under the feet, would throw those off.
    Returns each point's column and row on the grid, how near it is to the eye, and the share
    of the two outlines that both cover.
    """
    import numpy as np
    from scipy import ndimage

    turned = where @ turning(turn).T
    # The picture's rows count downwards.
    flat = (turned[:, :2] * (1, -1) + 0.5) * (GRID - 1)
    # Thin stray bits are taken off before the mesh's middle and area are measured.
    own = ndimage.binary_opening(filled(flat[:, 0], flat[:, 1]), iterations=2)
    if not own.any():
        return flat[:, 0], flat[:, 1], turned[:, 2], 0.0
    middle, area = middle_and_area(own)
    scale = math.sqrt(subject.area / area)
    laid = subject.middle + (flat - middle) * scale
    outline = filled(laid[:, 0], laid[:, 1])
    overlap = (outline & subject.outline).sum() / (outline | subject.outline).sum()
    return laid[:, 0], laid[:, 1], turned[:, 2], float(overlap)


def best_turns(points: Points, subject: Subject) -> list[Turn]:
    """The few turns whose outlines overlap the subject's best, and their twins."""

    def overlaps(turns: list[Turn]) -> list[tuple[float, Turn]]:
        return [(placed(points.for_outline, turn, subject)[3], turn) for turn in turns]

    coarse = max(overlaps(coarse_turns()))[1]
    best = few_of_the_best(overlaps(fine_turns(coarse)))
    return best + [twin(turn) for turn in best]


def chosen(found: list[tuple[float, float]]) -> int:
    """Which of the turns to use, each given as its overlap and its agreement.

    A turn's twin shows the mirrored outline, so unless the subject is the same left and right
    it overlaps worse, and agreement alone must not let it win. Only the turns whose overlap is
    near the best are compared, and of those the one that agrees best is used.
    """
    best = max(overlap for overlap, _ in found)
    near = [index for index, (overlap, _) in enumerate(found) if overlap >= best - NEAR_THE_BEST]
    return max(near, key=lambda index: found[index][1])


class Shown:
    """What the picture shows of the mesh at one turn."""

    def __init__(self, points: Points, turn: Turn, subject: Subject, picture, old_brightness) -> None:
        """`old_brightness` is the brightness of the texture as it is, texel by texel."""
        import numpy as np
        from scipy import ndimage, stats

        height, width = picture.shape[:2]
        column, row, nearness, self.overlap = placed(points.where, turn, subject)
        x = np.clip(np.rint(column * width / GRID).astype(int), 0, width - 1)
        y = np.clip(np.rint(row * height / GRID).astype(int), 0, height - 1)
        # The nearest point in each small square of the picture hides what lies behind it.
        nearest = np.full((height // 2 + 1, width // 2 + 1), -np.inf)
        np.maximum.at(nearest, (y // 2, x // 2), nearness)
        nearest = ndimage.maximum_filter(nearest, 3)
        in_front = nearness >= nearest[y // 2, x // 2] - (nearness.max() - nearness.min()) * 0.02
        # The subject's edge is left out: there the picture's colour is mixed with the ground's.
        well_inside = ndimage.binary_erosion(picture[..., 3] > 250, iterations=3)
        facing = (points.looks @ turning(turn).T)[:, 2]
        self.seen = in_front & (facing > 0.25) & well_inside[y, x]
        # A point seen at a slant counts for less.
        self.weight = np.clip((facing - 0.25) / 0.35, 0, 1) * self.seen
        self.colour = picture[y, x, :3]
        # How well the picture is light where the texture is light, going by their order only:
        # the texture may be many times darker than the picture.
        self.agreement = -1.0
        if self.seen.sum() > 1:
            old = stats.rankdata(old_brightness[points.row[self.seen], points.column[self.seen]])
            new = stats.rankdata(self.colour[self.seen] @ np.array(WEIGHTS))
            if old.std() > 0 and new.std() > 0:
                self.agreement = float(np.corrcoef(old, new)[0, 1])


def far_paler(old, new):
    """Which points have a dark texel on a far lighter pixel, by their order only.

    `old` holds the brightness of each point's texel, `new` that of its pixel. The mesh never
    meets its picture to the pixel: a dark band of the texture may lie beside the one the picture
    draws, on something light. The mesh model's colours are wrong, but what it paints dark the
    picture does not show among its lightest, so such a point is not the place it is taken for.

    A light texel on a dark pixel is kept: leaving it out too pushed light texels lighter, which
    put white rings round a table's feet. The known limit: a part the mesh model painted among its
    darkest where the picture is among its lightest is left out even where the two do meet, and
    takes its colour from like-coloured places.
    """
    from scipy import stats

    def place(values):
        return (stats.rankdata(values) - 0.5) / len(values)

    return place(new) - place(old) > MOST_PALER


class Table:
    """From a colour of the old texture to the colour the picture shows in its place."""

    def __init__(self, old, new) -> None:
        """`old` holds the old colours of the shown texels, `new` the picture's colours for them."""
        import numpy as np
        from scipy import ndimage

        weights = np.array(WEIGHTS)
        cells = self.cells_of(old)
        order = np.argsort(cells, kind="stable")
        cells, old, new = cells[order], old[order], new[order]
        starts = np.flatnonzero(np.r_[True, cells[1:] != cells[:-1]])
        colour = np.zeros((LEVELS**3, 3))
        brightness = np.zeros(LEVELS**3)
        count = np.zeros(LEVELS**3)
        for start, end in zip(starts, np.r_[starts[1:], len(cells)]):
            if end - start < LEAST_IN_A_CELL:
                continue
            # The picture's colours near the cell's middle brightness: a highlight or a line
            # that crosses the place is left out.
            light = new[start:end] @ weights
            off = np.abs(light - np.median(light))
            colour[cells[start]] = new[start:end][off <= np.percentile(off, 30) + 1e-9].mean(axis=0)
            brightness[cells[start]] = (old[start:end] @ weights).mean()
            count[cells[start]] = end - start

        # Neighbouring cells are smoothed into each other, a cell of many texels counting for more.
        def smoothed(values):
            cube = (values * count).reshape(LEVELS, LEVELS, LEVELS)
            return ndimage.gaussian_filter(cube, 1.0, mode="constant").ravel()

        weight = smoothed(np.ones(LEVELS**3))
        filled_cells = weight > 2.0
        if not filled_cells.any():
            refuse("The picture shows too little of the mesh to take its colours from.")
        self.colour = np.stack([smoothed(colour[:, part]) for part in range(3)], axis=1)
        self.colour /= np.maximum(weight, 1e-9)[:, None]
        self.brightness = smoothed(brightness) / np.maximum(weight, 1e-9)
        # A cell that is still empty takes the nearest filled one.
        empty = ~filled_cells.reshape(LEVELS, LEVELS, LEVELS)
        red, green, blue = ndimage.distance_transform_edt(empty, return_indices=True)[1]
        self.source = (red * LEVELS**2 + green * LEVELS + blue).ravel()

    @staticmethod
    def cells_of(colours):
        """The table's cell of each colour."""
        import numpy as np

        level = np.clip(np.rint(np.sqrt(colours / 255) * (LEVELS - 1)).astype(int), 0, LEVELS - 1)
        return level[:, 0] * LEVELS**2 + level[:, 1] * LEVELS + level[:, 2]

    def colours_for(self, old):
        """The new colour of each old colour."""
        import numpy as np

        source = self.source[self.cells_of(old)]
        share = (old @ np.array(WEIGHTS)) / np.maximum(self.brightness[source], 1.0)
        return np.clip(self.colour[source] * np.clip(share, DARKEST, LIGHTEST)[:, None], 0, 255)


class Mesh:
    """A mesh file of one part with a colour texture: its faces, and the texture to change."""

    def __init__(self, path: str) -> None:
        import numpy as np
        from PIL import Image
        from pygltflib import GLTF2

        self.scene = GLTF2().load(path)
        self.data = bytearray(self.scene.binary_blob() or b"")
        scene, data = self.scene, bytes(self.data)
        parts = [part for one in scene.meshes for part in one.primitives]
        if len(parts) != 1:
            sys.exit("This colours a mesh of one part. This one has %d." % len(parts))
        part = parts[0]
        material = None if part.material is None else scene.materials[part.material]
        surface = material and material.pbrMetallicRoughness
        base = surface and surface.baseColorTexture
        self.image = None if base is None else scene.images[scene.textures[base.index].source]
        if self.image is None or self.image.bufferView is None or part.attributes.TEXCOORD_0 is None:
            sys.exit("The mesh has no colour picture inside it that its faces use.")
        view = scene.bufferViews[self.image.bufferView]
        start = view.byteOffset or 0
        stored = Image.open(io.BytesIO(data[start : start + view.byteLength]))
        self.texture = np.asarray(stored.convert("RGBA")).astype(np.float64)
        self.height, self.width = self.texture.shape[:2]

        where = numbers(scene, data, part.attributes.POSITION).astype(np.float64)
        places = numbers(scene, data, part.attributes.TEXCOORD_0) * (self.width, self.height)
        if part.indices is None:
            order = np.arange(len(where))
        else:
            order = numbers(scene, data, part.indices).ravel()
        order = order[: len(order) // 3 * 3].reshape(-1, 3)
        # Each face's three corners in space, and their places in the texture.
        self.corners, self.places = where[order], places[order]

    def points(self, rounded: bool = False) -> Points:
        return Points(self.corners, self.places, self.width, self.height, rounded)

    def used(self):
        """Which texels the faces use."""
        return used_texels(self.places, self.width, self.height)

    def save(self, target: str, changed) -> None:
        """Writes the mesh with `changed` as its texture."""
        import numpy as np
        from PIL import Image

        written = io.BytesIO()
        Image.fromarray(np.rint(changed).astype(np.uint8), "RGBA").save(written, "PNG")
        # The new picture is added to the file's data; the library drops the old one on saving.
        data = self.data
        view = self.scene.bufferViews[self.image.bufferView]
        data += b"\0" * (-len(data) % 4)
        view.byteOffset = len(data)
        view.byteLength = len(written.getvalue())
        data += written.getvalue()
        data += b"\0" * (-len(data) % 4)
        self.image.mimeType = "image/png"
        self.scene.buffers[0].byteLength = len(data)
        self.scene.set_binary_blob(bytes(data))
        self.scene.save(target)


def brightness_of(texture):
    """How bright each texel is to the eye."""
    import numpy as np

    return texture[..., :3] @ np.array(WEIGHTS)


def lined_up(points: Points, subject: Subject, seen, texture) -> tuple:
    """The turn at which the mesh meets its picture best, and what the picture shows of it then."""
    old_brightness = brightness_of(texture)
    turns = best_turns(points, subject)
    views = [Shown(points, turn, subject, seen, old_brightness) for turn in turns]
    which = chosen([(view.overlap, view.agreement) for view in views])
    return turns[which], views[which]


def picture_in(path: str):
    """A cut-out picture as numbers, and its subject."""
    import numpy as np
    from PIL import Image

    seen = np.asarray(Image.open(path).convert("RGBA")).astype(np.float64)
    return seen, Subject(seen[..., 3] > 127)


def colour(mesh: str, picture: str, target: str) -> None:
    import numpy as np

    file = Mesh(mesh)
    texture, width, height = file.texture, file.width, file.height
    points = file.points()
    seen, subject = picture_in(picture)
    turn, shown = lined_up(points, subject, seen, texture)
    if shown.overlap < LEAST_OVERLAP:
        refuse(
            "The mesh does not line up with its picture: at best %.0f%% of the two outlines is "
            "shared, and %.0f%% is needed. It was not coloured."
            % (shown.overlap * 100, LEAST_OVERLAP * 100)
        )

    # Each texel's colour in the picture: that of the points on it, and how squarely they are seen.
    texel = points.row * width + points.column
    looked = np.flatnonzero(shown.seen)
    old_brightness = brightness_of(texture[points.row[looked], points.column[looked]])
    counted = shown.weight.copy()
    counted[looked[far_paler(old_brightness, shown.colour[looked] @ np.array(WEIGHTS))]] = 0
    weight = np.bincount(texel, counted, width * height)
    squarely = weight / np.maximum(np.bincount(texel, minlength=width * height), 1)
    pictured = np.stack(
        [np.bincount(texel, shown.colour[:, part] * counted, width * height) for part in range(3)], axis=1
    ) / np.maximum(weight, 1e-9)[:, None]
    well_shown = squarely > 0.6
    old = texture[..., :3].reshape(-1, 3)
    table = Table(old[well_shown], pictured[well_shown])
    used = file.used()
    changed = texture.copy()
    changed[used, :3] = table.colours_for(texture[used][:, :3])
    file.save(target, changed)
    medians = [
        np.median(colours, axis=0).tolist()
        for colours in (texture[used][:, :3], changed[used][:, :3], seen[seen[..., 3] > 0][:, :3])
    ]
    print("\n".join(report(shown.overlap, turn, *medians)))


if __name__ == "__main__":
    colour(sys.argv[1], sys.argv[2], sys.argv[3])
