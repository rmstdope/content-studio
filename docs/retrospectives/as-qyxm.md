# as-qyxm — retrospective

- **Implementer:** Storm
- **Date:** 2026-12-17
- **PR:** #875

## A note meant to be small and faint showed at full size and colour

**What happened.** The line about takes not shown was given `className="faint small"`, but rendered
at 14px in the full text colour. Tests and review passed; verification failed the bead on it.

**Why.** `src/ui/styles.css` styles `.faint` and `.small` only inside some parents (`.take`,
`.track-in-game` and a few others). The class names read as if they were global.

**Cost.** A failed verification and a second pull request (#875).

**Prevent by.** A general rule in `src/ui/styles.css` for an element with both classes, or an entry
in `.cerebro/traps.md`: a new note sets its colour and size on its own selector, with a style test.

**Seen before.** as-ui4 and as-evwv, per the verification report on as-qyxm; no earlier file here
names it.
