# as-f2ry — retrospective

- **Implementer:** Wolverine
- **Date:** 2027-01-02
- **PR:** #1118

## A cancel test in meshTakes.test.ts fails now and then, on main too

**What happened.** `bun test src/services/meshTakes.test.ts`, run alone, failed once on the branch
in "turning a humanoid that faces the wrong way > leaves the first take chosen when cancelled,
with nothing made" (expected `false`, received `true`). The same test failed in one of six runs of
the file on `main` at 88ded108, and once of eight runs of that test alone. `bun run check` passed.
**Why.** Not established.
**Cost.** A few minutes telling it apart from this change.
**Prevent by.** A bead that makes that test wait for the cancel it asserts, or finds why it cannot.
**Seen before.** None found.
