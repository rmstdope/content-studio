# as-5lyf — retrospective

- **Implementer:** Wolverine
- **Date:** 2026-12-16
- **PR:** #835

## A bead was split into children while its producer was building it

**What happened.** as-5lyf was claimed and launched as one task. At about 00:13 it was split into six
children and became an epic, one child going to another producer. The builder had by then planned
and edited that child's file, and learned of the split from a message.

**Why.** Not established: the split at ranking ran while the bead was already claimed.

**Cost.** One reverted change, and a delivery `ship` cannot do: it closes the claimed bead, which is
now an epic with another producer's child open, so the producer merged and closed the children.

**Prevent by.** The orchestrator's split step: do not split a bead that is `in_progress`, or ask its
producer first.

**Seen before.** None found.

## The Axis guard could not evaluate a `sed` pattern

**What happened.** A `sed -i` adding a debug line to a test was refused twice with `Pattern syntax
error near position 145: invalid range pattern`; nothing in it touched an excluded file.

**Why.** Not established.

**Cost.** A few minutes: the test was diagnosed with a fuller assertion instead.

**Prevent by.** Report to Tools Support with `~/.copilot/logs/axis-copilot-guard/decisions.jsonl`.

**Seen before.** None found.
