# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Henrik Kurelid. See LICENSE in this folder.
"""Measures how the stills of a mesh are lit and shown, so the studio's page can draw a mesh it
turns the same way (`src/ui/features/meshes/turn/`). Run again only when `sheet.py` renders
differently.

It renders a black and a white ball as the stills are rendered and writes two pictures:

- light.png: what the studio light adds by the way a surface faces, on the left as a share of its
  colour and on the right whatever its colour is, both linear light stored as sRGB.
- view.png: the view transform of the stills as a lookup of 33 steps each of red, green and blue
  (red across, green down, blue in squares side by side), by the square root of linear light.

Usage: blender --background --python turn_light.py -- <folder to write in>
"""

import os
import sys
import tempfile

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sheet  # noqa: E402

SIDE = 128
STEPS = 33


def linear(value: float) -> float:
    return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4


def stored(value: float) -> float:
    value = min(1.0, max(0.0, value))
    return value * 12.92 if value <= 0.0031308 else 1.055 * value ** (1 / 2.4) - 0.055


def ball(value: float, folder: str) -> list:
    """The linear light of a ball of this grey, lit as the stills are, pixel by pixel."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=256, ring_count=128, radius=1.0)
    bpy.ops.object.shade_smooth()
    # The imported meshes are lit with a new material's viewport settings, whatever they hold.
    material = bpy.data.materials.new("ball")
    colour = bpy.data.images.new("colour", 8, 8, alpha=False)
    colour.generated_color = (value, value, value, 1.0)
    colour.pack()
    nodes = material.node_tree.nodes
    picture = nodes.new("ShaderNodeTexImage")
    picture.image = colour
    nodes.active = picture
    bpy.context.object.data.materials.append(material)
    scene = bpy.context.scene
    camera = sheet.set_up_render(scene, 2.0)
    scene.render.resolution_x = SIDE
    scene.render.resolution_y = SIDE
    # Plain sRGB, so the light can be read back from what is stored.
    scene.view_settings.view_transform = "Standard"
    image = sheet.render_tile(camera, Vector((0.0, 0.0, 0.0)), 0.0, os.path.join(folder, "%s.png" % value))
    return [linear(channel) for channel in image.pixels]


def save(width: int, height: int, pixels: list, target: str) -> None:
    image = bpy.data.images.new("out", width, height, alpha=True)
    image.pixels = pixels
    image.filepath_raw = target
    image.file_format = "PNG"
    image.save()


def write_light(folder: str, target: str) -> None:
    black = ball(0.0, folder)
    white = ball(1.0, folder)
    pixels = []
    for row in range(SIDE):
        start = row * SIDE * 4
        for share in (True, False):
            for at in range(start, start + SIDE * 4, 4):
                for channel in range(3):
                    value = white[at + channel] - black[at + channel] if share else black[at + channel]
                    pixels.append(stored(value))
                pixels.append(1.0)
    save(SIDE * 2, SIDE, pixels, target)


def write_view(target: str) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    width = STEPS * STEPS
    table = bpy.data.images.new("table", width, STEPS, alpha=False, float_buffer=True)
    level = [(step / (STEPS - 1)) ** 2 for step in range(STEPS)]
    pixels = []
    # Blender's rows run from the bottom up, the file's from the top down.
    for green in reversed(range(STEPS)):
        for blue in range(STEPS):
            for red in range(STEPS):
                pixels.extend((level[red], level[green], level[blue], 1.0))
    table.pixels = pixels
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    table.save_render(filepath=target, scene=scene)


def main() -> None:
    folder = os.path.abspath(sys.argv[sys.argv.index("--") + 1])
    with tempfile.TemporaryDirectory() as work:
        write_light(work, os.path.join(folder, "light.png"))
    write_view(os.path.join(folder, "view.png"))


if __name__ == "__main__":
    main()
