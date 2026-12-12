# as-k3uf

## A follow-up bead was handed out before the change it builds on had merged

**What happened.** as-k3uf was filed out of as-a4e5 and assigned while as-a4e5's pull request (#785)
was still with `ship`. The new worktree had no `StudioStopped` or `orStudioStopped`, which the fix
needs.

**Why.** The follow-up had no dependency on the bead it came from, so nothing held it back.

**Cost.** A wait of a few minutes and a fast-forward. Had the producer not looked, a second copy of
the same helpers and a merge conflict.

**Prevent by.** `produce-bead` or `beads-workflow`: a follow-up filed from a pull request that has
not merged gets `bd dep add <follow-up> <origin>`.

**Seen before.** Not found in `docs/retrospectives/`.

## The skill's command for appending the review to the bead is refused

**What happened.** `bd update <id> --append-notes "$(cat <file>)"` (`produce-bead`, _The review
loop_) was blocked by the Axis guard PreToolUse hook, which cannot analyse `$(...)` or shell
variables.

**Why.** The hook refuses any command whose file paths it cannot resolve; `bd update` has no option
that reads appended notes from a file.

**Cost.** Two extra calls, and the bead's notes carry a summary of the review, not the same bytes as
the pull request comment.

**Prevent by.** `produce-bead`, _The review loop_: give a form without command substitution, or add
a script under `.cerebro/cerebro/scripts/` that appends a file to a bead's notes.

**Seen before.** Not found in `docs/retrospectives/`.
