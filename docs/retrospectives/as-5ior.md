# as-5ior — retrospective

- **Implementer:** Cyclops
- **Date:** 2026-12-27
- **PR:** #1002

## A green gate, and an unreadable takes folder still listed no takes

**What happened.** The plan moved every failed read to one catch-all, and the gate was green. The
review then made `content-studio/cache/spending.json` and the takes folders unreadable: they
answered 200, as a damaged record or an empty list. The first fix (make `readJson` throw for any
file it may not read) passed all tests and broke three things the next review found: a cached
rejection in `wornTrim.ts`, saves losing their reason, and a refresh throwing after the game's
command had run.

**Why.** The plan assumed an unreadable file throws; `readJson` reports it as a problem and
`Bun.file().exists()` as absent. The server test accepted any answer that was not a 500. The first
fix changed a function with about 80 callers without reading them.

**Cost.** Two rounds of fixes and a second review.

**Prevent by.** A plan for how a failure is shown lists, per failing path the acceptance names, what
the code does today, proven by a test that fails: here `chmod 000` on that one file and the answer
read back, never "any 500 is well formed".

**Seen before.** None found.
