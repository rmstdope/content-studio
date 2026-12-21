# as-5cth

## A picture rule shipped with thresholds that missed the agreed pictures

**What happened.** The rim finder was built and tested on synthetic frames of even paper. It missed
three of the pictures the navigator agreed would be cut, and cut one agreed to be left. PR #910
measured this and said so in its body, and it merged anyway; verification failed the bead.

**Why.** The agreed examples sat in `docs/ui/as-5cth-which.html` as pictures and percentages, and no
increment measured the finder against them. A synthetic even rim looks nothing like a worn one.

**Cost.** A failed verification at P0 and a second build pass.

**Prevent by.** In a plan for a rule that judges pictures or sound, the first increment's validation
runs the rule on the examples the acceptance names (read-only) and records the results. A mismatch
stops delivery; it is not a note in the pull request.

**Seen before.** Not found in `docs/retrospectives/`.
