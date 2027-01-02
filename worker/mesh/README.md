# The mesh pipeline

The programs that make a 3D mesh from words (`docs/architecture.md` §8.15). The studio's mesh job
(`src/services/meshJob.ts`) runs one step at a time with `--only <step>`; nothing in the studio
starts one yet. One mesh is made by hand with:

```sh
python3 worker/mesh/make_mesh.py --id chest --text "A wooden chest." --seed 31 \
    --kind prop --height 0.7 --folder /some/folder/chest
```

| Step    | Program                                                                                                                   | Needs                                         | Leaves in `work/`                       |
| ------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | --------------------------------------- |
| concept | mflux (FLUX.2 klein 4B)                                                                                                   | `mflux-generate-flux2` on the path            | `concept.png`                           |
| cutout  | `cut_out.py`                                                                                                              | uv                                            | `cutout.png`                            |
| mesh    | `trellis_generate.py`                                                                                                     | the TRELLIS.2 Mac port, and access to DINOv3  | `mesh.glb`                              |
| colour  | `colour_from_picture.py`                                                                                                  | uv                                            | `coloured.glb`                          |
| solid   | `solidify.py`                                                                                                             | uv                                            | `solid.ply`                             |
| clean   | `blender/normalise.py`; for a humanoid then `blender/render_sides.py`, `sides_to_draw.py`, mflux and `paint_all_round.py` | `blender` on the path (uv and mflux to paint) | `clean.glb`, `paint.json`               |
| views   | `blender/render_views.py`                                                                                                 | `blender`                                     | `sheet_mesh_2.png`, `sheet_clean_2.png` |
| rig     | `blender/rig_humanoid.py`                                                                                                 | `blender` (humanoids only)                    | `rigged.glb`                            |
| poses   | `blender/pose_views.py`                                                                                                   | `blender` (humanoids only)                    | `sheet_poses_6.png`                     |

The port is looked for in `$TRELLIS_MAC`, then beside this repository as `trellis-mac`. It loads a
background remover licensed for non-commercial use only; `trellis_generate.py` keeps it from being
loaded, which is why the picture is cut out first.

`--detail low|normal|high` halves or doubles the kind's triangles (`--triangles` overrides it),
`--colour own` cleans the mesh with the generated colours in place of the picture's (the colour step
still runs, and still refuses a mesh that does not match; the mesh is then not painted with its
picture either; `work/paint.json` says what was not painted, and a picture that does not fit the
front ends the painting before the sides are drawn), and `--turn <degrees>` turns the mesh
about its up axis. `--texture 512|1024` sets the side of the finished colour texture in pixels
(512 unless asked; the studio offers 1024 for a humanoid). `--long-clothes` rigs a humanoid whose
clothes hide its legs so that they move as one piece (the studio tells it by the mesh's shape; by
hand, give it with `--from rig`). The first four of these (`--detail` or `--triangles`, `--colour`,
`--turn`, `--texture`) are used from the clean step on, so a take can be made again with others
from `mesh.glb`, `coloured.glb` and `solid.ply`.

When every step has succeeded, the pictures and the finished mesh are copied from `work/` to the
folder. A step that fails stops the run; `--from <step>` starts again there, given the same words
and numbers as before. A folder is refused when it holds another mesh (another `--id`), a `work/` folder the command did
not make, or a file of one of the finished files' names with no record that the command made it (no
`work/job.json`, also when `work/` has been deleted).

With `--only <step>` (and no `--from`), that step alone runs in the folder, reading what it needs
from `work/`: no record is kept, no folder is refused and nothing is copied out. It ends with status
0, with 3 when the colour step refuses the mesh or `rig` cannot find an arm or a foot, or with 1
when it failed, and the last line of its errors says why (a Blender that was ended before it was
done is said to have closed, since it gives no reason of its own). `--only uncoloured-views` renders
`work/mesh.glb` into `work/sheet_mesh_2.png`, for a refused mesh.

Tests: `bun test test/meshPipeline.test.ts` (part of `bun run check`; needs uv). One prop with the
real models: `CONTENT_STUDIO_LIVE_MESH=1 bun test src/services/meshJobLive.test.ts`.
