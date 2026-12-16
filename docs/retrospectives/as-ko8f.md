# as-ko8f: the reviewer's scratch worktree could not be removed

## What happened

The review sub-agent for PR #854 made a detached worktree at
`/private/tmp/claude-501/s/635006745422/scratchpad/wt` to run the tests at the reviewed head.
A content-exclusion guard on this machine then refused `git worktree remove` because it touches
the repository's hooks folder. The worktree stayed registered in the checkout.

## Why

The sub-agent started in the main checkout, which was on `main`, not at the head in its packet.
Why the guard reads removing a scratch worktree as touching the hooks folder is not established.

## Cost

A leftover worktree registration that the navigator has to remove by hand.

## Prevent by

A step in `.cerebro/cerebro/agents/review-subagent.md` saying which tree to run tests in (the
producer's `.cerebro/worktrees/<id>`), so a review never makes a worktree of its own.

## Seen before

Not checked against earlier retrospectives.
