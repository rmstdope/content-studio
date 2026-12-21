# as-2pnx — retrospective

- **Implementer:** Wolverine (second pass; the first built #909)
- **Date:** 2026-12-22
- **PR:** #918

## An agreed line, split between two beads, was drawn by neither

**What happened.** as-2pnx's acceptance named the Named areas line for an area boxed on a cut-off
edge. #909 computed `AreaRow.onCutEdge` in the core and merged with no UI reading it; its design said
"the Named areas UI is part 3 (the data is here)". Part 3 (as-ytjr) did not add it, and
verification failed the bead.

**Why.** The deferral was written only in as-2pnx's own design. A producer reads its own bead, so
nothing made part 3 see it.

**Cost.** A failed verification at P0 and a second build pass.

**Prevent by.** In `.claude/skills/produce-bead`, _The plan_: a plan that leaves a string of its
acceptance to another bead appends that string, verbatim, to that bead's acceptance or notes
(`bd update <other> --append-notes`) before its own pull request is opened.

**Seen before.** Not found in `docs/retrospectives/`.
