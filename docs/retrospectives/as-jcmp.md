# CI red on a head that passed here: main had changed what the new code called

**What happened.** The branch passed its checks and review, and CI then failed Format and typecheck
and Test: `Cannot find name 'figure'` in `src/services/meshTakes.ts`. The pull request was sent back
from shipping. Git had merged main without a conflict.
**Why.** CI runs on the merge with main. as-p5b1 (#1107) landed meanwhile and replaced the local
`figure` in `view()` with `figures` and `stepFigures`, and added `kind` to `MeshTakeMade`. The
branch's new `turnView` still used the old name.
**Cost.** One send-back and one more builder session.
**Prevent by.** A step in `.claude/skills/produce-bead` before handing over: merge `origin/main`
into the branch and run `bun run typecheck` when main has moved since the gate.
**Seen before.** None found for a compile break; as-1j7k and as-l00 are CI reds on timing.
