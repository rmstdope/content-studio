# as-rr9a

## A bead was assigned before the bead it builds on had merged

**What happened:** as-rr9a's acceptance builds on the Steam list of as-pann, which was still an open
pull request (#948) when this bead started. Neither bead recorded a dependency. The work was stacked
on a cherry-pick of that branch and moved onto `main` after it merged.

**Why:** no `blocks` dependency between the two beads, so the board offered this one.

**Cost:** a second rebase, and three edits redone against wording that changed in as-pann's review.

**Prevent by:** filing the dependency (`bd dep add as-rr9a as-pann`) when a bead's acceptance names
another open bead: a step in the `agree-experience` skill.

**Seen before:** not established.

## Review rounds kept finding ways to lose a picture

**What happened:** the first implementation could delete or write over a saved picture in several
ways (a re-choice, a symlinked folder, a hand-edited file, a picture dropped and listed again, a
manifest entry left behind). Each was found by review, not by the tests written first.

**Why:** the plan tested the agreed states, not the removals: nothing asked, for each delete, whose
file it is once the game's list has changed under the lock.

**Cost:** three review rounds and three fix commits, then two more after as-325c (lettering) merged
into the same write path mid-bead: the rebase joined them and review found five more cases.

**Prevent by:** in the `produce-bead` skill's _The test plan_, a bead that deletes or overwrites a
consumer file lists each such call with a test for "the file is not ours" (renamed or dropped entry,
edited bytes, link out of the root, record missing).

**Seen before:** not established.

## The content-exclusion guard rejected a `sed` command

**What happened:** the Axis guard failed twice with "Pattern syntax error near position 1: invalid
range pattern" on a `sed -i` whose pattern escaped square brackets. The navigator was asked, and the
one-line change was made with the editor.

**Why:** not established; the guard reads the `sed` pattern as something it cannot parse.

**Cost:** one question to the navigator and the wait for it.

**Prevent by:** making one-line edits with the Edit tool, not `sed`, in every builder session, and
reporting the pattern to Tools Support.

**Seen before:** not established.
