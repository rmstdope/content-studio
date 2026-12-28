# as-elhb — retrospective

- **Implementer:** Wolverine
- **Date:** 2026-12-28
- **PR:** #1012

## The Axis guard stopped the producer reproducing a bug about the sample's env file

**What happened.** The bead's steps start with a key in `test/fixtures/sample/.env`. A command that
wrote a fake key there was refused: "Files matching `.env` are excluded on every machine by the
`secrets` group." The bug was reproduced instead with a fake key exported in the environment and
Fish's address blocked by a `bun test --preload` file, which gave the same two failures.

**Why.** The guard excludes every `.env` file from an agent, a fake one in a test fixture included,
and cannot be overridden by user config.

**Cost.** One refused command, and the bead's acceptance is proven only on a temporary folder
(`test/sample.test.ts`): a person has to run the case with the real file.

**Prevent by.** `.claude/skills/write-bead/SKILL.md`: a bead whose acceptance needs a `.env` file
says that the check of it is a person's, or words it so a temporary folder's test can prove it.

**Seen before.** The guard refusing commands for other reasons: `as-op8g`, `as-ts0c`, `as-49of`,
`as-3zxt`, `as-k3uf`, `as-5lyf`. Refusing a `.env` file: none found.
