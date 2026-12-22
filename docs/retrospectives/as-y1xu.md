# as-y1xu — retrospective

- **Implementer:** Cyclops
- **Date:** 2026-12-22
- **PR:** #927

## A full run failed once and the failing test's name was lost

**What happened.** `bun run check` passed, then, after a docs-only commit, reported `1 fail` of 7857
tests. The command was piped into `tail -6`, so the `(fail)` line was gone. The full runs after it
were all green.

**Why.** Not established which test failed. The name was lost because only the tail of the output
was kept; `bun test` prints a failure where it happens, far above the summary.

**Cost.** Five extra full runs, and an intermittent failure that stays unidentified.

**Prevent by.** In `.claude/skills/produce-bead`, _Building_: run the gate with its output redirected
to a file and read the `(fail)` lines from that file, never through `tail` alone.

**Seen before.** as-wic0 and as-kw3x.1 (tests that fail only under a full run).
