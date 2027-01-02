"""Turns a generated mesh, which is layers of open surfaces with holes, into one solid.

The surface is drawn into a voxel grid, small gaps are closed, everything enclosed is filled,
and the outside of the filled shape is turned back into a mesh. The result has no colour; the
clean-up in Blender bakes the colour onto it from the generated mesh.

Usage: uv run --with trimesh --with scipy --with scikit-image --with numpy \
           python solidify.py <in.glb> <out.ply> [voxels along the longest side]
"""

import itertools
import sys

import numpy as np
import trimesh
from scipy import ndimage
from skimage import measure

# The most voxels the surface is thickened by, on each side, to close its gaps.
MOST_CLOSING = 8
# The inside counts as filled at this share of the largest volume any closing width gave.
FILLED_WHEN = 0.9
# And when no wider closing fills more of the inside than this share of that volume at one step:
# a part that only then fills (a belly, a leg) adds several hundredths at once.
STILL_FILLING = 0.02
# An empty voxel is shut in when a straight walk from it meets the surface in at least this many of
# the 26 directions to a neighbour: two at most lead out. Deep in a hand or a sleeve only the way
# out is open. Between two limbs that are close, both ways along the slot are, and what lies that
# way.
SHUT_IN = 24
# A hollow is a space of at least this many shut-in voxels that lie together and that a wider
# closing fills. The corners that a wider closing rounds off leave far smaller heaps.
HOLLOW = 64
# A hollow's wall is thin, a shell that can tear, when this share of what lies within so many voxels
# of the hollow is open air. Around a well or a tunnel in a solid part nearly all of it is solid.
BEYOND_WALL = 5
THIN_WALLED = 0.25
# The closing that fills a hollow is the narrowest that fills this share of it: a voxel or two by
# its opening may fill only much later.
HOLLOW_FILLED = 0.95
# The surface is sampled the same way every time, so that a mesh gives the same solid every time.
SAMPLING = 1
# The empty voxels around the mesh: more than the widest closing, which would else be cut short
# at the grid's edge and eat into the solid from there.
PADDING = MOST_CLOSING + 2


# How many of the lowest layers count as the ground when looking for what stands closed on it.
# The rim a mesh stands on is seldom level to the voxel.
GROUND_LAYERS = 2
# A scrap of ground is looked for in this many of the lowest layers, and is at most this thick.
# At 256 voxels a figure of 1.8 m has layers of 7 mm: the lowest 4 cm, and 2 cm.
GROUND_BAND = 6
SCRAP_THICKNESS = 3
# A scrap is small: seen from above it covers at most this share of what the mesh covers. A low
# table's top or a blade that lies flat is most of its mesh, and is kept.
SCRAP_SHARE = 0.2


def closed(grid: np.ndarray, width: int) -> np.ndarray:
    """What the surface encloses once gaps of the given width are closed."""
    ball = ndimage.generate_binary_structure(3, 1)
    thick = ndimage.binary_dilation(grid, ball, iterations=width)
    filled = ndimage.binary_fill_holes(thick)
    return ndimage.binary_erosion(filled, ball, iterations=width)


def joined(grid: np.ndarray, width: int) -> np.ndarray:
    """The surface with gaps of the given width closed and nothing filled."""
    ball = ndimage.generate_binary_structure(3, 1)
    thick = ndimage.binary_dilation(grid, ball, iterations=width)
    return ndimage.binary_erosion(thick, ball, iterations=width)


def newly_filled(narrower: np.ndarray, wider: np.ndarray, joined_wider: np.ndarray) -> int:
    """How much of the inside filled only with the wider of two closings.

    What the wider closing joined is left out: a slot between two legs that it bridges is no
    inside that filled, and nor is the rounding off of the shape. A tube open as wide as its
    bore is left out with them, and the corners of any hollow: the count is on the low side.
    """
    return int((wider & ~narrower & ~joined_wider).sum())


def walled(grid: np.ndarray, direction: tuple[int, int, int]) -> np.ndarray:
    """Which voxels meet the surface on a straight walk from them in the given direction."""
    axis = next(i for i in range(3) if direction[i])
    across = [step for i, step in enumerate(direction) if i != axis]
    surface = np.moveaxis(grid, axis, 0)
    meets = np.zeros_like(surface)
    layers = range(len(surface))
    # One layer at a time, from the side the walk goes towards: a voxel meets the surface when
    # the next one on its walk is surface or meets it.
    for i in layers[-2::-1] if direction[axis] > 0 else layers[1:]:
        ahead = surface[i + direction[axis]] | meets[i + direction[axis]]
        here = meets[i]
        to = tuple(slice(max(-s, 0), -s if s > 0 else None) for s in across)
        of = tuple(slice(max(s, 0), s if s < 0 else None) for s in across)
        here[to] = ahead[of]
    return np.moveaxis(meets, 0, axis)


def shut_in(grid: np.ndarray) -> np.ndarray:
    """The voxels that have the surface all around them but for two directions at most."""
    walls = np.zeros(grid.shape, dtype=np.uint8)
    for direction in itertools.product((-1, 0, 1), repeat=3):
        if any(direction):
            walls += walled(grid, direction)
    return walls >= SHUT_IN


def has_thin_walls(hollow: np.ndarray, not_air: np.ndarray) -> bool:
    """Whether open air lies close around the hollow, behind walls that are thus thin.

    `not_air` is what the closing that fills the hollow fills, so that neither the hollow itself
    nor its mouth counts for much, and what is shut in: the middle of a well that no closing
    fills is no open air.
    """
    around = ndimage.binary_dilation(hollow, iterations=BEYOND_WALL) & ~hollow
    return bool((around & ~not_air).sum() >= around.sum() * THIN_WALLED)


def with_hollows(solids: list[np.ndarray], closing: int, inside: np.ndarray) -> np.ndarray:
    """The solid at the chosen closing width, with the thin-walled hollows that wider ones fill.

    This finds what the volume cannot tell: a part too small to show in it, and one open as wide
    as it is hollow. Only those spaces are filled, so nothing else is closed wider for them.
    Each is judged as a whole: a wide one fills from its corners inward, width by width, and a
    corner on its own has the rest of the hollow beside it, which would pass for open air.
    """
    result = solids[closing].copy()
    pieces, _count = ndimage.label(solids[-1] & ~result & inside)
    for number, box in enumerate(ndimage.find_objects(pieces), start=1):
        if (pieces[box] == number).sum() < HOLLOW:
            continue
        # Room for the walls and what lies behind them, and for the way out of the hollow.
        room = max(BEYOND_WALL, len(solids) + 1)
        box = tuple(slice(max(s.start - room, 0), s.stop + room) for s in box)
        hollow = pieces[box] == number
        width = next(
            w
            for w in range(closing + 1, len(solids))
            if w == len(solids) - 1 or solids[w][box][hollow].mean() >= HOLLOW_FILLED
        )
        if not has_thin_walls(hollow, solids[width][box] | inside[box]):
            continue
        # Towards its mouth the hollow is not shut in: take that in too, as far as that closing
        # reaches.
        result[box] |= ndimage.binary_dilation(
            hollow, iterations=width + 1, mask=solids[width][box] & ~result[box] | hollow
        )
    return result


def filled_at(volumes: list[int], filling: list[int]) -> int:
    """Which closing width, counted from 0, is the first with the inside filled.

    `volumes` is the solid's volume at each width in turn, and `filling` how much of the inside
    filled only at the next width (one fewer). Most of the largest volume is not enough: a mesh
    with one part still hollow has that, and the part comes out as a thin shell full of holes,
    which tears when it is reduced. So no wider closing may fill much more at one step either.
    """
    most = max(volumes)
    for index, volume in enumerate(volumes):
        fills_later = any(step > most * STILL_FILLING for step in filling[index:])
        if volume >= most * FILLED_WHEN and not fills_later:
            return index
    return len(volumes) - 1


def stood_on_the_ground(solid: np.ndarray, lowest: int) -> np.ndarray:
    """The solid with every hollow filled that only the ground closes.

    Y is up, and `lowest` is the lowest layer in use. A generated mesh that stands on the ground
    often has no underside, and then nothing inside it is filled: what is left is a thin shell
    that tears. A hollow counts as closed when the solid's own walls and the ground shut it in.
    A space that is open at a side, such as under a table or a foot's arch, is left alone
    however low it is.
    """
    ground = lowest + GROUND_LAYERS
    shut = solid.copy()
    shut[:, :ground, :] = True
    hollow = ndimage.binary_fill_holes(shut) & ~shut
    result = solid | hollow
    # The hollow goes down to the ground: the layers that stood in for the ground are filled
    # under it.
    result[:, lowest:ground, :] |= hollow[:, ground, :][:, np.newaxis, :]
    return result


def loose(solid: np.ndarray) -> int:
    """How much of the solid is not part of its largest piece, in voxels."""
    pieces, count = ndimage.label(solid)
    if count < 2:
        return 0
    return int(solid.sum() - ndimage.sum(solid, pieces, range(1, count + 1)).max())


def without_ground_scraps(solid: np.ndarray, lowest: int) -> np.ndarray:
    """The solid without the thin fins that float just above the ground.

    The mesh model often draws a scrap of ground beside a foot: a thin sheet a layer or two up,
    that sticks out past the sole. Seen from above, a column of the lowest layers may be such a
    scrap when it is thin, does not rest on the lowest layer and does not go on above those
    layers. Such columns that lie together are dropped when they are a small part of what the
    mesh covers, and when nothing more than a crumb comes loose with them: a low bar that joins
    two parts stays. What rests on the ground, what is thick, what belongs to something taller
    and what is much of the mesh is kept.
    """
    band = solid[:, lowest : lowest + GROUND_BAND + 1, :]
    rests, goes_on = band[:, 0, :], band[:, GROUND_BAND, :]
    thickness = band[:, :GROUND_BAND, :].sum(axis=1)
    thin = ~rests & ~goes_on & (thickness > 0) & (thickness <= SCRAP_THICKNESS)
    patches, count = ndimage.label(thin)
    sizes = ndimage.sum(thin, patches, range(1, count + 1))
    small = np.flatnonzero(sizes <= solid.any(axis=1).sum() * SCRAP_SHARE) + 1

    def without(which) -> np.ndarray:
        result = solid.copy()
        result[:, lowest : lowest + GROUND_BAND, :] &= ~np.isin(patches, which)[:, np.newaxis, :]
        return result

    def only_a_crumb_comes_loose(result: np.ndarray) -> bool:
        return loose(result) - before <= solid.sum() - result.sum()

    # Nearly always nothing of note comes loose, and one look at them all together tells.
    before = loose(solid)
    all_gone = without(small)
    if only_a_crumb_comes_loose(all_gone):
        return all_gone
    return without([patch for patch in small if only_a_crumb_comes_loose(without([patch]))])


def filled(grid: np.ndarray) -> tuple[np.ndarray, int]:
    """What the surface drawn in the grid encloses, and the width its gaps were closed by."""
    # The surface has gaps of unknown width. Each closing width is tried: the surface is
    # thickened, what it encloses is filled, and the thickening is taken off again. While a gap
    # is still open little is left; once the inside fills, the volume jumps and then hardly
    # grows. The smallest width that reaches most of the largest volume, and after which no wider
    # one fills much more of the inside, is used. A small hollow that only a wider one fills is
    # filled by itself.
    solids = [
        stood_on_the_ground(closed(grid, width), PADDING) for width in range(1, MOST_CLOSING + 1)
    ]
    volumes = [int(candidate.sum()) for candidate in solids]
    filling = [
        newly_filled(narrower, wider, joined(grid, width + 2))
        for width, (narrower, wider) in enumerate(zip(solids, solids[1:]))
    ]
    closing = filled_at(volumes, filling)
    if max(volumes) < grid.sum() * 2:
        raise SystemExit("The inside never filled: the surface has gaps wider than can be closed.")
    return with_hollows(solids, closing, shut_in(grid)), closing + 1


def solidify(source: str, target: str, resolution: int) -> None:
    mesh = trimesh.load(source, force="mesh")
    low = mesh.bounds[0]
    pitch = float((mesh.bounds[1] - mesh.bounds[0]).max()) / resolution

    # Sample the surface densely enough that no voxel it passes through is missed.
    count = int(mesh.area / (pitch * pitch) * 12)
    points, _faces = trimesh.sample.sample_surface(mesh, count, seed=SAMPLING)
    cells = np.floor((points - low) / pitch).astype(int) + PADDING
    shape = cells.max(axis=0) + PADDING + 1
    grid = np.zeros(shape, dtype=bool)
    grid[cells[:, 0], cells[:, 1], cells[:, 2]] = True

    solid, closing = filled(grid)
    # What the erosion took from thin parts with nothing inside them is given back.
    solid |= grid
    solid = without_ground_scraps(solid, PADDING)

    labels, count = ndimage.label(solid)
    if count > 1:
        sizes = ndimage.sum(solid, labels, range(1, count + 1))
        solid = labels == (int(np.argmax(sizes)) + 1)

    smooth = ndimage.gaussian_filter(solid.astype(np.float32), 0.8)
    vertices, faces, _normals, _values = measure.marching_cubes(smooth, 0.5)
    vertices = (vertices - PADDING + 0.5) * pitch + low
    result = trimesh.Trimesh(vertices, faces, process=True)
    result.export(target)
    print(
        "SOLID pitch %.4f, gaps closed %d voxels, parts dropped %d, watertight %s, triangles %d"
        % (pitch, closing, count - 1, result.is_watertight, len(faces))
    )


if __name__ == "__main__":
    solidify(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 256)
