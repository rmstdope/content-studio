# Content Studio

## The project

A local, graphical tool for producing a game's content: narration (casting a voice per character
by audition on Fish Audio or ElevenLabs, and recording every line of dialog with it), music,
images, sound effects and scenes. It runs from inside a checked-out game repository (the
_consumer_, first of all RetroQuest), reads that repository's `content-studio.json`, and writes the
game's files and their metadata in place.

`docs/architecture.md` is the design: read it before changing how the tool works, and keep it up to
date in the same change when the design moves. What comes next is on the bead board.

## Work tracking

Planned work is tracked in beads (`bd`), prefix `as`; `.claude/skills/beads-workflow` carries the commands.
GitHub issues are the inbox for outside requests and bug reports only. Every bead is created
unranked and ranked later with the navigator; a bead is planned in one session and implemented in
another. Beads are the work queue; a bead that changes the design updates `docs/architecture.md`
with it.

The board syncs through the Dolt remote on `origin`, not through git. A fresh clone runs
`bd bootstrap` once (it refuses if a database already exists, so do not run `bd list` first); after
that it is `bd dolt pull` and `bd dolt push`.

## How we work

### Small increments

Work in very small steps, each one complete and useful on its own: a step leaves the tool working,
with its tests, docs and checks green. Prefer several small changes to one large one. If a step
grows, split it, and finish the part that is done.

### Test-driven

Write the test first, watch it fail, then write the code that makes it pass. This holds for bugs
too: first a test that reproduces the bug, then the fix. While hunting a bug, trace and experiment
freely; once it is pinned down, capture it in a test before fixing it.

- Every behaviour change comes with tests in a `*.test.ts` file next to the code (`bun test`).
- `src/core/` is pure, so most rules are tested there without disk, network or audio.
- Test files run side by side (`bun run test`), so one shares no file, port or global with
  another, and a component test takes its DOM down with `unregisterDom` (`test/dom.ts`).
- `src/services/` and `src/server/` are tested against temporary repositories made with
  `test/helpers.ts` (`tempRepo`, `projectJson`), never against a real consumer.
- A test makes a `content-studio-test-` folder with `tempRepo`, or `tempDir` (`test/tempDirs.ts`)
  when it starts empty: the run removes those.
- Calls to Fish Audio, ElevenLabs, Whisper and the local models go behind interfaces with fakes in
  tests; live tests are opt-in.

### Simple design

Prefer the simplest thing that works and is easy to change. Don't build for steps that have not
come yet. When a requirement is unclear, ask with the question tool (predefined answers, plus free
text when needed) instead of guessing.

## Layout

```
bin/content-studio.ts CLI: find the project file, start the server, open the browser
src/core/             pure logic: schemas, fingerprint, planner, text rules (no I/O)
src/services/         I/O: the consumer's files, Fish Audio, ElevenLabs, ffmpeg, the workers
src/server/           Bun.serve: JSON API and the UI
src/ui/               React app (TanStack Query), one stylesheet with design tokens
worker/               Python workers run with uv: Whisper, music, sound effects
scripts/schema.ts     writes schema/content-studio.schema.json, the project file's JSON Schema
test/                 helpers, the system tests (`test/system/`) and the sample project used by `bun run dev`
```

`core` decides, `services` does, `server` exposes, `ui` shows. `core` imports from none of the
others.

The UI is bundled for the browser: from `src/core` and `src/services` it may only use
`import type`, except for modules with no Node built-ins (no `node:crypto`, `node:fs`, …), or the
bundle breaks.

## Rules for the consumer repository

- Read and write only the files the project file names and the studio's own files in
  `content-studio/` (narration's cast, edits and locks, the record of the lines cleaned in the game and the originals kept for them in `content-studio/narration/`, music's
  edits, style and lock in `content-studio/music/`, images' edits, which hold the image style, the
  studio's own and never a game file, and lock in `content-studio/images/`, sound effects' edits
  and lock in `content-studio/effects/`, meshes' edits, the words written over the game's, lock and chosen pictures in `content-studio/meshes/`, and the scenes' locks, one per part with the loudness each
  scene was last measured at, in `content-studio/scenes/`), through
  `resolveInRoot` and `writeOrRefuse`; nothing outside the project root. Clips are the one exception to `writeOrRefuse` (and, when the user confirms cleaning a voice's lines in the game or putting them back, or setting the voice's level, a clip is replaced the same way, through a hidden temporary file in the clips folder and a rename): the encoder
  writes a hidden temporary file in the clips folder (through `resolveInRoot`), renamed into place
  only together with the manifest and lock update.
- Another exception, to reading and writing only the named files: the project's own
  `refresh.part` command (the game's code, named in its project file) runs in the project root
  only when the user clicks Refresh dialog on a part's page or Refresh from the game on an act's
  Music, Images or Scenes page, and so does `refresh.shared` when the user clicks Refresh from the
  game on the Stingers page, the Sound effects page or the page of an images list of no act; each
  writes what the game writes. The one shared command rewrites all of those lists alike, but each
  page reports only its own list's changes.
  After the part command, whichever page it was run from, the studio also brings the placed named
  areas and the effects of that act's images up to date in the images manifest (`areas` and
  `effects`, §8.7).
  The studio runs nothing else of the consumer's. The Scenes page writes one file of an act, the
  mix (`scenes.mix`, §8.11), and never the declarations the game writes.
- The project file itself is read, and changed in eight kinds of places only: the words that sound
  the same (`narration.generate.soundAlike.<language>`), saved from the Words that sound the same
  panel, `narration.models.fish.draft` / `final`, moved from `s1` to `s2.1-pro` when the user
  confirms the retirement banner, `narration.models.fish.audition` / `draft` / `final`, saved from
  the Models panel on Setup, `narration.models.elevenlabs.audition` / `draft` / `final` and
  `narration.generate.elevenlabs`, saved from that panel's ElevenLabs rows,
  `music.model`, saved from the Music row of the same panel,
  `images.model`, saved from the Images row of the same panel,
  `effects.model`, saved from the Sound effects row of the same panel, and one setting at a time
  of those the Settings page changes (`EDITABLE` in `src/core/settingsEdit.ts`, §5). Each save
  writes the whole file again in its own indentation and line endings (a hand-compacted object is
  written out).
- The studio also reads the lettering file an image of a game list names (`lettering.file`, inside
  the project), to lay the name on the chosen take; it writes nothing of it (§8.7).
- The studio also reads the motion renderer the project names (`images.motion`) and what it
  imports, all inside the project root, and bundles it in memory for the browser; it writes nothing
  of it (§8.7, the Movement job).
- The images manifest is the studio's to write beyond the chosen takes in one way: an image's entry
  gains `areas`, the boxes placed for the game's named areas as fractions of the picture (each with
  its point as `mark` when it has one), written in the
  same save as the box and on Refresh from the game; the entry keeps its other fields as they were.
  Likewise `effects`, the effects the user put in the game for the image with their settings
  and, where drawn, the spot each plays inside (only a shape drawn in the studio, and not for an effect the renderer says the game cannot move) and, with a spot, its `mark`, where its light comes from (§8.7, the Movement job), written in the same save as the change, on choosing a take and on Refresh from the game.
  And `zoom`, the image's slow zoom as `{ seconds, percent }` (`null` for none, no key when nothing is saved), written the same way.
- An image of a list of no act may name, with `saveTo`, the `.png` or JPEG file in the project root its
  chosen take is saved as, instead of in the clips folder and the manifest. The studio writes,
  moves (on Move it, Move N pictures or choosing another take) and deletes (on Un-choose) that file,
  through `resolveInRoot` and never through a link out of the root, and replaces a file there that
  it did not save only when the user says so. It records what it saved, and its hash, in the lock.
- Never run git commands that change the consumer (`add`, `commit`, `push`, `checkout`). The user
  commits; the studio at most reads `git status`.
- The game reads `manifest.json`: keep its format exactly. For images that includes a chosen
  patch's `<image>.<patch>.png` in the clips folder and `patches` under the image's entry, which
  only add to the format. The studio's own state goes in the lock
  file and in the studio folder `content-studio/` beside the project file (a fixed name): its
  `.gitignore`, written at start when missing, keeps out `content-studio/cache/`, which holds the
  rest (the sound effects' takes in `content-studio/cache/effect-boards/` and
  `content-studio/cache/effect-takes/`, the cleaned copies made for hearing a voice's clean-up in
  `content-studio/cache/cleaned/`, and the person's own settings, the Fish
  tier and the take fade, in `content-studio/cache/settings.json`, never in the project file, and how long
  image takes took on this computer in `content-studio/cache/take-times.json`, and the worn edges found
  on take pictures in `content-studio/cache/worn-rims.json`).
- Write JSON with stable key order and small diffs (`formatLock` for narration's locks, `formatEntriesPerLine` for the
  scenes', `formatMusicLock` and `formatBriefs` for music's, `formatImageLock` and
  `formatImageEdits` for images', `formatEffectLock` for effects', `formatEntriesPerLine` for meshes').
- Never delete clips without the user confirming it in the UI; through the MCP, the same steps are done only on a call with `confirmed: true`, which the agent sets once the person has agreed.
- Only changes from the studio's own page are accepted (the Origin check on every POST, PUT, PATCH and DELETE route); the one exception is `POST /mcp` (an agent's MCP client, which is no browser and sends no Origin), which carries changes only by calling the studio's own routes for the steps its registry lists, with the same checks as the page, and refuses any Origin that is not the studio's own, so no web page can reach it (§9).

## Commands

```sh
bun install
bun test               # all tests, one file after another
bun run test           # all tests in parallel worker processes, as CI runs them
bun run typecheck      # tsc --noEmit
bun run format         # prettier --write; format:check is what CI runs
bun run check          # format:check, typecheck and tests: run before every commit
bun run dev            # the studio on test/fixtures/sample, reloading on changes
content-studio --dev   # in a consumer repository, reloading on changes (after `bun link`)
bun run schema         # write schema/content-studio.schema.json again after changing the schema
```

`bun install` points `core.hooksPath` at this repository's `.beads/hooks`. The pre-commit hook there
runs beads' step and then formats the staged files with prettier (`scripts/format-staged.ts`), so
there is no need to run prettier before a commit. Unstaged changes stay unstaged. After
`git commit <paths>` has had to format something, it asks you to commit again.

## Code conventions

- TypeScript strict, no `any`: use precise types, `unknown` with narrowing, or zod.
- Validate every file read from the consumer with a zod schema in `src/core/`; report problems with
  their file and JSON path (`Problem`) instead of throwing.
- Every exported function, type and component has a `/** … */` doc comment saying what it is for.
- Prettier formats everything (`.prettierrc.json`); don't hand-format.
- Match the surrounding code: naming, comment density and idiom.
- UI copy is plain and specific; colours come from the tokens in `src/ui/styles.css`.

## Before every commit

`bun run check` passes (CI runs the same checks on every pull request and on `main`), new behaviour
has tests, and `docs/architecture.md` matches what was built. A change to a file's format changes
`docs/project-files.md` too: `src/core/projectFiles.test.ts` fails when a field of a schema is
missing from it (a new file needs its own entry there). Work on a branch, not on `main`.

## Producer review

Nothing merges red. Before delivery, a producer obtains and addresses one independent, full review
of the complete diff and bead. If its changes are substantial enough to make another review useful,
the producer chooses the right follow-up scope and obtains it; minor, self-contained answers need
not create a review loop. Unresolved findings, a red or missing check, or a reviewer that cannot
produce a usable result go to a person. Whether the navigator also takes part in the plan, the
review or the merge is `navigator_gates` in `.cerebro/project.conf`; absent means none.

How the review is done here:

1. A fresh sub-agent reviews the whole diff of the pull request against `main`. Give it the pull
   request and this file, not your own conclusions, so its reading is not anchored on yours. Ask
   for correctness bugs first, then breaches of the rules in this file (tests, design, the consumer
   rules), then simplifications.
2. Address every finding: fix it (test first, as always), or answer it with why it stays as it is.
   No finding is left without an answer.
3. Report the findings and what was done with each in the pull request.
