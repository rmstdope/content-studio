# as-pann — retrospective

## A fixed 10 ms wait in `App.test.tsx` failed one full local run

**What happened.** One `bun run check` failed on `a page that cannot read with the studio stopped >
#/changes says the studio line alone`: the page still said "Asking git…". The file passed alone and
the next full run passed. The change does not touch that page.

**Why.** `settle` in `src/ui/App.test.tsx` waits a fixed 10 ms for the failed requests to be drawn.

**Cost.** One more full check run.

**Prevent by.** In `src/ui/App.test.tsx`, replace `settle`'s fixed wait with a wait for the text the
test asserts, with a generous limit (the helper as-mp9g asks for).

**Seen before.** as-mp9g, as-828w, as-bklc, as-xmde, as-mwfn, as-cuvj, as-80yj, as-jkm2.
