# as-4he6

## A test passed locally because the upscaler's weights are installed, and was red in CI

**What happened.** `bun run check` passed at the reviewed head; CI's Test job failed twice on the
new `while Bring all runs` test in `src/services/imageUpscale.test.ts` (`missing` for `bringing`),
and `ship` sent the pull request back.

**Why.** The test's studio injected a fake `Upscaler` but no `upscalerDir`, so the view asked
`~/.cache/realesrgan` whether the weights were there. This computer has them; CI does not.

**Cost.** One trip through `ship` and a second producer pass.

**Prevent by.** A test studio that takes a fake upscaler also passes its own `upscalerDir`, as
`src/services/imageTakes.test.ts` does. A check could run the suite with `HOME` set to an empty
folder (`HOME=<empty> bun run test` reproduces this), or `createImageTakes` could require the folder
along with a fake upscaler.

**Seen before.** as-20xz (passed locally, red in CI, on what the computer had).
