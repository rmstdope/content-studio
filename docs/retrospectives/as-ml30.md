# as-ml30

## The level slider's debounce test failed once in the parallel gate

**What happened:** `bun run check` failed on one test unrelated to the change,
`src/ui/features/effects/EffectLevel.test.tsx`, "saves half a second after the last arrow key
press": a save had already been made 200 ms before the delay was up (expected 0 level calls, got 1).
The file passed alone (21 of 21), and the next full `bun run check` at the same head was green.

**Why:** not established. The test waits in real time with a 200 ms margin, so a busy machine
running the test files side by side can plausibly overrun it.

**Cost:** one more full gate run.

**Prevent by:** in `EffectLevel.test.tsx`, drive the debounce with a fake clock instead of
`settle(LEVEL_SAVE_DELAY_MS - 200)`.

**Seen before:** no retrospective names it.
