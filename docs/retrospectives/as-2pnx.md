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

## Patches lay off their things after Cut them off (third pass: Cyclops, 2026-12-22, PR #925)

**What happened.** The acceptance named patches, but `setEdges` (#909) made only the take's own game
version again; the publish reused the stored patch versions. Verification failed the bead a second
time.

**Why.** The design's test plan for `setEdges` listed areas and failure sentences, not patches. The
review's patch finding was answered for the patch paths that compute marks (Remake, `gameSpace`),
not for the stored patch versions.

**Cost.** A second failed verification at P0 and a third build pass.

**Prevent by.** In `.claude/skills/produce-bead`, _The plan_, heading 4: the test plan names one test
for each thing the acceptance lists ("areas, patches and effect spots" is three tests).

**Seen before.** The section above, in this file.

## Boxes moved before the picture was cut (fourth pass: Wolverine, 2026-12-22, PR #931)

**What happened.** #909 read a take's cut from the rim found on its picture, so a picture from before
the cut had its named areas moved over the uncut picture, and the next save wrote them to the game.
Verification failed the bead a third time.

**Why.** The design said the switch stayed off, so no picture from before the cut was in its test
plan; once the switch was turned on (as-ytjr) every picture already in a game was in that state.

**Cost.** A third failed verification at P0 and a fourth build pass.

**Prevent by.** In `.claude/skills/produce-bead`, _The plan_, heading 4: a change to how a picture
already in the game is read names a test starting from the files an earlier studio wrote.

**Seen before.** The two sections above, in this file, share the shape: a state no test started from.

## Choosing an old-look take left its patches uncut (fifth pass: Cyclops, 2026-12-22, PR #933)

**What happened.** `choose`, `setEdges` and Bring all each put a take in the game, and only the last
two made its patches again. #925 fixed `setEdges` alone, so verification failed the bead a fourth
time.

**Why.** Each rework fixed the path the report walked. Nobody listed every caller of `publish` that
sends a picture brought anew, and the patches step lives in the callers, not in `publish`.

**Cost.** A fourth failed verification at P0 and a fifth build pass.

**Prevent by.** In `.claude/skills/fix-bug` and `.claude/skills/produce-bead` (rework after a failed
verification): list every caller of the function that carries the faulty effect (here `publish` in
`services/imageTakes.ts`) and test each one that changes the picture, not only the reported one.

**Seen before.** The three sections above, in this file.
