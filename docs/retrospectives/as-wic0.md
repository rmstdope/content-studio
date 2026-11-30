# as-wic0 — Dependabot #764 red on a flaky music spending test

## The review could not be posted on the pull request

**What happened:** `gh pr comment 764` and the REST call
`gh api repos/rmstdope/content-studio/issues/764/comments` both failed with
"Unauthorized: As an Enterprise Managed User, you cannot access this content" (403). Reads
(`gh pr view`, `gh pr checkout`, `gh run view`) and `git push` worked. The review went to the
bead's notes only.

**Why:** not established. The `gh` token on this machine belongs to an Enterprise Managed User
account, and the enterprise blocks it from writing to a repository outside the enterprise.
`git push` succeeds because it goes through Git Credential Manager with other credentials.

**Cost:** two failed calls. The pull request has no posted review, which _Producer review_ in
`CLAUDE.md` asks for, and `ship`'s `gh pr merge` may meet the same refusal.

**Prevent by:** a check in `scripts/prepare-worktree` (or the launcher) that the `gh` account can
write to the repository, for example `gh api repos/<owner>/<repo> --jq .permissions.push`, before
a producer is started.

**Seen before:** nothing like it in `docs/retrospectives/`.
