# as-c5rc retrospective

## The Axis guard refused ordinary Bash edits

**What happened:** a Bash call that edited three files with `sed` and a Python heredoc and then ran
the tests was refused three times by the Axis content-exclusion guard: "could not safely evaluate
this call: No such file or directory (os error 2)". `git status` in the same worktree ran. The same
changes made with the Edit tool went through, after the navigator said to use it.

**Why:** not established. A guess: the guard reads relative import paths inside the command text
(`'../../../core/takeTimes'`) as files and fails when they do not resolve.

**Cost:** two questions to the navigator and about five minutes of waiting in an unattended pass.

**Prevent by:** `produce-bead`, _Building_: say that source edits are made with the Edit and Write
tools, not with `sed` or heredoc scripts in Bash.

**Seen before:** not established.

## Two Looks like tests depend on what ran before them

**What happened:** two tests of "the Looks like line on Make" in `MakeLike.test.tsx` fail when it
shares one `bun test` process with `TakesSection.test.tsx`. They do the same on main (8b7ee6c0),
and one of them failed once in `bun run test` in this bead's tree.

**Why:** not established; the two files presumably leave state on the page or in the process.

**Cost:** one extra gate run and a comparison against main.

**Prevent by:** a bug bead for the two tests, so that `MakeLike.test.tsx` takes down or isolates what
it shares (`CLAUDE.md`, _Test-driven_: a test file shares no global with another).

**Seen before:** not established.
