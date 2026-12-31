# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Henrik Kurelid. See LICENSE in this folder.
"""Shared by the review scripts: renders the scene from given sides into one contact sheet."""

import math
import os

import bpy
from mathutils import Vector

TILE = 512


def set_up_render(scene: bpy.types.Scene, size: float) -> bpy.types.Object:
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "TEXTURE"
    scene.render.resolution_x = TILE
    scene.render.resolution_y = TILE
    scene.render.film_transparent = False
    scene.world = bpy.data.worlds.new("world")
    scene.world.color = (0.8, 0.8, 0.8)
    camera_data = bpy.data.cameras.new("camera")
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = size
    camera = bpy.data.objects.new("camera", camera_data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    return camera


def render_tile(camera: bpy.types.Object, centre: Vector, degrees: float, path: str) -> object:
    """Renders from [param degrees] round the up axis; 0 looks at the front, which faces -Y."""
    scene = bpy.context.scene
    angle = math.radians(degrees)
    distance = camera.data.ortho_scale * 3.0
    camera.location = centre + Vector((math.sin(angle), -math.cos(angle), 0.0)) * distance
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
