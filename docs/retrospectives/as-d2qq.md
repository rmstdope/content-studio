# as-d2qq

## The bead said the game does not have the blotches, and the same file has them

**What happened:** the bead asked for the views to show a mesh as the game does, "without blotches
the mesh does not have". A Godot render of the same GLB, in the same light and at the same size,
shows the same blotches: they come from the file's own vertex normals.

**Why:** the views had been compared with the game, where a prop is a couple of dozen pixels tall,
not with the file rendered at the views' size.

**Cost:** a finished fix that could not be handed over without the navigator's answer.

**Prevent by:** in `write-bead`, when a bead says the studio shows something the game does not,
render the same file in Godot at the studio's size before filing, and put the two pictures in it.

**Seen before:** not that I found.

## A change to how meshes are shaded was tried on cleaned meshes only

**What happened:** the new normals put dark marks on the generator's raw mesh, which only a
refused take shows. The review found it.

**Why:** every mesh rendered while building was a `clean.glb`.

**Cost:** one round of fixes after review, on a change the navigator then dropped for one in the
clean step (`blender/normalise.py`).

**Prevent by:** a line in `docs/architecture.md` §8.15 or the views' tests naming both meshes the
views are made from, `clean.glb` and a refused take's `mesh.glb`, to be rendered when
`blender/sheet.py` changes.

**Seen before:** not that I found.
