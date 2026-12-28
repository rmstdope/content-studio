# as-6lvp: retrospective

## An opening-screen test failed once under the full check

**What happened:** One `bun run check` reported 8863 pass, 1 fail: `the studio page while a project
opens > shows the failed step, and starts over on Try again` (`src/ui/components/OpeningView.test.tsx`).
The change did not touch it. The next full check passed.

**Why:** Not established. Only seen in the run of all test files, with the machine busy.

**Cost:** One extra full check, about a minute.

**Prevent by:** A Testing bead on `OpeningView.test.tsx` if it is seen again: find what that test
waits for and make it wait for the state itself.

**Seen before:** No retrospective names this test.
