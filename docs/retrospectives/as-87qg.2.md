# A hook after an early return blanked the studio, past tests and two reviews

## What happened

as-87qg.2 (#950) added `useSavingImagePatchLike` to `PatchWorkbench` below the
`if (!take) return`. Choosing or un-choosing an image's first take on an image with patches then
threw React error 310 or 300 and emptied the whole page. The typecheck, the component tests, a cold
review and a follow-up review all passed; verification found it.

## Why

The hook was written next to the line that uses its value, far below the early return. Every
component test rendered one state (with a take, or without) and none went from one to the other, so
the hook count never changed within a mounted component. Nothing checks the rules of hooks: the
repository has no lint step.

## Cost

A failed verification, a second producer pass and a second pull request (#957).

## Prevent by

Adding `eslint-plugin-react-hooks` (`react-hooks/rules-of-hooks`) on `src/ui/` to `bun run check`,
which reports a hook after a return without any test.

## Seen before

No earlier retrospective names it.
