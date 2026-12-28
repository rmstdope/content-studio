# as-xiai — retrospective

- **Implementer:** Rogue
- **Date:** 2026-12-28
- **PR:** #1011

## Fixing the status code on the page left the server's own answers unnamed

**What happened.** The first fix handled a 500 in `fetchStudio` and passed the gate. Review then made
game lists and locks unreadable and sent changes: they answered 404, or a fixed sentence such as
"The music lock could not be read.". Two follow-up reviews found more of the same, and a defect in
the first repair (any 404 blamed any unreadable file).

**Why.** The bead's example fails with a 500, and only that path was tested. The change routes were
never walked with files unreadable, as `server/readFailed.test.ts` walks the reads.

**Cost.** Three review rounds.

**Prevent by.** For an acceptance that says "any action fails because a file cannot be read", list
the files each change route reads and add a row per file to the `CHANGES` table in
`server/readFailed.test.ts` before writing the fix.

**Seen before.** `docs/retrospectives/as-5ior.md`: the same, for reads.
