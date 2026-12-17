# as-bypv — retrospective

- **Implementer:** Storm (the rework; the first build shipped in #863)
- **Date:** 2026-12-17
- **PR:** #867

## Verification failed on a narrow layout that every test and the review had passed

**What happened.** In a 600 px window the blue line's ring stood alone above its words, against the
acceptance's "Narrow window. The line's words wrap beside the ring." #863 was green and reviewed;
the verifier found it in the running studio.
**Why.** The new line reused `.notice`, and `@container panel (max-width: 720px)` in
`src/ui/styles.css` turns every `.notice` into a column. The component tests run without the
stylesheet, so nothing showed it.
**Cost.** A failed verification, and a second build, review and merge for twelve lines of CSS.
**Prevent by.** In `.claude/skills/produce-bead`, _Building_: when the acceptance names a narrow
window, look at the new markup with the real stylesheet at that width in a browser before the pull
request.
**Seen before.** none found.
