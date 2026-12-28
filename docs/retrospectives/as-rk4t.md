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
**Why.** Not established.
**Cost.** None to this bead beyond reading it; it can turn a gate or CI red by chance.
**Prevent by.** A bug bead for that test, reproduced under parallel load.
**Seen before.** None found.
