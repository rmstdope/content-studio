# as-lijm — retrospective

- **Implementer:** Storm
- **Date:** 2026-12-20
- **PR:** #886

## The bead was closed as delivered with only its mockup on main

**What happened.** as-lijm read `closed`, "Delivered; closed by the fleet view, Storm did not",
while the implementation sat unpushed in its worktree. The only commit on `main` naming the bead
was the UX stage's `docs(as-lijm): mockup` (#885). The navigator asked for the bead to be picked
up, and it was reopened and finished.

**Why.** Not fully established. `release-bead` closes a bead whose session ended when it finds the
bead delivered, and a commit on `main` named this one; the mockup's merge was the only such commit.
The bead also still carried the `ship_pr` of that drawing hand-over.

**Cost.** A finished-looking bead with about 2000 unshipped lines; a session to find out what had
shipped and why.

**Prevent by.** `.cerebro/cerebro/scripts/bead-delivery.sh`: do not count a commit that changes
only the bead's own drawings under `docs/ui/` as its delivery.

**Seen before.** none found

## Every step of "how close" made the same take on ACE-Step

**What happened.** `cover_noise_strength` 0.2 and 0.8 gave byte-identical files through
`worker/music.py`, although the design and `docs/architecture.md` already described the values as
set by measurement. All 7508 tests passed: the fakes only check that the number is sent.

**Why.** ACE-Step's native MLX diffusion, the default on a Mac, takes no `cover_noise_strength`.
The values had not been run: the earlier session's transcript holds measurements for the Stable
Audio models only.

**Cost.** About half an hour of measuring and a change to the worker and the table.

**Prevent by.** `docs/architecture.md` §8.12 and a plan's _Validation_: a number a worker passes to
a model is verified by running two different values and showing the outputs differ.

**Seen before.** none found
