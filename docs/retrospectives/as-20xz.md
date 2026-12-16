# as-20xz: the format check's faster CLI

## A test that reads prettier's output passed locally and failed in CI

**What happened.** `test/formatCheck.test.ts` looked for `[warn] <path>` in prettier's output.
It passed the gate and was red in CI's Test job: under `GITHUB_ACTIONS`, prettier colours `[warn]`
even into a pipe.

**Why.** The test matched a tool's human-readable output without stripping colour codes.

**Cost.** One red CI run, a fix commit and a follow-up wait. The review found it too.

**Prevent by.** A test that reads a spawned tool's output passes it through `Bun.stripANSI`.
`FORCE_COLOR=1 bun test <file>` reproduces the CI case locally.

**Seen before.** No.

## The bead's speed measurement did not carry over to CI

**What happened.** The bead measured the faster checker at 6 s against 73 s on an 18-core Mac and
expected the CI step to drop well under 18 s. On the runner the switch alone took 16 s; the step
met the acceptance only once CI restored the checker's cache.

**Why.** The new CLI spends more CPU time in total (about 35 s against 12 s here) and buys wall time
with cores, which the runner has few of.

**Cost.** One CI round, and a second review for the cache step.

**Prevent by.** When a bead's acceptance is a CI timing, measure it on a pull request run before
asking for review.

**Seen before.** No.
