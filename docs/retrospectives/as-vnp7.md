# as-vnp7: a 50-step take could pass ACE-Step's own limit, and timing it waited hours for the GPU

## ACE-Step gives a take up after 600 s

**What happened.** The first timing take at 50 steps failed with "Music generation timed out after
600 seconds". The studio allows its worker 30 minutes, but ACE-Step has its own, shorter limit
(`ACESTEP_GENERATION_TIMEOUT`).

**Why.** The bead and the change were about the number of steps; no take had come near the library's
limit at 8.

**Cost.** One lost take; found before it reached a person.

**Prevent by.** Fixed here: the studio passes its own limit to the worker. When a change makes a
local model work much longer, run one real take before opening the pull request.

**Seen before.** No.

## The shared GPU was busy for hours

**What happened.** Another session's picture trial and a studio making pictures kept the GPU busy
from about 12:50 to past 15:20. A first set of three takes, on a machine that had not settled, read
573, 368 and 197 s; on a quiet one they read 172, 196 and 199 s.

**Why.** Sessions share one GPU and none says when it is using it.

**Cost.** About four hours of waiting and a second run.

**Prevent by.** As `as-9r3q.md`: a script in `scripts/` that waits for a quiet GPU and times takes,
and a way for a session to say it holds the GPU. Also ask the navigator for a quiet time at the
start, not after hours of waiting.

**Seen before.** Yes: `as-9r3q.md`.
