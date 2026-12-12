# as-r40s — retrospective

- **Implementer:** Cyclops
- **Date:** 2026-12-12
- **PR:** #777

## The acceptance covered every catch, but the bead had counted three of about a dozen

**What happened.** The bead's acceptance opens "No catch round writeOrRefuse in src/services
answers a WriteRefused by hand" and then names three saves. Listing every `try` that can reach a
save through any number of calls found nine more (the look run, the line tools, a line's
recording, the orphan job, audition takes, both voice designs, saving a voice on Use). Building the
three would have left the first sentence false, so the navigator was asked how much to cover.
**Why.** Not established. The three named sites are catches written straight round the write (two
of them) or round a write and a removal; several of the others reach the write through a helper,
and several answer other failures in the same catch.
**Cost.** About three and a half hours waiting for the answer, and a diff of 23 files where three
sites were expected.
**Prevent by.** `.cerebro/cerebro/agents/architect.md` (Forge): a Refactoring bead whose
acceptance says "no X anywhere" lists the command or search that found its sites, so a later reader
can see what it covered.
**Seen before.** none found
