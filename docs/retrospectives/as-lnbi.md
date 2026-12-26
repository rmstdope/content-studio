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

## Work another bead left to this one was only in that bead

- **Implementer:** Storm

**What happened.** as-rr9a (#953) merged while this bead was in review. Its design refused a `.jpg`
`saveTo` with the words "(JPEG is as-lnbi.)", but nothing on as-lnbi said so. A clean-looking
conflict resolution would have written PNG bytes to the Steam icon, the bead's own example. It took
`.png` assumptions out of four places, and a full review after that still found one lost lock entry.

**Why.** The deferral was written in as-rr9a's design only.

**Cost.** A second merge of `main` and a third full review round.

**Prevent by.** `produce-bead`, _The plan_: a plan that defers something to another bead appends a
note to that bead saying what it must now do.

**Seen before.** `docs/retrospectives/as-rr9a.md` records the same kind of late merge (lettering).
