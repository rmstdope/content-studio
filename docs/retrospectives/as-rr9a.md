# as-rr9a — retrospective

- **Implementer:** Cyclops
- **Date:** 2026-12-26
- **PR:** #960

## The picture page's new tests were not in the pull request

**What happened.** The picture page's tests were written and seen red, the fix made them green, and
a temporary test that wrote the page's HTML out for a look in a browser was then added to the same
file. Removing it with `git checkout -q <test file>` also removed the uncommitted real tests. The
pull request went to review with the fix and no tests for it; the gate passed all the same.

**Why.** A whole-file restore was used to undo one temporary block, on a file that held
uncommitted work.

**Cost.** A review finding and a second round: the tests written again, a new gate run.

**Prevent by.** A step in `.claude/skills/produce-bead`, _Building_: commit the increment before
adding anything temporary to a file it touches, or put the temporary test in a new file of its own.

**Seen before.** None found.
