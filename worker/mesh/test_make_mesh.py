"""Tests of the batch command's planning. Run with: python3 -m unittest discover -s worker/mesh"""

import contextlib
import io
import json
import pathlib
import tempfile
import unittest

import make_mesh

HERE = pathlib.Path(make_mesh.__file__).resolve().parent
REPOSITORY = HERE.parents[1]
TRELLIS = pathlib.Path("/port")


def job(**changes: object) -> make_mesh.Job:
    values = {
        "id": "trial/chest",
        "text": "A wooden chest.",
        "seed": 31,
        "kind": "prop",
        "height": 0.7,
        "folder": "/takes/chest",
    }
    return make_mesh.Job(**{**values, **changes})


def names(steps: list[make_mesh.Step]) -> list[str]:
    return [step.name for step in steps]


class Planning(unittest.TestCase):
    def test_a_prop_goes_from_picture_to_sheets_without_a_rig(self) -> None:
        found = names(make_mesh.steps(job(), TRELLIS))
        self.assertEqual(
            found,
            ["concept", "cutout", "mesh", "colour", "solid", "clean", "views"],
        )

    def test_a_humanoid_is_also_rigged(self) -> None:
        found = names(make_mesh.steps(job(kind="humanoid"), TRELLIS))
        self.assertEqual(
            found,
            ["concept", "cutout", "mesh", "colour", "solid", "clean", "views", "rig", "poses"],
        )

    def test_the_skeleton_is_made_and_its_poses_are_taken_as_two_steps(self) -> None:
        plan = {step.name: step for step in make_mesh.steps(job(kind="humanoid"), TRELLIS)}
        work = "/takes/chest/work/"
        rig, poses = plan["rig"].commands[0], plan["poses"].commands[0]
        self.assertEqual(rig[-2:], [work + "clean.glb", work + "rigged.glb"])
        self.assertEqual(poses[-2:], [work + "rigged.glb", work + "sheet_poses_6.png"])
        self.assertEqual(plan["rig"].outputs, ["work/rigged.glb"])
        self.assertEqual(plan["poses"].outputs, ["work/sheet_poses_6.png"])

    def test_long_clothes_are_told_to_the_skeleton_alone(self) -> None:
        plan = {step.name: step for step in make_mesh.steps(job(kind="humanoid", long_clothes=True), TRELLIS)}
        self.assertEqual(plan["rig"].commands[0][-1], "--long-clothes")
        self.assertNotIn("--long-clothes", plan["poses"].commands[0])
        plain = {step.name: step for step in make_mesh.steps(job(kind="humanoid"), TRELLIS)}
        self.assertNotIn("--long-clothes", plain["rig"].commands[0])

    def test_the_seed_and_the_words_reach_the_image_model(self) -> None:
        concept = make_mesh.steps(job(), TRELLIS)[0]
        command = concept.commands[0]
        self.assertEqual(command[0], "mflux-generate-flux2")
        self.assertEqual(command[command.index("--seed") + 1], "31")
        self.assertEqual(command[command.index("--prompt") + 1], "A wooden chest.")
        self.assertEqual(command[command.index("--output") + 1], "/takes/chest/work/concept.png")

    def test_a_picture_can_start_from_another(self) -> None:
        made = job(start_from="/takes/chest/source.png", strength=0.5)
        command = make_mesh.steps(made, TRELLIS)[0].commands[0]
        at = command.index("--image")
        self.assertEqual(command[at + 1 : at + 3], ["/takes/chest/source.png", "0.5"])
        self.assertNotIn("--image", make_mesh.steps(job(), TRELLIS)[0].commands[0])

    def test_the_mesh_is_made_by_the_port_through_our_wrapper(self) -> None:
        mesh = make_mesh.steps(job(), TRELLIS)[2]
        command = mesh.commands[0]
        self.assertEqual(command[0], "/port/.venv/bin/python")
        self.assertEqual(command[1], str(HERE / "trellis_generate.py"))
        self.assertEqual(command[command.index("--seed") + 1], "31")
        self.assertEqual(command[command.index("--output") + 1], "/takes/chest/work/mesh")

    def test_the_mesh_is_given_the_pictures_colours_before_it_is_used(self) -> None:
        plan = {step.name: step for step in make_mesh.steps(job(), TRELLIS)}
        work = "/takes/chest/work/"
        colour = plan["colour"].commands[0]
        self.assertEqual(
            colour[-4:],
            [str(HERE / "colour_from_picture.py")]
            + [work + "mesh.glb", work + "cutout.png", work + "coloured.glb"],
        )
        # The colouring needs scipy as well as what reads the mesh and the picture.
        for library in ("numpy", "scipy", "pillow", "pygltflib==1.16.5"):
            self.assertIn(library, colour)
        self.assertIn(work + "coloured.glb", plan["clean"].commands[0])
        self.assertNotIn(work + "mesh.glb", plan["clean"].commands[0])
        self.assertIn(work + "coloured.glb", plan["views"].commands[0])

    def test_a_mesh_cleaned_at_another_texture_size_is_cleaned_again(self) -> None:
        order = [step.name for step in make_mesh.steps(job(), TRELLIS)]
        before = job().asked()
        self.assertEqual(make_mesh.changed_since(before, job(), "views", order), [])
        before.pop("texture")
        self.assertEqual(make_mesh.changed_since(before, job(), "views", order), ["texture"])
        self.assertEqual(make_mesh.changed_since(before, job(), "clean", order), [])

    def test_a_kind_has_its_own_triangle_count_unless_one_is_given(self) -> None:
        self.assertEqual(job().triangle_count(), 3000)
        self.assertEqual(job(kind="humanoid").triangle_count(), 6000)
        self.assertEqual(job(kind="creature").triangle_count(), 6000)
        self.assertEqual(job(triangles=500).triangle_count(), 500)
        clean = make_mesh.steps(job(triangles=500, turn=-90.0), TRELLIS)[5].commands[0]
        self.assertEqual(clean[clean.index("--texture") + 1], "512")
        self.assertEqual(clean[clean.index("--triangles") + 1], "500")
        self.assertEqual(clean[clean.index("--turn") + 1], "-90.0")
        self.assertEqual(clean[clean.index("--height") + 1], "0.7")

    def test_a_mesh_is_cleaned_at_the_texture_size_asked_for(self) -> None:
        plan = {step.name: step for step in make_mesh.steps(job(texture=1024), TRELLIS)}
        clean = plan["clean"].commands[0]
        self.assertEqual(clean[clean.index("--texture") + 1], "1024")
        self.assertEqual(job(texture=1024).asked()["texture"], 1024)
        with self.assertRaises(SystemExit):
            job(texture=2048)

    def test_detail_halves_or_doubles_the_triangles_of_the_kind(self) -> None:
        self.assertEqual(job(detail="low").triangle_count(), 1500)
        self.assertEqual(job(detail="high").triangle_count(), 6000)
        self.assertEqual(job(kind="creature", detail="high").triangle_count(), 12000)
        self.assertEqual(job(detail="high", triangles=500).triangle_count(), 500)

    def test_a_humanoid_s_cleaned_mesh_is_painted_all_round_in_the_clean_step(self) -> None:
        plan = {step.name: step for step in make_mesh.steps(job(kind="humanoid", mesh_seed=5), TRELLIS)}
        work = "/takes/chest/work/"
        clean, render, lay_out, draw, paint = plan["clean"].commands
        self.assertEqual(clean[clean.index("--") + 3], work + "clean.glb")
        script = str(REPOSITORY / "blender/render_sides.py")
        self.assertEqual(render[:1] + render[-4:], ["blender", script, "--", work + "clean.glb", work + "side_"])
        for command in (lay_out, paint):
            for library in ("pygltflib==1.16.5", "scikit-image==0.26.0"):
                self.assertIn(library, command)
        self.assertEqual(lay_out[-3:], [str(make_mesh.HERE / "sides_to_draw.py"), work + "cutout.png", work[:-1]])
        self.assertEqual(
            paint[-4:], [str(make_mesh.HERE / "paint_all_round.py"), work + "clean.glb", work[:-1], work + "clean.glb"]
        )
        self.assertEqual(plan["clean"].outputs, ["work/clean.glb"])

    def test_what_the_painting_s_commands_hand_on_is_named_to_be_removed_first(self) -> None:
        plan = {step.name: step for step in make_mesh.steps(job(kind="humanoid"), TRELLIS)}
        handed = ["work/side_0.png", "work/side_90.png", "work/side_180.png", "work/side_270.png"]
        self.assertEqual(
            plan["clean"].between,
            ["work/paint.json"] + handed + ["work/bent.png", "work/sides_start.png", "work/sides_drawn.png"],
        )
        draw = plan["clean"].commands[3]
        self.assertIn("/takes/chest/" + plan["clean"].between[-1], draw)

    def test_the_sides_are_drawn_over_the_sheet_laid_out_for_them(self) -> None:
        plan = {step.name: step for step in make_mesh.steps(job(kind="humanoid", mesh_seed=5), TRELLIS)}
        work = "/takes/chest/work/"
        draw = plan["clean"].commands[3]

        def given(option: str, count: int = 1) -> list[str]:
            return draw[draw.index(option) + 1 : draw.index(option) + 1 + count]

        self.assertEqual(draw[0], "mflux-generate-flux2")
        self.assertEqual(given("--image", 2), [work + "sides_start.png", "0.5"])
        self.assertEqual(given("--output"), [work + "sides_drawn.png"])
        self.assertEqual(given("--width") + given("--height"), ["2048", "1024"])
        # The mesh's own seed, so that a mesh made again is painted the same way.
        self.assertEqual(given("--seed"), ["5"])
        # Without it the model keeps some 14 GB more than it needs.
        self.assertEqual(given("--mlx-cache-limit-gb"), ["4"])
        self.assertEqual(given("--prompt"), [make_mesh.SIDES_WORDS])

    def test_a_mesh_in_its_own_colours_is_not_painted_with_its_picture(self) -> None:
        plan = {step.name: step for step in make_mesh.steps(job(kind="humanoid", colour="own"), TRELLIS)}
        self.assertEqual(len(plan["clean"].commands), 1)

    def test_a_prop_and_a_creature_are_not_painted(self) -> None:
        for kind in ("prop", "creature"):
            plan = {step.name: step for step in make_mesh.steps(job(kind=kind), TRELLIS)}
            self.assertEqual(len(plan["clean"].commands), 1, kind)

    def test_its_own_colours_are_cleaned_from_the_mesh_as_first_painted(self) -> None:
        plan = {step.name: step for step in make_mesh.steps(job(colour="own"), TRELLIS)}
        work = "/takes/chest/work/"
        # Whether it matches its picture is still checked.
        self.assertIn(work + "coloured.glb", plan["colour"].commands[0])
        self.assertIn(work + "mesh.glb", plan["clean"].commands[0])
        self.assertNotIn(work + "coloured.glb", plan["clean"].commands[0])

    def test_a_detail_or_colour_that_is_not_one_is_refused(self) -> None:
        for wrong in ({"detail": "huge"}, {"colour": "red"}):
            with self.assertRaises(SystemExit):
                job(**wrong)

    def test_starting_from_a_later_step_leaves_the_earlier_ones_out(self) -> None:
        found = names(make_mesh.steps(job(), TRELLIS, start="solid"))
        self.assertEqual(found, ["solid", "clean", "views"])

    def test_the_folder_is_any_folder_and_is_made_absolute(self) -> None:
        found = job(folder="takes/chest/").folder
        self.assertEqual(found, str(pathlib.Path.cwd() / "takes/chest"))

    def test_the_tools_run_with_the_tested_libraries_outside_any_python_project(self) -> None:
        plan = {step.name: step for step in make_mesh.steps(job(), TRELLIS)}
        for name in ("cutout", "colour", "solid"):
            # Without it uv would install whatever project the current folder belongs to.
            self.assertEqual(plan[name].commands[0][:3], ["uv", "run", "--no-project"], name)
        for library in ("trimesh==5.2.6", "scikit-image==0.26.0"):
            self.assertIn(library, plan["solid"].commands[0])

    def test_every_program_of_the_pipeline_is_in_this_repository(self) -> None:
        scripts = [
            word
            for step in make_mesh.steps(job(kind="humanoid"), TRELLIS)
            for command in step.commands
            for word in command
            if word.endswith(".py")
        ]
        self.assertEqual(
            sorted({pathlib.Path(script).name for script in scripts}),
            ["colour_from_picture.py", "cut_out.py", "normalise.py", "paint_all_round.py"]
            + ["pose_views.py", "render_sides.py", "render_views.py", "rig_humanoid.py"]
            + ["sides_to_draw.py", "solidify.py", "trellis_generate.py"],
        )
        for script in scripts:
            path = pathlib.Path(script)
            self.assertTrue(path.is_file(), script)
            self.assertIn(path.parent, [HERE, REPOSITORY / "blender"])

    def test_the_blender_scripts_carry_their_licence(self) -> None:
        folder = REPOSITORY / "blender"
        self.assertIn("GNU GENERAL PUBLIC LICENSE", (folder / "LICENSE").read_text())
        for script in folder.glob("*.py"):
            self.assertIn("SPDX-License-Identifier: GPL-3.0-or-later", script.read_text(), script.name)

    def test_a_number_that_cannot_be_meant_is_refused(self) -> None:
        for wrong in [{"height": 0.0}, {"height": -1.0}, {"triangles": -5}]:
            with self.assertRaises(SystemExit, msg=str(wrong)):
                job(**wrong)
        with self.assertRaises(SystemExit):
            job(mesh_seed=-2)
        with self.assertRaises(SystemExit):
            job(seed=-1)

    def test_only_the_programs_of_the_steps_to_run_are_needed(self) -> None:
        whole = make_mesh.programs(make_mesh.steps(job(), TRELLIS))
        self.assertEqual(whole, {"mflux-generate-flux2", "uv", "blender"})
        late = make_mesh.steps(job(), TRELLIS, start="clean")
        self.assertEqual(make_mesh.programs(late), {"blender"})
        self.assertNotIn("mesh", names(late), "so the port is not looked for")
        painted = make_mesh.steps(job(kind="humanoid"), TRELLIS, start="clean")
        self.assertEqual(make_mesh.programs(painted), {"blender", "uv", "mflux-generate-flux2"})

    def test_an_unknown_kind_or_step_is_refused(self) -> None:
        with self.assertRaises(SystemExit):
            job(kind="dragon")
        with self.assertRaises(SystemExit):
            make_mesh.steps(job(), TRELLIS, start="polish")


class Commands(unittest.TestCase):
    def test_a_mesh_seed_of_its_own_is_passed_on(self) -> None:
        both = job(mesh_seed=52)
        mesh = make_mesh.steps(both, TRELLIS)[2].commands[0]
        self.assertEqual(mesh[mesh.index("--seed") + 1], "52")
        self.assertEqual(mesh[mesh.index("--texture-size") + 1], "1024")

    def test_blender_reports_a_script_that_fails(self) -> None:
        for step in make_mesh.steps(job(kind="humanoid"), TRELLIS):
            for command in step.commands:
                if command[0] == "blender":
                    flag = command.index("--python-exit-code")
                    self.assertLess(flag, command.index("--python"), step.name)

    def test_the_port_is_also_looked_for_beside_the_repository_a_worktree_belongs_to(self) -> None:
        tree = pathlib.Path("/code/game/.claude/worktrees/one")
        places = make_mesh.port_places(tree, "/code/game/.git", {"TRELLIS_MAC": "/elsewhere"})
        self.assertEqual([str(place) for place in places][0], "/elsewhere")
        self.assertIn("/code/trellis-mac", [str(place) for place in places])


class Running(unittest.TestCase):
    """The run itself, with the programs replaced by one that writes each step's files."""

    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.folder = pathlib.Path(self.temporary.name).resolve() / "chest"
        self.ran: list[str] = []
        self.fail_at = ""
        self.write_nothing_at = ""

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def job(self, **changes: object) -> make_mesh.Job:
        return job(folder=str(self.folder), **changes)

    def programs(self, a_job: make_mesh.Job) -> object:
        plan = make_mesh.steps(a_job, TRELLIS)

        def execute(command: list[str]) -> tuple[int, str]:
            step = next(step for step in plan if command in step.commands)
            self.ran.append(step.name)
            if step.name == self.fail_at:
                return 1, "it broke"
            if step.name == "mesh":
                (self.folder / "work/mesh.obj").write_text("large")
            if step.name != self.write_nothing_at:
                for output in step.outputs:
                    (self.folder / output).write_text("%s %d" % (step.name, a_job.seed))
            return 0, ""

        return execute

    def make(self, a_job: make_mesh.Job, start: str = "") -> None:
        make_mesh.run(a_job, TRELLIS, start, execute=self.programs(a_job))

    def placed(self) -> list[str]:
        """The files of the mesh: what is in its folder but the working files."""
        return sorted(path.name for path in self.folder.iterdir() if path.is_file())

    def test_a_whole_run_puts_the_finished_files_in_the_folder(self) -> None:
        self.make(self.job(kind="humanoid"))
        self.assertEqual(
            self.placed(),
            ["clean.glb", "concept.png", "cutout.png", "rigged.glb"]
            + ["sheet_clean_2.png", "sheet_mesh_2.png", "sheet_poses_6.png"],
        )
        self.assertFalse((self.folder / "work/mesh.obj").exists())
        self.assertTrue((self.folder / "work/mesh.glb").is_file(), "the working files stay")

    def test_a_step_that_fails_stops_the_run_and_places_nothing(self) -> None:
        self.fail_at = "clean"
        with self.assertRaises(SystemExit) as stopped:
            self.make(self.job())
        self.assertIn("--from clean", str(stopped.exception))
        self.assertEqual(self.ran[-1], "clean")
        self.assertEqual(self.placed(), [])

    def test_a_step_that_writes_nothing_cannot_pass_off_an_earlier_runs_file(self) -> None:
        self.make(self.job())
        self.write_nothing_at = "clean"
        with self.assertRaises(SystemExit) as stopped:
            self.make(self.job(seed=32))
        self.assertIn("did not write work/clean.glb", str(stopped.exception))
        self.assertEqual((self.folder / "clean.glb").read_text(), "clean 31", "the earlier one stands")

    def test_a_run_that_fails_leaves_the_earlier_files_until_a_later_start_finishes(self) -> None:
        self.make(self.job())
        self.fail_at = "views"
        with self.assertRaises(SystemExit):
            self.make(self.job(seed=32))
        self.assertEqual((self.folder / "clean.glb").read_text(), "clean 31")
        self.fail_at = ""
        self.make(self.job(seed=32), start="views")
        self.assertEqual((self.folder / "clean.glb").read_text(), "clean 32")

    def test_a_run_removes_what_another_kind_left(self) -> None:
        self.make(self.job(kind="humanoid"))
        self.make(self.job(kind="prop"))
        self.assertNotIn("rigged.glb", self.placed())
        self.assertNotIn("sheet_poses_6.png", self.placed())

    def test_a_run_removes_no_file_it_does_not_make(self) -> None:
        self.folder.mkdir()
        (self.folder / "notes.txt").write_text("mine")
        self.make(self.job())
        self.make(self.job(seed=32))
        self.assertEqual((self.folder / "notes.txt").read_text(), "mine")

    def test_a_file_of_an_outputs_name_that_it_did_not_make_is_refused_and_left_alone(self) -> None:
        self.folder.mkdir()
        for name in ("concept.png", "rigged.glb"):
            (self.folder / name).write_text("mine")
            with self.assertRaises(SystemExit) as stopped:
                self.make(self.job())
            self.assertIn(name, str(stopped.exception))
            self.assertEqual(self.ran, [])
            self.assertEqual((self.folder / name).read_text(), "mine")
            self.assertFalse((self.folder / "work").exists())
            (self.folder / name).unlink()

    def test_another_meshs_folder_is_refused_and_left_alone(self) -> None:
        self.make(self.job())
        self.ran.clear()
        with self.assertRaises(SystemExit) as stopped:
            self.make(self.job(id="trial/other", seed=32))
        self.assertIn("trial/chest", str(stopped.exception))
        self.assertEqual(self.ran, [])
        self.assertEqual((self.folder / "clean.glb").read_text(), "clean 31")

    def test_a_later_start_after_a_failure_does_not_use_an_earlier_runs_files(self) -> None:
        self.make(self.job())
        self.fail_at = "mesh"
        with self.assertRaises(SystemExit):
            self.make(self.job(mesh_seed=52), start="mesh")
        for stale in ("mesh.glb", "coloured.glb", "solid.ply", "clean.glb"):
            self.assertFalse((self.folder / "work" / stale).exists(), stale)
        self.assertTrue((self.folder / "work/cutout.png").is_file(), "what it starts from stays")
        self.assertEqual((self.folder / "clean.glb").read_text(), "clean 31", "the finished one")

    def test_a_work_folder_that_is_not_its_own_is_refused_and_left_alone(self) -> None:
        (self.folder / "work").mkdir(parents=True)
        (self.folder / "work/notes.txt").write_text("mine")
        with self.assertRaises(SystemExit) as stopped:
            self.make(self.job())
        self.assertIn("work", str(stopped.exception))
        self.assertEqual(self.ran, [])
        self.assertEqual((self.folder / "work/notes.txt").read_text(), "mine")

    def test_an_empty_work_folder_is_used(self) -> None:
        (self.folder / "work").mkdir(parents=True)
        self.make(self.job())
        self.assertIn("clean.glb", self.placed())

    def test_a_later_start_must_be_given_what_the_earlier_run_was_given(self) -> None:
        self.make(self.job())
        with self.assertRaises(SystemExit) as stopped:
            self.make(self.job(text="A different chest."), start="clean")
        self.assertIn("text", str(stopped.exception))
        self.ran.clear()
        self.make(self.job(height=1.2), start="clean")
        self.assertEqual(self.ran[0], "clean")
        self.assertEqual(json.loads((self.folder / "work/job.json").read_text())["height"], 1.2)
        with self.assertRaises(SystemExit):
            self.make(self.job(height=2.0), start="views")

    def test_a_later_start_needs_an_earlier_run(self) -> None:
        with self.assertRaises(SystemExit) as stopped:
            self.make(self.job(), start="solid")
        self.assertIn("no record of an earlier run", str(stopped.exception))

    def test_a_program_that_is_not_installed_is_named(self) -> None:
        status, said = make_mesh.execute(["no-such-program-anywhere"])
        self.assertEqual((status, said), (127, "no-such-program-anywhere was not found."))


class OneStep(unittest.TestCase):
    """One step at a time, as the studio runs a job."""

    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.folder = pathlib.Path(self.temporary.name).resolve()
        (self.folder / "work").mkdir()
        self.ran: list[list[str]] = []
        self.status = 0
        self.said = ""

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def execute(self, command: list[str]) -> tuple[int, str]:
        self.ran.append(command)
        for name in ("solid.ply", "mesh.obj", "sheet_mesh_2.png"):
            if any(part.endswith(name) or part.endswith("work/mesh") for part in command):
                (self.folder / "work" / name).write_text("made")
        return self.status, self.said

    def only(self, name: str, **changes: object) -> None:
        make_mesh.only(job(folder=str(self.folder), **changes), name, TRELLIS, execute=self.execute)

    def stopped(self, name: str) -> tuple[object, str]:
        with self.assertRaises(SystemExit) as stopped, contextlib.redirect_stderr(io.StringIO()) as said:
            self.only(name)
        return stopped.exception.code, said.getvalue()

    def test_one_step_is_run_with_no_record_and_nothing_is_copied_out(self) -> None:
        self.only("solid")
        self.assertEqual(len(self.ran), 1)
        self.assertIn("solidify.py", " ".join(self.ran[0]))
        self.assertEqual([path.name for path in self.folder.iterdir()], ["work"])
        self.assertEqual([path.name for path in (self.folder / "work").iterdir()], ["solid.ply"])

    def test_a_failure_ends_with_status_1_and_the_programs_last_line(self) -> None:
        self.status, self.said = 1, "working\r 50%|## \nIt broke here.\n"
        self.assertEqual(self.stopped("solid"), (1, "It broke here.\n"))

    def test_blenders_own_closing_line_is_not_the_reason(self) -> None:
        self.status = 1
        self.said = "ValueError: the real reason\n\nError: script failed, file: '/x/render_views.py', exiting.\n"
        self.assertEqual(self.stopped("views"), (1, "ValueError: the real reason\n"))

    def test_a_refusal_keeps_its_status(self) -> None:
        self.status, self.said = make_mesh.REFUSED, "It does not line up.\n"
        self.assertEqual(self.stopped("colour"), (3, "It does not line up.\n"))

    def test_a_step_that_writes_nothing_has_failed(self) -> None:
        (self.folder / "work/cutout.png").write_text("earlier")
        code, said = self.stopped("cutout")
        self.assertEqual(code, 1)
        self.assertIn("did not write work/cutout.png", said)

    def test_a_blender_that_is_ended_is_said_to_have_closed(self) -> None:
        log = "18:02:22 | INFO: glTF import finished in 0.17s\n"
        ended = [
            (-15, log),  # SIGTERM
            (-9, log),  # SIGKILL
            (-11, log + "Writing: /tmp/blender.crash.txt\n"),  # a crash
            (143, log),  # SIGTERM, told by a wrapper that did not hand the process over
            (1, log + "Sent an internal break event. Press ^C again to kill Blender\n\nBlender quit\n"),
            (0, log + "\nBlender quit\n"),  # SIGABRT: Blender ends as if all went well
        ]
        for self.status, self.said in ended:
            for name in ("clean", "views"):
                with self.subTest(status=self.status, step=name):
                    (self.folder / "work/sheet_mesh_2.png").unlink(missing_ok=True)
                    execute = lambda command: (self.status, self.said)
                    with self.assertRaises(SystemExit) as stopped, contextlib.redirect_stderr(io.StringIO()) as said:
                        make_mesh.only(job(folder=str(self.folder)), name, TRELLIS, execute=execute)
                    self.assertEqual(stopped.exception.code, 1)
                    self.assertEqual(said.getvalue(), "Blender closed before it was done.\n")

    def test_a_blender_ended_while_cleaning_a_humanoid_is_said_to_have_closed(self) -> None:
        """The painting that follows is not run on a mesh that was never written."""
        ran = []

        def execute(command: list[str]) -> tuple[int, str]:
            ran.append(command[0])
            return 0, "18:02:22 | INFO: glTF import finished in 0.17s\n\nBlender quit\n"

        with self.assertRaises(SystemExit) as stopped, contextlib.redirect_stderr(io.StringIO()) as said:
            make_mesh.only(job(kind="humanoid", folder=str(self.folder)), "clean", TRELLIS, execute=execute)
        self.assertEqual(stopped.exception.code, 1)
        self.assertEqual(said.getvalue(), "Blender closed before it was done.\n")
        self.assertEqual(ran, ["blender"])

    def test_what_an_earlier_cleaning_drew_is_gone_before_a_humanoid_is_cleaned_again(self) -> None:
        """The picture model writes beside a file that is there, and the old one would be painted on."""
        old = [self.folder / "work" / name for name in ("sides_drawn.png", "side_90.png", "bent.png")]
        for file in old:
            file.write_text("old")
        seen = []

        def execute(command: list[str]) -> tuple[int, str]:
            seen.append([file.exists() for file in old])
            (self.folder / "work/clean.glb").write_text("clean")
            return 0, "NORMALISED\n"

        make_mesh.only(job(kind="humanoid", folder=str(self.folder)), "clean", TRELLIS, execute=execute)
        self.assertEqual(seen[0], [False, False, False])

    def test_a_picture_that_cannot_be_painted_on_the_mesh_has_no_sides_drawn(self) -> None:
        """The painter would paint nothing, so the picture model is not run."""

        def execute(command: list[str]) -> tuple[int, str]:
            self.ran.append(command)
            (self.folder / "work/clean.glb").write_text("clean")
            if any(part.endswith("sides_to_draw.py") for part in command):
                (self.folder / "work/paint.json").write_text('{"unpainted": "all"}')
            return 0, ""

        make_mesh.only(job(kind="humanoid", folder=str(self.folder)), "clean", TRELLIS, execute=execute)
        self.assertEqual(len(self.ran), 3)
        self.assertNotIn("mflux-generate-flux2", [command[0] for command in self.ran])
        self.assertTrue((self.folder / "work/paint.json").exists())

    def test_a_painting_that_fails_says_its_own_reason(self) -> None:
        def execute(command: list[str]) -> tuple[int, str]:
            if command[0] == "blender":
                (self.folder / "work/clean.glb").write_text("clean")
                return 0, "NORMALISED\n"
            return 1, "ValueError: the real reason\n"

        with self.assertRaises(SystemExit) as stopped, contextlib.redirect_stderr(io.StringIO()) as said:
            make_mesh.only(job(kind="humanoid", folder=str(self.folder)), "clean", TRELLIS, execute=execute)
        self.assertEqual((stopped.exception.code, said.getvalue()), (1, "ValueError: the real reason\n"))

    def test_the_second_render_of_the_views_says_its_own_reason_after_a_first_that_worked(self) -> None:
        raised = "Traceback (most recent call last):\nValueError: the real reason\n\nError: script failed, file: '/x', exiting.\n"
        for status, output, reason in [
            (1, raised, "ValueError: the real reason"),
            (127, "blender was not found.", "blender was not found."),
            (-15, "a log line\n", "Blender closed before it was done."),
        ]:
            with self.subTest(status=status):
                renders = iter([(0, "\nBlender quit\n"), (status, output)])

                def execute(command: list[str]) -> tuple[int, str]:
                    (self.folder / "work/sheet_mesh_2.png").write_text("made")
                    return next(renders)

                with self.assertRaises(SystemExit), contextlib.redirect_stderr(io.StringIO()) as said:
                    make_mesh.only(job(folder=str(self.folder)), "views", TRELLIS, execute=execute)
                self.assertEqual(said.getvalue(), reason + "\n")

    def test_a_refused_mesh_has_the_views_of_its_uncoloured_self(self) -> None:
        self.only("uncoloured-views")
        self.assertEqual(len(self.ran), 1)
        self.assertEqual(self.ran[0][-2:], [str(self.folder / "work/mesh.glb"), str(self.folder / "work/sheet_mesh_2.png")])


if __name__ == "__main__":
    unittest.main()
