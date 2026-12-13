# as-op8g

## The Axis guard refused a command because of a broken tracked symlink

**What happened:** to see whether a failing test also failed on `main`, a command that exported
`origin/main` into the scratchpad and linked the worktree's `node_modules` there was refused twice:
first for using a shell variable (`d=…`), then, rewritten with literal paths, with "Axis guard could
not safely evaluate this call: Broken symlink: <worktree>/.github/agents/bugfixer.agent.md", and the
guard said not to work around it. The comparison was not made.

**Why:** the link is tracked and its target is gone. The main checkout's `git status` at the start of
the session showed `.claude/agents/bugfixer.md` and `.github/agents/bugfixer.agent.md` deleted there
and not committed, so presumably the cerebro version in use no longer ships that agent. Why this one
command made the guard walk the link: not established.

**Cost:** two refused calls; one check left undone.

**Prevent by:** committing the removal of `.claude/agents/bugfixer.md` and
`.github/agents/bugfixer.agent.md` (the navigator's: not part of this bead).

**Seen before:** as-3zxt and as-k3uf record the guard refusing commands, for other reasons.
