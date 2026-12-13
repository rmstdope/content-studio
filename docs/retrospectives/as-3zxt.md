# as-3zxt — retrospective

- **Implementer:** Rogue
- **Date:** 2026-12-13
- **PR:** #793

## The fix was built and reviewed against a main that had already changed its premise

**What happened.** The first build handled the take actions' "not running" line. While it was being
built, as-rjwx (#790) merged and made every request of the page say that line. Nothing between the
startup fetch and the review looked at main again; the cold read found the conflict.
**Why.** The producer skill fetches at the start and again only at merging time, and the bead's
claim (every page) was one another bead was widening at the same time.
**Cost.** A redesign (the signal moved into `fetchStudio`), about twenty more files and a second
full review.
**Prevent by.** A step in `produce-bead` _Building_: `git fetch` and
`git log HEAD..origin/<default>` before the pull request is opened, and read what touched the same
files.
**Seen before.** none found

## The content-exclusion guard could not evaluate a `sed` command

**What happened.** A `sed -i` whose replacement spanned two lines, chained with format, typecheck
and tests, was blocked twice with "Axis guard could not safely evaluate this call: No such file or
directory (os error 2)". It says not to work around it, so the run stopped on a question; the
navigator chose the Edit tool.
**Why.** not established
**Cost.** About 26 minutes waiting for an answer.
**Prevent by.** Edit files with the Edit tool, never with `sed -i`.
**Seen before.** none found for this message
