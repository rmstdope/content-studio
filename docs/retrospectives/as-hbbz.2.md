# as-hbbz.2 — retrospective

- **Implementer:** Cyclops
- **Date:** 2026-12-31
- **PR:** #1059

## The source to port from was 28 commits behind its remote

**What happened.** The bead moves programs out of Harrowgate. The local checkout there still had
`match_colour.py`, which its `origin/main` had replaced with `colour_from_picture.py`, and older
triangle counts, cut-out and solid steps. It was noticed only because `docs/architecture.md` §8.15
describes a refusal the local script did not have.
**Why.** A producer's startup fetches this repository only; nothing fetches a second one a bead reads.
**Cost.** One round of reading done again.
**Prevent by.** A bead that reads another repository says in its description to read its
`origin/main` (`git fetch`, then `git archive`), not the checkout.
**Seen before.** none found.

## The content-exclusion guard stopped the comparison with Harrowgate

**What happened.** A command reading Harrowgate's `assets/lock.json` was refused twice: the guard
could not open `harrowgate/.cerebro/worktrees/psylocke/.cerebro/cerebro/.cerebro/cerebro`. Earlier
reads of the same repository had passed. The validation's comparison of sheets was not made.
**Why.** not established.
**Cost.** The bead handed to the navigator with its validation incomplete.
**Prevent by.** Looking at what the guard's path under Harrowgate's `psylocke` worktree should be
(a cerebro submodule link that is not there), before as-hbbz.5 reads Harrowgate again.
**Seen before.** none found.
