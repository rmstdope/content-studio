# as-9r3q: timing the music takes took a night, most of it waiting for the GPU

## Timings read up to twice as long, with nothing in the plan to tell them apart

**What happened.** The bead asks for take times measured "with nothing else using the GPU". The
verifier's studio and the navigator's dev studio each kept model workers loaded (one held 44 of the
Mac's 48 GB) and started takes during the run. Careful was killed for lack of memory, Short read
173 s where a quiet machine gives 106 s, and a Balanced run read 164 s against about 100 s with no
other model worker seen at the start of its takes. The cause of that last one is not established.
The review then found three Quickest takes that began with the GPU already at 67–70 %.

**Why.** The plan said "GPU idle before each run" but named no check. The first script looked for
other model workers only at the start of a take, then for their CPU time, and neither looks at the
GPU. Several sessions share this one GPU and none of them says when it is using it.

**Cost.** Several hours of a session, two questions to the navigator, and three further rounds of
timing.

**Prevent by.** A step in the plan of any bead that measures a local model, under _Validation_:
before each timed take, wait until `ioreg -r -d 1 -c IOAccelerator` has read a "Device
Utilization %" under 20 five times over ten seconds, and discard a take during which another
process under `uv/environments-v2/*/worker/` used CPU time. Better still, a small script in
`scripts/` that does both, so the next measurement does not write it again.

**Seen before.** No: `as-r0py.1` and `as-5wc.5` are about tests of the GPU queue.
