# as-t4pf

## One unnamed test failure in `bun run check`, not seen again

**What happened:** After rebasing on main, `bun run check` reported 8877 pass, 1 fail. The next
`bun run check` and four `bun run test` runs passed. The failing test's name is unknown.

**Why:** Not established. The producer piped the run through `tail -30`, which cut the `(fail)`
line off; the last lines were only error output that tests also print when they pass.

**Cost:** Five extra full runs, and a flaky test that nobody can yet name.

**Prevent by:** Sending the gate's output to a file and reading `(fail)` lines from it
(`produce-bead`, _Building_), never through `tail`.

**Seen before:** not checked by name, since there is none to search for.
