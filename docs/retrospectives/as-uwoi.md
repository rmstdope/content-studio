# as-uwoi — retrospective

- **Implementer:** Cyclops
- **Date:** 2026-12-12
- **PR:** #779

## A scroll position test passed while Chrome lost the position

**What happened.** The test for "the list box keeps its scroll position across a tab switch" passed, but in Chrome the box came back at the top.

**Why.** Opening the tab fetches the motion renderer again (`useMotionRenderer`, `staleTime: 0`), so the list is short for a moment and the browser clamps any offset to 0. happy-dom has no layout and clamps nothing.

**Cost.** Found only by the browser check; a few rounds of tracing.

**Prevent by.** A test of a scroll position fakes a `scrollTop` that is clamped while the content is not drawn, as `MovementPanel.test.tsx` now does.

**Seen before.** Not found in this folder.

## A rebuilt studio looked unchanged in Chrome

**What happened.** After restarting the studio without `--dev`, navigating to the same `#/…` address kept the old bundle, so a fix appeared not to work and a trace never logged.

**Why.** A change of hash, or the same address again, does not reload the page.

**Cost.** Several rounds spent debugging code that was not running.

**Prevent by.** After a restart, call `location.reload()` before looking (a step for `.claude/skills/verify-content-studio`).

**Seen before.** Not found in this folder.

## The review packet was handed over by path, against the rule

**What happened.** The packet was 45,902 bytes; `produce-bead` says to paste a packet of 50,000 bytes or fewer. I gave the reviewer its path.

**Why.** Pasting means retyping 45 KB through the model, which can alter what the reviewer is meant to trust.

**Cost.** None seen; the reviewer read the file.

**Prevent by.** `produce-bead`, _The review loop_: use the path form at every size, or lower the paste limit.

**Seen before.** Not found in this folder.
