# as-qyxm: a note meant to be small and faint showed at full size and colour

## What happened

The line about takes not shown was given `className="faint small"`, but rendered at 14px in the
full text colour. The build's tests and review passed; verification failed the bead on it.

## Why

`src/ui/styles.css` styles `.faint` and `.small` only inside some parents (`.take`,
`.track-in-game` and a few others). The class names read as if they were global.

## Cost

A failed verification and a second pull request (#875). The verification report says the same trap
sent as-ui4 and as-evwv back.

## Prevent by

A general rule in `src/ui/styles.css` for an element with both classes, or an entry in
`.cerebro/traps.md`: a new note sets its own colour and size on its own selector, with a style test.

## Seen before

as-ui4 and as-evwv, per the verification report on as-qyxm. No earlier file here names it.
