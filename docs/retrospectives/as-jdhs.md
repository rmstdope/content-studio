# as-jdhs: the guard refused a sed command, and the sample had no mesh to look at

## What happened

The bead asked for a look at a humanoid's and a prop's Mesh tab. The sample project has no chosen
picture, so both tabs are closed. A hand-written seed script put placeholder takes on the boards,
with the wrong shape for `models` twice. The one-line `sed` that fixed the first was refused three
times by the Axis content-exclusion guard ("Pattern syntax error near position 89: invalid range
pattern"). The navigator had to run the check.

## Why

The guard appears to read the `sed` expression's `{}` / `[]` as a pattern of its own (not
established). The seed script was written without reading `MeshBoardSchema` first.

## Cost

Several turns, a question to the navigator, and a ten-hour wait for the answer.

## Prevent by

A sample state with a chosen picture per mesh kind (a fixture or a script beside
`test/fixtures/sample`), so a look at a Mesh tab needs no hand-made board. Edit scratch scripts
with the Edit tool, not `sed`.

## Seen before

The Axis guard is also named in as-10n5.md, as-3zxt.md, as-49of.md, as-5lyf.md and others.
