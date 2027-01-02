# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Henrik Kurelid. See LICENSE in this folder.
"""Cleans up a generated mesh for the game: one closed surface, facing -Y, standing on the
ground, scaled to a given height, within a triangle budget, with the generated colour baked
onto a texture of its own.

It needs the generated mesh and the solid that worker/mesh/solidify.py made of it.

Usage: blender --background --python normalise.py -- <generated.glb> <solid.ply> <out.glb>
           --height <metres> --triangles <count> [--turn <degrees about the up axis>]
           [--texture <pixels a side>]
"""

import argparse
import math
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

# A loose part smaller than this share of the mesh's faces is thrown away.
FRAGMENT_SHARE = 0.01
# The room between two parts of the texture layout, as a share of the texture's side.
ISLAND_MARGIN = 0.003
# Folded texture is looked for on a grid of this many cells a side, each face drawn this much
# smaller about its middle, so that neighbours do not count as lying on each other.
FOLD_GRID = 1024
FOLD_SHRINK = 0.8
# Faces nearer each other than this share of the height may share texture: they are neighbours
# of much the same colour.
FOLD_APART = 0.015
# How many times the layout is cut where it folds and unfolded again.
MOST_UNFOLDINGS = 4


def arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("source")
    parser.add_argument("solid")
    parser.add_argument("target")
    parser.add_argument("--height", type=float, required=True)
    parser.add_argument("--triangles", type=int, required=True)
    parser.add_argument("--turn", type=float, default=0.0)
    parser.add_argument("--texture", type=int, default=512)
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])


def import_as_one_object(source: str) -> bpy.types.Object:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=source)
    meshes = [item for item in bpy.context.scene.objects if item.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for item in meshes:
        item.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    body = bpy.context.view_layer.objects.active
    # Free of any parent the file gave it, keeping where it is.
    world = body.matrix_world.copy()
    body.parent = None
    body.matrix_world = world
    for item in list(bpy.context.scene.objects):
        if item != body:
            bpy.data.objects.remove(item)
    return body


def remove_fragments(body: bpy.types.Object) -> int:
    """Welds the seams the generator left, then drops small loose parts. Returns how many."""
    mesh = bmesh.new()
    mesh.from_mesh(body.data)
    bmesh.ops.remove_doubles(mesh, verts=mesh.verts, dist=1e-5)
    mesh.faces.ensure_lookup_table()
    seen = set()
    parts = []
    for start in mesh.faces:
        if start.index in seen:
            continue
        part = []
        stack = [start]
        seen.add(start.index)
        while stack:
            face = stack.pop()
            part.append(face)
            for edge in face.edges:
                for other in edge.link_faces:
                    if other.index not in seen:
                        seen.add(other.index)
                        stack.append(other)
        parts.append(part)
    total = len(mesh.faces)
    small = [part for part in parts if len(part) < total * FRAGMENT_SHARE]
    doomed = [face for part in small for face in part]
    bmesh.ops.delete(mesh, geom=doomed, context="FACES")
    mesh.to_mesh(body.data)
    mesh.free()
    return len(small)


def place(source: bpy.types.Object, body: bpy.types.Object, height: float, turn: float) -> None:
    """Turns, scales and moves both meshes alike, measured on the generated one."""
    points = [source.matrix_world @ vertex.co for vertex in source.data.vertices]
    turned = Matrix.Rotation(math.radians(turn), 4, "Z")
    points = [turned @ point for point in points]
    low = Vector([min(point[axis] for point in points) for axis in range(3)])
    high = Vector([max(point[axis] for point in points) for axis in range(3)])
    scale = height / (high.z - low.z)
    centre = (low + high) / 2.0
    move = Matrix.Scale(scale, 4) @ Matrix.Translation(Vector((-centre.x, -centre.y, -low.z)))
    for item in (source, body):
        item.data.transform(move @ turned @ item.matrix_world)
        item.matrix_world = Matrix.Identity(4)
        item.data.update()


def import_solid(path: str) -> bpy.types.Object:
    """The solid is in the generated file's own axes, with Y up; Blender has Z up."""
    before = set(bpy.context.scene.objects)
    bpy.ops.wm.ply_import(filepath=path)
    body = next(item for item in bpy.context.scene.objects if item not in before)
    body.matrix_world = Matrix.Rotation(math.radians(90.0), 4, "X")
    body.name = "Body"
    return body


def keep_largest_part(body: bpy.types.Object) -> None:
    mesh = bmesh.new()
    mesh.from_mesh(body.data)
    mesh.verts.ensure_lookup_table()
    seen = set()
    parts = []
    for start in mesh.verts:
        if start.index in seen:
            continue
        part = [start]
        stack = [start]
        seen.add(start.index)
        while stack:
            vertex = stack.pop()
            for edge in vertex.link_edges:
                other = edge.other_vert(vertex)
                if other.index not in seen:
                    seen.add(other.index)
                    part.append(other)
                    stack.append(other)
        parts.append(part)
    parts.sort(key=len, reverse=True)
    doomed = [vertex for part in parts[1:] for vertex in part]
    bmesh.ops.delete(mesh, geom=doomed, context="VERTS")
    mesh.to_mesh(body.data)
    mesh.free()


def reduce(body: bpy.types.Object, triangles: int) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    keep_largest_part(body)
    body.data.calc_loop_triangles()
    now = len(body.data.loop_triangles)
    if now > triangles:
        reduce_by = body.modifiers.new("reduce", "DECIMATE")
        reduce_by.ratio = triangles / now
        bpy.ops.object.modifier_apply(modifier=reduce_by.name)
    # The faces are made to point outwards: skinning and Godot's back-face culling need it.
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.shade_smooth()


def folded_faces(places, middles, apart: float) -> set[int]:
    """The faces that lie on texture another part of the mesh already has.

    `places` holds each face's three places in the texture, from 0 to 1, and `middles` each
    face's middle on the mesh. Faces are laid on the texture in turn. One that lands where a face
    farther than `apart` from it on the mesh already lies is folded onto that part, and the two
    would be given one colour.
    """
    import numpy as np

    places = np.asarray(places, dtype=np.float64)
    middles = np.asarray(middles, dtype=np.float64)
    centre = places.mean(axis=1, keepdims=True)
    small = (centre + (places - centre) * FOLD_SHRINK) * FOLD_GRID
    first = np.full((FOLD_GRID, FOLD_GRID), -1, dtype=np.int64)
    folded = set()
    for face, (a, b, c) in enumerate(small):
        low = np.clip(np.floor(np.min((a, b, c), axis=0)).astype(int), 0, FOLD_GRID - 1)
        high = np.clip(np.ceil(np.max((a, b, c), axis=0)).astype(int) + 1, 1, FOLD_GRID)
        columns, rows = np.meshgrid(
            np.arange(low[0], high[0]) + 0.5, np.arange(low[1], high[1]) + 0.5
        )
        # A cell is the face's when its middle is on the same side of all three edges.
        sides = [
            (q[0] - p[0]) * (rows - p[1]) - (q[1] - p[1]) * (columns - p[0])
            for p, q in ((a, b), (b, c), (c, a))
        ]
        inside = (np.minimum.reduce(sides) >= 0) | (np.maximum.reduce(sides) <= 0)
        cells = first[low[1] : high[1], low[0] : high[0]]
        before = cells[inside]
        taken = before[before >= 0]
        if len(taken) and (np.linalg.norm(middles[taken] - middles[face], axis=1) > apart).any():
            folded.add(face)
        cells[inside & (cells < 0)] = face
    return folded


def folded_in_layout(body: bpy.types.Object, apart: float) -> set[int]:
    """The faces of the body whose place in its texture layout another part has."""
    mesh = body.data
    mesh.calc_loop_triangles()
    layout = mesh.uv_layers.active.data
    triangles = list(mesh.loop_triangles)
    places = [[tuple(layout[loop].uv) for loop in triangle.loops] for triangle in triangles]
    middles = [tuple(triangle.center) for triangle in triangles]
    return {triangles[index].polygon_index for index in folded_faces(places, middles, apart)}


def cut_around(body: bpy.types.Object, folded: set[int]) -> bool:
    """Marks a cut around the given faces. Returns whether any cut is new."""
    sides: dict[tuple[int, int], list[int]] = {}
    for polygon in body.data.polygons:
        for key in polygon.edge_keys:
            sides.setdefault(key, []).append(polygon.index)
    new = False
    for edge in body.data.edges:
        faces = [face in folded for face in sides.get(edge.key, [])]
        if any(faces) and not all(faces) and not edge.use_seam:
            edge.use_seam = new = True
    return new


def lay_out_texture(body: bpy.types.Object, height: float) -> int:
    """Gives the surface a texture layout of its own. Returns how many faces were still found
    sharing texture with another part.

    The projection decides where the surface is cut into pieces, but it lays a piece flat by
    looking at it from one side. A piece that runs from a hand up the arm and down to the hip is
    then folded onto itself, and the hip gets the hand's colour. Each piece is therefore
    flattened again by unfolding it along the projection's cuts, and where a piece is still found
    lying on another it is cut loose and the layout unfolded once more.
    """

    def unfold() -> None:
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.unwrap(method="ANGLE_BASED", margin=ISLAND_MARGIN)
        bpy.ops.object.mode_set(mode="OBJECT")

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(island_margin=ISLAND_MARGIN)
    bpy.ops.uv.seams_from_islands()
    bpy.ops.object.mode_set(mode="OBJECT")
    unfold()
    folded = folded_in_layout(body, height * FOLD_APART)
    for _ in range(MOST_UNFOLDINGS):
        # With no new cut to make, unfolding again would give the same layout.
        if not folded or not cut_around(body, folded):
            break
        unfold()
        folded = folded_in_layout(body, height * FOLD_APART)
    return len(folded)


def bake_colour(source: bpy.types.Object, body: bpy.types.Object, height: float, side: int) -> int:
    """Gives the new surface its own texture layout and copies the generated colour onto it.

    Returns how many faces share texture with another part of the mesh.
    """
    bpy.ops.object.select_all(action="DESELECT")
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    folded = lay_out_texture(body, height)

    image = bpy.data.images.new("colour", side, side, alpha=False)
    material = bpy.data.materials.new("Body")
    nodes = material.node_tree.nodes
    shader = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
    shader.inputs["Roughness"].default_value = 0.85
    shader.inputs["Metallic"].default_value = 0.0
    picture = nodes.new("ShaderNodeTexImage")
    picture.image = image
    material.node_tree.links.new(picture.outputs["Color"], shader.inputs["Base Color"])
    nodes.active = picture
    body.data.materials.append(material)

    # Only the base colour is wanted. The colour the bake reads is dimmed where the generated
    # material is metallic, so that is taken out first.
    for generated in source.data.materials:
        if generated is None or generated.node_tree is None:
            continue
        for node in generated.node_tree.nodes:
            if node.type == "BSDF_PRINCIPLED":
                metallic = node.inputs["Metallic"]
                for link in list(metallic.links):
                    generated.node_tree.links.remove(link)
                metallic.default_value = 0.0

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 1
    scene.render.bake.use_pass_direct = False
    scene.render.bake.use_pass_indirect = False
    scene.render.bake.use_pass_color = True
    scene.render.bake.use_selected_to_active = True
    scene.render.bake.cage_extrusion = height * 0.02
    scene.render.bake.max_ray_distance = height * 0.05
    scene.render.bake.margin = 8
    source.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.bake(type="DIFFUSE")
    image.pack()
    return folded


def main() -> None:
    options = arguments()
    source = import_as_one_object(options.source)
    source.name = "Generated"
    source.data.calc_loop_triangles()
    before = len(source.data.loop_triangles)
    fragments = remove_fragments(source)
    body = import_solid(options.solid)
    place(source, body, options.height, options.turn)
    reduce(body, options.triangles)
    folded = bake_colour(source, body, options.height, options.texture)
    bpy.data.objects.remove(source)
    body.data.calc_loop_triangles()
    open_edges = count_open_edges(body)
    size = body.dimensions
    print(
        "NORMALISED triangles %d -> %d, fragments removed %d, open or shared edges %d, "
        "faces found on shared texture %d, size %.2f x %.2f x %.2f"
        % (
            before,
            len(body.data.loop_triangles),
            fragments,
            open_edges,
            folded,
            size.x,
            size.y,
            size.z,
        )
    )
    bpy.ops.object.select_all(action="DESELECT")
    body.select_set(True)
    # After the bake, which reaches out from the surface along its normals.
    even_normals(body)
    bpy.ops.export_scene.gltf(filepath=options.target, export_format="GLB", use_selection=True)


def even_normals(body: bpy.types.Object) -> None:
    """Has each corner of the surface face as the faces around it do, a broad one counting for
    more than a narrow one, and keeps that in the file that is written.

    Blender's smooth normals weigh a narrow face at an edge as much as the broad flat face beside
    it, which then is shaded unevenly and shows blotches, in the studio and in the game alike.
    """
    import numpy as np

    mesh = body.data
    mesh.calc_loop_triangles()
    places = np.array([vertex.co[:] for vertex in mesh.vertices], dtype=np.float64)
    faces = np.array([triangle.vertices[:] for triangle in mesh.loop_triangles])
    a, b, c = (places[faces[:, corner]] for corner in range(3))
    # As long as twice the face's area, which is the weight. The faces point outwards by now.
    face = np.cross(b - a, c - a)
    sums = np.zeros_like(places)
    for corner in range(3):
        np.add.at(sums, faces[:, corner], face)
    length = np.linalg.norm(sums, axis=1, keepdims=True)
    # A corner of no face with an area is given no direction, which Blender takes as "your own".
    found = np.divide(sums, length, out=np.zeros_like(sums), where=length > 0)
    mesh.normals_split_custom_set_from_vertices(found.tolist())


def count_open_edges(body: bpy.types.Object) -> int:
    """Edges that do not join exactly two faces. Zero on a closed surface."""
    mesh = bmesh.new()
    mesh.from_mesh(body.data)
    count = sum(1 for edge in mesh.edges if len(edge.link_faces) != 2)
    mesh.free()
    return count


if __name__ == "__main__":
    main()
