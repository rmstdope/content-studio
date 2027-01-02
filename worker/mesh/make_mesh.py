"""Makes one mesh from words: picture, mesh, colour, clean-up and review sheets.

A humanoid is also rigged. Nothing is asked on the way. The files are made in the folder's work/
folder and take the place of the mesh's earlier files only when every step has succeeded: a run
that fails leaves the finished files as they were. A step that fails stops the run, and --from
starts again at that step with the files already made, given the same words and numbers as before.
A folder that holds another mesh, or files of the finished files' names, is refused.

The studio runs one step at a time with --only <step>, in a folder that holds what the step reads
in work/: nothing is recorded, checked or copied out. It ends with status 0 when the step is done,
3 when the mesh is refused and 1 when it failed, saying why on the last line of its errors. The
extra step uncoloured-views renders the views of a refused mesh.

Usage: python3 worker/mesh/make_mesh.py --id <name> --text "<what to draw>" --seed <n>
           --kind prop|humanoid|creature --height <metres> --folder <folder>
           [--mesh-seed <n>] [--detail low|normal|high] [--colour picture|own]
           [--texture 512|1024] [--triangles <count>] [--turn <degrees>] [--long-clothes]
           [--from <step> | --only <step>]

The TRELLIS.2 Mac port is looked for in $TRELLIS_MAC, then beside this repository as trellis-mac.
The steps and what each needs are in README.md beside this file.
"""

import argparse
import dataclasses
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import time
from typing import Callable

import sides_to_draw

# Where this file and the other Python tools are, and the repository they belong to.
HERE = pathlib.Path(__file__).resolve().parent
REPOSITORY = HERE.parents[1]
# The Blender scripts have a licence of their own, so they have a folder of their own.
BLENDER_SCRIPTS = REPOSITORY / "blender"
# The status of a step that refused the mesh (colour_from_picture.py, rig_humanoid.py).
REFUSED = 3
# The triangles of a finished mesh.
KINDS = {"prop": 3000, "humanoid": 6000, "creature": 6000}
# How many times the kind's triangles each level of detail has.
DETAIL = {"low": 0.5, "normal": 1.0, "high": 2.0}
# As the picture: the colour step's texture is the finished one. Its own: the generated one is.
COLOURS = ("picture", "own")
# The kinds whose cleaned mesh is painted all round (paint_all_round.py): with its own picture
# on the front, and on the other sides with pictures an image model draws over renders of it.
# A prop's picture shows it from above and with depth, and a creature has no front that shows
# its length: neither was tried.
PAINTED: tuple[str, ...] = ("humanoid",)
# How the image model draws the sides. More steps than a picture from words, since it starts from
# a picture; `kept` is how much of that picture stays, and `cache` the most memory in GB the
# model may keep cached. The words name no subject: the picture
# it starts from shows it.
SIDES = {"steps": 8, "kept": 0.5, "cache": 4}
SIDES_WORDS = (
    "Character turnaround sheet showing one and the same character four times: seen from the "
    "front, from the right side in profile, from behind, and from the left side in profile. "
    "Reference render of a hand-painted 3D game model. The same face, the same hair, the same "
    "clothes and the same colours in every view. The whole body from head to feet, alone on a "
    "plain white background, no cast shadow."
)
# The sides a finished mesh's colour texture can have, in pixels; the first is the usual one.
TEXTURES = (512, 1024)
PICTURE = {"width": 1024, "height": 1024, "steps": 4}
MESH = {"pipeline": "512", "texture": 1024}
# Without --no-project uv would install whatever Python project the current folder belongs to.
PYTHON_WITH = ["uv", "run", "--no-project", "-q"]
PYTHON_WITH += ["--with", "numpy", "--with", "scipy", "--with", "pillow"]
CUT_OUT_WITH = PYTHON_WITH + ["--with", "scikit-image==0.26.0"]
SOLID_WITH = PYTHON_WITH + ["--with", "trimesh==5.2.6", "--with", "scikit-image==0.26.0"]
COLOUR_WITH = PYTHON_WITH + ["--with", "pygltflib==1.16.5"]
# What the commands that paint a mesh leave for one another in the work folder.
BETWEEN_WHEN_PAINTED = ("paint.json",) + tuple("side_%d.png" % side for side in sides_to_draw.SIDES) + (
    "bent.png",
    "sides_start.png",
    "sides_drawn.png",
)
PAINT_WITH = COLOUR_WITH + ["--with", "scikit-image==0.26.0"]
# Without the exit code a Blender script that raises still ends as a success.
BLENDER = ["blender", "--background", "--python-exit-code", "1", "--python"]
# Where the files are made. The generated mesh and the solid stay there; the others are copied to
# the folder when every step has succeeded.
WORK = "work"
KEPT = ["concept.png", "cutout.png", "clean.glb", "sheet_mesh_2.png", "sheet_clean_2.png"]
KEPT_OF_A_RIG = ["rigged.glb", "sheet_poses_6.png"]
# What the run was asked for, kept so that --from can tell whether it is the same mesh.
ASKED = WORK + "/job.json"
# What the painting did not paint, as whoever ended it left it (sides_to_draw.py when nothing is).
PAINT_REPORT = WORK + "/paint.json"
# The step that first uses each thing asked for. --from a later step must not change it.
FIRST_USED = {
    "id": "concept",
    "kind": "concept",
    "text": "concept",
    "seed": "concept",
    "mesh_seed": "mesh",
    "height": "clean",
    "triangles": "clean",
    "colour": "clean",
    "turn": "clean",
    "texture": "clean",
}


@dataclasses.dataclass
class Job:
    id: str
    text: str
    seed: int
    kind: str
    height: float
    folder: str
    triangles: int = 0
    detail: str = "normal"
    colour: str = "picture"
    texture: int = TEXTURES[0]
    turn: float = 0.0
    # Its clothes hide its legs (the studio tells it by the mesh's shape).
    long_clothes: bool = False
    # Below zero means: the same seed as the picture.
    mesh_seed: int = -1
    # A picture the new one starts from, and how much of it stays (the studio's "More like this").
    start_from: str = ""
    strength: float = 0.0

    def __post_init__(self) -> None:
        if self.kind not in KINDS:
            sys.exit("Unknown kind %s. Use one of %s." % (self.kind, ", ".join(KINDS)))
        if self.detail not in DETAIL:
            sys.exit("Unknown detail %s. Use one of %s." % (self.detail, ", ".join(DETAIL)))
        if self.texture not in TEXTURES:
            sizes = ", ".join(str(side) for side in TEXTURES)
            sys.exit("Unknown texture size %s. Use one of %s." % (self.texture, sizes))
        if self.colour not in COLOURS:
            sys.exit("Unknown colour %s. Use one of %s." % (self.colour, ", ".join(COLOURS)))
        # The programs are given whole paths: the mesh model's runs from its own folder.
        self.folder = os.path.abspath(self.folder)
        if self.start_from:
            self.start_from = os.path.abspath(self.start_from)
        # A number that cannot be meant is refused here, before a minute of work is spent on it.
        wrong = [
            name
            for name, right in [
                ("seed", self.seed >= 0),
                ("height", self.height > 0),
                ("triangles", self.triangles >= 0),
                ("mesh seed", self.mesh_seed >= -1),
            ]
            if not right
        ]
        if wrong:
            sys.exit("Not a number this can be made with: %s" % ", ".join(wrong))

    def kept(self) -> list[str]:
        """The files made in the work folder that are the mesh's finished files."""
        return KEPT + (KEPT_OF_A_RIG if self.kind == "humanoid" else [])

    def painted(self) -> bool:
        """Whether the cleaned mesh is painted with what its picture draws."""
        return self.kind in PAINTED and self.colour == "picture"

    def triangle_count(self) -> int:
        return self.triangles or round(KINDS[self.kind] * DETAIL[self.detail])

    def seed_of_the_mesh(self) -> int:
        return self.seed if self.mesh_seed < 0 else self.mesh_seed

    def asked(self) -> dict:
        """What decides the mesh's files, with the defaults filled in."""
        told = dataclasses.asdict(self)
        # The record lies in the folder, so the folder is not part of it.
        told.pop("folder")
        told["triangles"] = self.triangle_count()
        told["mesh_seed"] = self.seed_of_the_mesh()
        return told


@dataclasses.dataclass
class Step:
    name: str
    commands: list[list[str]] = dataclasses.field(default_factory=list)
    # The files the step must leave, named from the mesh's folder. They are removed before the run,
    # so a step that fails cannot pass off the files of an earlier run as its own.
    outputs: list[str] = dataclasses.field(default_factory=list)
    # Whether the first command writes the outputs and the later ones change them, so that none
    # of the later ones can run without them.
    rewritten: bool = False
    # Files the step's commands hand to one another, named as the outputs are. They too are
    # removed before the run: a command that ends well without its file (the picture model does
    # not write over a file that is there) cannot pass an earlier run's file on to the next.
    between: list[str] = dataclasses.field(default_factory=list)


def steps(job: Job, trellis: pathlib.Path, start: str = "") -> list[Step]:
    """Every step of the job in order, each with the commands it runs."""
    folder = pathlib.Path(job.folder)

    def at(name: str) -> str:
        return str(folder / WORK / name)

    def made(*files: str) -> list[str]:
        return [WORK + "/" + file for file in files]

    def sheet(source: str, target: str) -> list[str]:
        return render_views(job, source, target)

    raw = "mesh.glb"
    coloured = "coloured.glb"
    solid = "solid.ply"
    painted = paint_all_round(job) if job.painted() else []
    plan = [
        Step(
            "concept",
            [
                ["mflux-generate-flux2", "--model", "flux2-klein-4b"]
                + ["--steps", str(PICTURE["steps"]), "--seed", str(job.seed)]
                + ["--width", str(PICTURE["width"]), "--height", str(PICTURE["height"])]
                + ["--output", at("concept.png"), "--prompt", job.text]
                + (["--image", job.start_from, str(job.strength)] if job.start_from else [])
            ],
            made("concept.png"),
        ),
        Step(
            "cutout",
            [
                CUT_OUT_WITH
                + ["python", str(HERE / "cut_out.py"), at("concept.png"), at("cutout.png")]
            ],
            made("cutout.png"),
        ),
        Step(
            "mesh",
            [
                [str(trellis / ".venv/bin/python"), str(HERE / "trellis_generate.py")]
                + [str(trellis), at("cutout.png"), "--seed", str(job.seed_of_the_mesh())]
                + ["--pipeline-type", MESH["pipeline"], "--texture-size", str(MESH["texture"])]
                + ["--output", at("mesh")]
            ],
            made(raw),
        ),
        Step(
            "colour",
            [
                COLOUR_WITH
                + ["python", str(HERE / "colour_from_picture.py")]
                + [at(raw), at("cutout.png"), at(coloured)]
            ],
            made(coloured),
        ),
        Step(
            "solid",
            [SOLID_WITH + ["python", str(HERE / "solidify.py"), at(raw), at(solid)]],
            made(solid),
        ),
        Step(
            "clean",
            [
                BLENDER
                + [str(BLENDER_SCRIPTS / "normalise.py"), "--"]
                + [at(raw if job.colour == "own" else coloured), at(solid)]
                + [at("clean.glb")]
                + ["--height", str(job.height), "--triangles", str(job.triangle_count())]
                + ["--turn", str(job.turn), "--texture", str(job.texture)]
            ]
            + painted,
            made("clean.glb"),
            rewritten=True,
            between=made(*BETWEEN_WHEN_PAINTED),
        ),
        Step(
            "views",
            [sheet(coloured, "sheet_mesh_2.png"), sheet("clean.glb", "sheet_clean_2.png")],
            made("sheet_mesh_2.png", "sheet_clean_2.png"),
        ),
    ]
    if job.kind == "humanoid":
        rig = BLENDER + [str(BLENDER_SCRIPTS / "rig_humanoid.py"), "--", at("clean.glb")]
        flags = ["--long-clothes"] if job.long_clothes else []
        plan.append(Step("rig", [rig + [at("rigged.glb")] + flags], made("rigged.glb")))
        poses = BLENDER + [str(BLENDER_SCRIPTS / "pose_views.py"), "--", at("rigged.glb")]
        plan.append(Step("poses", [poses + [at("sheet_poses_6.png")]], made("sheet_poses_6.png")))
    if start:
        known = [step.name for step in plan]
        if start not in known:
            sys.exit("Unknown step %s. This job has: %s." % (start, ", ".join(known)))
        plan = plan[known.index(start) :]
    return plan


def paint_all_round(job: Job) -> list[list[str]]:
    """The commands that paint the cleaned mesh of the work folder, after it is made.

    The mesh is rendered from four sides, its picture and the renders are laid out on a sheet,
    the image model draws over the sheet, and the pictures are painted on.
    """
    work = pathlib.Path(job.folder) / WORK
    clean, start, drawn = str(work / "clean.glb"), str(work / "sides_start.png"), str(work / "sides_drawn.png")
    width, height = sides_to_draw.SHEET
    return [
        BLENDER + [str(BLENDER_SCRIPTS / "render_sides.py"), "--", clean, str(work / "side_")],
        PAINT_WITH + ["python", str(HERE / "sides_to_draw.py"), str(work / "cutout.png"), str(work)],
        ["mflux-generate-flux2", "--model", "flux2-klein-4b"]
        + ["--steps", str(SIDES["steps"]), "--seed", str(job.seed_of_the_mesh())]
        + ["--width", str(width), "--height", str(height)]
        + ["--mlx-cache-limit-gb", str(SIDES["cache"])]
        + ["--image", start, str(SIDES["kept"]), "--output", drawn, "--prompt", SIDES_WORDS],
        PAINT_WITH + ["python", str(HERE / "paint_all_round.py"), clean, str(work), clean],
    ]


def render_views(job: Job, source: str, target: str) -> list[str]:
    """The command that renders the views of a mesh of the work folder into a picture there."""
    work = pathlib.Path(job.folder) / WORK
    script = str(BLENDER_SCRIPTS / "render_views.py")
    return BLENDER + [script, "--", str(work / source), str(work / target)]


def uncoloured_views(job: Job) -> Step:
    """The views of the generated mesh, for one the colour step refused."""
    command = render_views(job, "mesh.glb", "sheet_mesh_2.png")
    return Step("uncoloured-views", [command], [WORK + "/sheet_mesh_2.png"])


def changed_since(before: dict, job: Job, start: str, order: list[str]) -> list[str]:
    """What is asked for differently now, of the things a step before `start` already used."""
    now = job.asked()
    return [
        name
        for name, first in FIRST_USED.items()
        if order.index(first) < order.index(start) and before.get(name) != now[name]
    ]


def place(job: Job) -> None:
    """Puts the files made in the work folder in place of the mesh's earlier files.

    Only files this command makes are removed: the folder may hold others.
    """
    folder = pathlib.Path(job.folder)
    missing = [name for name in job.kept() if not (folder / WORK / name).is_file()]
    if missing:
        sys.exit(
            "%s: not made yet: %s. Start again at the step that makes them."
            % (job.id, ", ".join(missing))
        )
    for name in KEPT + KEPT_OF_A_RIG:
        (folder / name).unlink(missing_ok=True)
    for name in job.kept():
        shutil.copyfile(folder / WORK / name, folder / name)


def execute(command: list[str]) -> tuple[int, str]:
    """Runs a command. Returns its exit status and the end of what it printed."""
    try:
        done = subprocess.run(command, capture_output=True, text=True)
    except FileNotFoundError:
        return 127, "%s was not found." % command[0]
    return done.returncode, done.stdout[-3000:] + done.stderr[-3000:]


def refuse_anothers_folder(job: Job) -> None:
    """Stops before a folder that holds another mesh, or files this command did not make."""
    folder = pathlib.Path(job.folder)
    work = folder / WORK
    asked = folder / ASKED
    if asked.is_file():
        other = json.loads(asked.read_text()).get("id")
        if other != job.id:
            sys.exit("%s holds the mesh %s. Choose another folder." % (job.folder, other))
        return
    # The work folder is emptied, so one that holds somebody else's files is refused.
    if work.is_dir() and any(work.iterdir()):
        sys.exit("%s holds files this did not make. Choose another folder." % work)
    # The finished files would take the place of these.
    theirs = [name for name in KEPT + KEPT_OF_A_RIG if (folder / name).exists()]
    if theirs:
        sys.exit(
            "%s already holds %s, with no record that this made them. Move them or choose "
            "another folder."
            % (job.folder, ", ".join(theirs))
        )


def prepare(job: Job, start: str, order: list[str]) -> None:
    """Starts the mesh over, or checks that a run from a later step is of the same mesh."""
    folder = pathlib.Path(job.folder)
    work = folder / WORK
    asked = folder / ASKED
    if not start or start == order[0]:
        refuse_anothers_folder(job)
        # Only the work folder is emptied. The finished files stay until the new ones are made.
        shutil.rmtree(work, ignore_errors=True)
        work.mkdir(parents=True)
        asked.write_text(json.dumps(job.asked()))
        # A game engine is kept out of the working files: it would import the large mesh.
        (work / ".gdignore").touch()
        return
    if not asked.is_file():
        sys.exit("There is no record of an earlier run in %s. Run without --from." % job.folder)
    changed = changed_since(json.loads(asked.read_text()), job, start, order)
    if changed:
        sys.exit(
            "Not the same as the earlier run: %s. Give what was given then, or run without --from."
            % ", ".join(changed)
        )
    asked.write_text(json.dumps(job.asked()))


def run(
    job: Job,
    trellis: pathlib.Path,
    start: str = "",
    execute: Callable[[list[str]], tuple[int, str]] = execute,
) -> None:
    folder = pathlib.Path(job.folder)
    order = [step.name for step in steps(job, trellis)]
    plan = steps(job, trellis, start)
    prepare(job, start, order)
    # What the steps to run made before goes first, all of it: a run that stops part-way cannot
    # leave a later step's file to be used by a run that starts after the failed one.
    for output in [output for step in plan for output in step.outputs + step.between]:
        (folder / output).unlink(missing_ok=True)
    for step in plan:
        began = time.monotonic()
        again = "Start again with --from %s" % step.name
        status, said = run_step(job, step, execute)
        if status != 0:
            print(said)
            sys.exit("%s: the %s step failed. %s" % (job.id, step.name, again))
        missing = missing_outputs(job, step)
        if missing:
            sys.exit(
                "%s: the %s step did not write %s. %s"
                % (job.id, step.name, ", ".join(missing), again)
            )
        print("STEP %s %s %.0f s" % (job.id, step.name, time.monotonic() - began), flush=True)
    place(job)


def run_step(job: Job, step: Step, execute: Callable[[list[str]], tuple[int, str]]) -> tuple[int, str]:
    """Runs a step's commands. Returns the first status that is not 0, and what was printed.

    A command that ends with 0 and leaves the step's files unwritten ends the step there: the
    next command would only fail for want of them, and hide that this one did not finish. One that
    leaves the painting's report has said there is nothing more to paint, and ends it too: the
    picture model is not run for a painter that would paint nothing.
    """
    for number, command in enumerate(step.commands):
        status, said = execute(command)
        if status != 0:
            return status, said
        if number + 1 < len(step.commands) and step.rewritten and missing_outputs(job, step):
            return 0, ""
        # The report is removed before the run, so this run wrote it.
        if PAINT_REPORT in step.between and (pathlib.Path(job.folder) / PAINT_REPORT).is_file():
            break
    if step.name == "mesh":
        # The port also writes the mesh as text, at ten times the size. It is not used.
        (pathlib.Path(job.folder) / WORK / "mesh.obj").unlink(missing_ok=True)
    return 0, ""


def missing_outputs(job: Job, step: Step) -> list[str]:
    """The files the step should have left and did not."""
    return [output for output in step.outputs if not (pathlib.Path(job.folder) / output).is_file()]


def last_line(said: str) -> str:
    """The last thing a program said, without its progress bars: why it stopped."""
    lines = [line.strip() for line in re.split(r"[\r\n]+", said)]
    # Blender closes a script that raised with a line of its own, after the exception.
    lines = [line for line in lines if line and "%|" not in line]
    lines = [line for line in lines if not line.startswith("Error: script failed")]
    return lines[-1] if lines else "No reason was given."


def closed_early(command: list[str], status: int, said: str) -> bool:
    """Whether Blender was ended before its script was done, so that nothing it said is why.

    A signal gives a status below 0, or above 128 by way of a wrapper. An interrupt ends Blender
    with status 1 and an abort even with 0, so otherwise only a script that raised has said why.
    A status of 0 is only asked about when a file is missing: that Blender was ended is then
    inferred.
    """
    if command[0] != BLENDER[0]:
        return False
    if status < 0 or status > 128:
        return True
    return status in (0, 1) and "Error: script failed" not in said and "Traceback" not in said


def the_step(job: Job, name: str, trellis: pathlib.Path) -> Step:
    """The one step of that name, of a job or for its refusal."""
    if name == "uncoloured-views":
        return uncoloured_views(job)
    return steps(job, trellis, name)[0]


def only(
    job: Job,
    name: str,
    trellis: pathlib.Path,
    execute: Callable[[list[str]], tuple[int, str]] = execute,
) -> None:
    """Runs one step for the studio, ending with a status and a line that says why."""
    step = the_step(job, name, trellis)
    for output in step.outputs + step.between:
        (pathlib.Path(job.folder) / output).unlink(missing_ok=True)
    ran: list[tuple[list[str], int, str]] = []

    def noted(command: list[str]) -> tuple[int, str]:
        status, said = execute(command)
        ran.append((command, status, said))
        return status, said

    status, said = run_step(job, step, noted)
    missing = [] if status != 0 else missing_outputs(job, step)
    # The command that failed is the last one run. When all ended with 0, the files tell that one
    # of them did not get to the end.
    failed = ran[-1:] if status != 0 else ran if missing else []
    if any(closed_early(*one) for one in failed):
        print("Blender closed before it was done.", file=sys.stderr)
        sys.exit(1)
    if status != 0:
        print(last_line(said), file=sys.stderr)
        sys.exit(REFUSED if status == REFUSED else 1)
    if missing:
        print("The %s step did not write %s." % (name, ", ".join(missing)), file=sys.stderr)
        sys.exit(1)


def port_places(root: pathlib.Path, shared_git: str, environment: dict) -> list[pathlib.Path]:
    """Where the TRELLIS port is looked for, in order.

    In a git worktree the repository's own folder is not this one, so the folder that holds the
    shared .git is tried as well.
    """
    places = []
    if environment.get("TRELLIS_MAC"):
        places.append(pathlib.Path(environment["TRELLIS_MAC"]))
    places.append(root.parent / "trellis-mac")
    if shared_git:
        places.append(pathlib.Path(shared_git).resolve().parent.parent / "trellis-mac")
    return places


def find_port(root: pathlib.Path) -> pathlib.Path:
    asked = subprocess.run(
        ["git", "rev-parse", "--path-format=absolute", "--git-common-dir"],
        cwd=root,
        capture_output=True,
        text=True,
    )
    places = port_places(root, asked.stdout.strip(), dict(os.environ))
    for place in places:
        if (place / ".venv/bin/python").is_file():
            return place
    sys.exit(
        "The TRELLIS.2 Mac port was not found in: %s. Set TRELLIS_MAC to its folder."
        % ", ".join(str(place) for place in places)
    )


def programs(plan: list[Step]) -> set[str]:
    """The programs the steps of a plan start, but for the port's own Python."""
    started = {command[0] for step in plan for command in step.commands}
    return {name for name in started if not name.endswith("/.venv/bin/python")}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--id", required=True)
    parser.add_argument("--text", required=True)
    parser.add_argument("--seed", type=int, required=True)
    parser.add_argument("--kind", required=True)
    parser.add_argument("--height", type=float, required=True)
    parser.add_argument("--folder", required=True)
    parser.add_argument("--mesh-seed", type=int, default=-1)
    parser.add_argument("--start-from", default="")
    parser.add_argument("--strength", type=float, default=0.0)
    parser.add_argument("--triangles", type=int, default=0)
    parser.add_argument("--detail", default="normal")
    parser.add_argument("--colour", default="picture")
    parser.add_argument("--texture", type=int, default=TEXTURES[0])
    parser.add_argument("--turn", type=float, default=0.0)
    parser.add_argument("--long-clothes", action="store_true")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--from", dest="start", default="")
    group.add_argument("--only", default="")
    options = vars(parser.parse_args())
    start, one = options.pop("start"), options.pop("only")
    job = Job(**options)
    unused = pathlib.Path("port")
    plan = [the_step(job, one, unused)] if one else steps(job, unused, start)
    absent = sorted(name for name in programs(plan) if shutil.which(name) is None)
    if absent:
        sys.exit("Not found: %s" % ", ".join(absent))
    # The port is only looked for when the mesh is to be made.
    meshing = "mesh" in [step.name for step in plan]
    port = find_port(REPOSITORY) if meshing else unused
    if one:
        only(job, one, port)
    else:
        run(job, port, start)


if __name__ == "__main__":
    main()
