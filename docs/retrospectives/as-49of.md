# as-49of — retrospective

- **Implementer:** Cyclops
- **Date:** 2026-12-15
- **PR:** #818

## A new module was written over an existing one with the same name

**What happened.** The plan named a new `src/core/changes.ts`. The file already existed (the git changes of the consumer, with its test), and the new module and its test were written over both and committed. It was noticed a commit later, when the old imports failed; the new code moved to `whatChanged.ts`, and the old files were restored from `origin/main` in a following commit.
**Why.** The plan was written without listing `src/core/` for the name.
**Cost.** One extra commit and a check that `git diff origin/main -- src/core/changes.ts` is empty.
**Prevent by.** A line in `produce-bead`, _The plan_, "Files to change": for each new file, check the path is free (`git ls-files <path>`) and say so.
**Seen before.** None found.

## The content-exclusion guard failed on one compound command

**What happened.** A command that ran `sed` and then `git commit` was blocked twice with "Axis guard could not safely evaluate this call: No such file or directory". Earlier commands with `$(...)` or brace expansion were blocked as "cannot determine the file paths it accesses". After asking the user, the same steps run as separate simple commands with literal paths all passed.
**Why.** Not established; the guard could not resolve paths from a compound command.
**Cost.** A question to the user and several rewritten commands.
**Prevent by.** A note in the build section of `produce-bead` that commands under this guard use literal paths, one step each.
**Seen before.** None found.
