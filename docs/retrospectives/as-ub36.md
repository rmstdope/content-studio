# as-ub36

## The Axis guard blocked a `cd` + `sed` + test command

**What happened:** a single Bash call that changed directory, added an import with `sed -i` and ran
`bun test` through a pipe was blocked twice with "Axis guard could not safely evaluate this call: No
such file or directory (os error 2)". The same change made with the Edit tool, and the test run as
a command of its own, went through after the navigator said to work in smaller steps.

**Why:** not established. The guard appears unable to resolve paths in a compound command.

**Cost:** a question to the navigator and about 12 minutes of waiting.

**Prevent by:** a line in `.cerebro/traps.md`: change files with Edit or Write, never `sed -i` or a
heredoc, and run one simple command per Bash call.

**Seen before:** `docs/retrospectives/as-c5rc.md`, `as-49of.md`, `as-rk4t.md`, among others that
name the Axis guard.
