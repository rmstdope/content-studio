# as-qbbd.1 — retrospective

- **Implementer:** Cyclops
- **Date:** 2026-12-30
- **PR:** #1050

## The PC's model worker was merged without ever running

**What happened.** The bead adds a diffusers worker for an NVIDIA card. The machine that built it
is a Mac, and the producer meant to try the worker's logic there on PyTorch's MPS device, against a
scratch copy of the model made of symlinks to the Hugging Face cache. The Axis guard refused the
command ("Broken symlink: .../scratchpad/model/text_encoder/model-00001-of-00002.safetensors"), and
says not to work around a failure of its own. The navigator then chose to merge without a run on
the PC.

**Why.** The bead's acceptance needs hardware no producer has (a run, and a time measured on the
PC), and nothing in the bead or its plan said how or when that would happen until delivery. Why the
guard judged the symlink broken was not established.

**Cost.** No local trial; the worker and three time figures shipped unverified; a follow-up bead
(as-wr82).

**Prevent by.** In `produce-bead`, _The plan_, item 7 (Validation): when a check needs hardware the
producer does not have, ask the navigator for it when the plan is written, not after the review.

**Seen before.** as-qbbd.4 is the sibling PC bead (CI's Linux against a Mac); for the guard and a
broken symlink, as-op8g.
