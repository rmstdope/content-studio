# as-qyxm: a failing DOM assertion was reported as a pass

## What happened

In `src/ui/features/images/ImagesView.test.tsx`, `expect(page.querySelector('.history-popover')).toBeNull()`
ran while the element existed. Run alone (`-t`), the test failed. Run with the whole file (bun 1.4.2),
it took 10 s, and both the summary ("115 pass, 0 fail") and the JUnit report counted it as passed.

## Why

Not established. The 10 s suggests bun was formatting the happy-dom element for the failure message
and passed the test's time limit on the way; why that ends as a pass is unknown.

## Cost

About a dozen tool calls, and nearly a test that guarded nothing: it only showed because the fix was
taken out to see the test fail.

## Prevent by

In component tests, assert a boolean for absence (`expect(x !== null).toBe(false)`), and see each new
test fail with the fix removed, in the whole file. A step or a lint for Sage to weigh: existing
`toBeNull()` assertions on elements may be passing the same way.

## Seen before

`docs/retrospectives/as-7pd8.md`: the same formatting of a happy-dom element made a run look hung, and it
proposed this as a line in `.cerebro/traps.md`, which is still empty. New here: the run can end and
count the failing test as passed.
