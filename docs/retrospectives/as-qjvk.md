# as-qjvk — retrospective

- **Implementer:** Storm
- **Date:** 2026-12-27
- **PR:** #981

## The bead was closed as delivered when only its mockup had merged

**What happened.** The first producer's session ended during the build, with its two commits
unpushed. The fleet view removed its worktree and closed the bead ("Delivered; closed by the fleet
view, Cyclops did not"). Nothing but the mockup (#977, `docs(as-qjvk): mockup`) was on main.
Verification failed, and the commits were on no branch.

**Why.** `scripts/bead-delivery.sh` counts any commit on main naming `(<bead>):` as delivery, except
those matching `non_delivery_commit_pattern`. `.cerebro/project.conf` leaves that key commented out,
so the UX stage's mockup commit counts. Why the removal of the worktree left no branch behind was
not established.

**Cost.** A failed verification, a second producer pass, recovery of two commits by sha, and a
dependent bead (as-upia) started on a main without this one.

**Prevent by.** Declare `non_delivery_commit_pattern docs({id}): mockup` in `.cerebro/project.conf`.

**Seen before.** none found.
