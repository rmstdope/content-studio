# as-rk4t — retrospective

- **Implementer:** Storm
- **Date:** 2026-12-28
- **PR:** #1035

## Measured take times on this Mac could not be compared

**What happened.** While klein's memory and time were measured by hand, another session's image takes ran on the same GPU. The same command took 25 s alone and 52 to 54 s beside another take, and no new picture without a cache cap ran alone.
**Why.** The studio's GPU queue is per process, so two sessions' studios and hand-run mflux commands share one GPU and one 48 GB of memory with nothing to hold one back.
**Cost.** A second round of runs (about 5 minutes), and a time table in the pull request that leans on the bead's own earlier measurement.
**Prevent by.** A machine-wide lock a producer takes before running a model by hand or in a look, named in `.cerebro/traps.md`.
**Seen before.** None found.

## A UI test failed once in the reviewer's full run

**What happened.** One of the reviewer's `bun run test` runs failed "the Looks like line on Make > turns Make off, saying why, when the picked image has no picture" (`src/ui/features/images/MakeLike.test.tsx`), and one `bun run check` run had two failures whose names were cut off. The same head passed in another run, and this pull request touches no UI file.
**Why.** Not confirmed. It failed again in the full run after main was merged in, and passed alone (22 of 22). The page then still showed the picker's "Take 5, in the game", so most likely the test's `pick()` helper, which waits a fixed 10 ms, had asserted before the picked image's state was fetched.
**Cost.** A red local gate; it can turn a gate or CI red by chance.
**Prevent by.** A bug bead for that test: make `pick()` wait until the client is no longer fetching, and confirm the cause with a slowed fake fetch.
**Seen before.** None found.

## CI was red on a test that main had gained

**What happened.** `ship` returned the pull request: CI's Test failed while the gate on the branch had passed. as-6qpr.3 had merged meanwhile with a test listing klein's arguments without the cache cap; the branch merged without a conflict.
**Why.** CI tests the merge with main, and the gate was run on a branch behind it.
**Cost.** A second producer session.
**Prevent by.** A step in `produce-bead`, _Shipping_: merge `origin/main` and run the gate before the hand-over when main has moved.
**Seen before.** None found.

## The command guard refused an edit script

**What happened.** The Axis content-exclusion guard twice refused a Bash call holding two Python heredocs, as "Unsupported or malformed shell syntax", and said not to work around it. The test fix it carried was dropped.
**Why.** Not established.
**Cost.** The flaky test above stays unfixed.
**Prevent by.** Editing files with the Edit tool rather than with scripts in a Bash call.
**Seen before.** None found.
