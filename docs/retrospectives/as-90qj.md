# as-90qj — Choosing how a copied picture fits

## The Axis guard refused shell commands that wrote files with heredocs

**What happened:** A shell command that wrote source files of the bead with heredocs and an inline
Python script was refused twice ("Unsupported or malformed shell syntax ... Do not try to work
around this block"), while similar commands earlier in the same session had run. The build stopped
until the navigator allowed the Write and Edit tools instead. Both review agents met the guard too.
**Why:** not established.
**Cost:** a question to the navigator and one long command sent twice; the follow-up review could
not run its check that the new tests fail without the fix.
**Prevent by:** a line in `.cerebro/traps.md`: write and edit files with the Write and Edit tools,
not with shell heredocs.
**Seen before:** no.

## Component tests of the make-like line fail now and then

**What happened:** `MakeLike.test.tsx` "turns Make off with a red line when the picked image cannot
be read" failed once in a full parallel run and passed on the next. `bun test --rerun-each` on
that file fails about one test in ten, with or without this bead's change to the picker window.
**Why:** not established.
**Cost:** several extra full test runs.
**Prevent by:** a bug bead for the file's waits.
**Seen before:** no.
