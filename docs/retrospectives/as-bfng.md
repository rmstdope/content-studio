# as-bfng — retrospective

- **Implementer:** Wolverine
- **Date:** 2026-12-16
- **PR:** #839

## A test of two presses at once passed locally and was red in CI, and the fix behind it was incomplete

**What happened.** `bun run check` passed at the reviewed head; CI's Test job failed twice on
`runs one measure when two presses arrive together` (two starts accepted, one expected). The bead
came back from `ship`.
**Why.** The test only started two calls with `Promise.all` and let the disk decide their order.
`startMeasure` reserved the act after two file reads, so on CI the first measure finished before
the second call reached its check. A real race, which the local order never showed.
**Cost.** One return from shipping and a second producer pass.
**Prevent by.** A test of a concurrency rule holds one call at a named point (here an injected
`load`) until the other has done what would break it, rather than relying on `Promise.all`; the
review sub-agent's checklist could ask for that of any "arrive together" test.
**Seen before.** as-1j7k and as-l00 (green locally, red in CI, on ordering).
