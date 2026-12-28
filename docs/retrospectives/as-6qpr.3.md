# as-6qpr.3 — retrospective

- **Implementer:** Cyclops
- **Date:** 2026-12-28
- **PR:** #1033

## The Axis guard hook failed or blocked ordinary commands

**What happened.** Twice the PostToolUse hook answered an ordinary `cat`/`grep` of source files with
"Axis guard could not verify this output. It cannot redact output in this client." A command using
`$(which mflux-generate-flux2)` was blocked because its paths could not be worked out, and the
review sub-agent reported the guard failing on an export command with "Cannot open repo
…/.cerebro/cerebro/.cerebro/cerebro: No such file or directory", so it skipped two probe tests.

**Why.** Not established.

**Cost.** One command rewritten; the reviewer left a finding unreproduced (the builder's test
reproduced it).

**Prevent by.** Tools Support looking at the guard's log
(`~/.copilot/logs/axis-copilot-guard/decisions.jsonl`), in particular the doubled
`.cerebro/cerebro` path in a worktree.

**Seen before.** as-10n5, as-3zxt, as-49of and others under `docs/retrospectives/` mention the guard.
