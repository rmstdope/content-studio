# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Henrik Kurelid. See LICENSE in this folder.
"""Shared by the review scripts: renders the scene from given sides into one contact sheet.

The light is the daylight the studio shows every mesh in (`LIGHT` in `src/core/meshTurn.ts`, which
draws the mesh being turned by the same formula): a sun that comes round with the camera, high and
a little to its left, and an even fill. A surface shows its colour times the two, plus a faint
even sheen, with no highlight and no tone mapping. The materials are replaced by what they show,
so no lamp is needed.

Each corner faces as the broad faces around it do (`even_normals`, and `evenNormals` in
`src/core/glb.ts`), not as the smooth normals of the file say, which shade a flat face by the narrow
faces at its edges and show as blotches. The file itself is not changed.
"""

import math
import os

import bpy
from mathutils import Vector

TILE = 512
# The degrees the sun stands up, and to the left of where the camera is.
SUN_HEIGHT = 55.0
SUN_ASIDE = 30.0
# The even light from everywhere: its grey as stored, and how strong it is.
FILL_GREY = 0.62
FILL_STRENGTH = 0.6
# What every surface shows besides, linear.
SHEEN = 0.01
# The grey behind a mesh, as stored, and the grey of a mesh with no material, linear.
BEHIND = 188.0 / 255.0
BARE = 0.8
# The most triangles of a mesh whose corners are evened, as `FINE_TRIANGLES` in `src/core/glb.ts`.
FINE_TRIANGLES = 50_000


def linear(value: float) -> float:
    return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4


def even_normals(places: list, faces: list, had: list):
    """The way each corner at [param places] faces: the triangles around it, by their corners'
    numbers in [param faces], a broad one counting for more than a narrow one. Corners at one place
    face alike. What each corner [param had] says which side of a triangle is out, since the
    generator's raw mesh has some wound the other way; a corner of no triangle with an area keeps it,
    as does every corner of a mesh of more than `FINE_TRIANGLES`."""
    import numpy as np

    places = np.asarray(places, dtype=np.float64)
    faces = np.asarray(faces, dtype=np.int64).reshape(-1, 3)
    if len(faces) > FINE_TRIANGLES:
        return np.asarray(had, dtype=np.float64)
    place = np.unique(places, axis=0, return_inverse=True)[1].reshape(-1)
    a, b, c = (places[faces[:, corner]] for corner in range(3))
    # As long as twice the face's area, which is the weight.
    face = np.cross(b - a, c - a)
    said = np.asarray(had, dtype=np.float64)[faces].sum(axis=1)
    face[(face * said).sum(axis=1) < 0] *= -1.0
    sums = np.zeros((len(places), 3))
    for corner in range(3):
        np.add.at(sums, place[faces[:, corner]], face)
    found = sums[place]
    length = np.linalg.norm(found, axis=1, keepdims=True)
    return np.where(length > 0, found / np.where(length > 0, length, 1.0), had)


def even_out() -> None:
    """Has every mesh in the scene shaded by `even_normals`."""
    for mesh in {item.data for item in bpy.context.scene.objects if item.type == "MESH"}:
        mesh.calc_loop_triangles()
        # The file's normals, which Blender keeps by face corner; its own go by the winding.
        had = [[0.0, 0.0, 0.0] for _ in mesh.vertices]
        for loop, corner in zip(mesh.loops, mesh.corner_normals):
            for axis in range(3):
                had[loop.vertex_index][axis] += corner.vector[axis]
        found = even_normals(
            [vertex.co[:] for vertex in mesh.vertices],
            [triangle.vertices[:] for triangle in mesh.loop_triangles],
            [[v / (math.hypot(*way) or 1.0) for v in way] for way in had],
        )
        mesh.normals_split_custom_set_from_vertices(found.tolist())


def light_materials() -> None:
    """Makes every mesh's materials show themselves as the light would, with the sun still to aim."""
    meshes = [item for item in bpy.context.scene.objects if item.type == "MESH"]
    for item in meshes:
        if not item.material_slots:
            bare = bpy.data.materials.new("bare")
            bare.use_nodes = True
            bare.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (BARE, BARE, BARE, 1.0)
            item.data.materials.append(bare)
    for material in {slot.material for item in meshes for slot in item.material_slots}:
        light_material(material)


def light_material(material: bpy.types.Material) -> None:
    tree = material.node_tree
    nodes, links = tree.nodes, tree.links
    base = next(node for node in nodes if node.type == "BSDF_PRINCIPLED").inputs["Base Color"]
    facing = nodes.new("ShaderNodeNewGeometry")
    towards = nodes.new("ShaderNodeVectorMath")
    towards.operation = "DOT_PRODUCT"
    towards.name = "sun"
    links.new(facing.outputs["Normal"], towards.inputs[0])
    sunlit = nodes.new("ShaderNodeMath")
    sunlit.operation = "MAXIMUM"
    links.new(towards.outputs["Value"], sunlit.inputs[0])
    sunlit.inputs[1].default_value = 0.0
    lit = nodes.new("ShaderNodeMath")
    links.new(sunlit.outputs[0], lit.inputs[0])
    lit.inputs[1].default_value = linear(FILL_GREY) * FILL_STRENGTH
    coloured = nodes.new("ShaderNodeVectorMath")
    coloured.operation = "SCALE"
    if base.is_linked:
        links.new(base.links[0].from_socket, coloured.inputs[0])
    else:
        coloured.inputs[0].default_value = base.default_value[:3]
    links.new(lit.outputs[0], coloured.inputs["Scale"])
    shown = nodes.new("ShaderNodeVectorMath")
    links.new(coloured.outputs[0], shown.inputs[0])
    shown.inputs[1].default_value = (SHEEN, SHEEN, SHEEN)
    emission = nodes.new("ShaderNodeEmission")
    links.new(shown.outputs[0], emission.inputs["Color"])
    output = next(node for node in nodes if node.type == "OUTPUT_MATERIAL")
    links.new(emission.outputs[0], output.inputs["Surface"])


def aim_sun(degrees: float, elevation: float) -> None:
    """Puts the sun by the camera that is [param degrees] round and [param elevation] up."""
    round_about = math.radians(degrees - SUN_ASIDE)
    up = math.radians(SUN_HEIGHT + min(0.0, elevation))
    sun = (math.sin(round_about) * math.cos(up), -math.cos(round_about) * math.cos(up), math.sin(up))
    for material in bpy.data.materials:
        node = material.node_tree.nodes.get("sun") if material.node_tree else None
        if node:
            node.inputs[1].default_value = sun


def set_up_render(scene: bpy.types.Scene, size: float) -> bpy.types.Object:
    """Sets the scene up to be rendered in the studio's light; the meshes must be in it already."""
    light_materials()
    even_out()
    scene.render.engine = "BLENDER_EEVEE"
    scene.view_settings.view_transform = "Standard"
    scene.render.dither_intensity = 0.0
    scene.render.resolution_x = TILE
    scene.render.resolution_y = TILE
    scene.render.film_transparent = False
    scene.world = bpy.data.worlds.new("world")
    scene.world.use_nodes = True
    behind = linear(BEHIND)
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (behind, behind, behind, 1.0)
    camera_data = bpy.data.cameras.new("camera")
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = size
    camera = bpy.data.objects.new("camera", camera_data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    return camera


def render_tile(
    camera: bpy.types.Object, centre: Vector, degrees: float, path: str, elevation: float = 0.0
) -> object:
    """Renders from [param degrees] round the up axis; 0 looks at the front, which faces -Y.

    [param elevation] is how many degrees it is looked down on from.
    """
    scene = bpy.context.scene
    aim_sun(degrees, elevation)
    angle = math.radians(degrees)
    up = math.radians(elevation)
    distance = camera.data.ortho_scale * 3.0
    away = Vector((math.sin(angle) * math.cos(up), -math.cos(angle) * math.cos(up), math.sin(up)))
    camera.location = centre + away * distance
    direction = centre - camera.location
    camera.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return bpy.data.images.load(path)


def save_sheet(tiles: list, columns: int, target: str) -> None:
    rows = (len(tiles) + columns - 1) // columns
    width = TILE * columns
    sheet = bpy.data.images.new("sheet", width, TILE * rows)
    pixels = [0.8] * (width * TILE * rows * 4)
    for index, tile in enumerate(tiles):
        column = index % columns
        row = rows - 1 - index // columns
        source = list(tile.pixels)
        for line in range(TILE):
            start = ((row * TILE + line) * width + column * TILE) * 4
            pixels[start : start + TILE * 4] = source[line * TILE * 4 : (line + 1) * TILE * 4]
        # The tile was only a step on the way; left behind it would be an asset without a record.
        os.remove(bpy.path.abspath(tile.filepath))
    sheet.pixels = pixels
    sheet.filepath_raw = target
    sheet.file_format = "PNG"
    sheet.save()
