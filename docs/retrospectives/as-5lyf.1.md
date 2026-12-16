# as-5lyf.1 — retrospective

- **Implementer:** Rogue
- **Date:** 2026-12-16
- **PR:** #834

## CI failed on a music server test the change did not touch

**What happened.** CI run 49682977428 (attempt 1) failed one test, `src/server/music.test.ts`
"stops waiting takes from the studio's own page only, and says what is making":
`undefined is not an object (evaluating 'summary.hall.takes')`. The same head passed on a re-run,
and the test passed 100 times in a row locally (`--rerun-each 100`).
**Why.** Not reproduced. From reading the test: it asks `/api/music/making` right after making two
takes with a fake model, and expects them still to be making; nothing holds the fake back.
**Cost.** One CI re-run.
**Prevent by.** In `src/server/music.test.ts`, hold the fake generator until the summary has been
asked, then release it.
**Seen before.** none found.
