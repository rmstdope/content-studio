"""Paints a cleaned mesh with the picture it was made from, where the picture shows it.

colour_from_picture.py gives a mesh the picture's colours but not what the picture draws: a seam,
a pocket, a face. Here the picture itself is laid on the side of the mesh it shows. A texel is
one point of the mesh's texture.

1. The mesh is lined up with the picture as colour_from_picture.py does it, with two differences.
   A cleaned mesh faces the front, as its picture does, so only turns near the front are tried:
   a body's outline is the same from behind, and the picture's face must not land on the back of
   the head. And once the turn is found, the outline is fitted to the picture's across and up
   and down apart: a generated mesh is often a little broader or shorter than its picture.
2. The points the picture shows are found: nearest to the eye, facing it, and well inside the
   subject. A point seen at a slant counts for less.
3. A texel whose points are seen squarely takes the picture's colour. One seen in part takes part
   of it, and towards the rim of what is shown the picture fades into the colours that were there.

The sides the picture does not show keep their colours. So does the whole mesh when it does not
line up with its picture: this prints that, and it is no failure. The shape is never touched.

The texels beside a painted one that no face uses take its colour, as the bake's margin gave them
the old one: a renderer blends them in along the texture's seams.

Usage: uv run --with numpy --with scipy --with pillow --with pygltflib
           python paint_from_picture.py <clean.glb> <cutout.png> <out.glb>
"""

import sys

import colour_from_picture as colours

# How far to either side of the front, and how far up and down, the mesh is turned to meet its
# picture, in degrees, and the steps of the first search.
ASIDE, TIPPED, STEP = 24, 30, 6
# How far from a painted texel the texels no face uses take its colour, in texels: the margin
# blender/normalise.py bakes.
MARGIN = 8
# A point is in front when no further behind the nearest at its place than this share of the
# mesh's depth.
BEHIND = 0.03
# The picture's edge, in 1024ths of its side, is left out: there its colour is mixed with the
# ground's, and a mesh that is a little off would take the ground's.
EDGE = 6
# How squarely a point must face the eye to be painted at all, and to count in full.
FACING_LEAST, FACING_FULL = 0.15, 0.6
# How squarely a texel must be shown to take none and all of the picture's colour.
NOT_AT_ALL, WHOLLY = 0.15, 0.65
# How far the picture's colour is spread to texels no point fell on, in texels.
SPREAD = 0.8
# How far from the rim of what is shown the picture fades in, in 512ths of the texture's side.
FADE = 1.5


def share_for(squarely):
    """How much of the picture's colour a texel takes: 0 is none, 1 all of it."""
    import numpy as np

    return np.clip((squarely - NOT_AT_ALL) / (WHOLLY - NOT_AT_ALL), 0, 1)


def turns_near_the_front() -> list[colours.Turn]:
    """The turns of the first search: the front, a little to either side and tipped up or down."""
    return [
        (yaw % 360, pitch)
        for yaw in range(-ASIDE + STEP, ASIDE - STEP + 1, STEP)
        for pitch in range(-TIPPED, TIPPED + 1, STEP)
    ]


def best_turn(points: colours.Points, subject: colours.Subject) -> colours.Turn:
    """The turn near the front at which the mesh's outline overlaps the picture's subject best.

    The outline is laid by its area alone here: fitted each way, a mesh turned a little aside or
    tipped would be stretched back to fit, and many turns would seem as good as the right one.
    """

    def best(turns: list[colours.Turn]) -> colours.Turn:
        return max((colours.placed(points.for_outline, turn, subject)[3], turn) for turn in turns)[1]

    return best(closer_turns(best(turns_near_the_front())))


def closer_turns(around: colours.Turn) -> list[colours.Turn]:
    """The turns of the second search: close around the first one's best, no further aside than ASIDE."""
    return [turn for turn in colours.fine_turns(around) if min(turn[0], 360 - turn[0]) <= ASIDE]


def with_margin(changed, used, painted, reach: int):
    """`changed` with the unused texels within `reach` of a painted one given that one's colour."""
    import numpy as np
    from scipy import ndimage

    distance, (row, column) = ndimage.distance_transform_edt(~used, return_indices=True)
    beside = ~used & (distance <= reach) & painted[row, column]
    result = changed.copy()
    result[beside] = changed[row[beside], column[beside]]
    return result


def weights(shown: colours.Shown, picture):
    """How much each point is painted: 0 when the picture does not show it."""
    import numpy as np
    from scipy import ndimage

    height, width = picture.shape[:2]
    y, x = shown.y // 2, shown.x // 2
    nearest = np.full((height // 2 + 1, width // 2 + 1), -np.inf)
    np.maximum.at(nearest, (y, x), shown.nearness)
    depth = shown.nearness.max() - shown.nearness.min()
    in_front = shown.nearness >= nearest[y, x] - depth * BEHIND
    rim = max(1, round(EDGE * width / 1024))
    inside = ndimage.binary_erosion(picture[..., 3] > 250, iterations=rim)[shown.y, shown.x]
    squarely = np.clip((shown.facing - FACING_LEAST) / (FACING_FULL - FACING_LEAST), 0, 1)
    return squarely * in_front * inside


def paint(mesh: str, picture: str, target: str) -> None:
    import numpy as np
    from scipy import ndimage

    file = colours.Mesh(mesh)
    texture, width, height = file.texture, file.width, file.height
    points = file.points()
    seen, subject = colours.picture_in(picture)
    turn = best_turn(points, subject)
    shown = colours.Shown(points, turn, subject, seen, colours.brightness_of(texture), each_way=True)
    if shown.overlap < colours.LEAST_OVERLAP:
        file.save(target, texture)
        print(
            "PAINT nothing painted: at best %.0f%% of the mesh's outline and the picture's is "
            "shared, and %.0f%% is needed." % (shown.overlap * 100, colours.LEAST_OVERLAP * 100)
        )
        return

    def over_the_texture(values):
        """The sum of the points' values on each texel, spread a little to the texels beside."""
        texel = points.row * width + points.column
        summed = np.bincount(texel, values, width * height).reshape(height, width)
        return ndimage.gaussian_filter(summed, SPREAD)

    weight = weights(shown, seen)
    painted = over_the_texture(weight)
    squarely = painted / np.maximum(over_the_texture(np.ones(len(weight))), 1e-9)
    pictured = np.stack(
        [over_the_texture(shown.colour[:, part] * weight) for part in range(3)], axis=2
    ) / np.maximum(painted, 1e-9)[..., None]
    share = share_for(squarely) * (painted > 1e-6)
    # Towards the rim of what is shown the share falls off, so that no edge is seen there.
    share = np.minimum(share, ndimage.gaussian_filter(share, FADE * width / 512) * 1.3)
    used = file.used()
    share = np.clip(share, 0, 1) * used
    changed = texture.copy()
    changed[..., :3] = texture[..., :3] * (1 - share[..., None]) + pictured * share[..., None]
    changed[..., :3] = with_margin(changed[..., :3], used, share > 0, MARGIN)
    file.save(target, changed)
    print("PAINT overlap %.2f, turned %d degrees and tipped %d degrees" % (shown.overlap, *turn))
    print(
        "PAINT %.0f%% of the texture painted wholly, %.0f%% in part"
        % (100 * (share[used] > 0.95).mean(), 100 * ((share[used] > 0.05) & (share[used] <= 0.95)).mean())
    )


if __name__ == "__main__":
    paint(sys.argv[1], sys.argv[2], sys.argv[3])
