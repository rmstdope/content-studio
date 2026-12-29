# as-4r2o: timing the music takes met the shared GPU again

## The shared GPU was taken during a measurement

**What happened.** Take times had to be measured with nothing else on the GPU. Another session's
verification was making music and effects when the build reached the measurement. The first run,
started in a quiet moment, then had an image model start on top of it (swap went to 44 GB, and a
95 s Careful take read 443 s where later clean ones read 206 and 255 s), and was thrown away. The
second run marked a take dirty when another model process used CPU or `mflux` ran, and made it
again.

**Why.** Sessions share one GPU and none says when it is using it. The measuring scripts of the
earlier beads are not in the repository, so one was written again, in the session's scratchpad.

**Cost.** About two hours, most of it measuring and waiting.

**Prevent by.** As `as-9r3q.md` and `as-vnp7.md`: a script in `scripts/` that waits for a quiet GPU,
times takes and marks dirty ones, and a way for a session to say it holds the GPU.

**Seen before.** `as-9r3q.md`, `as-vnp7.md`.

## Careful does not fit the Mac's memory

**What happened.** With nothing else loaded, the music worker's footprint on Careful was about
47 GB of 48, so the Mac swapped and single takes of one length differed by up to a quarter.

**Why.** Not established beyond the size of the XL weights and the 4B planner.

**Cost.** The stated times cannot be closer than the scatter.

**Prevent by.** A bead to measure the worker's memory per model pair and decide whether Careful
should free the planner before it makes the sound.

**Seen before.** Not in the retrospectives.
