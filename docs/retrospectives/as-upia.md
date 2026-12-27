# as-upia — retrospective

- **Implementer:** Cyclops
- **Date:** 2026-12-27
- **PR:** #982

## A measurement script measured an old copy of the code for several rounds

**What happened.** A scratchpad script compared the old loop cut with the new on stored takes. Its
import had been pointed at an experiment copy of `musicBeat.ts`. The command that pointed it back
at the real file was refused by a tool hook, and the later commands did not repeat that step, so
several scoring variants "measured" identically, all of them the old copy.
**Why.** One command both edited the script and ran it; when it was refused, the edit was lost with
it and nothing afterwards checked which file the script imported.
**Cost.** About half an hour of tuning against figures that could not move.
**Prevent by.** A measuring script prints the path of each implementation it imports as its first
line of output, and an edit to it is its own step, never chained with a run.
**Seen before.** none found.

## The score found loops a beat short of their bars

**What happened.** The plan scored windows by onset match, weighted in decibels. Accents barely
change that match (about 0.8 one beat off), so a loop one beat short of its bars could win on level.
Caught by the existing whole-bar tests once every window competed.
**Why.** The first plan relied on the onset match to keep bar structure, which it never did on its
own; the old filter and best-match pick happened to.
**Cost.** A round of rework after the first review.
**Prevent by.** `docs/architecture.md` §8.5 now states the whole-bar rule, and `barLengths` holds it.
**Seen before.** none found.
