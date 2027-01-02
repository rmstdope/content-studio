# as-6cl4: the crouching pose's hips

## A restored Python script kept running the swapped-out code

**What happened:** To check that a new test caught a mutation, `min` was swapped for `max` in
`blender/pose_views.py` with `sed`, the tests run, and the file restored with `git checkout`, all in
one command. The tests kept failing with the mutated result although the file was right again.

**Why:** `worker/mesh/test_pose_views.py` loads the script through `importlib`, which caches its
bytecode and checks the source by modification time (whole seconds) and size. `min` and `max` are
the same length and both writes fell in one second.

**Cost:** One extra round of reading and rerunning.

**Prevent by:** In `load()` of the pose and rig tests, setting `sys.dont_write_bytecode = True`
around the import; or running a mutation check with `PYTHONDONTWRITEBYTECODE=1`.

**Seen before:** No retrospective found naming it.

## One test failed once in the gate, and its name was lost

**What happened:** The first `bun run check` at the head reported 9761 passed and 1 failed. Two
later full runs passed.

**Why:** Not established. The command piped the gate through `tail -30`, which cut the failing
test's name.

**Cost:** One extra full run, and a flaky test nobody can name.

**Prevent by:** `skills/produce-bead/SKILL.md`, _Building_: send the gate's whole output to a file
and read the tail of the file.

**Seen before:** No retrospective found naming this way of losing it.
