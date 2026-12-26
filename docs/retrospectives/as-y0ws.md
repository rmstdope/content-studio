# as-y0ws — retrospective

- **Implementer:** Storm
- **Date:** 2026-12-26
- **PR:** #968

## A detector 2.4 times faster left the start only 1.4 times faster

**What happened.** The plan kept the found worn rims on disk, made `findWornEdges` faster and put
worker threads out of scope. The detector alone went from 71 s to 30 s on RetroQuest's pictures, but
the first real start went from 87 s to 63 s. The first pull request reported that start with figures
taken at different machine loads, and the review caught that it did not meet the acceptance. With
threads it took 12 s.

**Why.** Decoding the PNGs was about half the time and was not touched. Threads were ruled out
without a throwaway measurement, which took a minute and showed a tenfold gain.

**Cost.** A second review round and a rewritten pull request description.

**Prevent by.** In `.claude/skills/produce-bead`, _The plan_: where the acceptance is a speed figure,
measure the whole operation it names, old and new back to back with the load noted, before the pull
request is opened.

**Seen before.** None found.
