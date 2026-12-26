# as-lnbi — retrospective

- **Implementer:** Cyclops
- **Date:** 2026-12-26
- **PR:** #955

## The resumed tree did not hold the parked work

**What happened.** An earlier pass parked the bead after pushing the saving and serving of the JPEG
to `as-lnbi-a-chosen-image-can-be-written-as-a-jpeg`, with no pull request. The next pass got a
tree on a new `-2` branch from `main`, and the startup brief said "Commits ahead of origin/main:
none". Only the bead's note named the other branch; its commit was cherry-picked, with one conflict
in a test file.

**Why.** A bead with no pull request has its new branch made from `main`, and the brief reports only
the tree's own branch.

**Cost.** Small here. Without the note the work would have been built again.

**Prevent by.** `scripts/prepare-worktree` (or `producer-brief`) listing remote branches named
`<id>-*` that are ahead of `main`, under _Your worktree_ in the startup brief.

**Seen before.** None found.
