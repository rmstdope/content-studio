# Content Studio — Architecture

Content Studio is a local, graphical tool for producing a game's audio. It is started from inside a
checked-out game repository (the _consumer_), reads that repository's project file, and writes
voice files and their metadata **in place**. Committing and pushing is left to the user.

The first workspace is **Narration**: casting a voice for every character by audition, and
recording every line of dialog with the cast voice, regenerating only what is missing or out of
date. The second is **Music** (§8.5): looping background tracks and short stingers, each
chosen by audition from takes generated locally with ACE-Step. Sound effects (§8.8–§8.10) are built
on the same foundation.

The first consumer is RetroQuest, whose current Python tooling (`tts/fish_tts.py`,
`tts/narrate.py`) this tool replaces.

---

## 1. Goals and non-goals

**Goals**

- One command, run from the consumer repo root, opens the studio: `content-studio`.
- Everything the tool needs to know about the game is in one project file in the consumer repo.
- Work on one _part_ (RetroQuest: an act) at a time.
- A character is identified by its name across the whole project: the same name in different
  parts is the same character with the same voice. Different voices need different names
  (`narrator-act1`, `narrator-act2`).
- Cast voices by audition: keyword search on Fish Audio, then listening, dropping and
  shortlisting, and casting one of the shortlist.
- Generate narration for one character or the whole part: missing clips are recorded, clips whose
  inputs changed are re-recorded, clips whose line left the script are removed.
- Output stays compatible with what the game already reads (`manifest.json` with word timings).
- Never touch git beyond reading `git status` to show what changed.
- Make the game's sound effects: the list and the studio's own descriptions (§8.9), the models
  (§8.8) and the takes, made, compared and chosen, looping ones seamless (§8.10; §12 decision 9).

**Non-goals (for now)**

- Editing dialog text. The dialog comes from the game (RetroQuest extracts it by playing the golden
  path through the engine); the studio only reads it. Per-line _delivery cues_ are editable.
- Hosting, multi-user, or remote use. It is a localhost tool for one developer.
- Deciding where a track plays. The game decides which track a room or region plays, and when a
  stinger sounds; the studio makes the tracks it lists.

---

## 2. How it runs

```
retroquest/                      ← user runs `content-studio` here
├── content-studio.json          ← project file (committed)
├── .env                         ← FISH_AUDIO_API_KEY (gitignored, already exists)
├── content-studio/              ← the studio folder: its .gitignore (written at start if missing) keeps cache/ out
│   └── cache/                   ← tool state: takes (narration's and music's), auditions, ruled-out voices, what was heard, settings
│   └── narration/               ← cast.json (the cast), act1.edits.json (an act's cues), act1.lock.json (what its clips were made from)
│   └── music/                   ← edits.json (the studio's changes to the tracks), style.json (the music style), lock.json (the chosen take of each track)
│   └── images/                  ← edits.json (the style and the studio's changes to the images), lock.json (the chosen take of each image)
│   └── effects/                 ← edits.json (the studio's rewordings of the sound effects), lock.json (the chosen take of each effect)
│   └── scenes/                  ← act1.lock.json (the loudness each of an act's scenes was last measured at)
├── tts/act1/
│   ├── script.json              ← dialog resource (read)
│   └── music.json               ← the act's loops, from the game (read; built, §8.5)
├── tts/stingers.json            ← the game's stingers (read; built)
└── web/public/audio/
    ├── narration/act1/
    │   ├── *.mp3                ← clips (written)
    │   └── manifest.json        ← key → file, speaker, duration, word timings (written)
    └── music/generated/
        ├── *.mp3                ← tracks (written)
        └── manifest.json        ← track → file, duration (written)
```

1. `content-studio` walks up from the current directory to find `content-studio.json`. That directory
   becomes the **project root**; every path in the project file is relative to it.
2. It validates the project file (a file without `"version": 2` is refused with one problem at
   `version`, saying to convert it as docs/project-files.md describes) and every resource it points
   to, writes the studio folder's `.gitignore` (`cache/`) when it is missing
   (`services/studioFolder.ts`), then starts a Bun HTTP server on
   `127.0.0.1` (random free port, or `--port`) and opens the browser on it.
3. The UI talks to the server over a small JSON API, and follows a running job's progress by
   polling it (`GET /api/parts/:part/jobs/latest`, `GET /api/jobs/:id`).
4. The studio writes only to paths the project file names, and every path goes through
   `resolveInRoot`, which refuses anything outside the project root. Clips are served only when
   they are plain files in the part's clips folder (no folders, no symbolic links). The one
   exception is the game's own commands: **Refresh dialog**, on a part's overview, and **Refresh
   from the game**, on an act's Music, Images and Scenes pages (the same `refresh.part` command) and on the Stingers
   and Sound effects pages and the pages of the image lists of no part (the one `refresh.shared` command), run in the project root, only when the user clicks one on the
   studio's page; what a command writes is the game's business, and the studio does not check it
   beyond reading the dialog, the loops or the stingers again.
   Besides those paths, the studio writes the project file itself in a few places only: the project's
   own words that sound the same (`narration.generate.soundAlike`), from the characters page (§8.3),
   the models (`narration.models.fish`, `narration.models.elevenlabs`, ElevenLabs' voice settings
   `narration.generate.elevenlabs`, `music.model`, `images.model` and `effects.model`) from Setup's
   Models panel, the retirement
   switch of `s1`, and one setting at a time of those the Settings page changes (§5). The Fish tier and the take fade are the person's own, not the project's: they are
   kept in the cache (`content-studio/cache/settings.json`), never in the project file.
   A write that fails is one typed refusal, `WriteRefused` (`services/files.ts`): `writeOrRefuse`,
   the only write the module exports, raises it naming the file's path in the project and the reason,
   so no save can meet the system's own error. `refusalSentence` words it in one place ("<file> could
   not be written: <reason>", the reason as `writeFailure` gives it, "permission denied", "the disk
   is full" or "a file or folder is in the way", and for any other system error only its code, never
   the system's message or a temporary path, so a refused save says what to fix; as-a7m6), and each shape of answer has one adapter over it: `refusalAnswer` (a message),
   `refusalProblems` (the reason as a problem at the file) and `refusalFailed` (`failed`, with the
   reason). A catch that also answers other failures hands a refusal to `refusalAnswer` first, keeping
   its own words where they say more (as-r40s), so every answered refusal is in the server log. A refusal no caller answers reaches the server's catch-all as the sentence.
5. The API answers only requests addressed to `127.0.0.1` or `localhost` on its port (against DNS
   rebinding), and takes changes (POST) only from its own page (the Origin header).

Installed once from this repo with `bun link`, then run in any consumer.

---

## 3. Technology

| Concern                                     | Choice                                                           | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime, server, bundler, tests             | **Bun** (`Bun.serve` with HTML imports, `bun test`)              | One tool for everything; serves the React app with no separate build step.                                                                                                                                                                                                                                                                                                                                                                           |
| UI                                          | **React 19 + TypeScript**, TanStack Query for server state       | Bun bundles JSX with no extra setup; Query handles caching and refetching.                                                                                                                                                                                                                                                                                                                                                                           |
| Styling                                     | Plain CSS with design tokens (custom properties), one stylesheet | Small, no framework lock-in; dark-first theme, the Aurora look: glass panels on a deep background with two faint glows, the accent a gradient on the main action and the logo only. Layout follows the panel, not the window: the page's column and the Scenes effects panel are the container `panel`, panel layouts switch on `@container panel`, a table opts into cards with `.stack-table`, and `@media` is left to the shell and the viewport. |
| Validation                                  | **zod**                                                          | One schema per file type gives validation, types and readable errors.                                                                                                                                                                                                                                                                                                                                                                                |
| TTS and voice library                       | **Fish Audio REST API** via a thin `fetch` client                | The calls in use are few (search, voice, TTS, credits); no SDK needed.                                                                                                                                                                                                                                                                                                                                                                               |
| Transcription (word timings, quality check) | **mlx-whisper** in a long-lived Python worker (`uv run`)         | Same model and quality bar as today; the model loads once, not once per clip. Behind an interface, so whisper.cpp can replace it on non-Apple machines.                                                                                                                                                                                                                                                                                              |
| Encoding and joining                        | **ffmpeg** (subprocess)                                          | Already a dependency; MP3 64 kbps mono as today.                                                                                                                                                                                                                                                                                                                                                                                                     |
| Music generation (§8.5)                     | **ACE-Step 1.5** in a long-lived Python worker (`uv run`)        | Free and local; why, in §12 decision 4.                                                                                                                                                                                                                                                                                                                                                                                                              |
| Short music and sound effects (§8.5, §8.8)  | **Stable Audio** in long-lived Python workers (`uv run`)         | Free and local: Stable Audio Open as a music model and a second effects model (`worker/stable_audio.py`), Stable Audio 3 Small SFX for effects on the CPU (`worker/effects.py`); §12 decision 9.                                                                                                                                                                                                                                                     |
| Images (§8.7)                               | **mflux** (subprocess, one per take)                             | Free and local on Apple silicon: FLUX.2 klein 4B, Z-Image-Turbo, Qwen-Image; §12 decision 8. A Linux PC with an NVIDIA card makes klein takes with diffusers instead (§8.7).                                                                                                                                                                                                                                                                         |
| Hosted voices and music (§8.6)              | **ElevenLabs REST API** via a thin `fetch` client                | Optional and paid, per voice and per model beside Fish and the local models; §12 decision 7.                                                                                                                                                                                                                                                                                                                                                         |

A native window (Electrobun) can wrap the same web UI later; nothing in the design depends on it.

---

## 4. Module layout

```
content-studio/
├── bin/content-studio.ts   CLI entry: find the project file, start the server, open the browser
├── src/
│   ├── core/               pure logic, no I/O; most of the tests. Per workspace, its schemas and rules:
│   │                       project.ts, projectSchema.ts (the project file), resources.ts (script, cast,
│   │                       cues, manifest, lock), fingerprint.ts, planner.ts and generation.ts (status
│   │                       per line, the plan), spoken.ts, align.ts, audition.ts, models.ts, prices.ts,
│   │                       spend.ts, elevenSpeech.ts, settingsPage.ts (what Settings shows); music*.ts, image*.ts, effect*.ts and scene*.ts
│   │                       for the other workspaces; setup.ts (what the machine and project lack)
│   ├── services/           I/O behind interfaces (fakes in tests): workspace.ts (find and load the
│   │                       project), files.ts (resolveInRoot, writeOrRefuse, lock formatting),
│   │                       projectFile.ts, narration.ts and jobs.ts (recording lines, the job queue),
│   │                       fish.ts, elevenlabs.ts, transcriber.ts, audio.ts (ffmpeg); music.ts,
│   │                       stableAudio.ts, elevenMusic.ts and musicTakes.ts; images.ts (mflux) and
│   │                       imageTakes.ts; effects.ts and effectTakes.ts; takeEngine.ts (what music's,
│   │                       images', effects', patches' and fine-tunes' takes share: the entries being made, the board's turns, Stop); scenes.ts and
│   │                       sceneLoudness.ts; refresh.ts (the game's commands), git.ts, setup.ts, settingsView.ts
│   ├── server/             Bun.serve (index.ts: composes the routes, the static UI); context.ts (what
│   │                       the routes share: generators, queues, guards); localWorkers.ts (this computer's local
│   │                       workers and model folders); shared.ts (request bodies and the small helpers the routes share);
│   │                       routes/<medium>.ts (the JSON API of §9, one file per medium)
│   └── ui/                 React app: index.html, main.tsx, App.tsx (routes by the address's hash,
│       │                   route.ts), api.ts (re-exports api/<medium>.ts: every query and change), styles.css
│       │                   (the tokens, then a section per feature at its end), and
│       │                   the pure helpers each page uses (player.ts, loopAudio.ts, pager.ts, off.ts,
│       │                   *Text.ts for the pages' wording)
│       ├── components/     shared pieces: Sidebar, Pager, WhyTip, Menu, Confirm, SpendConfirm, Problems
│       └── features/       one folder per page: overview/ (a part), lines/ (the line table, Generate),
│                           characters/, audition/ (the board), music/, images/, effects/, scenes/,
│                           setup/ (Setup, the Models panel), settings/ (every setting), spending/, changes/ (git status)
├── worker/                 long-lived Python workers run with uv, JSON lines on stdin/stdout:
│                           transcribe.py (mlx-whisper), music.py (ACE-Step), stable_audio.py
│                           (Stable Audio Open), effects.py (Stable Audio 3 Small SFX),
│                           upscale.py (Real-ESRGAN), voice.py (SpeechBrain ECAPA-TDNN speaker prints),
│                           measure_take.py, match_take.py, check_take.py; models.json (the local
│                           models the person downloads) and local_models.py (their loader);
│                           mesh/ (the mesh pipeline, §8.15: one program per step, and make_mesh.py)
├── blender/                the mesh pipeline's Blender scripts, under the GPL (its LICENSE)
├── scripts/schema.ts       writes schema/content-studio.schema.json (`bun run schema`)
├── schema/                 the project file's JSON Schema, from core/projectSchema.ts
├── test/                   helpers.ts (tempRepo, projectJson, fakes), fixtures/ (the sample project
│                           `bun run dev` opens, fake workers)
└── docs/
```

**Previous and next** (as-5wz). Every one-item page (a music loop or stinger, an image, a sound
effect, a character, a part's overview and lines page, a scene) ends its header with
`components/Pager.tsx`: ‹ and › around "3 of 12", built from the list the breadcrumb goes back to
(`core/neighbours.ts`, `ui/pager.ts` `pagerFor`), never wrapping and never crossing acts. A step
sets `window.location.hash` as the breadcrumb does, so the route hold that asks before leaving a
scene's unsaved changes applies unchanged. ← and → step too, unless the press is in a field or
inside a control that uses the arrows (`ARROW_USERS` in `ui/pager.ts`); the image page passes
`keys={false}` because its take strip keeps the arrows page-wide. Shift+← and Shift+→ step on every
page with the control, the image page included, from any control with focus (as-bbb0,
`docs/ui/as-bbb0-shift-paging.html`, `shiftPagerStep` in `ui/pager.ts`): the control hears them in
the capture phase and spends the press, at an end and when held too, so a take strip or tab list
does not also act, and then does what a press of that arrow does, focus included. They are left
alone in a text field (they select text; a box, a radio button and a range slider are not text
fields), in a dialog, under a modal backdrop or in full screen, and on a focused control marked
`data-keeps-shift-arrows`: a selected area's row while it has a box (they resize it) and the two
fade handles (the big step). A new control that gives Shift+←/→ a meaning of its own needs that
mark. The language chosen stays in the address of the neighbour. Every step lands at the top of the
page, so the same arrow stays under the pointer (as-pbby): the control scrolls the window to the top
once the stepped-to item shows, and a strip or grid that keeps its take in view
(`ui/scrollWithin.ts`) scrolls only itself, never the page. On every page with the control, the
header is a `PageHeader` (`ui/components/PageHeader.tsx`), which puts the control inside the
header's action group (`.header-end`), held to the right end, so a narrower window wraps it with the
buttons and never alone at the left (as-ped, as-85z, as-21ub).

A page's problem banners share a `ProblemScope` (`src/ui/components/ProblemScope.tsx`): each banner
asks `useBannerProblems(id, problems)` for its own problems less those of the banners before it, so a
problem appears once on a page however many banners it has, and no banner knows the others.

A window, menu, inline editor or inline question hears its keys through one function, `containerKeys`
(`src/ui/components/containerKeys.ts`, as-7pd8): it makes the container focusable, so a press on a
spot that is not a control keeps focus in it and Esc still arrives, takes Esc to what it closes
(passing it on while there is nothing to close), and with `modal` keeps Tab inside; a modal's
backdrop uses `keepFocusOnBackdrop`. A new one uses these and writes no Esc handler, `tabIndex` or
Tab trap of its own.

Rule of thumb: `core/` decides, `services/` does, `server/` exposes, `ui/` shows. `core/` has no
imports from the others, so the rules for status, staleness and alignment are tested without
audio, network or disk.

Every out-of-date notice, in every medium, names what changed with the old value and the new one
inside its own sentence. Each medium's core lists the changes and `core/whatChanged.ts` words them
(long words are cut to the part that differs, with those words marked), so a page, a refusal and an
agent's answer say the same. An old value the studio did not keep reads "not known".

The takes of music, of sound effects, of images, of image patches and the fine-tunes of an image share one engine, `services/takeEngine.ts` (as-viyc, as-tur0): the entries
waiting, being made and failed (in memory, on `globalThis`, so a `--dev` reload keeps them), the numbers
reserved on a board, the one-at-a-time changes to a board, Stop, the summary of what is being made, the takes a
medium marks as being brought to the look, what a view reads and the split it makes of the entries against the board. A view of a
take board reads it only through `read` (as-16p4): the board in its turn, and at once copies of the entries, the marks and whatever else
the medium keeps in memory about the takes, so it asks nothing of that state afterwards and never shows a take in a state it never had.
It therefore waits for a change of that board under way (a Choose being encoded, an image being brought to a new look).
A reader that has no engine, the Images summary (`services/imageLists.ts`), reads a take board with its marks only through `readWithMarks` (as-bbql): the board,
with every take marked at any moment while it was read. It does not wait for the board's turn, which a Choose or a bring holds while it encodes and which the summary
is itself read in; nothing outside the engine reaches the marks.
A medium gives it a board's reader and writer and the
job that makes one take, and keeps what differs: its generator, its hash, its presses (per project for
effects, per list for music, per act for images) and what choosing, trimming and fading do to the game's files. A board that cannot be saved when numbers are reserved comes back from `reserve` as the failed answer naming it (as-w2cq), so a medium never words it. A take's file in music and sound effects is named by the engine's `takePath` for every read, write and removal (as-0g9n), so `resolveInRoot` holds it in the project root. A fix to how takes
are queued, made or shown is made there once. A fine-tune keeps its own batches (a press makes the
fine-tunes of the picture in the game, one press at a time) and waits on the GPU queue as waiting, so its job
tells the engine when the model starts (`queued`, `began`). Image patches (as-b45w) use it with the id `<image>\0<patch>` and keep their remake presses and the failed-model warnings. Images' own takes (as-tur0) use it with the image's id and keep their presses (per act).

Saving a made take is the engine's too (`save`, as-3za7): the file first, through `writeOrRefuse`, then the board in its turn, and the file is removed again when the take was stopped before the board listed it or could not be saved; a take the board lists keeps its file whenever Stop comes (decided in the board's turn, as-gmgx). A medium may pass `written`, run in that turn once the board lists the take: what the take's end writes goes there (the model's failure cleared, the take's time kept), so `view`, reading in the turn, shows a take only once it is done; it never runs for a take that was stopped or whose board was refused, and must not throw.

**When a take stops being under way** (as-wb1t): a take is waiting or being made until its job is over, so everything its end writes is written by then, by the job or in `written`; a failed take shows failed only once its failure hook has run. Once the board lists a take, or its job has failed, its end is decided, so Stop leaves it and does not count it as stopped. A paid music take's price is saved as soon as the model answered, before the take is listed or shows failed, and as `stopped` the moment Stop aborts it (queued in the record's serial, which the Spending page reads through, so it has the row once Stop has answered). The one thing left after a job is bringing a take to the look, which the take's mark shows as `bringing` in every view. A take whose file or board cannot be written, or whose board cannot be read after its file (`BoardUnusable`), shows failed with the file named, but is never reported to the medium's model-failure hook: only the model's own failures record a failed model, move to a fallback or warn on the page.

---

## 5. The project file

The format the studio reads, version 2, is described for the people who write the files in
[docs/project-files.md](project-files.md) (epic as-6u9), which is where the format of
every file is described. This section and §6 say how the studio uses them.

**The Settings page** (as-lpac; `docs/ui/as-lpac-*.html`), its own entry under Setup, shows every
setting of the file, and changes the agreed ones (below). It is built from the file's JSON Schema: `GET /api/settings`
(`services/settingsView.ts`) sends the file as written (an unknown key kept, no default filled in)
with the schema the studio reads it by, and `core/settingsPage.ts` walks the two together. A
top-level object with a `from` is a section with its own card; the rest is the Project card; a
setting the schema does not know is shown where it sits, and a section it does not know in a last
card. Each setting's name and explanation are the schema's `title` and `description`, so every
field of `ProjectSchema` has both (`projectSchema.test.ts` holds it to that), and a default the
studio fills in itself (the models, the take size) is declared as a `default` annotation. A field
added to the schema appears on the page by itself. Reading it writes nothing. A file that is not JSON is
reported with the line and column where it breaks (`core/jsonError.ts`, the same sentence for every
file the studio reports as not valid JSON), since the engine's own error names no place.

**Changing a setting** (as-e48q; `docs/ui/as-e48q-*.html`). Some settings are changed on their own
row, one at a time; which, with what control and within which limits, is `core/settingsEdit.ts`
(`settingLink`: here, on Setup, on Characters, or only in the file; a field added to the schema is
only in the file until it is added there). A section the file does not have is not started from the
page, nor the scenes' loudness while the file lacks a figure of the two. `services/settingsEdit.ts`
says what a value would affect before it is saved (`GET /api/settings/effect`): the clips that are
up to date now and would be stale, and the stale ones that would be up to date again (`back`), each
with its voices and parts (each part and language is planned twice by `planPart`; as-vnfi); the lines
not heard well; or the scenes the list would show off their loudness, before and after
(`listVerdict`, the list's own rule); a setting that only changes what is made later affects
nothing, and the page says so without asking. `PUT /api/settings` (`{ key, value, was }`) writes
that one key, in the file's indentation and line endings, refusing a value the file's `was` no
longer holds; nothing is made, mixed or recorded again.

`content-studio.json` in the consumer repo root. Path templates use `{part}`, so a part only needs
an id and a title. Its top level, the studio folder and the cache (as-6u9.2), the `narration`
section (as-6u9.3), the `music` section (as-6u9.4), the `images` section (as-6u9.5), the `effects` section (as-6u9.6), the `scenes` section (as-6u9.7) and the `meshes` section (as-hbbz.3) are version 2.

```json
{
  "$schema": "https://raw.githubusercontent.com/rmstdope/content-studio/main/schema/content-studio.schema.json",
  "version": 2,
  "name": "RetroQuest",
  "description": "A retro-style text adventure played in the browser. Narrated by a warm storyteller; characters are villagers of Willowbrook.",
  "env": ".env",
  "partLabel": "Act",
  "parts": [
    { "id": "act1", "title": "Act I: The Call to Adventure" },
    { "id": "act2", "title": "Act II" }
  ],
  "languages": ["en"],
  "refresh": {
    "part": "cd web && npx -y tsx@4.23.15 --tsconfig tsconfig.json ../tts/extract-{part}.ts",
    "shared": "cd web && npx -y tsx@4.23.15 --tsconfig tsconfig.json ../tts/extract-shared.ts"
  },
  "narration": {
    "from": { "part": "tts/{part}/script.json" },
    "clips": "web/public/audio/narration/{part}",
    "manifest": "web/public/audio/narration/{part}/manifest.json"
  }
}
```

- `version` is required and must be `2`. Any other, or none, is refused with one problem at
  `version` ("This project file is in the format before version 2. Add "version": 2 and move its
  fields as docs/project-files.md describes."), whatever else the file holds (`parseProject` in
  `core/project.ts`). There is no migration: a game is converted by hand.
- `$schema` names the JSON Schema of the file, `schema/content-studio.schema.json` in this
  repository, made from `ProjectSchema` (its input side, so a field with a default is optional) by
  `bun run schema` (`core/projectSchema.ts`); a test fails when the checked-in file is out of date.
- `partLabel` (default `Part`) and `parts` (required) are at the top level.
- `languages` (top level) lists the languages the game is narrated in, by code (`["en", "sv"]`; default
  `["en"]`). The first is the source language: its dialog is the line shown beneath a translation.
  Path templates may contain `{language}`; with more than one language every narration path
  (`from.part`, `clips`, `manifest`) must, or languages would share a file. The studio's own files
  of a language besides the source carry its code (`act1.sv.edits.json`, `narrationFile`). Each language is
  named in itself in the UI (`core/languages.ts`: `sv` is Svenska).
- `audition.phrase` (language code → phrase) is each language's standard audition phrase; each
  must fit one take. The source language without one has the built-in phrase (`standardPhrase`);
  another language without one borrows her longest line (§6).
- `refresh` is optional, and so is each of its two commands. `refresh.part` (it must contain
  `{part}`, replaced by the part's id) writes one part's lists of every kind: the UI offers
  **Refresh dialog**, and Refresh from the game on an act's Music, Images and Scenes pages, which
  run it in the project root and read the lists again. `refresh.shared` writes every list of no
  part (the image lists of no part, the stingers and the sound effects alike): Refresh from the game
  on the Stingers and Sound effects pages and on an image list's page runs it, one run at a time
  whichever page asked. Run from any of them it rewrites every such list, but each page reports only
  the changes to its own. This is how the studio stays
  generic: the game owns how its lists are extracted.
- `env` names the file holding `FISH_AUDIO_API_KEY` (and `ELEVENLABS_API_KEY`), read each time a
  key is needed. The environment variable wins if set, except a value Bun itself loaded at start
  from this same file (it loads the `.env` files of the folder it is started in), which the studio
  forgets, so editing the file takes effect without a restart. To see which values Bun loaded, the
  studio reads the start folder's `.env` files once, at start, and only when one of them is the
  project's env file.
- The cast and each part's cues and lock are not named in the project file: they are at fixed
  places in `content-studio/narration/` (`CAST_FILE`, `narrationFile`; see §6).
- `models.fish` names the Fish model for each stage (see §8.4), `models.elevenlabs` ElevenLabs'. Each stage, `audition` too, may name
  any model whose price the studio knows (a paid audition model is paid from a budget per sitting,
  §8.1). Anything else is rejected with a clear message.
- `generate.soundAlike` lists, by language, the game's own words that sound the same (words or phrases, a letter or
  digit in each word: "all right" and "alright"), a group each, added to the studio's built-in
  English ones (`core/soundAlike.ts`: "in" and "inn", "weekly" and "weakly", "there", "their" and
  "they're", …); see §8.2. Optional, empty by default; edited on the characters page (§8.3).
  Declared languages only (`{ "en": [[…]], "sv": [[…]] }`); the built-in groups are English words
  and apply to `en` only. Words
  are compared in any alphabet (letters and their marks kept: "får" is not "för"), and the numbers
  0 to 99 of `en`, `sv`, `de`, `el` and `ru` are built-in groups of their language with the digits
  Whisper writes ("tjugo" and "20", "twenty one" and "21"; `core/numbers.ts`).
- The person's own settings are not in the project file but in the cache,
  `content-studio/cache/settings.json` (`core/settings.ts`, read and written by
  `services/settings.ts`), so each person keeps theirs and nothing personal is committed. A broken
  settings file is a problem naming it, and is never written over. `fishTier` (`under-100`, `100`
  or `1000`) is what the user has paid Fish in total, which sets how many requests Fish takes at
  once (5, 15, 50). Fish offers no way to ask, so the user says it once in the menu on Setup's
  Requests at once row, saved at once (`PATCH /api/fish-tier`, `services/fishTier.ts`); absent
  means not told. `takeFade` (seconds, 0 or more; 0 is no fade) is how long a music take fades in
  and out when it plays in the studio, chosen in the Playing takes panel on Setup (No fade, 0.1,
  0.2, 0.5, 1 or 2 s; a length set by hand shows as an extra entry) and saved at once
  (`PATCH /api/take-fade`, `services/takeFade.ts`); absent means 0.2 s. `ProjectSummary.takeFade`
  carries it; `useClipPlayer` reads it from the project as each clip begins, so a take already
  playing keeps its fade. The game's file and narration never fade.

---

## 6. Resources

The studio defines the format of every file it reads and writes, in
[docs/project-files.md](project-files.md) (version 2); the game's lists and what the game plays
follow it. This section says how the studio uses narration's files. The reference is held to the
schemas in `src/core` (`projectFiles.test.ts`): each file's section there must show every field in
an example the schema reads, and name it in its text. What the studio writes into the loosely read
narration and images manifests is typed in `core` (`WrittenClip`, `ImageManifestEntry`), and the
test follows those types.

**Dialog** (`narration.from.part`, read only; one per part and language): `[{ id, speaker, text, scene? }]`. `id` is the game's stable id for
the line (RetroQuest: a hash of speaker and words, so new wording gets a new id). Inside the studio
it is the line's `key` (`LineSchema` reads `id` into it). Between
languages lines are matched by key: a source line missing from a language's dialog (or blank
there) is _Not translated_, and a line only the language has is shown with "No English line".

**Characters** (`content-studio/narration/cast.json`, read and written): one file for the whole project. A character is
keyed by its name; every part whose dialog has a speaker of that name uses that entry, so its voice,
style and audition keywords are the same in every part. To give a character a different voice in
another part, the game names the speaker differently (`narrator-act2`), and it becomes a character
of its own. The pronunciation table is project-wide too. Per-part differences in delivery go in the
part's cues. Two characters may be cast with one voice (a narrator and a character in a prologue,
say); the studio points it out on their pages and cards, as a note, not a problem.

**Per language** (as-170.2): the fields above are the source language's (the first declared). Her
casting in any other language is `languages: { "sv": { voice, voiceName, speed, phrase } }` on the
same entry, so a single-language cast never names a language for its speakers. Keywords and style
are one set for every language. `core/resources.ts` reads it through `voiceOf` and `projectCast`,
which gives the planner and the takes the cast as one language sees it. The audition phrase of a
language is her own in it, else the project's standard one in it, else her longest line in it, else
none (and no audition can start). Her audition and ruled-out voices are kept per language in the
cache, the source language's under the names they always had; an audition's shortlist starts
with her voices in the other languages, so they can be heard saying this language's phrase.
On a language with no voice, the page's explanation names each distinct Fish voice once (as-2tb),
by its name on Fish with the languages it is cast in; until Fish has named it, by those languages
("Its English voice").

**Pronunciations per language** (as-170.3): `pronounce` holds a table per language, the source
language's included (`{ "en": {…}, "sv": {…} }`). `projectCast` gives the cast as one language
speaks it (`SpokenCast`), with that language's own table in `pronounce`, so what is said, priced and fingerprinted is that
language's alone; a language without one has none (English respellings are never sent to another
voice).

New fields: `voiceName` (shown in the UI; the id alone is unreadable), `audition` (the keywords,
plus an optional phrase that replaces the project's standard one) and `speed` (the character's own
speaking speed, half to double as Fish allows, in place of the project's `generate.fish.speed`; its lines,
audition takes and tries are all spoken at it). A speaker in the script with no
entry in the cast shows as **Uncast**. The UI shows, for each character, which parts it appears
in and how many lines it has in each, because recasting it makes its lines stale in all of them.

Pronunciations apply in the order the file lists them, with one limit: JavaScript puts integer-like
keys (`"10"`) first when it reads the file, so the studio applies those first, where RetroQuest's
Python tooling keeps file order. The studio refuses to rewrite a cast where this would change the
order (an integer-like key among others); a longer key such as `"Act 10"` keeps its place.

**Clean up the voice** (as-bifl.1): `clean: true` on a character, or on its entry under `languages`
for another language (absent is off), says that lines recorded from now on in that voice have the
background noise in their pauses lowered. It is the voice's, so it is per language like the voice;
`voiceOf` gives it as `clean`, `projectCast` carries it to the speaker, `CharacterLanguage.clean`
shows it. The fingerprint never reads it, so flipping it makes no clip stale and records nothing
again: lines already recorded stay as they are until the user cleans them (below). The clean-up is
one fixed chain (`core/cleanup.ts`, chosen by listening in as-bifl): a high-pass at 80 Hz,
`afftdn` at 20 dB with its noise print learned from the take's own quietest 0.4 s, and an `agate`
that opens 12 dB above that floor and lowers the pauses by 10 dB. `cleanWav` (`services/audio.ts`)
runs it on the take's WAV (a copy of the quiet stretch is put in front so the noise print is learned before any of the take is filtered, and cut off again) and the encoder does so before encoding when `EncodeOptions.clean` is set
(levelling follows as for any clip). `commitClip` sets it from the line's speaker, so it applies to
a recording, a retake, and a take chosen as the line's clip; the audition, the character's take and
a line's cached takes stay as recorded. The switch is saved by `PATCH /api/characters/:id` with
`{ clean }` (`setClean`, one field per request, in the language asked for).

**Cleaning the lines already in the game** (as-bifl.2): while the switch is on, the Voice panel counts the speaker's lines in the game in the language shown (`cleanedLinesOf`: a manifest entry, its clip in the clips folder and a lock entry) and offers **Clean n lines…**, which asks first. A line is _cleaned_ when `content-studio/narration/<part>[.<lang>].cleaned.json` (`CleanedSchema`) holds `{ at, original }` for its key and `at` is still the lock entry's `at`: recording the line again moves the lock's time on, so a line recorded again is never counted cleaned and a stale record is only forgotten. The original is kept as `content-studio/narration/originals/<part>[.<lang>]/<key>.mp3` (committed, not cache: it is shared with the project like the switch). `cleanLine` (`services/cleanLines.ts`), in the part's turn, decodes the clip, encodes it with `clean: true` into a hidden temporary file in the clips folder, copies the original, writes the record, and only then renames the cleaned file over the clip, so a failure part-way never loses the original; the lock and manifest are untouched (the clean-up does not change the length). `putBackLine` copies the original over the clip and forgets the record and the copy, and is safe to repeat. A record left with no lines is not kept (`saveCleaned`, `services/cleanedRecord.ts`, also used when a line is forgotten as an orphan or recorded again without): the file and the part's empty originals folder are removed, so the game repository shows nothing new. `commitClip` keeps the original of a line cleaned as it is recorded (it is encoded once more without the clean-up) and writes its record, and forgets the record of a line recorded without. The work is a job per voice and language (`services/cleanJobs.ts`, in memory, one line at a time, a failed line noted and the rest go on): `POST /api/characters/:id/cleaned-lines/clean`, `/put-back` and `/stop` (a clean-up stops after the line in hand; a put back cannot be stopped), `GET /api/characters/:id/cleaned-lines` for the count, the cleaned clips and the job (the page asks again every second while one runs, so leaving the page and coming back shows where it is). Switching the switch off while any line is cleaned asks first, saves the switch, then puts back **every** cleaned line of the voice; for a cleaned line, hearing "As recorded" plays the kept original (`GET /api/parts/:part/originals/:file`) and "Cleaned" the game's clip.

**The voice's level** (as-ohm7): `level` on a character, or on its entry under `languages`, is how loud the voice plays, in whole percent from 10 to 200 (absent: 100, which is the clip as levelled today; `core/level.ts`, `voiceOf` gives it as `level`, `projectCast` carries it, `CharacterLanguage.level`). It is a **relative gain** (`levelDb`: 50% is about −6 dB, 200% about +6 dB), applied after the project's levelling (`EncodeOptions.gainDb`, `gainClip` in `services/audio.ts`: the constant gain and peak limiter of `levelClip`, relative to the clip's own loudness rather than a target, so it works when `narration.output.lufs` is null too; since an MP3 encode alone costs about half a dB, which compounded over rewrites (as-stb4), the result is measured and the gain corrected, from the clip as it was, up to four encodes, until within 0.1 LU of the clip's loudness plus the gain, correcting by at most 1 dB so a clip the limiter holds down above 100% falls short rather than being limited harder (a clip too short to measure gets the gain once); above 100% the limiter softens the loudest peaks). A clip's own level is `level` on its lock entry (loose; absent: 100; written with the clip by `commitClip`, so a line recorded again never keeps a stale one); the fingerprint reads neither, so nothing goes stale. `POST /api/characters/:id/level` `{ level }` refuses while the voice's lines are being cleaned ("Wait for the lines to finish being cleaned.") or set, saves the cast (`setLevel`; a failed save touches no clip), then starts a job (`services/levelJobs.ts`, in memory, one voice and language at a time, one line at a time, a failed line noted and the rest go on, **no Stop**, so a voice is never left on two levels by choice) that `levelLine` (`services/levelLines.ts`) runs on each chosen line not at the level: in the part's turn the clip is copied to a hidden temporary file in the clips folder, raised or lowered by the gain between its level and the new one, renamed over the clip, and the lock entry's `level` written (no key at 100); the manifest is untouched. Takes that were not chosen, the page's take and audition takes are never touched. `GET …/cleaned-lines` also answers `levels` (each line in the game with its clip's level) and `levelJob`. Originals kept for the clean-up are always **at 100%**: `commitClip` encodes them without the gain, `cleanLine` brings a clip at another level back to 100% before keeping it (and encodes the cleaned clip at the clip's level), and `putBackLine` puts the voice's level on the original again, so the clean-up and the level work together in either order. A game clip's cleaned copy for hearing keeps the clip's level. Going back to 100% re-encodes the MP3 and comes back within 0.1 LU of the old clip's loudness, not byte for byte, unless a level above 100% made the limiter soften it; peaks the limiter softened above 100% stay softened. The page (`LevelControl`) tries a level before setting it: the slider only changes what the loop plays (`useCompareLoop`'s gains, through a Web Audio gain node, over the level each file already carries: a game clip its own, the take and a kept original 100%), "Set n%…" asks first when lines are in the game, and the heading shows an `n%` tag after "Cleaned" when the saved level is not 100%. A line that cannot be set or cleaned reports `lineFailure` (`core/level.ts`): "Line <key>: …" with a plain reason (a missing clip is "missing from the clips folder"; a tool's words about a hidden temporary file are never shown), wrapped in the panel. Focus goes to the slider when Undo, Set or the rewriting's buttons go away, and the softening note follows the Not-set line. Narration lock entries are written with their fields in one order (`orderLockEntry`, `formatLock`): `fp, voice, model, hashes, made, heard, alike, takes, level, adopted, accepted, at`, then fields a newer version added.

**Hearing it** (`services/cleanedCopy.ts`): the Voice panel's _Hear it on_ menu plays one recorded
line, or the take, in a loop, as recorded and cleaned. `POST /api/cleaned` with `{ part, file }` or
`{ take }` makes the cleaned copy (the clip decoded, cleaned and encoded with the project's output
settings; a take's copy is not levelled, as the take is not) into `content-studio/cache/cleaned/<key>.mp3`, named by the clip's place, size and time
and the chain's version, so it is made once and again only when the clip or the chain changes;
`GET /api/cleaned/:file` serves it. The game's clip is never written. The page plays both at once,
one muted, so flipping As recorded / Cleaned does not restart the line.

**Cues** (`content-studio/narration/<part>[.<lang>].edits.json`, read and written): `cues` holds
`{ id: cue }`, replacing a character's style for one line, and `scenes` a cue per scene. The studio
reads both into one cue table, a scene's cue under the key `scene:<name>` (a line key never holds a
colon), and writes them back split (`EditsCuesSchema`, `formatEdits`).
Cues are per language (as-170.3): a line in a language besides the source follows the source
language's cue for the line until the language's own file gives it one, then the character's style.
The planner is given the merged cues (`readPart` builds them), so a changed source cue makes the
language's clips stale for the cue, and `LineState.cueFrom` (`own`, `source`, `style`) and
`sourceCue` tell the page where a cue comes from. Editing a cue in a language writes that
language's file only.

**Scene cues** (as-2qh): a dialog line may name its `scene`, and the edits hold a cue per scene
under `scenes`, by the scene's name. A line is cued by its own cue, else its scene's, else
its character's style; only the speakers in `narration.generate.sceneCueSpeakers` (cast ids, default
`["narrator"]`, edited by hand in the project file) follow scene cues. The cue that results feeds the
fingerprint, so changing a scene's cue makes the lines that follow it stale for "The cue changed"
and putting it back makes them up to date again. In a language besides the source the scene is the
source dialog's name for the line, and its cue follows the source's until the language has its own
(`cueFrom` adds `scene` and `sceneSource`). `PartState.scenes` lists the scenes with their cue,
line counts, up-to-date recorded followers (what saving newly marks stale; a follower already stale
is not counted) and the first line that follows (what Hear it says); the lines page puts a band per
run of a scene's lines above them, carrying the cue and its editor, and a scene cue whose scene left
the dialog is an orphaned cue.

**Cues inside a line** (as-vhm): a line's entry is its opening cue alone (as always), or the _cued
text_: the opening cue, then the line's own words with a bracketed cue between some of them
(`"[ashamed] I did it. [resolute] I will fix it."`). `core/cued.ts` reads it against the line's
words: an entry is cued only when a bracket group follows a word, so `[sad] very slowly` stays an
opening cue; the opening cue is what precedes the first word; a cue is never before the first word
or after the last, one per gap, `at` counting the words before it. An entry whose words, cues
removed, are not the line's (the game changed them) gives no cues inside and is `insideStale`: the
line records with its opening cue only and the page shows the previous text. Recording sends each
cue where it was placed, and each piece of a long line starts with the cue in effect there
(`spokenPieces`, `piecesOf`); the fingerprint counts the cues inside only when there are some, so
clips made before stay up to date. A language besides the source follows the source's opening cue
only; the source's cues inside stay with it (`mergeCues`). The Whisper check compares the line's
words, which never include cues.

**Manifest** (`manifest.json`, written): unchanged, `{ key: { file, speaker, duration, words[] } }`.
This is what the game reads.

**Lock** (`content-studio/narration/<part>[.<lang>].lock.json`, written, committed): one entry per
clip, recording what it was made from. Written one entry per line, keys sorted, so a re-recorded
clip is a one-line diff. `hashes` are short hashes of the inputs that are not kept in the clear
(`cue`, `text`, `said`, `settings`), so the planner can say which one changed. `made` holds those
values themselves, with the voice's name, so an out-of-date notice can say what each was; a clip made
before they were kept has none, and its old values read "not known". `heard` and `takes`
are absent, and `adopted` is true, for clips made before the studio. `accepted` is true when the
user accepted a weak clip as it is (Accept on the lines page); recording the line again writes a
new entry without it.

The lock is a separate file so the manifest format the game depends on stays exactly as it is.

**Cache** (`content-studio/cache/`, kept out of git by `content-studio/.gitignore`, which the
studio writes at start when it is missing): the tool's own state, none of it the game's: audition
takes, audition sessions in progress, the voices ruled out per character, a line's extra takes
(`content-studio/cache/line-takes/<part>-<hash>/<key>/<id>.wav` and `.json`: the audio as Fish sent it,
joined, and what Whisper made of it), the user's notes on
lines (`content-studio/cache/notes/<part>-<hash>.json`: "too fast", "retake after the rewrite"; on this
machine only, so a teammate does not see them), and what Whisper heard
of each kept take heard below full (`content-studio/cache/heard/<part>-<hash>.json`: per line, the lock
entry's time, the text it was checked against, Whisper's words and the shown words it missed). Deleting it loses nothing the game
needs; it forgets paused auditions, ruled-out voices, notes and what was heard. Notes, what was
heard and a line's extra takes are kept per language: the source language's under the part's own
name, another's under the part's name with the language (`partCacheName`). The cleaned copies made for
hearing (`cache/cleaned/`) are in the cache too.

All JSON is written with stable key order and the same layout the file already has, through a
temporary file and a rename, so diffs stay small and a crash never leaves a half-written file.

---

## 7. Staleness: the fingerprint

A clip is up to date when its fingerprint matches the lock. The fingerprint is a SHA-256 of
everything that changes the audio:

```
fp = sha256(json([
  model,                      // the draft stage's model of the voice's provider (§8.6)
  voiceId,
  cue,                        // the line's cue, else the character's style
  said,                       // the line with pronunciations applied and checklist bullets read as a list
  settings                    // temperature, topP, speed (the character's own if set), chunkLimit, codec, bitrate, channels
]))[:16]
```

For an ElevenLabs voice the settings begin with its voice settings in place of temperature and
top-p: stability, similarity, style, then the speed and the rest. A Fish voice's fingerprint is
what it always was (a test pins one), so no clip goes stale for ElevenLabs' coming. A part has a
final step when one of its voices records its final with another model than its draft, on that
voice's own provider's stages (`finalStepFor`); then an up-to-date clip of a voice whose own
stages are one counts as final, so a final recording leaves it alone. A part of Fish voices alone
has no final step for ElevenLabs' stages differing, and the other way round.

A clip made with `s1` counts as made with `s2.1-pro` (Fish serves and bills them as one):
`fingerprintMatches` also accepts the fingerprint computed with `s1` when the project names
`s2.1-pro`, and `staleReasons` names no model change between them.

Pronunciations go into the hash through `spokenText`, not as the whole table. Adding
`"Elior": "El-ee-or"` therefore marks only the lines that contain "Elior" as stale, not the whole
act.

The **planner** gives every line one status:

| Status      | Meaning                                                                  | Action when generating              |
| ----------- | ------------------------------------------------------------------------ | ----------------------------------- |
| `ok`        | clip exists, fingerprint matches                                         | none                                |
| `weak`      | up to date, but fails a check (voice, pace or words, §8.2), not accepted | offered for a retake, not automatic |
| `stale`     | clip exists, fingerprint differs; the UI names the inputs that changed   | re-record                           |
| `missing`   | no clip, or its file is absent on disk                                   | record                              |
| `untracked` | clip exists but has no lock entry: made before the studio                | none; offered for adoption          |
| `uncast`    | speaker has no voice                                                     | blocked until cast                  |

Clips in the manifest whose key is no longer in the dialog are listed as **orphans** (removed after
confirmation when generating), and cues whose key is gone as **orphaned cues**. While the dialog
file is there but cannot be read, neither is listed: its problem is shown instead, and generation
is refused until it is fixed. The same holds while the file is **gone** but clips are in that
language's manifest or cues of its own are in its cues file (`DialogState` `gone`, with the counts):
the recordings are held, nothing is orphaned or offered for removal (the planner's `held` input),
and the part's overview, lines page, language switch ("Dialog gone") and sidebar ("dialog gone")
say so in amber. Nothing is stored; it is read from the files each time.

A stale line's reasons come from comparing the lock entry with today's inputs: `voice`, `model`,
`cue`, `text`, `pronunciation` (the words as said changed but the words did not) and `settings`.

**Adopting existing clips.** RetroQuest's 244 clips have no lock yet. On first open the studio
shows them as `untracked` and offers **Adopt**: it writes the lock with today's fingerprints, treating
what is on disk as up to date, so nothing is re-recorded just because the tool is new. Adopting is
refused while any of the part's files has a problem, so a broken cast or lock can't be recorded as
the truth.

---

## 8. Workflows

### 8.1 Audition (casting a voice)

Every character has a **character page** (`#/characters/<id>`), the one place about it: its
cast voice (Fish's details, its take and Fish's sample, its id and a link to Fish; the take
records by itself when missing; a note when another character has the same voice), its lines per part, its delivery (the style cue and its own speed), **Clean up the voice** under its take and sample (a switch that saves at once, a "Cleaned" tag beside "Cast" while on (hidden while the question before switching off is open), and _Hear it on_: a looping line to flip between as recorded and cleaned) and casting
brief (search keywords and audition phrase), the voices ruled out for it, the audition in
progress, if there is one, and **Hear it in the game**: its recorded lines with their part, cue
and status, as the game plays them, one by one or all in turn (the first five shown until asked
for all; any other play stops the list; a clip that fails is skipped). An audition is started,
resumed and stopped from there; the page shows no candidates. The **audition page**
(`#/characters/<id>/audition`) shows the board, with the phrase and style the takes are recorded
with beside it and the keywords Bring in more searches for; with no audition in progress, it
offers to start one.

**Your voices** sit on the board between the Shortlist and To hear: every voice on the user's own
Fish account (`GET /model?self=true`, `listOwnVoices`), whatever the keywords, never ranked and
never in To hear. They are fetched by their own request (`POST /api/auditions/:id/own`) when a
board opens, on a start or a resume, and again on Try again, so the board does not wait for Fish;
a failure leaves the session as it was, and is put on Fish only when Fish failed (anything else, such
as a studio folder that cannot be read, is said as the studio's own). Without a Fish Audio key the section says so, with a link to
Setup, and offers no Try again (the answer is `no-key`, which trying again cannot mend). The session keeps them in `yours` (the section) and
`mine` (the whole account, for the "none" and "all used up" lines); a voice marked `own` keeps its
"Yours" badge and blue border on the shortlist and as the cast voice. Shortlist, Unlist (back to
Your voices) and Drop (ruled out like any voice) work as elsewhere; an own voice ruled out is not
put back by a later fetch.
The Voice panel also offers **Clone a voice from recordings**, to every account (whether a private
voice speaks on the free model is unverified, so the sample on the new voice's card says when it
does not). The form opens in the panel: a name, 1 to 20 recordings (their length read in the
browser; under 10 seconds or not audio is left out before sending), a permission tick. The
recordings go to `POST /api/characters/:id/clone-voice`, which makes a private voice on the Fish
account (`FishClient.createVoice`) and writes nothing to the project. The card then offers to cast
the voice (`POST /api/characters/:id/cast-voice`, with the usual confirmation), to bring it into
the audition (the existing `start` and `add`), or to leave it on the Fish account.

**Design a voice from a description** (`voice-design-1`, `POST /v1/voice-design`: $0.01 per
successful request, four voices, each saying the audition phrase cut to the 150 characters Fish's
API reference allows). A **Design a voice…** button on the character page (beside Start/Resume
audition) and in the board's bottom bar opens a box with a text of at most 2,000 characters; it
opens with the last description sent, else a start made from the casting brief (`designStart`).
**Design voices…** opens a confirm (credit, **Pay up to $0.01**; without a readable or sufficient
credit, "Fish can't design voices now"). Paying calls `POST /api/characters/:id/design` with
`{ description, spendUpTo }`: the server admits $0.01 as a budget (`admit`, held back from the
credit while Fish works), asks Fish, and charges nothing when it refuses. With no audition going on
the page starts one afterwards (a paid audition model's own box follows).
Fish makes no voice on the account from a design, only audio, so a design has no Fish id until it
is cast. The studio gives each a local id `design-<12 hex>` and keeps them per character in
`content-studio/cache/designs/<character>-<hash>.json` (one per language in a project with several, named as the audition's and ruled-out files are; `core/designs.ts`: the voices with their number
"Design n", the description, when they were asked for, how many were ever made, and the last
description sent); the preview is encoded to MP3 into `content-studio/cache/takes/` under a key made from
the id, so it plays as the voice's take (a design is never recorded on a paid model). The session
only references them (`designed`, a place like `yours`; `setDesigned` refreshes it from the store
when an audition starts or a design is made), so a design never cast is back on the next audition
for the character; a dropped one is ruled out like any voice and `setDesigned` leaves ruled-out
ids out. The board's **Designed for <name>** section groups them by request, newest first.
Casting a design (`castDesign`, through `POST …/cast`) first saves its preview to the account as a
private voice named `<name> (designed)` (then `(designed 2)`, …: the first name the account does
not have) with `FishClient.createVoice`, then casts that voice like one made from recordings and
removes the design from the store. If Fish cannot save it nothing is cast and the card says so.

```
 keywords ──► search Fish's library, leaving out ruled-out voices ──► ranked candidates
                                       │
                                       ▼
       To hear: a few at a time, each saying the audition phrase in the character's style
                                       │
           ┌───────────────────────────┼─────────────────────────────┐
           ▼                           ▼                             ▼
         Drop                      Shortlist             Bring in more, or a specific voice
  gone at once, ruled out              │
  for the character for good           ▼
                     Cast one of the shortlist: voice + voiceName to cast.json
                     → the character's clips become stale in every part
```

An audition is for a character, not for a part: the result applies to every part it speaks in.

- **Starting an audition searches nothing.** The cast voice, her voices in other languages, Your
  voices and earlier designs come to the board; To hear starts empty (`heard: false` in the
  session, until a voice is brought in), with a line pointing to the bar below. The user chooses
  where voices come from, so starting needs no Fish key: without one, her Fish voices on the
  board are shown by their ids (and the names the cast gives them), and what needs Fish (Your
  voices, Bring in more or a specific voice from Fish) says the key is missing. While Bring in
  more searches, it reads "Searching Fish Audio…" or "Searching ElevenLabs…"; keyboard focus
  starts on it when the board opens with nothing heard.
- **To hear** holds the candidates being listened to, best match first. **Bring in more** adds
  the next ones (`audition.candidatesPerRound`), searching again when the queue runs short (with no search keywords it asks neither library, and
  says the character has none, with a link to their page);
  **Bring in a specific voice** adds one by its Fish id or URL, or, with ElevenLabs chosen in the
  menu beside it, by the bare id of one of the user's ElevenLabs voices (§8.6), looked up there.
- **Drop** takes a voice out of the audition at once and rules it out for the character: no later
  search for it shows that voice again. Its take or sample stops at once if it is playing (as
  does whatever plays when the board goes, on a stop or a cast). The last drop can be undone.
  The character page lists the ruled-out voices; one can be allowed again, or all of them
  forgotten so every voice is in the running again. Bringing in a ruled-out voice by its id allows
  it again.
- **Shortlist** moves a voice to the shortlist, **Unlist** back to the voices to hear. The current
  voice starts on the shortlist. Any shortlisted voice can be cast: the studio first says how
  many recorded lines go stale in each part, then writes `voice` and `voiceName` and ends the
  audition. Keeping the current voice ends the audition with the cast unchanged.
- Only Drop rules a voice out. The voice replaced by a cast, and the shortlisted and unheard
  voices of an audition, can come back in a later one.
- **Pause** leaves the audition as it is (it is saved after every change) for the character page;
  **Stop audition** ends it without casting, after saying what that means. Its dropped voices
  stay ruled out. The cast voice can be dropped from the board, but it is never ruled out: it
  takes part in every audition.
- **Search** queries Fish for the whole keyword phrase and each of its words, several pages each,
  pools the results, keeps voices whose title, description or tags contain the keywords, and ranks
  by match, then popularity (the search `fish_tts.py` already does, ported). Ruled-out voices,
  voices the audition has shown, and the current voice are left out of new candidates.
- **Takes** of the board use `narration.models.fish.audition` (`narration.models.elevenlabs.audition`
  for an ElevenLabs voice). On the free model an audition costs nothing, and
  takes record by themselves for every voice shown, each once; one that fails is recorded again
  only when asked. Each voice also offers Fish's own sample clip.
- **A paid audition model** is paid from one budget per _sitting_. **Start audition** (and
  **Resume…** after a pause) first opens a box titled with the model: what is charged, the cost of
  a take (the phrase's bytes at the model's price), an editable "Spend up to" amount (suggested:
  about 50 takes, to the next five cents) beside the account's credit, and Cancel / Pay up to $X.
  Paying admits the amount as a budget (`core/spend.ts`, held back from the credit like a
  recording's) and the board records by itself until it is used: every take the board records is
  charged to it just before it is sent, a take that fails is refunded, a take already recorded is
  free. The board shows a meter (model, used of given, about N takes left); when what is left
  cannot pay for one more take, a bar says so and takes "Add" money (`POST …/sitting/add`);
  voices without a take show "Take waits for more money" and record once money is added. The
  sitting lives in the server's memory (`sittings` in `server/index.ts`): it ends on Pause, Stop,
  Cast or when the studio closes, and what was left is not kept; a reload keeps it. The saved
  session keeps `spent`, the dollars charged over all its sittings, for the character page. A
  credit that cannot be read, or cannot pay for one take, shows "The audition can't start" instead
  of the amount; there is no fallback to the free model. The cast voice's take on the character
  page and **Hear it** tries stay on the free model (`s2.1-pro-free`), labelled "free model" on
  the page; the take key includes the model, so the two never mix.
- **Phrase**: the project's standard phrase, the character's own phrase, or any of their lines
  picked from the script of any part ("hear it say something it will actually say").
- Both belong to the tool, not the game, so they live in the gitignored cache: audition sessions
  in `content-studio/cache/auditions/<character>-<hash>.json` and ruled-out voices in
  `content-studio/cache/ruled-out/<character>-<hash>.json` (each voice's id, title and when it was
  dropped, so the page names them without asking Fish). A readable name plus a short hash of the
  id makes any character name a safe file name. The cast is only changed on **Cast**.

### 8.2 Generate narration

1. The user picks a scope: the whole part or one character, and whether to retake the weak lines
   too (built); a selection of lines (later).
2. The planner shows the plan: N to record, M to re-record (by reason), K orphans to remove, the
   bytes of text as sent, the cost for the model (free model: $0; "price unknown" for a model not in
   the price list); the account's credit is shown under the project. The page sends the lines and
   orphans it showed;
   the server does only those that are still in its own fresh plan, and a line recorded meanwhile
   is skipped (as is one that became weak meanwhile, unless weak lines were to be retaken). Lines
   are recorded with `narration.models.fish.draft` (`narration.models.elevenlabs.draft` for a
   character cast with an ElevenLabs voice). Up-to-date clips Whisper never checked can be measured
   instead, without new audio (a job of kind `measure`), and weak lines checked again with
   today's rules (a job of kind `check`: Check N weak lines again on the Generate panel, now also
   voice and pace: `measureLine` with `again` and a `voiceCheck`). A third kind, `voice`, checks the
   voice of up-to-date lines never checked (`voiceLine`, `GenerationPlan.unvoiced`: lines of
   characters whose cast voice has a take), writing `alike` to the lock, with no new audio and
   nothing spent; the job counts the lines not like their cast voice (`JobState.unlike`).
   Pace needs no check: it is worked out from the clip's kept length, so a part's too-slow or
   too-fast lines show as weak when it is first opened. `alike` is the one thing a line keeps of
   its voice: the take's pace is never stored (an extra take keeps its own `alike` and `pace`).
   On the lines page a weak line's reasons ("doesn't sound like Mira's cast voice", "slower than
   Mira usually speaks", the words one), joined by " · " in that order, are a button, as is the Heard
   number of any recorded line, opening **the checks** (`LineChecks`): Voice with a play button
   for the line and one for the cast voice, Pace and Words, each in a sentence with its numbers.
   `minAlike` (Voice alike, default 55%, set from RetroQuest's lines: the same voice scored 62–90%
   and another voice at most 50%) and `paceLimit` (Pace, 1.5: on RetroQuest 7 of 2,593 lines
   are further out) are settings beside Words heard, and their effect says how many lines would
   turn weak for that reason (`SettingEffect` `lines` with `why`).
3. **Generate** queues one job per line. For each line:
   1. build the spoken text and split it into sentence-sized chunks (`chunkLimit`);
   2. TTS each chunk (WAV), join them with a 0.25 s pause (`GAP_SECONDS`); an ElevenLabs model that
      takes it is also told the chunks before and after (§8.6);
   3. transcribe with Whisper, align the words to the shown text, compute the heard ratio (the share
      of shown words heard; punctuation on its own ("—", "…"), which nobody says, is no word and is
      only timed). Alignment is narrate.py's, with these departures. Words are compared without
      single quotes at their ends ("'You" and "will.'" are "you" and "will"; apostrophes inside a
      word, "don't", stay), and a possessive is one word however it is written, as Whisper cannot
      hear which ("Sorceress's" and "Sorceress'", "founder's" and "founders'"); an ampersand is the
      word "and" (Whisper's "A &L." matches "A & L" as words heard as one, below). British and
      American spellings are one word (-our and -or, -re and -er after a consonant, a doubled l
      before -er, -ed, -ing and -ous, -ise and -ize: "traveller" heard as "traveler", "colours" as
      "colors"), and words that sound the same are one word (the built-in groups and the project's
      `generate.soundAlike`: "inn" heard as "in", "weekly" as "weakly"), wherever words are matched
      exactly or run together (a phrase of a group heard as one word, or as another phrase of it,
      "all right" as "alright", "Leer ia" as "Lee ria"; a word or spelling run apart, "week ly" as
      "weakly"), not where a name is guessed; words matched whole come first, so a phrase sharing a
      word with its sound-alike ("Mac Gregor", "Mc Gregor") is listed by the words that differ
      ("Mac", "Mc"); a listed word's plural or possessive ("knight's") is not in the list. Words are
      matched whole first, as narrate.py does; the shown and heard words left between two matches
      are then compared by their parts, split at hyphens and dashes on both sides (punctuation
      beside a dash is no part), and a compound written as one word matches the same word heard as
      two, or the other way round ("silverleaf" and "silver leaf", "every one" and "everyone"); a
      joined word counts as heard when all its parts are, and a word pronounced in other parts than
      shown is compared whole, as said; a word pronounced otherwise that Whisper wrote as shown
      counts too, word for word where as many words were heard as shown ("II" for "Act II:", said
      "Act Two:"). And a name heard in its place one letter off (word for word where as many words
      were heard as shown, or by parts while they line up one to one, Whisper's parts joined:
      "El-eor" for "El-ee-or"), as Whisper spells an invented name ("Aren" as "Arn"), or one letter
      off as it sounds where that leaves four letters or more (ch as k between vowels, c as s before
      e, i and y and else as k, ck and q as k, igh as i, ph as f, y as i, z as s, doubled letters as
      one: "Malakar" as "Malachar", "Lifelight" as "LifeLite"), or, for a known name heard as one
      word Whisper wrote capitalised where it starts no sentence (it capitalises every word that
      does), as it sounds with only its vowels other, one for one, where two consonants or more tell
      it ("Elior" as "Ilyar", not "Mira" as "more", "More, wait" or "Omar"), counts as heard and
      takes the heard word's times. Only a capitalised shown word of four letters or more as said (a
      possessive 's not counted), nothing but letters and not all capitals, qualifies; where a
      sentence starts (after . ! ? … or a colon, opening a quote, single or double, or after a dash
      inside a word), and anywhere in German (`de`), which capitalises every noun ("Hund" heard as
      "Hand" is missed), only a known name: a one-word character id of the cast ("aren", not
      "ancient tree spirit") or pronunciation. Lowercase words, short ones, numbers (in digits or in
      words: "Act Three" heard as "Act Tree" is missed) and other sentence-initial words must match
      exactly. Words are compared in any alphabet, letters and their marks kept ("får" is not "för",
      Russian ё read as е, German ß as ss: "große" is "grosse"), and a name in any alphabet is
      guessed the same way ("Лирия" as "Лирья"); the as-it-sounds spellings are English ones. The
      numbers 0 to 99 of `en`, `sv`, `de`, `el` and `ru`, in their common forms ("en" and "ett",
      "одну"), are words that sound the same as their digits, in the part's own language
      (`core/numbers.ts`). A title-case word mid-sentence ("The Call") is taken for a name, outside
      German;
   4. **three checks decide whether a take passes** (as-fpko): its **words** (the heard ratio reaches
      `minHeard`), its **voice** (`alike`, the cosine of its speaker print, `core/lineChecks.ts`
      `cosine`, with the print of the character's cast voice take, at least `minAlike`; the prints
      come from `worker/voice.py`, SpeechBrain's ECAPA-TDNN (Apache-2.0) on the CPU through
      `services/voicePrint.ts`, and the cast take is the one the character's page keeps, free Fish model or
      ElevenLabs' audition model, `services/voiceCheck.ts`) and its **pace** (`core/pace.ts`: seconds
      per letter or digit of the shown text over the character's median in the part and language,
      at most `paceLimit` times slower or faster, 1/`paceLimit` the other way). Pace is judged only
      for a line of 12 letters or more, of a character with 8 lines or more recorded in the part;
      a voice with no cast take is not judged. A check that cannot be made passes, and a voice
      worker that cannot start never fails a recording. Retry up to `takes` times until a take
      passes all three, keep the one failing the fewest, heard and alike best of those;
   5. encode MP3 into the clips folder, update the manifest and lock entries, write both (the
      manifest exactly as Python's `json.dumps(indent=1)` writes it, `core/pyjson.ts`, so untouched
      entries keep their bytes); then
      keep what Whisper heard of the take in the cache if it was heard below full (forgotten
      when heard in full). Measuring a clip keeps it the same way. On the lines page, a score
      below 100% opens the line's text with the missed words marked beside what Whisper heard.
      A take checked before this was kept says so, and a retake keeps it.
4. Fish requests run `parallel` at a time; Whisper runs one at a time (one GPU). The page polls the
   job's progress every second while it runs. A job can be cancelled: no new line starts, lines
   under way finish, and finished clips are kept, because each is written as it completes.
5. Orphans are removed at the end, only if the user confirmed that in the plan.

**On a Linux PC with an NVIDIA card (as-qbbd.4).** Lines are checked as on a Mac, by
`worker/transcribe_cuda.py` (OpenAI's Whisper on PyTorch: the card with the most free memory,
never the CPU; the memory is given back after running out of it, and after any other error the
worker says `restart` in its answer and exits, so the next check starts a fresh one). The project's `whisperModel` names an
`mlx-community` conversion; the PC runs the OpenAI model of the same size (`pcWhisperName` in
`core/whisperModels.ts`), and a quantised or distilled one cannot run there. `LineChecking`
(`services/lineChecking.ts`) exists only on Linux (`localWorkers` provides it), and without it
everything is as on a Mac. It says why lines wait (`GET /api/line-checks`: no card as
`nvidia-smi` reports it, or a model the PC can't run; the narration page's red box), and every
route that records, measures or checks a line answers 409 with those words meanwhile. Voices are
still checked, and orphans removed. A check that fails on a paid take keeps the recording as the
line's clip, unchecked, its word timings spread evenly (an earlier take of the line that was
checked is kept instead), and a run goes on; a job lists such lines (`unchecked`) with why, and
the page offers to measure them. An extra take is kept the same way, with `notChecked` in its
file. A card lost while recording stops the run (`stopped`): nothing more is paid for, and the
lines not started are left as they were. Unchecked clips that are weak by voice or pace are
offered for measuring too.

### 8.3 Smaller actions

- Edit a character's style cue, speed or keywords, a line's cue, or the pronunciation table
  (built): saved at once, and affected lines show as stale (a speed is a settings change).
- Hear a cue before saving it (built: **Hear it** while editing a line's cue): the speaker's cast
  voice says the line after the cue as typed (empty: the character's style), as the cast says it.
  It is a take, not a clip: recorded with the free model (whatever the audition model is), the whole line in one
  request (Fish splits long text itself), kept in `content-studio/cache/takes/` under the take key, so
  the same cue on the same line is recorded once; nothing of the game's is written. The clip
  recorded afterwards uses the draft model, chunked and checked, so it can sound a little
  different.
- Edit the project's own words that sound the same (built: the Words that sound the same panel on
  the characters page, under Pronunciations): one group a row, words separated by commas, saved
  as a whole in the project file's `narration.generate.soundAlike`, refused if the file's groups
  changed since editing began. The project file is otherwise only read; the save keeps the rest of
  it, in its own indentation (a hand-compacted object is written out). Takes already recorded keep
  their heard share; the groups count from the next take on.
- Warn that `s1` retires (built): while the project file names `s1` for
  `narration.models.fish.draft` or `narration.models.fish.final`, a banner on every page says so
  (past tense from 1 January 2027, UTC) with Not now (until the page is reopened; nothing stored)
  and Switch to s2.1-pro. Switch asks first, then
  rewrites only the models that are `s1` to `s2.1-pro` in the project file, the same careful way
  as the sound-alike save (the second change the studio makes to the project file). The audition
  model and recorded lines are not touched. A clip made with `s1` counts as up to date under
  `s2.1-pro` (`sameModel`, `fingerprintMatches` in `core/fingerprint.ts`): Fish serves and bills
  them as one.
- Choose the stage models (built, as-3h4): the **Models** panel at the top of Setup shows the
  audition, draft and final models with Fish's rate and what recording the whole dialog once
  would cost (`GET /api/models`: the models, the dialog's lines and bytes over every part and
  language, the clips by the model they were made with, and what is recording or auditioning).
  A menu change is saved in `narration.models.fish.<stage>` (`PUT /api/models/:stage`, `{ model, was }`:
  the fourth kind of change the studio makes to the project file, the same careful way, refused
  when the file's value differs from `was`, for a model with no price or for `s1`, and while
  anything is recording or auditioning). The audition model, and a draft or final change that
  makes no recorded line out of date, save at once; any other asks first (`changeOf` in
  `core/models.ts`: lines made with a model that is in date now and would not be after). `s1`
  is offered only to a stage still on it.
- Retake a single line (built: Record, or Retake for a weak one), or accept a weak one as it is
  (built: Accept; the line shows as ok, "heard 80%, accepted", until it is recorded again). Or check
  a weak one again (built: Check again): Whisper hears the line's clip again, without new audio, and
  the line is scored and timed with today's rules (heard share and word timings in the lock and
  manifest, what was heard in the cache), as measuring does for clips never checked (§8.2); a take
  scored before the rules improved is not weak once checked again. Whisper hears the clip as kept
  (the levelled MP3, decoded), not the take as Fish sent it, so its score and timings can move a
  little either way besides. Only weak lines are checked again (an accepted one is ok as it is).
  A part's weak lines (or one character's) are checked again at once from the Generate panel (a
  job of kind `check`).
- Hear a part as the game plays it (built): on the lines page, **Play N lines in turn** plays the
  lines shown (filtered as the table is: one character, one status, a search) one after another
  in dialog order, every speaker; a row's **from here** button starts there. The list is fixed
  when it starts: filtering afterwards does not change it, and Stop stays offered. The row
  playing is marked and kept in view; a clip that fails is skipped.
- Extra takes of a line (built: **Takes** on its row, opening a list under it): **Another take**
  has Fish speak the line once more with the draft model, checked by Whisper when the project
  checks takes, and kept in the tool cache as a WAV with its score and timings; nothing of the game's is written. Each take is played, compared
  by score and length, and **Use this take** makes it the line's clip, encoded and written with the
  manifest and lock exactly as a recording is (the same `commitClip`), or dropped. A take made from
  other inputs than today's (the cue, text, voice or settings changed) is marked stale: heard, not
  used; a take keeps those values, so the reason names each old and new one (a take made before
  they were kept says that what changed is not known). A take is a draft one: a line whose clip is final is never taken back to the draft model
  (§8.4), so Use is refused for it, and a final clip landing meanwhile is kept as a recording
  keeps it. A broken file of the part is reported with its path, as a recording reports it. With a paid
  draft model Another take first asks what it can cost (the same `admit` as Record, priced for one
  take, not the `generate.takes` a recording is held to): **Pay up to $X** and **Cancel** replace the
  button, every take asks again, and nothing of the ask is kept; the take is charged to the budget
  confirmed, so no more than that reaches Fish. Whisper's best is not always the best read; this
  lets the ear decide.
- Keys on the lines table (built): a row takes focus (Tab, or a click); j/k and the arrows
  move, space or Enter plays, f plays from there, r records or retakes, a accepts, h opens the checks
  (voice, pace, words), c edits the cue, n the note, t opens the takes. A hint under the table lists them. Nothing while typing
  in a field, nothing with Cmd, Ctrl or Alt held (the browser's shortcuts stay its own), and on a
  button in the row space and Enter are the button's.
- A note on a line (built): a note to oneself under the line's text on the lines page ("too
  fast"), edited in place, with a **With a note** filter; kept in the tool cache, not committed.
  A note on a line that left the dialog is kept but not shown. A notes file that cannot be read
  is named as a problem and never written over: the notes are the user's own words.
- Refresh dialog (runs `refresh.part`; built).
- **Changes** panel (built): `git status` for the project's paths, so the user sees what to
  commit.
- **Spending** page (built): what paid recordings (and, with ElevenLabs, music takes) cost,
  project-wide and read only. Every
  recording made with a paid model (a whole part's, draft or final, or one line's record or extra
  take) is added to `content-studio/cache/spending.json` when it ends: when it started, part, language
  (the source language, as recording is), model, lines recorded out of lines planned, how it ended
  (done, stopped, or a failed line), and the dollars charged to its budget (`Budget.spent`: the
  studio's own price estimate as each line was sent, not Fish's bill). A recording that cost
  nothing is not saved, nor is a free model's. A recording running now is not in the file: the page
  reads it live from the job and its budget, shows it at the top and counts it in the totals.
  Running and saved are read in one turn of the record's writes (`SpendLog.read`), and a
  recording leaves the running ones in the turn that saves it, so it is never listed twice or not
  at all (as-wb1t). A
  studio killed mid-recording loses that recording's entry. A damaged file is reported with its
  file and path and never written over. The sidebar entry shows the total. With ElevenLabs, the
  record also keeps credits and paid music takes, in its version 2 (§8.6).

### 8.4 Model stages and final generation

There are three model stages in the project file: `audition` (candidate takes), `draft` (everyday
generation while the script and cast still change) and `final` (the recording that ships).

- **Now:** any stage may name any model whose price the studio knows (`core/prices.ts`). A paid recording, a job or one line, starts only when the user
  has confirmed the most it can cost (every line needing every take, priced when asked), and the
  account's credit covers it: the server works the ceiling out itself and refuses a request without
  a confirmation at least that high (answering with the ceiling to confirm), or when the credit is
  short or unknown. The confirmed dollars become the recording's budget: charged before every
  request to Fish, at that moment's price, it refuses another model than the one confirmed and
  anything beyond what is left, so nothing changed meanwhile (the project's model, a cue, the
  takes, a promotion ending) spends more than was agreed; without a budget only the free model
  can be used. All that running recordings were given is held back from the credit until they
  end (Fish may bill a request after it was charged); a recording refused after it was admitted,
  and a job when it ends, give theirs back. An audition on a paid model works the same with a
  budget per sitting, asked for by amount rather than by a ceiling (§8.1).
- **Final recording** (built): when `final` names another model than `draft`, the Generate panel
  offers **Draft** and **Final**. The final plan records every cast, translated line whose clip was not made
  with the final model yet (missing, stale, drafted, untracked), with the final model, priced and
  confirmed like any paid job. A clip is up to date if its lock matches the inputs with either
  model; one made with the final model is marked `final` in the line table, and draft plans
  leave it alone. A final clip whose inputs change (a cue, the text) matches neither and goes
  stale like any other, and the draft plan records it again with the draft model (so a paid clip
  edited afterwards becomes a draft one until the next final recording). A weak final clip is
  retaken only with the final model: from its row, or by the final plan when asked. With one
  model for both, on each of a part's voices' own providers, the part has no final step: a final
  plan or recording is a draft one (§8.6). A paid `audition` model is built too: its takes are paid
  from the sitting's budget (§8.1).

### 8.5 Music

The music workspace makes the game's **tracks**: looping background music, each act's own, one per
room or region as the game chooses, and short **stingers** (victory, game over) for the whole game.
As with characters and lines, the game says which tracks it needs; the studio makes them. A track
is made like a voice is cast: a brief, several generated takes to listen to, and one take chosen.
The spike's findings are in §12, decision 5.

**Files.** The music files' format is in [docs/project-files.md](project-files.md): the `music`
section of the project file (`from.part` for each act's loops, `from.shared` for the stingers, each
optional with at least one, `model`, `clips`, `manifest`), the track lists, the studio's edits
(`content-studio/music/edits.json`), style (`content-studio/music/style.json`) and lock
(`content-studio/music/lock.json`), and the manifest.
This section says how the studio uses them. An act's pages exist only with `from.part`, the
Stingers page only with `from.shared`. The number of takes and the output settings are fixed in the
code until a project needs another value. `model` (Balanced when absent) is the music model new
takes are made with, saved from Setup's Models panel (the fifth place the studio writes the project
file, with the same rules as the stages' models).

The clips folder is the studio's own: tracks that are not the studio's (RetroQuest's freetouse.com
files) stay where they are, untouched. The music files (the game's lists, the studio's edits, the
lock, the clips and the manifest) join the Changes panel (§8.3); the edits are committed, the
studio's own changes to the game's music. No music path may hold `{language}`: music is the same in
every language. The top-level `refresh.shared` (§5) is the game's command for what belongs to no
act (the stingers, and the sound effects alike), run in the project root by Refresh from the game
on the Stingers page, as `refresh.part` is for an act; without it the page has no such button.

**Track lists** (read only, written by the game): an act's loops in `from.part`, written by the
game's own `refresh.part` command for that part alongside its dialog, and the stingers for the whole
game in `from.shared`, written by `refresh.shared`. Both are lists in the game's order. A list that is there
and empty means the game asks for none; a list that is not there yet means the game has not listed
them ("The game has not listed the loops for Act IV yet."), and no track is taken for an orphan
because of it.

A track is `{ id, title, text, seconds, bpm?, key?, plays?, file? }` (project-files.md); its `text`
is what the studio calls the track's **brief**, in its pages, its API and its code. The file says
the kind: a track in the parts' lists is a loop, one in the shared list a stinger. A track's id
names its file in the one clips folder, so it is a slug (`^[a-z0-9]+(-[a-z0-9]+)*$`) and unique
across the game (a second use is a problem with both files and paths, and neither track is shown or
made until it is resolved). `plays` (where the game plays
it, shown under its name), `file` (the music file the game plays for the track now, a path inside the
project root to an `.mp3`, `.ogg`, `.wav`, `.m4a` or `.flac`; read only, never moved, levelled,
re-encoded or written, and never taken as a chosen take) and `bpm` and `key` are optional; `text` and `seconds` are the game's
starting point. Tracks are always instrumental (no lyrics). `bpm` and `key` ("D major") are passed
to ACE-Step as its own fields. A stinger is at most 10
seconds.

**Worded for the model** (as-951b; `musicPrompt` and `effectPrompt` in `core/requestWording.ts`, pure,
called by the services where each request is built; §12 decision 11). The brief the person wrote and
the game's text are never changed, and neither is any file or lock: only the request sent to a
model is worded for it. ACE-Step is asked for `instrumental video game soundtrack, <brief>` (a
stinger: `stinger`), with tempo and key in their own fields; Stable Audio Open for `Soundtrack,
instrumental video game music, <brief>, <key>, <bpm> BPM`; each without a closing full stop or a
", no vocals" clause (every model is told it is instrumental another way). A track's style words (the act's, then the game's) follow the brief in all three music prompts.
Eleven Music and
Small SFX are otherwise asked as before: the brief with `, 84 BPM, D major` added, and the description as
written.

**Edits** (`content-studio/music/edits.json`, read and written by the studio): what the studio
changed of a track's brief, length, tempo and key, `{ id: { text?, gameWas?, seconds?, bpm?, key?, actStyle? } }`,
like a line's cue over a character's style; `null` for `bpm` or `key` means none, over the game's. A
field changed on the track's page is saved as the field is left and marked "changed here"; "use the
game's", or a value typed back to the game's, removes it again. A reworded brief is saved as `text`
with the game's brief it was written over (`gameWas`). When the game's brief later differs from
`gameWas`, the track's page says "The game's brief changed since you changed yours." with the game's
brief now, **Use the game's** (the studio's brief goes) and **Keep mine** (`POST
/api/music/tracks/:id/keep-mine`: the studio's stays, `gameWas` becomes the game's brief now), and
its list shows "game's changed" beside the brief, as sound effects and images do. The game's lists
are never written. Validated like every resource and written through `writeOrRefuse`, one track per
line in id order.

**Style** (as-19zl; `core/musicStyle.ts`, `services/musicStyle.ts`,
`ui/features/music/MusicStylePage.tsx`; screens `docs/ui/as-19zl-states.html` and
`as-19zl-track-states.html`). The tracks of a game, and of an act, share words as its images share a
style: one text for the whole game and an addition per act, in `content-studio/music/style.json`,
the studio's own and never a game file. A file of its own, since the edits file is keyed by track
id. A loop is made from the game's words and its act's (its own `actStyle: false` in the edits
leaves the act's out), a stinger from the game's only; the brief is never changed. They are worded
into the request after the brief, the act's before the game's (`musicPrompt`).

A take and a lock entry record the words used (`inputs.style: { game, act }`, absent for none), so a
track whose chosen take was made from other words is "changed since chosen", with no style written
marking nothing, and putting the old words back taking the marks away. The take fingerprint holds the
words only when there are any, so no fingerprint from before the style changes. A take is tagged
"earlier style" (or "earlier brief and style"). While the style file cannot be read, nothing is
compared for the style and takes are made from the brief alone (and so are marked once it can).

The **Style page** (`#/music/style`, "Style" in the sidebar and the rail after Stingers, no count)
saves a box as it is left (`PUT /api/music/style`). Above the boxes it counts the tracks older than
the style by list, and **Accept all** asks in place, then `POST /api/music/style/accept { tracks }`
counts them as made in the style: only `inputs.style` changes, so a brief, length, tempo or key that
changed too stays marked. A track's page shows the words added, with the act's tick
(`PUT /api/music/tracks/:id/act-style`), and its Accept settles the style with the rest.

A box holds at most 2000 characters. ACE-Step documents its caption as under 512 characters and
cuts its text input at 256 tokens, so a long brief with long style words can lose the end of the
request (tempo and key first, then the game's words). Not heard in the studio; keep the style short.

**Pages.** The sidebar lists a workspace's acts only while one of its pages is open (Narration's
acts the same way); on Setup and the project pages both are folded. Each act shows how far it is,
done out of all: a narration act its lines that are ok in the language shown ("620/624", read with
`GET /api/narration/progress?language=` every few seconds while the acts are listed, its line count
until then), a music act or Stingers its tracks with a take chosen and up to date, an images act its
images finished out of all (those the game's lists disagree on counted, never done; an image is finished when its main take is chosen and up to date, every patch has a chosen take on the take in the game and every named area is placed on it, as-2964.2: `ImageRow.missing`, status `incomplete`). A count is green when all are done, red when fewer than three
quarters are, yellow between (an empty list has no colour). **Workspace totals** (as-2964.1; `ui/workspaceCounts.ts`): the Narration, Music and Images rows
carry the same count summed over every act (Music with the Stingers), on every page, open or not, next to
Sound effects' own: Narration's lines that are ok in the language the narration page shows (else the
game's first), read with the same progress query, now polled on every page, and no number until it is
known; Music's and Images' from the project summary, Images' by `imagesDone`. An act that cannot be
read is left out: the count is the sum of the rest in the warning colour, its hover adds a line
`Act 3 left out: <reason>` per act (no number when none can be read). Nothing to count shows `0/0`
without a colour. The folded rail gives each workspace icon a dot (green all, amber some, grey none)
and its tip `Music · 38/52 tracks done`. At the top of each list's page the
same count stands large beside a ring filled to the share done, the other statuses' counts in chips beside it ("Lines up to date 620 / 624" on an act's narration overview, "Tracks up to
date" on a music act or Stingers, "Images finished" on an images act) and, while some need
attention, says how many ("4 need attention ›") and links to them: the act's lines page, which
opens on the lines needing attention, or the same music or images page with `?show=attention`,
which lists only the tracks not chosen and up to date (or the images not finished, incomplete ones included, with those the game's lists
disagree on), with "Show all" back. Music opens into the acts and
Stingers, a page each, listing its tracks
with their status (see Status below). An act's page has **Refresh from the game** when the project
has `refresh.part`: the same command as Refresh dialog, which brings the act's lines and loops
together, and its summary names the loops added and removed besides the lines. A refresh of an act
and takes being made for its tracks refuse each other, as a refresh and a generation do, and so do a
refresh of the stingers and takes being made for a stinger. A project without a `music` section
shows Music with a page saying how to add one. **Plays.** Each row of a list has a **Plays** column saying what its play button plays: the chosen
take ("Take 3", even when the brief changed since), else the game's own `file` ("The game's file"
with the name beneath), else nothing ("Nothing to play yet", no button). A file that is
not on disk when the page loads is marked "The file is not there." and has no button either; the
empty cell keeps the column aligned.
Play runs once from the start (a loop too), one row at a time, and stops on leaving the page; a
play that fails says so in its row. The audio is `GET /api/music/tracks/:id/current`, which the
studio resolves itself from the row (the page sends no path). A track opens its own page (built: its Brief panel and its Takes panel; its board: the In the game block with Un-choose, Make N more takes, Stop, Drop, Choose, earlier-brief marks, and an amber box above the Takes panel when the track changed since its take was chosen, with
**Accept** when what changed is the brief, tempo or key: `POST /api/music/tracks/:id/accept`, in the
board's turn and the project's choice turn, writes those into the lock entry's `inputs`, so the
chosen take counts as made from them and the track is up to date with the same music; a changed
length needs a new take, so the box says so and offers no Accept, and the service refuses it (409),
as it does a track with nothing changed or none chosen).

**The rail.** The fold button («) at the right of the sidebar's brand row folds it to a 72 px rail
(» unfolds it; so does the `[` key, except while typing in a field): the studio's mark (its tip is
`<project> · <folder> · <$n> credit for paid models`), the workspaces as an icon over a short name,
and after a thin line the project pages (Cast, Changes, Spending, Setup, with Setup's problem
count as a badge). Under the open workspace the rail keeps its acts as pills ("Act 1"… by position,
"Style", "Stingers") with a dot (green all done, amber some, grey none; none for an entry with
nothing to count; each workspace icon has the same dot for the whole game, its tip the count), the open one outlined in the accent; every entry's tip is its full name and
count. The choice is the person's, kept in the browser's local storage (`content-studio.sidebar-folded`,
`src/ui/sidebarFold.ts`), never in the project; where the browser keeps nothing the sidebar opens
unfolded. The rail is a sticky full-height column on the left at every width (scrolling on its own
when the window is short) and the page fills the rest; only the unfolded sidebar stacks above the
page in a narrow window.

**Takes.** A take is the brief generated with a new seed, and shaped at once, so what is heard on
the board is what the game will play:

- a **loop** is generated 35 seconds longer than `seconds` (`LOOP_EXTRA_SECONDS`), since a take is
  written as a song: a quiet intro, a build, a close. A loop cut from the take's first second ended
  at late-song intensity and came round to the intro, dropping in energy each time (as-qjvk). Where
  in that spare the loop is cut is chosen for each take (as-upia, below). The loop opens on the
  take's own material at full level; its last 4 seconds (at most half a short loop) crossfade from
  the take running on into the 4 seconds before its start, so the end runs into the beginning
  without a seam and nothing of a later part is heard when it is played from the start (as-c6i4: it
  used to open on the blend, a few seconds of the take's climax that then settled). The crossfade is
  equal power, so where both sides are loud it sums past full scale (ACE-Step peaks a take at
  −1 dBFS): the blend is held at full scale there, never wrapped round to the other sign. A loop is
  shaped when its take is made, so a take made before this keeps its old shape (a take from before
  as-c6i4 its blend at the start, one from before as-qjvk its start 4 seconds into a take only 20
  seconds longer, one from before as-upia its start 20 seconds in), also when chosen again, and its
  seam mark (and seam figure, if not yet measured) does not describe it. The board plays a loop take
  around its seam (8 seconds up to its end, the blend last, then its first 4) as well as from the
  start.

  **What 35 and 20 were chosen from** (as-qjvk, 2026-12-27): 141 loop takes then stored for
  RetroQuest, all 60 s and each as shaped then (its first 4 seconds blended, so only what follows
  was read). The time until a 4-second average is, and stays, within 2 dB of the second half's
  median was at most 4 s for half of them, 12 s for three quarters, 22 s for 85 %, 26 s for 90 %
  and 30 s for 95 %, so a start fixed at 20 s still left about one loop in six or seven opening
  below its own level. 20 s (`LOOP_START_SECONDS`) is now only where a loop starts when nothing
  tells its windows apart. A take closes as a song does, fading from 5 to 14 seconds before its end
  (the spike), which 35 seconds more leaves room to keep clear of. Not measured: the close of
  takes made 35 s longer (their times are measured, below);

- a **stinger** is generated at ACE-Step's shortest, 10 seconds, and cut at its own end (its
  trailing silence trimmed) or at `seconds`, whichever comes first, with a short fade-out (a
  fanfare asked for at 10 seconds ends after about 6).

The numbers are fixed in `core/musicTake.ts` and its tests. A take is cached in
`content-studio/cache/music-takes/<track>/<hash>.<n>.wav` by a hash of its inputs (brief, kind,
seconds, bpm, key; the hash still begins with Balanced's recipe, so choosing a model never changes it) and a take number counted from 1 per hash, with `<hash>.<n>.json` beside it
(seed, length, waveform bars). The same seed does not make the same take again on the Mac, so the cache keeps the take
itself; the seed is kept with it, in the board and the lock, to say where it came from (absent from
a take whose model takes none, as ElevenLabs' will not, §8.6). The brief a
take is made from is the game's with the studio's changes over it. What is built is the Takes panel on a track's page: "Make N takes" (when there are none) queues N, 1 to 6 from the count menu (as-3ek),
made one at a time on the GPU queue, each a dashed card with a progress bar (about 2 minutes
expected with Balanced, measured) and its time left, then a card with play (a loop take comes round until stopped,
sample for sample on Web Audio, with the take fade at its start and stop only), its waveform (a loop's seam
marked where its closing blend begins, and a line where it plays while it plays), its length and, for a loop, **Hear the seam** (`GET …/takes/<file>?seam=1` is the last 8 seconds
followed by the first 4, one WAV). A take that fails is kept as "could not be made" with the
generator's reason and **Try again** (remakes that number, from the brief as it is then, under its hash); the other takes stay, and every failed take stays shown with its Try again when the brief changes (as-cgl). Takes are made from the brief on disk, so a press of Make or of a failed take's Try again first sees every field of the Brief panel saved, as an image's prompt is (§8.7): both buttons and Make's menus are off meanwhile, and no takes are asked for if a field could not be saved or cannot be read (as-ygl). The head of this panel and of a sound effect's is one piece (`ui/components/TakesHead.tsx`, as-axsu): the heading, Stop, the menus and Make, and directly under them, above the takes, the red line or the "The takes could not be made" block of Stop or Make (a failed take's Try again is a Make). One line at a time: a press of any Takes button clears the line the previous press left. A worker the
computer killed (exit code 137, most often memory running out) says so in plain words, never its
log: "The music generator was stopped by the computer, most likely because it ran out of memory.
Close other music jobs, then Try again." The making state is
in memory (a restart forgets a failure, not a take). The board for a track shows its
takes as cards: The count menu ("Number of new takes", between the model menu and the button) starts at 2 and keeps what was picked after a press; it is page state, never remembered. **Make N more takes** generates N more (two by default, about four minutes on Balanced), made in the background, so
the page can be left meanwhile; **Drop** removes one (not the chosen one); **Choose** writes one at
once, without asking, since the take it replaces stays on the board to be chosen again. Takes made
from an earlier brief stay, marked "earlier brief". The board is kept in
`content-studio/cache/music/<track>.json` (a track id is a safe file name): `{ next, takes: [{ n, hash, seed?,
seconds, peaks, inputs, model, movedFrom?, trim? }] }` (`model` is the recipe of the music model that made the take, which Choose records in the lock; a board without it is read as Balanced, the only model there was), the take's WAV beside the others in `music-takes/<track>/`. Take
numbers are per track and never reused (`next` is reserved when takes are asked for), and a take
is on the board only once its WAV is written. The cache no longer keeps a sidecar file per take. A dropped take is just gone:
seeds don't come back, so nothing is ruled out.

**Trim silence** (built, as-k7i.1; stingers only, not loops): every stinger take card, and the take in the In
the game block, has **Trim silence** at the left of its bottom row. One press cuts the near-silent start and
end of the take (`core/musicTrim.ts`: samples at or under 300 of 32768, the level a stinger's last sound is
found by, count as near-silence; 0.05 s of lead-in is kept at each cut, and a side with under 0.05 s to cut
is left alone; "nothing to cut" and "near-silent throughout" grey the button with the reason). The take's WAV
stays as generated; the cut is kept on its board entry as `trim: { start, end }` (seconds cut from each end),
so it survives a reload and travels with Move…, and **Undo trim** removes it. The view carries `trim` (with the
length left) or `trimmable` (`cut`, `nothing`, `silent`, scanned once per file and cached in memory); the card
shows the waveform at its full width with the cut ends hatched, the new length (m:ss.s), a "trimmed" tag and a
line naming the ends that lost something, to one decimal (`cutLine`). Play uses `GET …/takes/:file?trimmed=1`, the part between the cuts.
**Choose** cuts the WAV before encoding, so the game's file holds the trimmed sound and the manifest the
trimmed duration; Trim silence and Undo trim on the take already in the game re-commit it (the same
`commitChoice`) first and write the board only if that worked, so a failure leaves both as they were. A board
that cannot be written afterwards puts the track's clip, manifest entry and lock entry back (`keepMusicChoice`, in
the project's choice turn, so what another track chose meanwhile stays; as-271h), answered with the refused
board's name ("content-studio/cache/music/<id>.json could not be written: permission denied", as the effects trim) so the line's "The game still plays it as it was." holds; if even that fails the refusal carries
`gameChanged` and says ", and the game’s files could not be put back", with nothing claimed about the game.

**Move a take** (built, as-824): a take that is made, not chosen and not dropped can be moved to another track of
the same kind (loop to loop in any act, stinger to stinger) from the **Move…** button on its card, which opens a
dialog listing the game's other tracks of that kind with their status and length. A move is a move, not a copy: the
take leaves one board and joins the other's, as that track's next number (`max(next, the numbers being made there +
1)`), keeping its sound, seed, model, length and peaks, but with the destination's hash and inputs, so it counts as
made for that track's brief (never "earlier brief", and choosing it reads plain "chosen"); a later change to that
brief marks it as for any take. Its board entry gains `movedFrom: { title, n }` (the track's title as it was and
the take's number there), kept for good and shown on the card and the In the game block. The service takes both
boards' turns in sorted order, refuses the chosen take, an unreadable lock, a destination or source whose list is
being refreshed from the game, and a kind mismatch, and writes the destination's WAV, then its board, then the
source's board, and removes the source's WAV last, so a crash part-way leaves the take on both boards, never on
neither; a refused write among the three undoes the earlier ones (`writeTogether`), so nothing moves and the answer
names the file. The manifest, lock and clips are not touched. The page stays on the first track and says where the take
went (a line that is not kept across a reload).

**Fades of a stinger take** (built, as-k7i.2): every stinger take, and the chosen one in the In the game block, has a **Fades…** button that opens an editor in place of the card's waveform and buttons (loops get none): play it with the fades as they stand, a taller waveform with a draggable handle at the inner end of each fade, boxes for Fade in and Fade out (0.05 s steps; 0 is no fade) and a Shape menu (Smooth, a raised-cosine curve, or Straight, a linear ramp; one shape for both fades). Fades belong to the take: its board entry gains `fades: { in, out, shape }` (absent when it has none; `core/fades.ts`), kept through a move, gone with a drop, and never in the lock or the manifest, so a fade never marks a track "changed". The take's WAV on the board stays as generated. `applyFades` (pure) turns the WAV and the fades into the sound the game plays; **Choose** encodes that sound, so the game's `<track>.mp3` always holds the faded sound, never settings for the game to apply. `PUT /api/music/tracks/:id/takes/:file/fades` saves (`DELETE` removes, back to the take as generated); both run in the board's turn, refuse a loop, a take that is not there, lengths together longer than the take or negative, and a lock that cannot be read. When the take is the chosen one the game's file is written again first (the lock untouched) and the board second, so a failed encode changes nothing, and a board that cannot be written puts the game's previous file back (as-1wo: a failed save leaves the game byte-identical; if even that fails the refusal carries `gameChanged`), answered as a refusal with its reason ("The take board could not be written."), not a bare 500. A failed save or remove shows its red failure line above the editor's hint (as-8og). On the chosen take the failure line adds "The game still plays Take n as before." ("with its fades" for Remove fades), and nothing about the game when `gameChanged`. While the editor is open in the In the game block, the block shows the "fading" chip, and neither its own button row nor its line about Un-choose is rendered. `GET …/takes/:file?fadeIn=&fadeOut=&shape=` serves the take with those fades in its sound, so the editor and the cards play what the game will; a take with fades of its own plays without Setup's playback fade (`takeFade`), on its card, in the editor and in the In the game block. A trimmed take is faded after the cut: the fades' lengths are of the part between its cuts, the editor draws that part, and the game's file is the trimmed sound with the fades over it (`playedOf` in `services/musicTakes.ts`; `?trimmed=1` serves only the cuts, so fades asked for in the same address are not applied twice). Saving fades on the chosen take rewrites only its music file (`commitChoice` with `soundOnly`): the manifest and lock, an Accept included, stay as they are. One editor is open at a time (the other Fades… buttons are greyed with the reason), and while the lock cannot be read Fades… is greyed with Choose, Drop, Move… and Trim silence.

**Choose** levels the take to −20 LUFS as narration is levelled (`level.py`'s commands; RetroQuest
levels its music to −20 today) and encodes it into the clips folder as `<track>.mp3`, stereo,
160 kbps, with ffmpeg's LAME encoder, which writes the header that tells a decoder how much
padding to drop. The game loops a track, and a looping effect (§8.10), as a decoded Web Audio buffer
(`decodeAudioData`, then `source.loop`), so it repeats without a gap when the browser decodes exactly
the samples that were encoded; a looping `<audio>` element is only the game's fallback and is not
relied on. **Where it does** (as-8gml, measured on macOS with the studio's ffmpeg arguments, the
decoded and looped samples compared with the WAV's, not listened to): Chrome 158 and Firefox 159
(Playwright's build) keep the whole loop with no silence added (in the sweep described below, four of
its files decoded 23 samples, 0.5 ms, longer in every engine, with sound there, not silence). The game's desktop copy is Chromium,
as Chrome is. **Safari 27.2 does not always**: it loses up to a frame of audio (11 to 26 ms) and
leaves silence where the buffer ends (10 to 23 ms in the sweep), a gap at the seam. This was seen only in files whose LAME end padding is
a whole frame (1152 samples) or more, and not in all of those: of 384 encodes of 2 s and longer in
Playwright's WebKit, which decoded as Safari did on the files both were given, 33 of 192 such files
were damaged and none of the 192 with less. The padding follows from the loop's sample count. Every
looping clip RetroQuest ships today has less than a frame, so none of them gaps. Eight clips that play
once have more; of those, only `shop-bell` lost audio (in Safari, and in WebKit, where all eight were
decoded). The fix is the studio's, with the formats unchanged
(as-9k96): when a loop is shaped (`shapeLoop`, `shapeEffectLoop`) its sample count is cut by at most 576
samples (`loopFrames`) so that its count modulo 1152 is 0 or above 576, before the seam crossfade, so the
end padding stays under a frame; a loop already chosen keeps its length until its take is made again. A
loop's length in the manifest is therefore up to 13 ms (576 samples at 44.1 kHz) under what was asked.
A music loop is cut where its end and its beginning match best (as-upia): `loopWindow` (`core/musicBeat.ts`) slides the start over the take's spare. What a window is judged by, in decibels (less is better): the level difference of the two stretches blended (the 4 s before the start and the 4 s that end the loop), plus twice how much louder or quieter their blend is than the 4 s running into it, plus, on a steady beat, 9 times how far their onsets fall short of lining up exactly. Windows where the take is within 2 dB of its own level (the median of its 4 s stretches) both in the 4 s after the start, which the loop opens on, and in the 4 s before it, which the end runs into, come before all others, so neither a quiet intro nor a breakdown is chosen for matching well. The blend's level is guessed from 10 ms step levels for every one of them, and worked out sample by sample, as `shapeLoop` mixes it and at the length it will cut, for the 100 that look best, since stretches that add up or cancel are not told by their levels. Windows within 0.1 dB of each other count as equal: the one starting nearest 20 s wins, then the length nearest the asked one, then the earliest, so a take always gives the same loop. With a steady beat (the take's own, from onset autocorrelation over 60-200 bpm; a steady peak within 8% of the brief's bpm, also outside that range, is the beat when it reaches 60% of the best match and either one of the two candidates is a whole number of the other's beats or the onsets repeat at least as well one bar of it on as one bar of the other, since a beat and a half often lines up better than the beat and bars of it stumble (as-0898); else the brief's bpm only chooses among near-equal peaks, folded by `TEMPO_FOLDS`; a bar taken as 4 beats) the start is on a bar line and the length a whole number of bars within half a bar of the asked one, give or take 15 ms (as-cuh2: a loop a beat off its bars stumbles each time round; so music in 3/4 is held to bars of 4 beats too, and may come round off its own); that length is then moved to the nearest one `loopFrames` keeps, at most 288 samples, so what was judged is what is cut. A take with no steady beat (ambient) keeps the length asked, trimmed by `loopFrames` as before. `shapeEffectLoop` passes no tempo and is unchanged: its take has 1 s of spare, so there is nothing to choose from. The loop's length is shown as it is, up to half a bar from the seconds asked. One-shots are not changed. As for narration,
the encoder writes a hidden temporary file in the clips folder, renamed into place together with
the manifest and lock update: the temporary file is renamed over the clip, the manifest written, the lock last, all in one turn per project. A failure of the encode, or of reading the manifest or lock, leaves everything as it was (Choose and Un-choose then say which of the two could not be read and that nothing was changed, the manifest first when both are broken, as-kvz); a write that fails after the rename (a full disk) leaves the new clip beside the old lock, and choosing again repairs it. A take is chosen and dropped in the track's board turn, so neither slips between the other's check and write, and a drop is refused while the lock cannot be read. **In the game** (as-7o1): what the game plays is shown on its own block between the Brief and Takes panels, and the Takes panel lists only the takes that are not chosen (a drop of the chosen one is still refused, 409). The block is one of three things, from the track row (`inTheGame` in `core/musicChoose.ts`; `TrackRow.gameFile` is the game's own file whether or not a take is chosen): the chosen take (green, "chosen", play, waveform, length, Hear the seam, **Un-choose**), the game's own file when none is chosen (green, "The game's own file" and its path, no Un-choose; amber and "The file is not there." when it is not on disk), or a dashed "Nothing plays here yet", also on a brand-new track. While the music lock cannot be read, what a track plays is not known (`CurrentMusic` `unknown`, as-77u): the block is amber, "The music lock could not be read", with no Un-choose (an Un-choose pressed before the lock broke is refused, 409, and its red "Take N could not be un-chosen: the music lock could not be read. Nothing was changed." stays under that amber block after the page re-reads, with focus on the block), and the list's Plays cell says "Not known", never the game's own file, since the lock is what says a take is chosen (as-x73): the same holds elsewhere: every track's Status chip says "not known" (amber) and the list's line says which are chosen is not known instead of counting; the Takes panel (`MusicTakesView.chosen` not known) lists every take, the chosen one among them, with Choose and Drop disabled and one amber line saying why once there is a take card. A chosen take whose clip is gone turns the block amber ("music file missing") with Un-choose and **Choose again**, which writes the file again. **Un-choose** asks first, since it deletes the take's music file from the game, then (`POST /api/music/tracks/:id/unchoose`, in the board's turn and the project's choice turn) writes the manifest without the entry, sets the clip aside under a hidden name and, last, writes the lock without it, deleting the clip only then (`takeOut` in `services/takeOut.ts`, shared with sound effects, images and image patches, as-kxib); a write that fails puts back what was already changed, so the track stays chosen and "Nothing was changed." is true, and if that put-back fails too the red line says so ("…, and the game’s files could not be put back.", `gameChanged`) instead (as-z8i5); a write the disk refuses (a read-only folder, a full disk) is said as "the game’s file could not be written", never the system's error and a temporary file's path (as-8ql); the take stays on the board, to be chosen or dropped, and the game goes back to its own file or plays nothing. The game's own file is never un-chosen, written or deleted. A track with no chosen take is refused (409). Clips are served only as plain files in the music clips folder (`GET /api/music/clips/<track>.mp3`: no folders, links, hidden files or the manifest). **Red failure lines** (as-usv): a track's page shows at most one, the line of the action pressed last (Choose, Choose again, Drop, Trim silence, Undo trim, Save fades, Remove fades, Un-choose once confirmed, Make more takes, Stop, Accept, Move once confirmed). The Takes panel holds the last pressed action's key (`ui/features/music/trackActions.tsx`, a context for the cards, the In the game block, the Fades editor and the Move dialog); each line shows only while its key is the last, so opening or cancelling an editor or a question clears nothing, and the lines never outlive the page.

**Status** of a track, from the lock and its takes: "chosen" (`ok`), "not chosen" (no take chosen),
"changed since chosen" (`changed`; the track's page says what changed: the brief, length, tempo or key), "music file missing" (a take was chosen but its clip is gone from disk), "not known" (`unknown`, amber, while the music lock cannot be read), and "making 2
takes" while its takes are being made. **Stop** stops the track's takes: the one being made ends at once
(the music worker is stopped, and starts again with the next take) and is discarded, nothing on the
board or on disk, and the ones waiting never start; the takes already made stay. A take that fails says why, and **Try again** makes it again; the other takes
are kept. Without ACE-Step or its models on the computer, a track's page says so, with **Open
Setup**, and takes cannot be made.

**Manifest** (`manifest.json` in the clips folder, what the game reads): `{ track: { file,
duration } }`, its layout fixed once written. The game decides where a track plays, so the kind is
not in it.

**Lock** (`content-studio/music/lock.json`, committed, one entry per line, `{ fp, model, seed?, list,
take, inputs, at }` as project-files.md gives it, `inputs.text` being the brief and `list` an act's
id or `shared` for a stinger): per track, the chosen take's model,
seed (when its model takes one), the number of the take on the board, a hash of what went into it (brief, kind, seconds, bpm, key; not the output settings,
as narration leaves the loudness out; the chosen take's own inputs, so a take from an earlier brief
leaves the track "changed since chosen"), which list it came from (an act or the stingers), and when
it was chosen. The model is not a cause: a take keeps the model that made it, and changing the project's model (or
making takes with another) never marks a track `changed`. A track is `not-chosen` (no lock entry), `chosen`, `changed` (its brief, length, tempo or key
differs from the chosen take's own: the old one keeps playing in the game until
another is chosen; the page says which) or `missing` (a take was chosen but its clip is gone from
disk, which is said ahead of `changed`). A manifest entry without a lock entry is reported as a problem (with the orphans).
Nothing is generated again by itself: a new brief means new takes. A track the game no longer lists,
while its list is there, is an orphan, shown on the page of the list its lock entry names under
"Music the game no longer asks for": a play button, its name (its id as words, since
the lock keeps no title) with its file name under it, when it was chosen, and **Remove**. Remove
asks first ("Remove the music for Castle gates?", saying what goes) and then deletes, in this
order so a failure can be repeated, its manifest entry, its clip, its board and takes and its lock
entry, then its edits entry (which the next save of the edits would drop anyway) (`POST /api/music/tracks/:id/remove`, 404 for a track that is not
an orphan; a manifest or lock that cannot be read deletes nothing). A list that is missing or
unreadable has no orphans, and one another list names is not one. The edits and board of a track
never chosen that no list names are dropped at the next save of the edits, and only when every
list is there (which list named a track never chosen is not known); while a list is missing,
nothing is dropped.

**Make takes for every track with no chosen take** (as-23x.1): the "Tracks up to date" panel of an act's
page and of the Stingers page has, on its right, "N tracks have no chosen take" and **Make 4 takes each**.
The press only opens a question in the panel (the total, the model and the time, or on Eleven Music
that ElevenLabs bills each take and the total price on the button; the tracks by name; who is left out
and why); **Make N takes** then calls `POST /api/music/lists/:id/make-all`, which runs `planMakeAll`
(`core/musicMakeAll.ts`) on the list: four takes (`TAKES_EACH`) through the ordinary `make` for every
track whose status is `not-chosen` (a changed or missing chosen take counts as chosen), that is not
already making takes and that the project's model can make at its length (`canMake`); nothing is
started if music cannot be made yet (`GET /api/music/model-state`), and if one track fails to start
those already queued are stopped (the page says nothing was made). While any track of the list is
making takes, the panel shows the running line and **Stop all** (`POST /api/music/lists/:id/stop`,
every waiting or running take of the list) instead of the button; it is worked out from
`GET /api/music/making`, which now also counts each track's failed takes (`MusicMakingSummary.failed`,
a track with only failed takes has no "making" chip), so it survives a reload. The latest press of each list is
remembered by the running studio (as-4m0; `contentStudioMusicBatches` in `services/musicTakes.ts`, one per
list, so an act's page and the Stingers page each have their own; `GET /api/music/lists/:id/batch`):
total, tracks, failures before it, the press's own takes that were stopped, by Stop all or on a track's
own page (each take Make all starts points at its press, and `stop` counts it there, so takes
started by hand, on any track, are not, and a take stopped is never counted as made; as-z1l), and `running` while any of
those tracks has a take waiting or being made. The page shows the summary line ("Made 14 of 16 takes.
2 could not be made — X says why.") whenever the press is there and not running, so a reload, a new tab
or a page opened later shows it too, until Close (`POST /api/music/lists/:id/batch/close`, for every
tab), a new press, or takes started by hand on a track of the list (they end a finished summary for
good; a press still running is left alone). A quit forgets it, like a failed take; nothing is written to
the project. Open tabs poll it (3 s while takes are made, 5 s while a summary shows) so a Close elsewhere
arrives. A take stopped from a track's own page during a press counts as made in it.

On the Stingers page (as-23x.2) the same panel says "stinger" throughout (heading "Stingers up to
date", column "Stinger", every line of the press: `Noun` in `ui/musicMakeAllText.ts`), counts the
whole page whatever the "needs attention" filter, and never leaves a stinger out for its length (all
fit every model). Refresh from the game and the press exclude each other there, and the page shows it
before anyone presses: while any stinger take is being made (from `GET /api/music/making`, so also
takes made by hand) Refresh from the game is greyed, and while the refresh runs **Make 4 takes each**
and an open question's **Make N takes** are greyed, each with its reason as hover text and accessible
description (`aria-disabled`, so they stay focusable). An act's page does not do this.

**Generator.** `MusicGenerator` (`services/music.ts`) generates one take as a WAV, from the brief,
kind, seconds, bpm, key and seed, so tests run with a fake. The real one is a Python worker
(`worker/music.py`, ACE-Step through uv, the models loaded on the first take and stopped with the
studio), the same JSON-lines protocol as the Whisper worker. Both workers run in the studio's own
`worker/` folder, not in the game's repository the studio runs from, so what they write beside
themselves (ACE-Step's `.cache/acestep/progress_estimates.json`) stays with the studio, ignored by
its git. Every local worker (music, sound effects, Whisper, and each image take) runs in its own
process group (`services/stopWithStudio.ts`), so stopping it stops what `uv run` started too, and
the studio stops every one on exit, Ctrl-C, SIGTERM and its terminal closing; it watches for
these before it starts a process, so a signal that comes as one starts stops it too. Each request names
the pair of models to make the take with (`dit` and `lm`, folders in the checkpoints folder); the
worker loads a pair on the first take that needs it and swaps it, freeing the
old, when a take asks for another. The pairs are the **music models** (`core/musicModels.ts`), each a
plain name, the generator's own names and how long a take takes: **Balanced** (XL turbo, 4B planner: the
model of decision 5, the default), **Quick** (XL turbo, 1.7B), **Quickest** (turbo, 1.7B) and
**Careful** (XL sft, 4B). Each also has the diffusion steps its takes are made in (`steps`, sent with
the request): 8 for the turbo models, which ACE-Step allows no more, and 50 for Careful, which is
what decision 5 judged it at. The studio gives ACE-Step as long for a take as it waits for the worker,
30 minutes (ACE-Step's own limit is 600 s, which a take of 50 steps can pass). The measured times are
given at the end of this section.
The project's model is `music.model`; a track's Takes panel has a menu "Model for new takes" that starts
on it, holds while the page is open, and applies only to the takes being asked for; each take card
names its model; Try again remakes a take with its own. A model whose folders are not on the
computer is marked "not on this computer", can still be the project's default (a teammate may have
it) and cannot make takes here. The closed menu shows a short label (`shortMenuLabel`: the plain name
and the time, or why the model can't be used) so it fits beside the button in a narrow window; the
opened list keeps every entry in full, so the label is dropped while the list is probably open
(on a click, Space, Enter, F4 or an arrow key) and comes back on a pick or when the menu loses focus; a
list dismissed without a pick shows the full label until then.

**Stable Audio Open** (as-ui4) adds two models of another generator: **Short** (Stable Audio Open
1.0, about 47 s of music at most) and **Shortest** (Stable Audio Open Small, about 11 s). Each
`MusicModel` has a `family` and a `longest` piece in seconds; a loop is generated
`LOOP_EXTRA_SECONDS` (35) longer than it plays, so Short makes loops up to 12 s and Shortest none, and
every stinger (at most 10 s, generated at 10) fits both. `canMake`/`lengthReason` (`core/musicModels.ts`)
decide it: a track's menu greys a model that cannot make its length with the reason ("makes loops up
to 12 s · this one is 1:30", which wins over "not on this computer"), the track's line says why when the
picked model, Setup's included, cannot make it and the make button is disabled until another is picked, and
`make` refuses it too. Setup's menu greys nothing and, while a Stable Audio model is the default,
says how many of the project's loops (`modelsView`'s `loops`) are longer. The menus are two groups,
"ACE-Step · any length", "Stable Audio · short music only" and "ElevenLabs · in the cloud,
paid" (§8.6). A second worker
(`worker/stable_audio.py`, `services/stableAudio.ts`, stable-audio-tools through uv, offline: no
token is read) loads a model from its own folder in `~/.cache/stable-audio` (fixed, one named folder
per model, downloaded by the user after accepting Stability AI's Community Licence); `createMusicRouter`
sends each model to its family's worker and stops the other worker when the family changes, so only
one holds memory. The worker pins its libraries: stable-audio-tools 0.0.20, with pytorch-lightning
2.5.5 (0.0.20 imports it without declaring it) and numpy below 2 (its PyWavelets 1.4.1 is built for
numpy 1), and uv's `exclude-newer` holds the rest to the date they were last tried together, so a
fresh install gets the libraries that made takes; `musicLive.test.ts` makes one take per downloaded
model, opt-in. It guides with plain classifier-free guidance (`apg_scale=0.0`), since 0.0.20's
default APG needs float64, which the Mac's GPU lacks. Takes are shaped as ACE-Step's are and record
the recipe `stable-audio-open-1.0` or `-small`. **The time stated for a take** (as-4r2o; `takeSeconds` and `takeTimeWords` in `core/musicModels.ts`)
is the time for a take of _that track_ wherever a track is known. For the four ACE-Step models it
grows with the length generated (`seconds`, for a loop that plays 60 s, plus `perSecond` for each
second more or less than its 95): Balanced 130 s and 0.4, Quick 65 and 0.25, Quickest 38 and 0.2,
Careful 240 and 1.35, so a stinger is shorter and a 3:00 Careful loop reads "7 min". Short, Shortest
and Eleven Music state one time whatever the length. The model menus (closed and open), the empty
track's "about … each", a take's time left and bar, the list's and Make 4 takes each's totals
(each track's own, added) all use it; a take keeps the length it was queued with (`Entry.track`),
so a changed brief changes what is stated only once saved, and never a take already asked for. A
stated time for one take is in steps of 5 s under a minute, quarter minutes to 5, then whole
minutes; time left and totals stay whole minutes, rounded up. Setup has no track: its menu states
the loop that plays 1:00 and, while one of the four is chosen, says so on a faint line
(`setupTimeLine`). The figures are measured (M5 Pro, 48 GB, 2026-12-29), models loaded and nothing
else on the GPU, with few takes (two at most points, three for Careful's stinger, one for its
215 s). Medians in seconds for a stinger (10 s generated), loops of 95 and 115 s and, for Careful,
215 s: Balanced 99, 108, 152; Quick 47, 51, 80; Quickest 23, 30, 48; Careful 133, 230, 249, 435.
The three turbo models' lines are least-squares fits, rounded; Careful's slope is a little flatter
than its fit, so that it is within about 8 % of all four medians. The others are within about 30 %.
Single takes scatter widely there, since a model pair with XL weights needs about all the Mac's
memory and it swaps (Careful's 95 s takes took 206 and 255 s, Balanced's 74 and 142 s).
Short (106 s) and Shortest (under 1 s) were measured before.
A take that has to load its model takes longer (the first after a start, another model, after a
Stop, or after an image take took the memory), and says so (as-2h54). Each music worker writes a
stage line, `{"id", "stage": "making"}`, once the model is loaded and before it generates (the line
worker hands a `stage` line on and keeps waiting for the answer). The generator knows which model its
running process last said it had, so it reports a load before it sends such a take
(`modelRequests`), and the router already while it stops the other family's worker. The take keeps
`loading` while it lasts and its time starts when it ends: its card reads "loading the model, then
about 2 min" over a bar that sweeps with no amount, its track "making 4 takes · loading the model",
and Make all's line says the same before its time, which counts that take whole until it is loaded.
ACE-Step and Whisper
share the one GPU and never run at once: both workers stay loaded, and one queue (`services/gpu.ts`,
a process-wide `createSerial` key; Whisper's checks reach it through `onGpu`) runs a take or a
Whisper check at a time. In the spike, with both loaded and running together, 42 of the 48 GB were
in use (20 GB of it compressed), and Whisper ran 2.5 times slower. The setup checklist (§10) names
ACE-Step's environment and its model download, and, in its own optional row, Stable Audio's.

**On a Linux PC with an NVIDIA card (as-qbbd.2).** A PC makes takes with Balanced and Careful
(ACE-Step, pinned to one commit; the Mac's worker follows ACE-Step's `main`) and with Eleven Music; MLX does not run there, so the other
models are left out of every menu (`core/pcMusic.ts`). The worker is `worker/music_cuda.py`, which
is `music.py` with the device `cuda`, the language model on PyTorch, both models offloaded to the
processor between their turns (16 GB of card memory), a load that fails raised as an error, on the
card with the most free memory, and `torchcodec` pinned to the release for torch 2.10. It has its
own uv header. After any error it answers with the error's type and ends, so the card gets its
memory back; an image take closes it too (`onGpuFree`). `createPcAceStep` (`services/pcMusic.ts`)
asks for the card on each view, press and take, never remembering it (`about()`, `ready()`), and
judges a model's download by its folders in the checkpoints folder, each with all its weights.

A project that names a model the PC can't run has its new takes made with Balanced, or Careful when
only that one is downloaded: the track page says so above Make, and Make 4 takes each says so in its
question. Nothing else switches by itself. With no card, Balanced and Careful are greyed with "needs
the NVIDIA card" and Make is off on them; with an ElevenLabs key Eleven Music can still be picked,
and the act's and Stingers pages say the project's model waits for the card; without a key a red box
says music can't be made. A take whose card is out of memory says so and the others carry on; one
whose card is gone says that, and every waiting take of a model on this computer leaves, on every
track, as when Stop is pressed (Eleven Music's carry on). Neither is remembered against the model.
Setup's Music generator row is judged by the project's model: ready with that model downloaded,
with the download of the other beside it; "Not set up", "Needs the NVIDIA card, above." with no
card; the NVIDIA card row names music among what needs it. The tools that measure takes run on the
processor, so their download is on the row with no card too, and when the project's model is Eleven
Music, with uv's install step first where uv is missing (as-1ws1). A take's times on a PC are estimates,
and neither the worker nor the times have been run on a card (as-wr82).

### 8.6 ElevenLabs

ElevenLabs is a second, hosted provider, beside Fish for narration and beside the local models for
music. Nothing changes for a project that does not use it, and nothing already recorded or chosen
changes.

**How it is paid.** A plan includes an allowance of characters each period (Starter 30,000 a month);
the API's own pricing says usage is billed in dollars ($0.08 per 1,000 characters for Eleven v3 and
Multilingual v2, $0.04 for Flash, music $0.15 a minute, October 2026), and usage beyond the
allowance is billed only if the account allows it. The studio therefore counts **characters**
against what the subscription reports (`character_limit − character_count`), and shows dollars for
what would go beyond it.

**The key.** `ELEVENLABS_API_KEY`, read as Fish's key is: the environment wins, else the project's
`env` file, never stored. Setup has two optional rows, as Stable Audio has: _ElevenLabs API key_
("Not set up" until there is one) and _ElevenLabs_, which reads `GET /v1/user/subscription` and
shows the plan (`tier`), the characters left and when they renew, whether usage beyond them is
billed (`max_credit_limit_extension`: 0 is no, a number is up to that many, `"unlimited"` is without
limit), the voice slots used, and what the plan allows: on Free, no music through the API and no
commercial use; on every self-serve plan, music in a game only while the game has earned under
$500,000 and its developer under $1,000,000 a year from games (ElevenLabs' music terms of 9 October
2026), beyond which ElevenLabs' Enterprise Music plan is needed. The subscription is read for Setup
(and so for the sidebar's count of Setup's problems, from a check at most five minutes old, as
Fish's credit is; a key ElevenLabs refuses counts as one), for a confirmation and for admission,
with a 10-second limit, since Setup waits for it beside Fish.

**One client.** `services/elevenlabs.ts` is the only code that calls ElevenLabs
(`https://api.elevenlabs.io`, header `xi-api-key`), behind an `ElevenLabsClient` interface faked in
tests as `FishClient` is: `subscription`, `tts`, `voice` (one of the account's voices by id, as
the studio's `Voice`), `sharedVoices`, `addSharedVoice`, `deleteVoice`, `designVoice`, `saveDesign`
and `music`. It retries a 429 as Fish's client does. Its work runs in
its own limiter (`elevenWork`), so neither provider waits for the other, at most two requests at
once (the Free plan's limit, which every plan allows; higher plans allow more, which the studio does
not use until it is measured) and never more than `generate.parallel` (`requestsAtOnce`). Speech is asked
for as `wav_24000` (every plan may ask for it; 44.1 kHz needs Pro), so lines join, are checked and
encoded as Fish's are. Music is asked for as `mp3_44100_128` (every plan; the default 192 kbps needs
Creator) and decoded with ffmpeg to 16-bit WAV before it is shaped; it is encoded at 160 kbps when
chosen, as every take is.

**Models, per provider.** Each provider's prices are a table of their own, in their own unit: Fish's
stay `core/prices.ts` (dollars per million bytes), ElevenLabs' speech models get a table beside it
(credits per character, `core/elevenSpeech.ts`), and Eleven Music's price per minute is on its music model. A stage accepts only its own provider's models: `narration.models.fish` (Fish's, as
today) and `narration.models.elevenlabs` (`audition`, `draft`, `final`; default `eleven_v3`) are
validated and listed each against its own provider's list, so Fish is never sent an ElevenLabs
model.

**Narration: per voice.** A character's voice says whose it is. An ElevenLabs voice is stored as
`eleven:<voice_id>` (in `cast.json`, its languages, the lock, sessions, ruled-out voices and take
keys); a bare id is Fish's, so every existing file stays as it is. `core/voices.ts` (`providerOf`)
is the one place that reads the prefix; the server's voice-id check and the UI's voice links follow
it (an ElevenLabs voice has no public page to open). A line is recorded by its voice's provider,
with that provider's model for the stage. Recasting a character from a Fish voice to an ElevenLabs
one makes its lines stale for the voice, as any recast does; since a model is valid for one provider
only, the fingerprint needs no provider of its own.

- **Settings** (saved from Setup). ElevenLabs' voice settings, `narration.generate.elevenlabs`
  (`stability`, `similarityBoost`, `style`; defaults 0.5, 0.75, 0, ElevenLabs' own), are one set for
  every ElevenLabs voice at every stage, and stand in for temperature and top-p in an ElevenLabs
  line's fingerprint and take key, so changing them puts every line recorded with them out of date
  (stale for its `settings`). Stability is one of 0, 0.5 and 1 (Creative, Natural, Robust), the only
  ones Eleven v3 takes; similarity and style run from 0 to 1. The Models panel's ElevenLabs voice
  row edits them and saves them with its own button
  (`PUT /api/elevenlabs/tts` with `{ tts, was }`, refused while a part records or a character
  auditions), at once, or after a question naming each change, the lines recorded on an
  ElevenLabs model in use that go out of date and the credits to record them again on that model
  (`elevenSettingsChangeOf`). The speed in use (the character's, else the project's
  `narration.generate.fish.speed`) is sent as `speed`; ElevenLabs takes 0.7–1.2, so a character with an
  ElevenLabs voice whose speed in use lies outside it has each of its lines refused when recorded,
  with the reason, and its page says why under its speed. Nothing is clamped.
- **Cues.** Eleven v3 reads `[bracket]` tags as directions, as Fish does, so cues
  are sent as they are. Multilingual v2 and Flash would speak them (`readsCues`), so with those
  models cues are left out of the text and out of the fingerprint (`clipInputs` gives `cue` and
  `inside` empty), so editing a cue never re-records audio that would not change, and out of what a
  plan counts (`sentPieces`). The page still shows a line's cues (`cueInputs`), and when such a model
  is chosen, the cue editor says they are not spoken. The text is chunked at
  `generate.chunkLimit` as for Fish.
- **The pieces around** (as-40n5). A line recorded in several pieces tells ElevenLabs, with each
  piece, the piece before it (`previous_text`) and after it (`next_text`), as they are sent, so the
  intonation carries across the joins. Only Multilingual v2 and Flash are told (`takesContext`):
  Eleven v3, the default, refuses both (400 `unsupported_model`), so its pieces are sent alone, as
  Fish's are. Only the same line's pieces are context, not the lines before and after. It is no part
  of the fingerprint (it follows from the line's text and `chunkLimit`, which are), so no recorded
  line goes stale; a line gets it when next recorded. The studio counts and confirms the credits of
  the text sent alone; whether ElevenLabs also charges for the context is not yet checked with a
  real key (as-9u9a), nor is how the joins sound.
- **Languages.** Each language's voice may be either provider's; `language_code` is sent with models
  that take it.
- **Credits, confirmed.** A part's plan prices each line by its voice's provider
  (`elevenModelOf`): Fish's lines in dollars as before (`bytes`, `cost`, `ceiling`), and the lines
  with ElevenLabs voices in credits (`plan.eleven`: their keys, the model, the characters sent, the
  credits of one take each and at most, every take). The plan's answer carries the account
  (`elevenAccount`, read at most every half minute, since a part's plan is asked for again after
  every line) and the credits running recordings and audition sittings hold (`elevenHeld`), so the panel says what the
  plan has left besides them ("27,450 credits left on your plan", "only …" when it falls short). One confirmation agrees to both ("Pay up to $0.42 and 1,200
  credits", or "Use up to 1,200 credits" with only ElevenLabs lines paid), sent as `confirmedCost`
  and `confirmedCredits`; a line's Record and Another take ask in the unit of its voice's provider.
  The server admits each in its own unit (`admitBoth`): the dollars against Fish's credit as
  before, the credits against what the plan has left (`creditsLeft`: what it includes and has not
  used, plus the allowed overage: none, a number, or without limit) less what running ElevenLabs
  recordings were given, all of which is held back until they end. Each line is charged to its
  provider's budget before it is sent. Whether running music takes draw on the same allowance is
  not yet checked with a real key (as-9u9a); they are not counted yet. If ElevenLabs refuses a
  request (its quota among the reasons), that line fails with ElevenLabs' words.
- **Page takes and tries.** Fish's are made
  with its free model. ElevenLabs has none, so the cast voice's take on its character's page and
  a cue try (Hear it, in the cue, scene cue and cue-inside editors) with an ElevenLabs voice use
  `narration.models.elevenlabs.audition` (chosen on Setup's ElevenLabs audition row, saved at
  once) with the project's voice settings at the character's
  speed (refused, with the reason, outside 0.7–1.2), in ElevenLabs' requests at once. They are not
  confirmed (a try is a line's worth of characters). On a model that would speak cues the text is
  sent without them (the style, the opening cue and the cues inside) and the page says so. The
  page take's model and credits are on the Voice panel before it is recorded (`elevenPageTake`);
  a try says after it what it was said with and cost (`triedNote`). Each kept in the take cache
  under a key that adds the voice settings, and the language for a model told it, to Fish's (a
  Fish take's key is as it was), as
  ElevenLabs' WAV: `GET /api/takes/:file` serves a file that starts with `RIFF` as `audio/wav`. One
  already kept costs nothing. What one costs is added to the spending record's `tries` as soon as
  ElevenLabs has made it, even if it then cannot be kept. Board
  takes with an ElevenLabs voice are the same take, on the same key, paid from the
  audition's sitting in credits instead: `start` takes `creditsUpTo` beside `spendUpTo`, `POST …/sitting`
  a fresh sitting's `{ amount?, credits? }` (its dollars needed on a paid model, refused with
  nothing to give on a free one), and `…/sitting/add` `{ amount }` or `{ credits }` to top it up.
  A start or a fresh sitting admits both halves before replacing either, so a refusal leaves the
  running sitting as it was, and its old credits are not counted against the new, but for
  its takes in flight: those stay held, also once their sitting has ended, until each lands
  (ElevenLabs may bill them all the same). The credits are admitted as a recording's are (what the plan has left, less what running
  recordings hold and what sittings have left and have in flight), checked and held in one step
  (`holdCredits`), and charged to the take just before it is sent, given back when ElevenLabs
  fails; one that does not fit waits ("Take waits for more credits"), a request that shared another's
  unpaid run tries again with its own money, and only the request that paid reports the credits;
  a sitting given credits for another audition model than the project's now asks to be resumed; and without credits a board
  take of an ElevenLabs voice is refused (`no-sitting`). Ending the sitting (Pause, Stop, Cast,
  `DELETE …/sitting`) ends its credits too. The sitting's view adds `eleven`: ElevenLabs' audition
  model, a take's credits, the credits to suggest (about 50 takes, to the next hundred) and the
  sitting's credits. Each board take that cost credits is a row of the spending record's `tries`
  (`audition`). On the board the credits are asked
  for only when they are needed, not by Start: while the sitting has none, ElevenLabs voices on
  the board without a take say "Take waits for credits", record nothing, and a bar above the
  voices says how many wait, what a take costs and what is left on the plan (`GET
/api/elevenlabs/account`: the account as plans show it and the credits running recordings and
  sittings hold), with "Use up to N credits". It is `…/sitting/add` `{ credits }`, which, for a
  sitting that has none yet and an audition that is going on, admits them as a fresh half beside
  any dollars, so a Fish-only audition never asks and an ElevenLabs outage never stops one. While
  a paid model's dollars are asked for (the resume box), the bar waits until they are given,
  since that box's fresh sitting would end credits given before it. Once
  given, those voices record by themselves, and a second meter shows the credits (model, used of
  given, about N takes left) with Add when they are used up, as the dollars' meter does. The
  meters stay at the top of the board as it scrolls; the bar, much taller, scrolls away with the
  voices, so it never hides a card's title. A resume asks for them again the same way.

**Spending.** The log (`content-studio/cache/spending.json`) moves to version 2 when it
first needs to, with its first ElevenLabs credits or music take (`needsVersion2`), so a Fish-only
project's log stays version 1 and readable by an older studio (which cannot read a version 2 log,
and then logs nothing of its own). In version 2 a recording's row keeps its Fish dollars (`cost`)
and adds the ElevenLabs credits its lines took (`credits`) and their model (`elevenModel`): one row
per recording, since its lines are counted together; a recording on ElevenLabs alone is followed
and saved as a Fish one is. Music takes are a list of their own (`music`: when, the list, the
track and its title, the model, the seconds made and billed, the dollars at the model's price a
minute, and whether it was made (billed, also when the studio then could not keep it) or stopped
while being made, which may still be billed; a take that fails before ElevenLabs makes it costs
nothing and is not listed). Only credits spent are kept, so a recording given credits but
spending none stays a version 1 row. Takes and tries with ElevenLabs voices are a list
of their own too (`tries`: when, `take`, `try`, `audition` or `design`, the character, a try's part, the language, the
model, the characters sent and the credits), absent from a version 2 log written before them. A
studio older than `tries` reads such a log but drops `tries` when it next writes it; tries are
small and the bills are ElevenLabs', so this is accepted rather than a version 3. A
version 1 log is read with no credits, no music and no tries.
The Spending page and the sidebar total dollars and credits apart (`$0.78 · 1,200 credits`), for
all and per act, music takes in their act and stingers on a tile of their own once one cost
something; a recording's Cost and Model cells name the providers that spent, a take's Lines cell
says "Music take · The cave" and how long it was made. Takes and tries count in the totals and
on a tile of their own ("ElevenLabs takes, tries and designs"), never as rows: there can be
hundreds.

**Casting.** The audition board searches either provider (a switch beside Bring in more, _Fish Audio_, _ElevenLabs_; the
audition still starts from Fish's library, and ElevenLabs' voices come in a round at a time,
straight to hear, leaving Fish's queue as it is). ElevenLabs' search is its shared voice library (`GET /v1/shared-voices`: the
keywords, the board's language, gender and age when the character's brief names them), shown as
`Voice` cards with ElevenLabs' preview and its popularity (`cloned_by_count`, "added by 1.2k"),
each search term, two pages at most, pooled and ranked as Fish's are (the words that asked for the
gender and age count as matched by every voice found, since ElevenLabs filtered by them; "middle
aged" is one age). A library voice the studio added that is cast, or on the board under the id it
became, is not brought in again. Voices at a rate of their own (`rate` other
than 1, or a `fiat_rate`) are left out: they cost more credits than the studio counts. A library voice must
be among the user's own voices to speak, which takes one of the plan's voice slots, so it is added
(`POST /v1/voices/add/{public_owner_id}/{voice_id}`) only when the user makes its first audition
take, and the card says so before. Casting one not yet added adds it too (the confirm says so),
and the cast names the id ElevenLabs gave it. A voice the user had added already
(`is_added_by_user`) is spoken and cast by its library id and not added again, unless the studio
added it, when it is the id it became; once added, the board marks it so and no longer says a take
or cast will add it. When ElevenLabs
will not add one, its take fails with ElevenLabs' answer and its credits are given back, or it is
not cast. The studio remembers which voices it added (`content-studio/cache/eleven-voices.json`: the
library id, the id on the account, its name, the character and when), so each is added once. **Voice slots**: below Bring in more, once a library
voice is on the board or ElevenLabs' library is chosen, the board says how many of the plan's
slots are used (from the subscription's `voice_limit` and `voice_slots_used`). A voice the studio
added that nothing in this project uses (not cast for any character in any language, and on no
audition in progress, the last one dropped included since Undo brings it back, by either id) is offered
for removal, and freeing marks it as not added on every audition in progress, so a take or cast
adds it again; while the cast or a saved audition cannot be read, none is, the board naming them (another game on the same
account is not checked, and the confirm says so) ("Free 3 voice slots", confirmed before anything is
removed: `DELETE /v1/voices/{id}`, one ElevenLabs no longer has counting as removed), and never
one the user added on ElevenLabs. At the plan's limit the board says so, and the library voices
whose take would add them wait ("Take waits for a free voice slot", as many as slots are left
record; while the account is being read none does, and a take that may have added a voice counts
as a slot used until the account is read again, which the server then asks ElevenLabs for afresh,
as it does after a cast adds one or a free; if that read fails the board says so, with Try again),
recording by themselves once slots are freed. Whether a library voice can speak before it is added
is not yet checked with a real key (as-9u9a, no key in CI); if it can, nothing need be added before
casting. **Add by id** takes an id from the
user's own ElevenLabs voices (one made or added on ElevenLabs' site), with the provider chosen
beside the field; a library voice is found by search. **Design** offers ElevenLabs beside Fish (a switch at the top of the design box): `POST
/v1/text-to-voice/design` (`eleven_ttv_v3`, the description, MP3 previews) gives three previews,
kept as Fish's designs are (numbered, under the description, the preview as the design's take),
each with its `generated_voice_id`. The previews say the audition phrase, then the character's own
lines in the order of the parts, each once, until ElevenLabs' least of 100 characters (cut at a word
within its 1,000; `core/elevenDesign.ts`); when she has too few words ElevenLabs writes its own
text (`auto_generate_text`). A design costs a credit a character of that text, once for its three
voices (ElevenLabs' help centre), so the confirm names the credits ("Use 130 credits", or "Use up
to 1,000 credits" for ElevenLabs' own text), and the server holds them back from the plan while it
designs, as a recording's are, and sends the text it confirmed (not one made again since); the
description takes 20 to 1,000 characters there (ElevenLabs' reference names no limit; to be checked
by hand), checked before anything is held; what was charged (the text's characters) is logged in the spending
record's `tries` as a `design` (an older studio that knows `tries` but not designs cannot read a record holding one). An answer with no voices is a failure that may have been charged. Casting one saves it
(`POST /v1/text-to-voice`, named "Mara (designed)" each time, since ElevenLabs takes the same name
twice and the studio does not list the user's voices, a voice slot) and casts `eleven:<new id>`; a save that worked is remembered as Fish's
is, so a cast that then failed saves nothing twice. If ElevenLabs no longer takes a kept preview's
id, nothing is cast and its card says a design from an earlier session may need designing again. Cloning stays Fish's.

**Music.** One more family, `elevenlabs`,
with one model, _Eleven Music_ (id `eleven`, recipe `eleven-music-v2.5`, `longest` 600 s, so loops
up to 565 s, no folders, no download, about a minute a take until measured), in its own menu group,
"ElevenLabs · in the cloud, paid". A take is `POST /v1/music` with `model_id` `music_v2_5`, the
brief (with the tempo and key added as `, 84 BPM, D major`, untouched by the wording of
§8.5) as `prompt`, `music_length_ms` from
`generatedSeconds`, and `force_instrumental`. A project naming `eleven` as `music.model` cannot be
read by an older studio.

- **No seed.** ElevenLabs takes no seed with a prompt, so a take's `seed` becomes optional (absent,
  not null) in the generator's answer, the board, the view, a move and the music lock; local takes
  keep theirs. A lock holding a take without one cannot be read by an older studio.
- **Ready.** `ready` and `installed` may answer later (a promise); the local generators answer at
  once, and Eleven Music (`services/elevenMusic.ts`) reads the project's key each time: the model is
  installed when the key is set, and ready then too; the account's state is Setup's, and a take that
  fails says why in ElevenLabs' own words (a Free plan's refusal among them). Its menu entry says
  "needs an ElevenLabs key" instead of "not on this computer", as does a refused make button. It runs
  on any computer, not only Apple silicon; Setup's Music row is off while the project's model is
  Eleven Music, and the Models panel's Music row says it is made in the cloud and is Paid.
- **No GPU.** The take queue chooses by family: local takes wait for the GPU as before
  (`musicTakes`, `queue.run(GPU, …)`), Eleven Music takes for each other only (a queue of their own,
  one at a time), beside local takes and Whisper. The router is a table from family to generator,
  and a take made in the cloud stops no local worker.
- **Price.** A music model has a price a minute (`perMinute`: Eleven Music $0.15, ElevenLabs' API
  price; null for the free ones), and a take costs it for the whole take, the 35 seconds a loop is
  made longer included (`takePrice`). A track's menu entry says "about 1 min and $0.24 a take",
  Setup's menu "about 1 min a take, $0.15 a minute of music" with "$0.15 a minute" beside it, and
  the make button the price of all N takes, N times a take's as the menu shows it ("Make 2 more
  takes · $0.48"; the count menu lists each total, "3 takes · $0.72"), and Try again a failed paid take's ("Try again · $0.24"). Takes are not confirmed;
  each is logged in the spending record. Stop aborts the request; ElevenLabs may still
  bill a take stopped while being made, which Stop's title says while a paid take is being made.

**Testing.** Every test uses a fake `ElevenLabsClient`. The one live test
(`src/services/musicLive.test.ts`, `CONTENT_STUDIO_LIVE_ELEVENLABS=1` with `ELEVENLABS_API_KEY`, on
a paid plan) makes one 10-second stinger with Eleven Music, and spends money doing it. No live test
speaks a line or searches the library. Nobody but the user can run it.

---

### 8.7 Images

The images workspace shows the game's **images**: what each is called, its size and the words it is
made from, beside the game's **style**. As with music, the game says which it needs; the studio
never writes the game's lists. This section is the reading, the studio's own words and staleness
(as-yag.3), the takes: making, comparing and choosing them (as-yag.2 and as-yag.4), and the game's
look every take is brought to (as-yag.5).

**Files.** The images files' format is in [docs/project-files.md](project-files.md): the `images`
section of the project file (`from.part` for each act's images, `model`, `clips`, `manifest`), the
image lists, the studio's edits (`content-studio/images/edits.json`, which hold the style every
image shares and the studio's changes to images) and lock (`content-studio/images/lock.json`), and
the manifest. This section says how the studio uses them. The acts are the narration's parts. No
`{language}` in any path: images are the same in every language. Refresh from the game on an act's
page runs `refresh.part`, as on Music's act pages.

`model` is optional (`klein`, the default, `z-image-turbo` or `qwen-image`): the image model an image's new takes
start on. It is saved from the Images row of Setup's Models panel (`PUT /api/image-model`,
`{ model, was }`, as `music.model` is), at once and with nothing asked, over a stale `was` refused.

`clips` is the folder the chosen pictures are written to (`<id>.png`, or `<id>.jpg` for a JPEG
picture, _Choosing_ below; the studio's own folder) and
`manifest` what the game reads there. Both are required.

**Lists of no part** (as-pann; `docs/ui/as-pann-*.html`). `from.lists` names lists of images that
belong to no act (`{ id, title, file }`, the id a slug no part has), in the same form as an act's.
They follow the acts in `ImagesSummary.acts`, marked `ownList`, so takes, fine-tunes, Make all, the
look, the counts and the MCP read them as they read an act. Each has a page under Images after the
acts and before Style, named as the game names it, at `#/images/parts/<id>`. No part's style
addition reaches them, their `patches` and `areas` are dropped, and an image's page has Make and
Fine-tune only, with "Chosen" where an act's says "In the game". Nor do the words of choosing a
fine-tune (the line under the tabs, the green line, its History step, the refusal while it goes
in) or of the Make tab's tick box ("What is written") mention the game, nor does why a take could not
be chosen ("could not be finished") (as-6v26). The row says it (`ImageRow.ownList`), and every
sentence about where its picture stands lives in `core/pictureStanding.ts`, which takes the row, so no panel
passes a flag (as-agp5); its test refuses "in the game" for a picture of no act, and in the image
sources outside the module. An id listed there and anywhere
else is a clash (`ImageConflict.apart`) whatever the entries say: dimmed in both, never made or
chosen. A chosen take is written to `clips` and the manifest like any other. Refresh from the game
runs `refresh.shared` (`POST /api/images/lists/:id/refresh`) and reports the images added to and
removed from that list.

**Where a list's pictures are saved** (as-rr9a; `docs/ui/as-rr9a-*.html`). An image of a list of no
part may name `saveTo`, a `.png` or JPEG file in the game's folder (`core/imagePlaces.ts`), whose
name decides the kind it is written as (as-lnbi); without it the picture goes to `clips` and the
manifest as above, and an act's image ignores it. A picture moved to a name of the other kind is
encoded again, from the file as saved (a move never redraws), so a JPEG moved back to a PNG name
keeps the JPEG's softening until a take is chosen again. A picture saved elsewhere has no manifest
entry. Two images given one file (compared without case), a place outside the root, one that is
neither, or one in `content-studio/`, `.git/` or on the manifest, is that image's fault alone: it
cannot be made, fine-tuned, copied to or chosen, and the list's page and its own say why. The lock
records what was saved (`saved: { file, sha }`), which is where the picture is; with no record it is
in `clips` when the manifest lists it. Reading the disk each time (`services/placeDisk.ts`) gives
the states: **old** (the game wants another file; nothing moves by itself), **gone** (the recorded
file is not there) and **occupied** (a file at the wanted place that is not the recorded bytes,
asked about before it is replaced). `POST /api/images/:id/choose` takes `replace`; `POST
/api/images/:id/place` moves one picture or saves a gone one again; `POST
/api/images/lists/:id/move` moves all the old ones at once, swaps included, leaving those whose new
place is occupied; `GET /api/images/:id/in-the-way` serves the file that would be replaced. While
the recorded file is gone the picture's page shows the take itself (with the take's picture lost
too, "The file is not there." under "Chosen · Take n", as-8axp). A place another chosen picture still holds is refused until that one
is moved. Choosing writes the wanted place and removes the old file; other rewrites of a chosen
picture (the look, worn edges) write where it is now. Un-choose deletes the saved file. A file whose
bytes are not the recorded ones has been edited by hand: choosing elsewhere leaves it, a move
carries it as it is with its old record (so it is still asked about), and edges or the look never
write over it in a place of its own (in `clips` they do, as for an act's). A choice or move that
writes over the file another lock entry records removes that entry, and its manifest entry. Only a
`.png` inside the root, with links followed, and outside `content-studio/` and `.git/`, is ever read
or deleted on the lock's word. Only an image the game still lists holds its place. A picture may
also have a lettering or a disc: what is saved, and recorded, is the laid picture; a take waiting
for its lettering writes nothing and keeps the record; and a write nobody chose (the name laid, a
new look, edges) replaces only a file the studio saved, never at a faulty `saveTo` or over another
picture's file; a yes to replacing a file is kept with a waiting take (`replaces`). A `saveTo`
naming a lettering file is a fault. The Changes page lists no pictures.

**The game's lists** (read only, `core/images.ts`). `from.part` holds an act's images in the game's
order: `{ id, title, text, width, height, file?, patches?, areas? }`; `text` is what the studio calls the image's
**description**, in its pages, its API and its code. `file` is the picture the game shows for it now
when the studio did not make it (a path inside the project root to a `.png`, `.jpg`, `.gif` or
`.webp`; read only, never moved or written, shown as "The game's own image" until a take is chosen);
the id a slug. `patches` (as-bo8.1) is the optional list of small changes the game lays over the
image: `[{ id, title, text, area? }]` in the game's order, `text` read as `description` as for the image.
A patch may name, in `over` (as-evwv), the id of another patch of the same image it lies on top of (below, _Patches on top of patches_), and may name, in `area` (as-qg4.5), the id of one of the same image's `areas` that it covers; a tie to an
area the image does not list makes the list unreadable (`the patch "<id>" names the area "<area>", which this
image does not list`), and a differing tie between acts counts as "patches" differing.
A patch with no id (a slug), title or words, or an id used twice in the image, makes the whole act's
list unreadable, with the file and place named. `areas` (as-qg4.1) is the optional list of named
areas the game wants placed on the image: `[{ id, title }]` in the game's order, never coordinates;
an area with no id (a slug) or title, or an id used twice in the image, makes the list unreadable
the same way. An image id used twice in one list is a problem with both places, and neither image is
shown. An id several acts list (as-94e) is one image, below. A list that is not there yet is not a
problem (the game has not written it).

**The style** is the studio's own, the edits' `style`: `{ look, keepOut, palette, colourDepth,
dithering, parts }`: `palette` is `#rrggbb` colours, `colourDepth` (`full`, `16-bit` or `8-bit`)
and `dithering` (`flat`, `patterned` or `scattered`) are optional, and `parts` an optional addition
per part id (an id the project does not have is a problem at `style.parts.<id>`). The Style page
edits the look and what is kept out directly (`PATCH /api/image-style`, `{ look }` or `{ keepOut }`:
an empty look is refused, an empty kept-out is none); the palette, colour depth, dithering and the
parts' additions are changed in the file. Without a style each prompt is only its words, and the
Style page says to add one. The style and each image's edit are read apart
(`readImageEditsValue`), each with its problems: a bad `images.<id>` drops only that image's edit,
so the image shows the game's words; a bad style is taken as none and the rewordings are kept; a
file that cannot be read at all holds nothing usable. Every save is refused, with those problems,
while any part of the file cannot be read, so a save never writes over and loses it.

**The prompt.** The image's words (the user's own, else the game's description), then the act's
addition, the look, and `Kept out: …`, on separate lines; an empty part is left out. An image can
leave its act's addition out (as-1au): a tick box on its page, "Add Act IV's style to this image",
ticked by default and shown only while the act has an addition. The choice is saved at once
(`PATCH /api/images/:id/act-style`, `{ on }`) as the image's `partStyle: null` in the edits,
kept when the act later has no addition, and the prompt and staleness key then carry no
addition.

**An image several acts list** (as-94e). A game may list one id in more than one act's list (a
recurring character's portrait). When the copies agree on title, words (`text`) and size it is
one image: one set of words, one board, one chosen picture and one clip, shown on every act's page
(`ImageRow.sharedWith` names the other acts; the row of the first listing act is copied per act, and
the notices count it once). The row says "also in Act I" under its id, the page "Shared with Act I:
a change here changes it there too.", and the page's crumb returns to the act it was opened from
(`#/images/items/<id>?from=<act>`; a fresh load uses the first act that lists it). When the copies
disagree, the image is shown in none of them: each act keeps the row in place, dimmed, with the
reason, "—" for size and a "lists disagree" chip (`ImagesAct.conflicts`, with `order` the list's ids
in the game's order), the page of such an image shows only the reason, and the banner has one
problem per list naming another list that differs. The act style of a shared image is one pick for
all acts, not the tick box: the menu "Act style for this image" lists the listing acts that add a
style and None. `partStyle: null` in the image's edit means None; `partStyle: <act id>` names the
act, and a missing, unlisted or style-less pick is the first listing act (None when it adds none). `PATCH /api/images/:id/act-style` takes `{ on }` or `{ from: <act id> | null }`.

**The patches the game asks for** (as-bo8.1; `ImageRow.patches`, `ui/features/images/GamePatchesPanel.tsx`).
An image whose list carries patches gets a panel, the Patches tab of the image's page
(as-kw3x.5; `GamePatchesPanel.tsx`), laid out by the image's declared shape and the room there is
(`patchLayoutOf` in `ui/imageJobs.ts`): beside a portrait image (taller than wide) the patches are a
list on the left (220 px; title, id and a state chip: "Take 2 chosen", "3 takes", "no takes yet"),
while the panel holds the list, its 16 px gap and the picture as wide as Fine-tune draws it (see
Pictures on an image's page); above the picture otherwise, and always above a landscape or square
image, they are a row of chips (a dot green when chosen), both headed "Patches · 2 of 5
chosen" (while the images lock cannot be read, as-50ju, the heading is "Patches · 5" and the chips have no
dot: `patchesHeading(patches, chosen)`). One patch is open at a time (on arrival the first whose game words changed under the
user's, else the first), shown as the patch's workbench (as-bo8.2, below): the stage, the tools and
the takes strip below both. The patch's workbench has one field of words, reworded as the image's own
words are. The rewording is `images.<id>.patches.<patchId>: { text, gameWas }` in the edits
(`applyPatchWordsChange`, `resolvePatchCompare`; `PATCH /api/images/:id/game-patches/:patch`,
`{ words }`, and `POST …/compare`, `{ choice }`), with the same notice, "Use the game's" and "Keep
mine", inside the patch; the act's list adds "the game changed a patch's words" to the image's prompt
cell. A patch the game no longer lists leaves the panel but its words stay in the edits and come back
with the id. Patches are one more thing the lists of a shared image can disagree on (`ConflictKind`
`patches`: id, title or words differ; the same patches in another order do not, and the page uses
the first listing act's order). A rewording changes no prompt or take: it never makes an image out
of date. Refresh's panel says nothing of patches.

**The named areas the game declares** (as-qg4.1; the picture shown is chosen as under _What the game gets_, below, as-nfth; `ImageRow.areas`, `ui/features/images/NamedAreasPanel.tsx`).
An image whose list carries areas gets a full-width panel, "Named areas", directly below the
workbench and above "Patches the game asks for": its count ("1 of 5 placed"), one line of
explanation, and below them two parts side by side (one column when narrow, the picture first,
staying in view with an opaque background so the list passes under it, as-5v0, and at most half the window high, keeping its shape, so the rows can be reached, as-e39): the
chosen take on the left and the list of areas on the right, a row per area in the game's order
(title, id, the mark "Placed" or "To place", and "Clear" on the selected placed row). **Marking**
(as-qg4.2): one area is selected at a time (on arrival the first still to place); dragging on the
picture draws its box, a drag inside the selected box moves it, one on a handle (eight) resizes it,
a click selects the smallest box under the pointer, Esc cancels a drag, and the arrow keys (a fixed
step of 4 pixels; with Shift the right and bottom edges) and Delete work from the row. Every change
is saved as it is made (`PUT /api/images/:id/areas/:area`, `{ box, of?, cut?, take? }`, a null box
clears), shown at once and taken back with a red line if saving fails. The page sends the picture
the box was marked on, since it may not have heard yet of a new size, cut or take, and the box is
judged and stored against that (`BoxPictureSchema`; what is left out is as the picture is now, and
`of` with no `cut` is the whole picture); one marked on another take than the one in the game gives
the game nothing and needs no entry. The take number is not checked: the board that would say is
in the cache and may have started again, while the boxes are committed. A box
not yet seen in the row is dropped from the page once the picture it was marked on changes, so the
row says where it ended up, and a drag under way is given up then, as with Esc. Nothing is marked
while the row and the patches query name different takes: both are read again (as-glb5).
A box is `{ x, y, width, height }` in whole game pixels
(`areaSpace` in `core/areaSpace.ts`: the image's listed size, or for one larger than 1920×1080 its shape
fitted inside that, so a picture written at 3840×2160 keeps its boxes, as-exms; at least 4 each way, inside the picture), kept in the image's edit as
`areas.<area id>` (`applyAreaBox`, `checkAreaBox`; sorted by id), so one set serves a shared image
and a box survives the game dropping the area and asking for it again. Each saved box carries the
size it was marked in (`of`), and `AreaRow.box`, `boxes` and `placed` are the boxes carried onto the
size listed now (`boxNow` in `core/areaSpace.ts`, as-1nhe): through the take's own picture, which
every listed size is cut from, so a box stays on the same things (with no board to say that picture's
size, only a size of the same shape keeps it). One cut off by the new shape counts
as not placed (the stored box stays); one saved without `of` is used only while the size measures as
the one its take was made for (the take's board, else the lock), since where it was marked cannot be told. The pure geometry is `ui/imageAreaBox.ts`. The patches with a chosen take on the image (read by the panel from the patches query) can be
laid over the picture by switches, for looking only. **Reaching the game** (as-qg4.3,
`services/imageAreas.ts` `syncImageAreas`): a placed box is written for the game in the same save as the
box, as `areas.<area id>: { x, y, width, height, mark? }` in the image's images-manifest entry, fractions of
the picture (six decimals; no title; `areaFractions`, `withAreas`); `mark: { x, y }` is the box's point,
fractions of the picture too, absent when the box has none (as-lgp5). Only the areas the game asks for
are passed, and the key is gone when none is placed. An entry of another size than the list keeps the
`areas` it has, which fit its picture, until Bring all writes both (as-1nhe). If the manifest cannot be read or written, or the
image has no entry, the whole save fails and the edits are put back byte for byte (a clear never fails
for want of an entry). Choosing a take, bringing to a look and Bring all keep the areas (`publish`),
un-choosing takes the entry with them. Refresh from the game on an act (`passAreasToGame`) brings every
image of the act up to date, which is also how boxes marked earlier arrive; the manifest is written
only when something changed, and a failure is the result `reason: 'areas'`. A refused write, of the
manifest or of a patch picture, is reported with its reason at the file that was refused, on a save and
on Refresh alike (as-bt75). The manifest is one more
file of the Changes page's Images section.
The act's list names under an image's status, in amber, each thing still missing ("1 patch not chosen, 2 areas not placed", `missingText`; the chip reads "incomplete" and the image is not finished, as-2964.2). Areas
are no part of what a picture is made from, so changing them never makes an image out of date, and
Refresh's panel says nothing of them. They are one more thing a shared image's lists can disagree
on (`ConflictKind` `named areas`: id or title differs or an area is missing; the same areas in
another order do not, and the page uses the first listing act's order).

**The studio's own words** are the edits' `images`, committed like the music edits and joining the
Changes panel: `{ <id>: { text, gameWas, partStyle, patches, areas } }`. `gameWas` is the game's text when the words
were written; a game description that differs from it raises the compare notice (**Keep mine** moves
`gameWas`, **Use the game's** removes the words). Emptied words, or the game's own typed back, remove
them; an edit left with nothing is removed. The edits are written with the style first (its keys in
a fixed order, those at their default left out), then the images by id (`formatImageEdits`).

**Staleness.** A chosen take records what it was made from, `{ words, style, width, height }`
(`style` is the look, what is kept out and the act's addition as one string; the palette, colour
depth and dithering are not in it, since they decide how a take is brought to the game's look and
not what the model is asked for), in the lock, which writes it in the clear (`inputs.text`,
`inputs.style: { look, keepOut, part }`, below) and reads it back into the same key
(`ImageLockSchema`). An image is out of date when what a new take would be made from differs: the words
(the user's included), the size or the style. A size is settled by bringing: the size a chosen picture is at is read from one record, the size its lock look was brought to (`sizeOfPicture`; the look key holds it), else, for a lock with no look, the size it was made at in `inputs`. Bring all and Choose write the look only and never the made-at size, and a change of palette or dithering leaves a settled size settled (as-0tol, as-yfo8). The game changing a description under the user's own
words changes nothing the prompt uses, so it does not make an image out of date.

There is no notice for a changed style: the style is the studio's, so the images made with the old
one are marked out of date, each saying "the style".

**Takes** (`services/imageTakes.ts`, `core/imageTakes.ts`). A take is the image's whole prompt made
with the model asked for (`ImageModelId`, `core/imageModels.ts`: `klein`, `z-image-turbo` or `qwen-image`; a request
that names none starts on `defaultTakeModel`: the project's `images.model`, else the first whole model in menu order when that
one is not on this computer) at the take size (`takeSize`: the listed shape with the longer side the
project's `images.takeSize.longSide`, 256 to 2048, or 1024 without it; see Take sizes, below,
each side a multiple of 16; the listed sizes are not, so a take is then brought to them, below)
and a new seed, on the GPU queue (`makeImageTake`). The board is
`content-studio/cache/images/<id>.json`, `{ next, takes: [{ n, seed, model, width, height, madeFrom, seen, inGameAt? }] }`
(`madeFrom` is what it was made from, as in the lock), the pictures `content-studio/cache/image-takes/<id>/<n>.png`;
a take is on the board only once its picture is written, numbers are per image and never reused
(reserved at once), and what waits, is made or failed is in memory (`globalThis`), polled by the
page. **Stop** ends the one being made and drops those waiting; a failed take stays with its reason
until **Try again** makes the same number. The reason is one plain sentence naming the model and the
cause (`imageFailureReason`: missing or incomplete weights, with the download command; a model or
argument the installed mflux does not know; or else the exit code); mflux's own output goes to the
server's log only. A take is "earlier" when its words differ from the image's now (the style and the size are not marked on a take); "new" until it has been shown on the right
once (`seen`, saved on the board). `model` on the board is the mflux name of the model that made it; the
view gives it as an id, and the two takes side by side name it after the take. A model that is not on this
computer (`ImageGenerator.installed`: its weights are in the Hugging Face cache) is refused at the server,
and **Try again** remakes with the model the take was asked with. Takes cannot be made only when mflux is
missing or no model is installed. The Images finished panel's long waits (§8.7) read in hours and minutes from an hour ("2 h 24 min", "2 h"); under an hour as before, and music's panel unchanged.

**Take sizes** (as-76l0). The game decides how large takes are painted (`images.takeSize.longSide`), new takes and the game's own image as a fine-tune starts from it (`fitToSize`) alike. Takes already made keep their own size, so a board can hold both, and everything that works on a take reads its own width and height. What is given in pixels of a 1024 take grows with a larger one, never shrinks: the context round a mark that the edit model is given (`editWindow`, 96 pixels) and the margin of a mark made from a named area (`markFromArea`, 24 pixels), both by `marginScale`. A mark drawn or chosen on one take and used on another of a different size is brought into its pixels (`scaleArea`: the patches' unused marks in the page, and the mark Remake reuses from an earlier take). The small-mark warning and the patch matching filters stay in pixels, as they are about the model's output. The starting guess of a take's time grows or shrinks with the number of pixels of the project's setting (`figuresOf`), patches' and fine-tunes' guesses too, whatever size the take they work on has; measured times are shown as measured, so after a change the figure is off until five takes of the new size have replaced it. Nothing else is recorded of the setting: `madeFrom` holds the listed size, so changing it marks no image out of date.

**Pictures at 4K: the trial** (as-0m0u, 2026-12-13; the upscaling is built, as-lneo). RetroQuest wants its room pictures at 3840×2160. Three Act I rooms, each with one chosen patch (village square, bucket taken; chicken coop, egg taken; blacksmith's forge, horseshoe taken), were brought there on a 48 GB M5 Pro and compared full-screen. **Chosen by the navigator: Real-ESRGAN as the upscaler, and 2560 as the long side new takes are painted at** (`images.takeSize.longSide` stops at 2048 today, at `MAX_IMAGE_SIDE` in `core/imageModels.ts`, which limits other image sizes too, so raising it is not only a take-size change). Measured per picture:

| Method                                                              | Time                                                   | Peak memory                    | Licence                        |
| ------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------ | ------------------------------ |
| Plain resize (Lanczos, Pillow) of the 1024×576 take                 | 1 to 3 s                                               | 0.1 GB                         | none needed (no model)         |
| Real-ESRGAN `x4plus` to 4096×2304, then down                        | 6 to 7 s, plus 2 to 30 s to load                       | 5.9 GB                         | BSD-3 (weights and code)       |
| klein 1920×1088, then Real-ESRGAN `x2plus` (a new picture)          | klein 32 to 34 s, then 5 to 7 s upscaling plus loading | klein 38.7 GB, upscaler 3.3 GB | klein Apache-2.0, ESRGAN BSD-3 |
| klein 2560×1440 (a new picture, village square only), then `x2plus` | klein 67 s, then 8 s plus loading                      | klein 38.6 GB, upscaler 4.8 GB | as above                       |

klein at 1024×576 took 20 s at a 21 GB peak on the same machine, so the larger sizes need most of a 48 GB Mac (all measured before klein's cache cap, as-rk4t); smaller Macs were not tried. klein held its composition together at 2560×1440 in the one room tried. The upscaler ran with torch 2.15 (BSD-3) on the Mac's GPU through spandrel 0.4.2 (MIT), in 512-pixel tiles with 32 of overlap, with the official weights of the xinntao/Real-ESRGAN releases; the same input gave the same bytes again.

A patch's game version at 4K (the take and the patched take both upscaled, then compared as `gamePatch` does) behaves differently by method. With the plain resize it stayed on the patch (at most 2 pixels outside the box of what the patch keeps). Real-ESRGAN reads widely round each pixel, so the difference spreads: with `x4plus`, differences of more than 2 of 255 reached 137 to 204 pixels beyond that box and fainter ones 1100 to 1300, and the game's patch picture kept 3 to 5 % of the dots against 0.6 to 1.3 %; `x2plus`, measured on the 1024 takes at 2048×1152, did the same (more than 2 of 255 to 111 to 164 pixels, fainter to 600 to 980). Laid over the upscaled take the result is exact either way, so as-lneo counts a difference only near the patch (below, _A chosen patch in the game_). A patch on a 2560 take was not tried.

Ruled out: SUPIR and anything built on FLUX.1 dev (not for commercial use), community ESRGAN weights trained for non-commercial use, and diffusion upscalers such as SeedVR2, which paint each run differently and so break the patch difference.

**Image takes on a Linux PC with an NVIDIA card (as-qbbd.1).** mflux runs on Apple silicon only, so
a PC has its own `ImageGenerator` (`services/pcImages.ts`, chosen in `localWorkers` by the kind of
computer) and its own worker, `worker/image_cuda.py`: FLUX.2 klein 4B through diffusers, one process
per take (`uv run --script`), its arguments one JSON object. It loads on the card with the most free
memory with model offloading (the model does not fit in 16 GB whole), makes what mflux makes (4
steps, guidance 1.0; the picture to look like as a reference; the layout picture as a starting
picture at the same strength, `LAYOUT_STRENGTH`), and exits 3 when the card runs out of memory. The
process handling (timeout, Stop, the written picture, the tool's last line) is shared with mflux
(`runImageProcess`, `services/images.ts`). What differs, said by the generator and not by asking which
computer it is:

- `runs(model)`: klein alone. Another model is left out of every menu (Setup's Models row still lists
  the project's own, "can't run on this computer"), an image's takes use klein under an amber line,
  and a take asked of another is refused.
- `ready()`: no card (`services/nvidia.ts`, asked twice before it is believed), then no uv. The red box
  of an image's page and of an act's page says which and points to Setup, and so does one on the
  Patches and Fine-tune tabs (as-qbbd.6; `unreadyMaker`, the `box` of the view's `maker`), under the
  tab's own heading; what makes anything there is off, with those words.
- `prepare()`: before the first take, `uv sync --script` installs what the worker needs (PyTorch and
  diffusers), so the download is no part of the take's time or of its time limit.
- A take that fails with `CardError` is not held against the model. Out of memory: that take fails and
  the others carry on. The card gone: that take says so and the takes waiting leave the queue, as on
  Stop.
- `startingSeconds`: the PC's own guesses for a take's time until one has been measured (a patch's
  is not measured yet, as-wr82).

**Patches and fine-tunes on a PC (as-qbbd.6).** They are made with klein by the same worker: the
window round the mark (or the whole picture) is the `reference`, and the picture it should look like,
when there is one, is `like`, given second as mflux's `--image-paths` are. The worker lets through a
reference narrower than 8:1 or under 64 pixels a side, which diffusers refuses and mflux takes. The
edit step runs `prepare()` in its turn, and marks its request `changing`, so a failure calls what
was not made a take. A lost card stops the waiting work of its own kind, every patch of a Remake
included, or every fine-tune; the other kind says why at its own turn.

Takes are checked on a PC too (as-qbbd.5, §8.13).

Setup's image models row on a PC asks for klein's download alone, the diffusers layout without the
single-file checkpoint at the top of the repository (`PC_DOWNLOAD`; `PC_NEEDS` adds
`model_index.json` and the scheduler to what mflux takes), and for the PC's checking model while it
is missing.

**Patches** (as-b9x, as-bo8.2; `core/imagePatches.ts`, `services/imagePatches.ts`, `ui/features/images/PatchWorkbench.tsx`, its mark in `useWorkbenchMark.tsx`). An experiment in painting a change into a chosen picture, with the model given a window of the picture round the marked area for context, so it blends in where a separately made picture would not. On the open patch of the Patches tab, the user drags a rectangle over the image's chosen take (the mark; a click or a drag too small to patch changes nothing, and a drag stops at the picture's edges, a side within 4 screen pixels of an edge counting as on it, and a side on an edge of the game's version carried out to the model's own edge, past what the game crops, so no fade shows inside the game's picture, as-lxo) and makes 1 to 10 takes of it from the patch's words. `mflux-generate-flux2-edit` then edits a window of the take's model picture round the marked area (`editWindow`, see Patch models below), with the picked model, on the GPU queue as a take is (`ImageRequest.editing`; the spike: about 15 s, 13.6 GB). A model also changes things it was not asked to, so a patch keeps only what the edit changed that touches the mark (as-wdim; `keepChanged`): every connected region where the colour-matched edit differs from the take (the worst channel, averaged over 3 pixels round each place) by more than 30 of 255, or 14 inside the mark, so a faint remnant or glow of what was removed goes too, that touches the mark (a changed place inside it) and is at least 40 pixels, with a soft edge (two 5-pixel blurs); a region of 40 pixels or more within 12 pixels (of the smoothed difference, about 14 to 18 in the picture) of one that touches the mark is kept with it (as-l71a), one step only so that nothing chains on from there, so a part parted from the rest only by a thin line of no change stays on (both of Qwen Image Edit 2511's black cats lost their heads above the mark, the neck black on the black shadow under a bed); the rest is transparent and the take shows. An object the edit grew past the mark is thus kept whole instead of cut off at it, and the few levels a model drifts inside the mark leave no rectangle of another tone (a trial on RetroQuest takes, adding a bucket, a basket, a cat and a trough and removing bread, a fire and a hen). Before the change is measured the edit's colours are matched, the mark first (`matchToTake`, described next) and then the rest of the window (`matchOutside`): every pixel outside the mark moves by the median offset of them all (values within 8 of black or white left out of the median, and the move easing out over the 32 tones nearest black and white, which a drift of the middle tones leaves where they are, so outlines and highlights do not read as changed), so a drift of the whole window, however large, is no change, and an object kept past the mark shows no step of colour at the mark's edge or ring of drift round it. At a side of the model's window that lies inside the picture the patch fades out over 16 pixels, and its last 4 pixels never count, so a change reaching it shows no line; at the picture's own edge it does not fade. Limits: a drift that differs across the window (parts lighter than others, or a horizon whose parts drift apart) is matched only by its median, so a part drifting more than 30 from it and touching what changed is kept, and a kept object can step in colour at the mark's edge by the difference; when what the edit changed covers more than half of the window outside the mark, the median is the change's and the rest of the window is kept in its tint; a big change leaves the middle of the mark as painted (see the matching below), so a drift above 14 left there is kept in patches round the object; a change smaller than about 8 pixels across never reaches full strength, and one under 40 pixels is left alone. The overlap warning still compares the marks. The mark's colours are matched to the take (as-c8q; `matchToTake`): the strip 8 pixels outside each side not on the picture's edge, compared with the take place by place along the side, gives the drift of the edit from the take there. A small difference (what is left inside the area after that correction, worst channel's mean up to 30 of 255) is a drift and is corrected across the whole area; a big one is taken as asked for, so it is corrected at the sides and eases in over 48 pixels, leaving the middle as painted. The sides follow a step such as a horizon (a median along the side, 24 places each way), and a place that differs from the drift around the area (the drift reference is described next) by more than 22 (of 255) fades to that drift by 30, so something the edit painted just outside the area, narrow, wide or soft-edged, is not carried into it as a streak. The drift reference is, of the tones many places of the strip agree on (within 8), the one nearest the median offset of the whole picture, judged on the places themselves before the median, so objects covering most of the strip cannot outvote the sky, and a gradual drift keeps its middle. A tone more than 22 from that median is refused as objects only while at least a tenth of the strip's places agree with the median; when none does, the edit shifted all that lies around the area (a sky moved far while the rest of the picture stayed) and the strip's own tone is the drift. Limits: a drift that changes by more than about 44 across the area, or two parts whose drifts differ by more than 22, leave the part furthest from the picture's own median unmatched; objects covering most of the strip around a sky shifted that far are taken for the drift. A difference up to 22 is indistinguishable from drift and is followed, as is a horizon whose two parts drift up to 22 apart. Nothing is adjustable and patches already made are not rewritten. A take is `content-studio/cache/image-patches/<image>/<patch>/<n>.png`, as big as the image's take and transparent outside what it keeps, on `board.json` in the same folder: `{ next, takes: [{ n, base, seed, words, area, seen, look?, model? }], chosen: { <base take>: <n> }, inGame: { <base take>: <n> } }`. `base` is the image's take it was painted on, `words` the patch's words it was made from (a take whose words differ from the patch's now is "earlier words") and `area` the area it was made with, so a new mark changes no earlier take; `chosen` keeps one choice per take of the image, so choosing another take of the image shows the patch's takes made on it, and choosing the first again brings its takes and their choice back. Choosing reaches the game (as-bo8.3, below). The old trial's `<image>/board.json` and `<image>/<n>.png` are no longer read and not deleted. Takes are queued on the GPU queue as an image's are (a second patch of the image waits behind the first, "Waiting"), Stop stops only this patch's, a failed take keeps its area and words for Try again (its "Take N could not be made." box is in the controls band under the words, so it is in view with the picture however tall that is, as-2ida and as-uucl.3; and a focus move after Choose, Drop or Un-choose never scrolls the page, so the picture and the take's row stay in view; a refused Drop leaves the page looking at the take it was, on the Patches and Fine-tune tabs alike, as-bml2), and what is waiting, being made or failed is in memory. Only one press of Make runs per patch at a time. Takes are made from the words on disk, so a press of Make first sees the field of words saved: it waits for a save under way, or saves words a failed save left in the field, with Make off meanwhile, and asks for no takes if the words could not be saved (as-d3b). The page lays one take over the one large picture with a button "Patch off" / "Patch on" to take it off (the dashes of the mark step aside when the take shown covers the mark's area), shows each take as a close-up framed on itself (`ui/patchCloseUp.ts`): the box round what the take keeps (`keptBox`, any pixel with opacity, on `PatchTakeView.kept`, read from the take's file and cached by its time and size) joined with the mark, with 25% of that box's sides round it, inside the picture, so an object grown past the mark shows whole; never taller than its width, where the picture is wide enough, nor wider than 2.5 times its height (a thinner frame is widened round the change, moved inward at an edge, and stops at the picture, so a frame on a portrait picture can stay taller than wide; the box a close-up is drawn in is never taller than the thumbnail is wide, through `--closeup-ratio`, so such a frame is drawn narrower, in the middle, and the thumbnails under a portrait picture end inside a 1400 × 757 window, as-jkm2); a take that keeps nothing, is still being made or cannot be read is framed on the mark, and no close-up moves when another take arrives (as-0ebj), and the patch's state in the list reads "no takes yet", "3 takes" or "Take 1 chosen" (`patchStateText`). The workbench is one column (as-uucl.3): the controls band (title, words, mark line on the left; model and count menus, Make, a line of the keys on the right), the take's row, the stage as wide as the panel up to the take's own size and never taller than 92% of the window's height (see Patches' picture), and the takes strip below. While the Patches tab is open the open patch's keys are heard anywhere on the page (as-g12t): ← → step its takes, C chooses, D drops (not the chosen one) and S turns the patch off and on. The take looked at is scrolled into view in its strip and, when a take card has keyboard focus, focus follows it, without scrolling the page (as-solo; `useFollowsLooked`, on Fine-tune and Make too): a clicked card left focused would get the focus ring at the next key press, and two takes would look selected. The one you are on wears one mark everywhere, written once (`.mark-card` with `data-marked`; as-u870): Make's compared take, the selected take here, the fine-tune looked at and the open patch in the list, as rows and as pills. It is the card's own border in the accent over the soft accent tint, and keyboard focus is a 2px ring laid inside that edge, marked or not, so nothing is drawn outside a card and a strip that scrolls cuts nothing off. Full screen's list of patches keeps its shaded row. The keys rest in a field or menu, while a question or dialog is open, and while the patch has nothing to be painted on. Routes: `GET /api/images/:id/patches` (every declared patch's takes on the chosen take, and whether takes can be made), `POST …/patches/:patch/takes` (`{ count, area }` 1 to 10, or `{ retry }`), `GET`/`DELETE …/takes/:n`, `POST …/takes/:n/seen`, `POST …/choose` (`{ n }`), `…/unchoose`, `…/stop`. A patch tied to a placed named area (as-qg4.5) has no mark of the person's own until they drag or press a take: its mark is then computed from the area (`markFromArea`, the area placed on the part of the take the game's picture is cut from, `gameWindow`, which named areas and effect spots are measured on too, then grown by 24 pixels (more on a take larger than 1024) on every side, stopping at the picture's edges), so it follows the area at once as the area is placed, moved or cleared, and starts from it again after a reload. A line ("Marked from the named area…") shows while the mark is at that place, "Back to “<title>”" while it is not (it drops the person's own mark and focuses Make), and a line says so when the area has no place yet. Nothing is stored and a patch never moves the area. The image list and the lock are not touched by a patch. **The whole picture marked in one go** (as-bt1m.2; `wholeArea`, `isWholeArea`, `ui/wholeMark.ts`, `WholeMarkLink.tsx`; screens `docs/ui/as-bt1m.2-whole-picture.html`): on Fine-tune and Patches the line under the words ends with a link, "mark the whole picture", and ⌘A (Ctrl+A off a Mac) does the same from anywhere on the page while the tab is open, except in a field text is typed into, so a tall picture needs no drag across it. It is an ordinary mark over every pixel of the take (the model's whole picture, also in the game's version): the model is given the whole picture and only what changed is kept (with no pixel outside the mark, no drift is measured or taken away, so only the 14 of 255 that counts inside a mark separates drift from change). The line says the whole picture is marked and leaves the link out (a patch of its own: dragging marks only part; a tied patch: with "Back to “<title>”"; Fine-tune: with "Clear the mark"); a dragged part keeps the link ("Mark the whole picture" on Patches, alone or after "Back to"). A patch with no picture to mark has no link and no key.

**Patch models** (as-ilw; `EDIT_MODELS` in `core/imageModels.ts`, `EditModelMenu`). Patch takes are made by one of two edit models, picked per patch in a menu above the count ("Model for new takes"): FLUX.2 klein 4B (about 20 s) first, then Qwen Image Edit (`Qwen/Qwen-Image-Edit-2511`, Apache-2.0, 58 GB, 4 to 9 min a take on a window of about 300 × 300; the label does not scale with the window). Until as-3l6k it was the first weights, `Qwen/Qwen-Image-Edit`: mflux runs Qwen edits only the way the 2509 and 2511 weights were made (a 384 × 384 view of the picture beside the words), and the first weights run that way painted a new scene instead of editing (a trial on RetroQuest takes: a dark room, another fireplace, a red dress, a hen turned into a white blob, at guidance 2.5 and 4 alike), where 2511 removed the bread, the fire and the hen. Qwen was found by trying candidates on the sample inn's sign: klein left a ghost of the stag and the lettering, Qwen with a plain instruction ("Remove the hanging wooden sign with the lettering from the wall above the door. Fill the place with plain timber wall.") left none (the same words on a fresh 1024 × 640 inn: the whole picture took 20 min and removed the sign, a 512 × 320 window round it took 8 min and removed it). The model is therefore given a window round the marked area, the area plus at least 96 px (more on a take larger than 1024, see Take sizes) or half its side of context, sides in multiples of 16 (`editWindow`), pasted back into the take before the colours are matched and the area kept, so a take costs about the window and not the picture. It runs as `mflux-generate-qwen-edit --model Qwen/Qwen-Image-Edit-2511 --base-model qwen-image-edit --quantize 8 --steps 40 --guidance 4` (the weights' own advice; mflux's default guidance is 2.5): mflux's own alias `qwen-image-edit` downloads the 2509 weights, so the repository is named, and unquantized it is killed on a 48 GB Mac (8 bits peaks near 38 GB). The edit models are separate from `ImageModelId`, which stays the project's two models for an image's own takes (`images.model`, Setup's main-model row). Each take on the board gains `model` (absent on a take made before the choice, which klein made and which reads "FLUX.2 klein"); the page names it under "Take n", beside "Looking at" and in a take being made. New takes use the menu's model (`{ count, area, model }`; klein when the body names none), Try again the model that failed, and "Remake patches on this take" has a menu of its own (`{ count, marks, model }`) that follows no patch's. Picks live in `GamePatchesPanel` and end with the page; every menu starts on FLUX.2 klein (`DEFAULT_EDIT_MODEL`, `startEditModel`), whether or not Qwen is here, unless klein is not whole and Qwen is (a project whose own image model is another), so a menu never opens on a model that cannot work while the other could: a trial on RetroQuest takes (as-jgto) had klein remove the bread, a fire and a hen cleanly in seconds where Qwen, then the first weights, at about 9 min a take, left a mug, a fire still burning or a glow; with the 2511 weights (as-3l6k) Qwen removes them about as cleanly, but in 4 to 9 min, so klein stays first and Qwen a choice. Qwen's take times on this computer keep their key (`qwen-edit`), so times measured with the first weights are the figure until five 2511 takes replace them; a person who had the first weights downloaded sees Qwen as not on this computer and downloads the 2511 ones, and the first weights are not deleted. A picked model that is not on this computer shows "not on this computer" or "download incomplete" under the menu with Make off (`view.models`, the download of each edit model); a failed take marks its model "last take failed" until a take of that model works (`failedModels`, held in memory like the takes being made, never swapping models by itself). Setup's Image models row lists Qwen Image Edit as optional for patches, with its download command, while it is not whole (`facts.images.patchModel`); it never changes the row's state.

**One answer for a lost picture** (as-67z8). `chosenPicture` (`services/chosenPicture.ts`) says whether an image's chosen take still has its picture: a file that is no picture counts as gone, and a take the image's board does not list is `unlisted`. The lists, the takes view, the patches view and the fine-tunes view go by it and carry it as `chosenLost` (`{ take, why }`; the lists keep only why), and what panels say of it is built from the sentences in `core/chosenPicture.ts`. They differ in three places: a take that is unlisted but whose file is there is lost to the lists and Make, while patches and Fine-tune paint on the file; Make says a picture is lost only where it has the game's copy, or a gone written file, to show in its place; and the lists say nothing of an image whose board cannot be read.

**A chosen patch in the game** (as-bo8.3; `gamePatch` in `core/imagePatches.ts`, `services/imagePatchGame.ts`). Every patch take has a _game version_ beside it, `<n>.game.png`: the image take it was painted on, with the patch blended over it by its own transparency, and the take alone, are both upscaled when smaller than the listed size (_Upscaling_, above) and brought to the game's look (`bringToLook`, the image's size, palette and dithering), and only the dots that differ are kept, each fully solid; the rest is fully transparent (`gamePatch`). A dot further than `PATCH_GAME_MARGIN` (8) dots of the game's picture from the box of what the patch keeps is transparent whether it differs or not (as-lneo): the upscaler reads widely round each pixel and scattered dithering carries a change onwards, so the difference reaches far beyond the patch. The soft edge thus fades out in the look's own dither, and laid over the image's game version the result is the painted take brought to the look round the patch, and the image's own picture elsewhere (on the three trial rooms at 3840 × 2160 the patch file held 1 to 2 % of the dots, what was left out differed by at most 19 of 255 with 0.2 % or fewer above 2, and no seam could be seen). It is made as soon as the take is (the board's `take.look` notes the look it was brought to; "bringing" in between), and a take that cannot be brought stays as the model made it. Choose (`services/imagePatches.ts`) writes that picture as `<clips>/<image>.<patch>.png` and the manifest entry `patches.<patch> = { file, width, height }` under the image, the size always that of the picture written, never the listed one, which the game may change before Bring all (as-7akk). That picture is always as large as the image's own picture in the game (as-k09m; `gamePictureSize`, `makePatchGame`): while the listed size is another, a stored game version of the right size is used, else the picture is made again at that size and not stored, when a take of the patch or of the image is chosen; a save of an area or an effect, which makes nothing, keeps the picture the game has. Bring all then writes both at the listed size (as-7akk; the manifest is written in the image's choice queue, like an image's choice; unreadable, it refuses and changes nothing), then the board: `chosen[base]` and `inGame[base]`, the take the game has on each take of the image (a choice made before this step is in `chosen` only, so it is not in the game until Un-choose and Choose). Un-choose takes the entry (and an empty `patches`), the picture and the board's entry away, in that order through the shared `takeOut` (as-kxib): a write that fails puts back what was changed, so the patch stays chosen, and pressing again after a crash finishes a half-done job. The image's own choices carry the patches (`publish` in `services/imageTakes.ts`): choosing another take lists only the patches with `inGame` on it, written again from their game versions (one file name is shared by every take of the image), so the patches of the previous take leave the list in the same save and come back with the original; un-choosing the image removes its manifest entry with the patches. The clips folder holds only the patch pictures the manifest names (as-c6vz): `<image>.<patch>.png` is removed once the manifest no longer names its patch, after the game's files are written, so a change that fails removes nothing. That is so on choosing and un-choosing a take of the image or of a patch (choosing a patch take removes only once its board is saved too), on Bring all, on cutting or putting back a take's edges, and on Refresh from the game and every other save that passes the image's entry to the game (`removeUnlistedClips`); choosing the take again writes the picture back from its game version. Un-choosing the image removes every one of its patch pictures. The other steps keep the picture of a patch that may be the only copy: one with no take in the game on a board here (the cache is not on this computer), or with such a take whose game version is missing or cannot be read. A look change brings the patches along with their image (`bringImage`): every patch take's game version is made again from the model's pictures, the pictures in the game are rewritten, and the image counts once in the notice (`readTakeLooks` adds the patch takes' looks). A patch take made from a picture that is gone (its own, the image take it is painted on, or that of a patch it lies on) is neither brought nor counted, unless the game shows it now: the one in the game on the image's chosen take, and not set aside (as-u0g7; `lostPicture` and `shownNow` in `imagePatchGame.ts`), since a choice made on another take of the image, a dropped one included, can be neither seen nor dropped. A patch that cannot be brought is named in the failure, by the title of the patch whose picture is gone ("the model's picture of its patch "Bread taken" is missing") and keeps its old look, which shows as the chip "Old look" on its row and above its picture (`PatchWorkView.oldLook`). The page has a box "What the game gets" in each patch's Takes heading, ticked when the page opens and kept per patch while the page is open (`GamePatchesPanel`); ticked, the large picture and close-ups show the game's version at the game's size (`ui/patchGameSpace.ts` maps a mark between the model's picture and the game's, whose crop is `cropWindow`), unticked what the model made, captioned "640 × 400" or "1024 × 640 · cropped to fit". Choose waits while a take is being brought, when the style cannot be read ("Fix the style to choose this take.") and while the lock cannot be read. `GET /api/images/:id/patches/:patch/takes/:n/game` serves the game version.

**Patches set aside** (as-bo8.4; `setAsideQuestion` and `makeAgainOf` in `core/imagePatches.ts`, `PatchRow.chosenOn` / `chosenOnGone` in `core/images.ts`, `readPatchChoices` in `services/imageLists.ts`). Nothing new is stored: choosing another take of the image already lists only the patches with `inGame` on it (above), so the patches of the previous take are set aside, not deleted, and come back with the original. What the page adds is asking first and marking. Each patch row carries the takes of the image its patch has a chosen take on (`board.chosen`; `chosenOn` for those still on the image's board, `chosenOnGone` for one since dropped), read with the images summary. Choose (or C) and Un-choose on an image whose take in the game has chosen patches ask first, in the place of "In the game" (the same `Confirm` as Un-choose), naming the patches by title in the game's order and, when the take chosen has chosen patches of its own, which come back; the yes is the ordinary choose or un-choose and the question stays open with the studio's message if it cannot be saved. Drop (or D) of a take with chosen patches set aside asks in the place of that take's picture; the patches then stay marked with no take to go back to. A patch needs making again when it is asked for, has a chosen take on some take of the image other than the one in the game and none on that one (`makeAgainOf`, which lists nothing while `row.chosen` is not known); its pick (list item or chip) has the chip "Make again", the open patch a line saying where it was chosen, and the act's row a line "make again: …" beside "the game changed a patch's words". The image's page says nothing of making again until its patches have loaded, nor while the images lock cannot be read, since no take of the image is then known as chosen (as-v59g); nor does the act's row while the lock cannot be read (as-pl80). One function answers what is chosen for an image, `imageChosen(row, ...views)` in `core/imagePatches.ts`: the row's `chosen`, not known when the row's is or any of the image's own views found the lock unread (the list can be older than the views, as-b3od); the image page's tabs (`JobTabsInput.chosen`), its Movement tab and the Patches panel (its heading, dots, Make again and overlap notices) all ask it, as-uy7o; the act's row has no views and reads its own. A patch chosen before as-bo8.3 (`chosen` without `inGame`) is counted and named like any other, though the game never had it.

**Patches on top of patches** (as-evwv; `stackOf`, `choiceOn`, `carriesOf`, `onTopQuestion` and `layerPatch` in `core/imagePatches.ts`, `readPatchChoices` in `services/imageLists.ts`, `underneath` in `services/imagePatches.ts`, `laidPicture` in `services/imagePatchGame.ts`, `docs/ui/as-evwv-patch-on-patch.html`). The game's list says it, never the studio: a patch's `over` is the id of another patch of the same image, and the studio follows it on every load and Refresh from the game, with no setting of its own. A take of a patch on top is painted on the image's chosen take with the chosen take of the patch underneath laid over it (`layerPatch`, the blend `gamePatch` uses), and under that one whatever it lies on in turn, at any depth, so the model sees the alcove the vines-cut patch reveals; its game version is made against that laid picture, so it keeps only its own dots and ships stacked above the other in the manifest, which keeps its format. The board take gains `under: { patch, n }`, the take of the patch immediately underneath it was painted over (absent: straight on the image's take). That is all that is stored: whether a chosen take still counts is derived (`choiceOn`), true when its `under` is exactly the chosen take now of the patch underneath (itself counting, recursively) or, for a patch on top of nothing, absent. A change underneath, or in the game's list, therefore sets aside everything stacked above, as a change of the image's take sets patches aside (`PatchRow.stale` names what it was painted on, so the patch gets "Make again" and its line), and choosing the old take underneath again brings them back. The manifest follows the same rule when the game's list changes: Refresh from the game (and any other save that passes the image's entry to the game, `syncImageEntries`) rewrites the entry's `patches` from what is valid on the chosen take (`patchesInGame`), so a patch the game newly asks for on top leaves the manifest at once, and comes back when the ask goes. A patch with no readable board or stored picture (the cache is not on this computer) keeps what the manifest has, and a clip that cannot be written fails the sync in the `write` reason's words. Choose, Un-choose and Drop of a take of the patch underneath first ask in the place of "Looking at" (`onTopQuestion`, from `PatchRow.carries`, the titles painted on each take, found by `carriesOf`), and a take of a patch on top can be chosen only while it lies on what is underneath now. Make is refused (`underneath`) while the patch underneath has no chosen take, and while the ask cannot be followed (`stackOf`: a patch the image does not have, itself, or a loop; `PatchRow.problem`), with the sentences the page shows, and the act's Images row names such patches in red. The big picture lays the patches underneath in with the chosen take; "Patch off" takes away the open patch only. The overlap warning skips a pair of which one lies on top of the other.

**Patches that overlap** (as-bo8.5; `overlappingPatches` and `patchBoxesOverlap` in `core/imagePatches.ts`, `PatchRow.chosenArea` in `core/images.ts`, `readPatchChoices` in `services/imageLists.ts`). Patches of one image are made independently from the same take, so two chosen patches whose marked areas share a dot may show badly together. Nothing is stored and nothing is stopped: each patch row carries `chosenArea`, the area its chosen take on the image's take in the game was made with (read from the patch boards with the images summary, only while that take's picture is there), and `overlappingPatches` lists the pairs of asked-for patches whose chosen areas intersect (a shared border is not an overlap; the soft edge counts), each once, in the game's order. The image's page shows one amber warning in "Patches the game asks for" (nothing until the patches have loaded, nor when the chosen picture or the lock cannot be read), an opened patch a line naming what its chosen take overlaps, and the act's row a line beside "make again". A patch's choose, un-choose or drop reloads the project (`usePatchTakesChange`) so the rows follow what was saved.

**A mark too small, and a take that changed nothing** (as-d2sc; `core/imageSmallMark.ts`, `services/keptRead.ts`, `ui/features/images/useWorkbenchMark.tsx`, `ui/features/images/MarkTag.tsx`, `ui/markTag.ts`; screens `docs/ui/as-d2sc-small-mark.html`). The edit model often returns the picture unchanged for a mark under 50 × 50 pixels of the take (`MARK_SMALLEST`, either side), and the take was kept as if it worked. Before making, on the Patches and Fine-tune tabs the mark's dashes turn `--warn` amber and a tag (`MarkTag`: "**Too small: 36 × 30.** Make it at least 50 × 50, or the model may change nothing.", sizes in the take's pixels) sits beside it, at its right or, where 250 screen pixels do not fit inside the picture, at its left (`tagSide`); it follows the mark through a drag, also for a mark computed from a named area, never shows for a fine-tune with no mark nor for a mark over the whole picture (`smallMark` is given the picture's size; there is no bigger mark to make), never blocks Make, and is announced politely (a visually hidden live region) when a drag ends on a small mark. A make request (`POST …/patches/:patch/takes`, `POST …/fine-tunes`, so through the MCP too) with a small `area` answers `{ ok: true, warning }` with the same words as plain text; a retry carries no mark and gets none (`queuedAnswer` in `services/imageEditStep.ts`, for both). On the page the two tabs share the mark itself (`useWorkbenchMark`, as-80yj): the drag, the dashed box with its tag and announcement, the whole-picture mark and ⌘A; each tab says what differs, which picture is marked, where the mark is kept (Fine-tune per picture, the Patches page per patch with the named area behind it) and where focus goes after the link. After making, a ready take that keeps nothing (no pixel with any opacity) is `changed: 'nothing'` and one that keeps fewer than 300 pixels at half opacity or more (`NEAR_EMPTY_PIXELS`, a few specks) `changed: 'little'` on `PatchTakeView` and `FineTuneView` (absent otherwise, and for a whole-picture fine-tune, which is opaque everywhere); `readKept` works it out from the take's own picture with `keptBox`, cached by file time and size, so it is there after a reload and for takes made before. The page shows an amber badge ("Changed nothing" / "Changed very little") on a dimmed close-up in the strip and after the take's name on its row with a line ("The model left the marked area as it was. Try a bigger mark." / "The model changed only a few specks. Try a bigger mark."); Drop and Choose are as before and nothing is dropped.

**A patch that looks like another image** (as-87qg.2; `core/imagePatchLike.ts` for the shapes and
every word, `ui/features/images/PatchLikeLine.tsx`, its window `ImagePickerDialog.tsx`, shared with
Copy another image; screens `docs/ui/as-87qg-*.html`). The open patch can be told to look like the
picture of another image: `images.<id>.patches.<patch>.like` in the edits (`{ image, title }`, saved
by `PATCH /api/images/:id/game-patches/:patch/like`), so it stays with the patch's words. New takes are
painted by FLUX.2 klein from the window and that image's take in the game, the take's picture as the
model made it (a second path after `--image-paths`), with "It looks the same as in the second
picture." added after the words (`promptWithLike`; the stored words stay the patch's). The picture is
read when the takes are asked for, so a later choice there does not change those waiting; Try again
takes the image the failed take was asked with, at its take then. The take records
`like: { image, title, take }` on the board, and a fine-tune's copy keeps it; a card says it, and
marks it "an earlier take of it" once that image has another take in the game (read, never stored).
With no take in the game, its picture unreadable or the image gone from the game, nothing is made:
never from the words alone. Qwen Image Edit is not used with a picture (§12, item 12): its entry is
greyed and the menu stands on klein, and the server refuses it. Remaking goes by each patch's own
image: klein for those with one, none for those whose image has no picture.
A press with both says so in its progress line ("with Qwen Image Edit and FLUX.2 klein"), Make waits while a pick is being saved, and a take counts
as a picture only when it decodes whole (cached by the file's time and size).
While the picture is still listed, the window and the "Looks like" line do not say a picture of a list
of no act is in the game: its take is called chosen (`core/pictureStanding.ts`; `CopySource` and
`PatchLike` carry the row's `ownList`, as-bux4; the Copy another image window below does the same, as-hig8).

**A fine-tune that looks like another image** (as-10n5; `services/imageLike.ts`, which patches use
too, `ui/features/images/LikeLine.tsx`, the line and window of both; screens `docs/ui/as-10n5-*.html`).
Fine-tune offers the same pick, with a mark, the whole picture or none. The pick is the page's state
alone: it goes with the words (Choose clears both, a reload too) and is never saved. `POST
/api/images/:id/fine-tunes` takes `like`, another image's id; the picture is that image's take in the
game, read when asked for, and again for Try again, and FLUX.2 klein gets it after the words as a
patch's take does (`editStep`). Qwen Image Edit is refused with it, and no fine-tune is ever made from
the words alone instead. `GET …/fine-tunes/like?image=&title=` says how the picked image stands now.
A fine-tune records `like: { image, title, take }` on its board, and the take chosen from it keeps it
in `fineTunedFrom.like`, so its caption and History say "like <title>" for as long as the take does.
The first group of the window holds the images named in the words. A list of no act has it too.

**A take on Make that looks like another image** (as-6qpr.2; `core/imageMakeLike.ts` for the words
Make adds, `ui/features/images/MakeLikeLine.tsx` and `makeLike.ts`; screens `docs/ui/as-6qpr.2-*.html`).
Make offers the same pick under the prompt, with the same line and window, the first group holding
the images named in the words. The pick is the page's state alone, kept per image in the query cache,
so it lasts across tabs and images, and after Choose, until Remove or a reload; it is never saved,
and Make all paints from the words. `POST /api/images/:id/takes` takes `like`, another image's id:
FLUX.2 klein alone paints such a take, from the image's prompt with "It looks the same as in the
picture." after it, given that image's take in the game as its only `--image-paths` (the edit command;
§12, item 13: wording changes nothing, and an alike picture's scene is copied). The picture's bytes
are read when the takes are asked for, and again for Try again; a working file `<n>-like.png` beside
the takes holds them while the model has them. A take with no picture to go by is refused in the
words Patches uses, never made from the words alone, and another model is refused. The take records
`like: { image, title, take }` on its board and says it after Choose and after a reload, marked "an
earlier take of it" once that image has another take in the game (read, never stored). It is timed
apart from klein's takes from words (**Take times**): a take given a picture is slower (35 s against
27 s at 1920 × 1088).
`GET …/takes/like?image=&title=` says how the picked image stands now, failing with the lock's
reason while the lock cannot be read. While an image is picked the menu stands on klein, the other
models greyed; the person's own menu choice is kept and returns on Remove. The "Moved from" line
names the person's choice, else the model new takes would start on had klein not failed, so a failed
klein take claims no move (as-4ku2).

**The same layout** (as-6qpr.3; screens `docs/ui/as-6qpr.3-*.html`). With an image picked, two radios
under the line say how new takes are to look like it: "Same character or thing" (the first, and on to
begin with) or "Same layout". The choice is part of the pick, so it lasts as long, Change… keeps it
and Remove drops it. `POST …/takes` takes it as `same` (`character-or-thing`, also when left out, or
`layout`, which is refused without `like`). For the layout, klein is not given the picture: it is
started from it (`mflux-generate-flux2 --image <picture> 0.26`, the model's own 4 steps; §12, item 13),
told the image's prompt alone, so it needs no edit command. An mflux too old for `--image` fails the take
with its own error, as one too old for a model's command does. The take records `layout: true` in its
`like`, says "like Patches, same layout" while it waits, is made or has failed, and Try again keeps
the failed take's way. The whole prompt then names the picture it starts from, while the image has one.

**Fine-tuning the picture** (as-2xwj, and as-oure for the form and a card's Stop, `docs/ui/as-oure-card-stop.html`; `core/imageFineTunes.ts`, `services/imageFineTunes.ts`, `services/imageEditStep.ts`, `ImageTakes.addTake`, `carryAreas` in `core/images.ts`, `ui/features/images/FineTunePanel.tsx`, its mark in `useWorkbenchMark.tsx`; screens `docs/ui/as-2xwj-fine-tune.html`). An image's page has the Fine-tune tab (as-kw3x.4; screen `docs/ui/as-kw3x-image-jobs.html`, job Fine-tune), which replaced the full-width panel below Takes: it changes the picture in the game (the chosen take, or the game's own image when no take is chosen) from words, the way a patch does but with the result replacing the picture. The edit is the patch's: the shared step `editStep` gives the edit model a window round the marked area and keeps what changed there (`keepChanged`, transparent elsewhere), or, with no mark, the whole picture and the whole edited picture; patches use the same step. A mark over the whole picture (see Patches, as-bt1m.2) is a mark, so only what changed is kept; both ways stay. The game's own image is scaled to the take size (`fitToSize`) first, so what comes of it is take-sized. Fine-tunes are made 1 to 10 at a time (4 unless changed) on the GPU queue with the patch edit models (`EDIT_MODELS`), one press at a time per image, timed under the patch keys (`klein-edit`, `qwen-edit`). A fine-tune is `content-studio/cache/image-fine-tunes/<image>/<n>.png` on `board.json` `{ next, tunes: [{ n, base, seed, words, area, seen, model }] }` in the gitignored cache; `base` is the take it was made from, 0 for the game's own image, and the panel shows only those of the picture in the game, so choosing another take shows that take's (none, usually) and the first take's come back with it. What is waiting, being made or failed is in memory, as patches'. Routes: `GET /api/images/:id/fine-tunes`, `POST …` (`{ count 1..10, words, area|null, model? }` or `{ retry }`), `POST …/stop` (all of them), `GET`/`DELETE …/:n` (a ready or failed one is dropped; one waiting or being made is stopped and removed, which is the Stop under a card being made, and the next waiting one starts), `POST …/:n/seen`, `POST …/use` (`{ n }`), `POST …/use/close`. **Choose** (`use`; it was "Use this" and U before as-kw3x.4) acts at once: the fine-tune, laid over the picture it came from when it is marked (`layOver`), is added as the image's next take (`addTake`: its picture, a board take with the madeFrom of the take it came from, so it goes out of date with the words and style as that did, except that a fine-tune of an accepted take gets the words and style accepted: those the lock holds for the take in the game, or those kept on a take that has left it (its size stays the take's own, as-yr1t and as-9ymz), and `fineTunedFrom: { take|null, words }`, which the Takes section shows as "Fine-tuned from Take 3: “…”"); the take's named-area boxes are copied to it (`carryImageAreas`) and each chosen patch's take is copied as a patch take painted on it (`carryPatch`: the model's picture, `chosen` and `inGame`; underneath first, so a patch on top lies on the copy of the one it lay on), so the patch's workbench shows and can choose it there; nothing is set aside. The game version is not copied (as-s5yq): it holds the old take round the patch, so it is made from the new take (`renderPatchGame`), and when a patch the game shows cannot be made, the use is refused and the added take and copies are taken back; it is chosen through the ordinary choose, which writes the picture, the manifest and the lock; and last every fine-tune of the image is dropped and any waiting or being made stopped. Uses of one image go one at a time. A refused choose drops the added take and the patch takes copied for it and leaves the fine-tunes, so pressing again is the retry (the boxes stay on the dropped take, as those of any dropped take do). For the game's own image the panel draws `GET …/fine-tunes/base`, the image fitted to the take size, the picture the model was given. Only marked fine-tunes are timed (under the patch keys): a whole-picture edit would skew a patch's figure. The take it replaces stays among the takes as an ordinary take, and the game's own file is never changed. The answer (`UseFineTuneAnswer`) carries what came along for the page's green line (`cameAlongLine`). **Counting it as up to date** (as-7h5l): the new take carries the madeFrom of the take it came from (after an accept, the words and style accepted), so it can be out of date at once; after the choose, `use` reads the row again and, unless the body says `accept: false`, calls `ImageTakes.accept` when only the words, style or act style are behind (`acceptableReasons`; a changed size is never accepted: bringing the image to the look settles it). The answer then carries `behind` (what the take was behind by), `actStyleChange`, `accepted` and, when the take went in but the accept failed, `acceptFailed`; the route adds a `note` sentence for an agent (`acceptNote`). The green line says what was counted with an **Undo accept** (`POST /api/images/:id/unaccept`, `ImageTakes.unaccept`, which sets the lock's words and style back to those the take was made from, so the image is out of date as before; refused for a copy or when nothing was accepted) and a size behind says it is still out of date and to bring the image to the look. Choosing from the history, Z included, is an ordinary choose and never accepts anything new (a take's own earlier accept comes back with it). The red line of an Accept that failed in the notice at the top of the page (`OutOfDateNotice`) lasts only as long as that notice: once the image is no longer out of date it is dropped, and a notice that comes back starts without it (as-kqr7). A card that turns ready while the page is open keeps Choose and Drop off for one second ("Just finished — a moment…"; as-0tqz, `docs/ui/as-0tqz-late-click.html`) so a click meant for its Stop does not use it; cards ready when the page loads are on at once. With no picture to change the panel says only so (no take chosen and no game image: make takes and choose one). While the chosen take's picture is gone from the studio's cache or cannot be read (`picture: { kind: 'none', chosenLost }`, as-wg6u) it says the studio has lost the picture of that take, and to choose another take or make new ones in Make (`lostTakeText`, also the refusal of `POST …/fine-tunes`).

**While a fine-tune is put in the game** (as-bypv; `core/imageFineTunes.ts` for every word, `ui/features/images/PutLine.tsx` and `ImageBusy.tsx`; screens `docs/ui/as-bypv-*.html`). A use takes a while (the take is added, chosen patches are copied and rendered, the picture is brought to the game's size), and whatever was started or changed meanwhile would be lost with it. The service marks the image at once (`putting`, kept in memory on `globalThis` with `useFailed` and `used`, so a reload, another window or `--dev`'s reload sees it), drops every fine-tune waiting or being made as soon as the use's preconditions hold, and records the step it is on (`saving`, `patch` k of n, `size`). The take it adds and the patch takes it copies are marked as being brought to the look, as a take just made is (their views say `bringing`), until the choose has put them in the game or the use ends, so the notice about takes waiting for the upscaler does not count them; takes that really wait are still counted (as-ts0c). `GET …/fine-tunes` answers `using`, `useFailed` (why it failed and which take is still in the game, until `POST …/fine-tunes/use/close` or the next use), `used` (the last answer, for a page that watched it go in) and `elsewhere` (fine-tunes being made of another picture than the one in the game). Every route that starts a take or changes the image in the game is refused meanwhile with the reason (`unlessPut` in `server/routes/images.ts`; `takes`, patch takes and fine-tunes, choose, un-choose, drop, accept, keep, areas, effects, zoom, copy, and Bring to the game's look while any image is being put in), and a press of Make fine-tunes that a use overtakes keeps nothing. Stop is never refused. On the page, `ImagePage` hands the reason to every tab (`useImageBusy`), each control that would be refused is greyed with it (`off`), their keys do nothing, and one line under the tabs names the step (blue) or the failure (red, with Close); the page polls each second while it is being put in or takes are being made elsewhere. Choose on a fine-tune while others are waiting or being made asks first, in place of the Drop and Choose row, with the focus on the button that goes back (`chooseNowQuestion`). Words written and an area marked after Choose are kept when it is done.

**Copying another image's picture** (as-x25u; `core/imageCopy.ts`, `core/imageFit.ts`, `ImageTakes.copyFrom`, `ui/features/images/CopyImageDialog.tsx` and `CopyFitPane.tsx`; screens `docs/ui/as-x25u-copy-image.html`, `docs/ui/as-90qj-states.html`). On the Make tab, under Make takes and set off by a dashed rule, "Copy another image…" opens a window of the chosen takes' pictures of every other image in the game, by act in the game's order (`copySources`, from the project summary the page already holds; an image several acts list shows once, under the first; another shape is marked "another shape" and the same shape in another size by its size alone; the picture is the source's take served by `GET /api/images/:id/takes/:n`, so its patches are not laid in). Beside the pictures, the picked one is shown as it will fill this image (as-90qj), fitted one of three ways: cropped to fill (where the part kept lies and how much closer in, 1 to 4), the whole picture with borders of one colour (its edge colour, or one chosen), or stretched. `core/imageFit.ts` is the one geometry for the preview and the take; the page asks `GET /api/images/:id/takes/:n/measure` for the picture's own size and edge colour (404 when it is gone). A picture within 2% of this image's shape has the same shape: no borders, nothing stretched. The fit is the dialog's state only, the way carried to the next picture picked. `POST /api/images/:id/copy` (`{ from, way?, x?, y?, closer?, colour? }`, own page only; a value that does not go with the way, or out of range, is refused and nothing added) runs `copyFrom`: the source's chosen take's PNG, fitted, is written as this image's next take (the bytes untouched when the fit changes nothing; a picture with borders is noted `trim: null`, so they are never cut off as worn edges, there or in a take copied or fine-tuned from it). The take is written in `addTake`'s turn on the board, with the source's seed and model, this image's own `madeFrom`, and `copiedFrom: { image, title, take }`; it is then brought to this image's look like a made take. No model runs, nothing is queued, and the source's board, lock, patches and areas, the manifest and the game's files are untouched: the copy reaches the game only through the ordinary Choose, which writes this image's current words (not the source's) into the lock for a copied take, so a copy is as current as the image when chosen. A take with `copiedFrom` is never "earlier words" (`earlier` is false). Refusals (the image itself, a source with no chosen take, a source picture gone, an unreadable record) answer 409 with the sentence the page puts in its red line. The page keeps only the copy window's search and pick (dropped on close) and the line of the last copy (copying and copied under the band; failed in the Make takes card, under the button, so it is read where Copy was asked for). The line beside the button reads "No model, nothing spent", or "No other image has a picture yet." when there is nothing to copy, or, while the images lock cannot be read, the lock's reason (`COPY_LOCK_WHY`, as-fz6m), since the empty list then says nothing about the other images, or, while the image style has a problem, the style's reason (`COPY_STYLE_WHY`, as-faa4), so the line gives the button's hover reason whenever there is one, except while copying, when the button itself reads "Copying…".

**Patches painted on an earlier take** (as-v0bh; `docs/ui/as-v0bh-states.html`). A patch take copied by a fine-tune keeps its own paint, so the copy records `carried: { from, unanswered }` on the patch board: `from` is the take of the image it was really painted on (kept through later fine-tunes), and `unanswered` is set when the fine-tune was of the whole picture, or its mark crosses the area the patch take was made with (`patchBoxesOverlap`), and stays set through later fine-tunes until the person answers. `readPatchChoices` passes on, for the chosen take on each take of the image, the `from` of an unanswered one, and the row's patch carries it as `paintedEarlier` for the take in the game (nothing while the lock cannot be read). `paintedEarlierOf` lists them, leaving out those that need making again anyway. Nothing is stored about answering by choosing: another take, of the image or of the patch, has its own record, so Undo and History read right by themselves. **Keep** (`POST /api/images/:id/patches/keep` `{ patches }`, `ImagePatches.keep`) clears `unanswered` on the named patches' chosen takes on the take in the game, all or none. When it cannot be saved the page says so in red, until one of the patches it named is no longer marked as painted on an earlier take (un-chosen, answered, or now needing to be made again). "Remake patches on this take" also covers those with no take the model painted on the take in the game (`remakeCovered`; the carried copy does not count), from the person's mark, the named area, else the area the copy has; the press records `replaces: { from, all }` for its summary's words. The page says it under Fine-tune's green line (with "Make them again…", which opens Patches on the Remake button), on the Patches line, chips and open patch, and on the act's Images list; the image stays finished.

**A board that cannot be written on Make** (as-90la, as-3fb6): reserving the numbers of new takes, patch takes or fine-tunes writes that image's board first, so a refused write starts nothing and answers with the board's name, as music and effects do: "No takes were made: content-studio/cache/images/<id>.json could not be written: permission denied." for an image's own takes, the same with the patch's board for a patch, and "No fine-tunes were made: content-studio/cache/image-fine-tunes/<id>/board.json could not be written: permission denied." for Fine-tune. Make takes on an act's Images, Music or Sound effects page and Remake patches show that refusal's reason as their red line (as-cb6d); a press that failed, that the studio refused without a reason, or that started nothing says "The takes could not be started. Nothing was made; try again."

**Take times** (as-l00; `core/takeTimes.ts`, `services/takeTimes.ts`, `useFigures` in `ui/api.ts`). Every time figure for image and patch takes is how long takes have really taken on this computer: the median of the last five finished takes of a model, kept in `content-studio/cache/take-times.json` (the gitignored cache, so per computer, never in the game's repository). Klein's patches are timed apart from its takes (`klein-edit`), and so are its takes on Make made to look like another image (as-c5rc; `timeKeyOfTake`), one key for each way, given the picture (`klein-like`) and started from it (`klein-layout`), so there are seven keys: `klein`, `z-image-turbo`, `qwen-image`, `qwen-edit`, `klein-edit`, `klein-like`, `klein-layout`. While an image is picked on Make, the menu, the line under Make and the countdown read the figure of the way picked. A take records `now - startedAt` when it finishes, where `startedAt` is when it starts making, so waiting its turn is not counted; a failed or stopped take records nothing. Until a model has a timed take its figure is a starting guess (klein 20 s, Z-Image-Turbo 1 min, Qwen-Image 4 min, Qwen Image Edit 8 min, klein patches 20 s, the same character or thing 25 s, the same layout 20 s), each for a 1024 take and scaled by the number of pixels of the project's take size (as-76l0), and the menus say "a guess: about 20 s a take". A missing or unreadable file reads as no timings. Rounding is shared (`timeText`): under a minute to five seconds (at least 5), then whole minutes; menus round to the nearest, time-left lines up; "taking longer than expected" once the figure is used up. The closed model menus that carry the figure (an image's Takes menu, the patch models' menu, Setup's Images row) wrap, and so does Setup's Music menu, whose longest entry (Eleven Music's) otherwise widened the page past a narrow window (as-kila): `MenuFace` draws the closed words in a box that grows to as many lines as it needs and lays the native select over it, invisible, so the open list, Tab, the arrow keys and the disabled state stay the computer's own. Music's and sound effects' figures are untouched.

**Remaking patches on a new take** (as-qoj; `remakeCovered`, `planRemake`, `tieOf` in `core/imagePatches.ts`, `remake` / `stopRemake` / `closeRemake` in `services/imagePatches.ts`, `ui/features/images/RemakeLine.tsx`). Under the intro of "Patches the game asks for", when the image has a chosen take and a patch is covered, a line counts them with a menu (1 to 10 takes each, starting at 2, page state) and "Remake patches on this take". A patch is covered when it needs making again (`makeAgainOf`) and has no take on the take in the game, none finished, waiting, being made or failed (`remakeCovered`). The press starts at once and chooses nothing: each covered patch gets the number of takes on the take in the game, in the game's order, through the same per-patch start as Make (so on the same GPU queue, with the patch's words as they stand). Each is made from the first place that exists and fits the picture (`planRemake`): the mark the person drew on the patch (the page sends the marks it holds, `POST /api/images/:id/patches/remake` `{ count, marks }`), the place its named area has now (`markFromArea`), else the area of the take chosen on the newest earlier take of the image (`ImagePatchesView.remake.earlier`, read from the patch boards). A patch with none is left out and named under the press; nothing moves a saved or a named area. The page and the server compute the plan with the same pure functions. The latest press of each image is kept in memory (`contentStudioPatchRemakes`, the takes it queued by patch, like the takes being made); `ImagePatchesView.remake.press` derives its counts: made (on the board on the take it was made on), failed, stopped (neither), and the seconds left. While it runs the line is a progress line with Stop (`POST …/patches/remake/stop`, only this press's waiting or running takes; a patch's own Stop still stops all of that patch's), then a summary with Close (`…/remake/close`, which does not forget a running press). A page that has just loaded reads with `?fresh=1`, which drops a finished press, so a summary is not kept across a reload (a running one is); the time left says "about N s" under a minute. Closed rows say "Making 2 takes" with a bar or "Waiting", add " · 1 could not be made" for failed takes, and carry the chip "new" until a take has been looked at (a patch's chip, where the patches are a row of chips, carries it too, as-k7ep); a failed patch in the summary is a link that opens and scrolls to its row. If any patch cannot be started, the takes already queued by the press are stopped and nothing is kept.

**Named areas set aside** (as-qg4.4; `adoptAreas`, `applyAreaBox` and `areaFractionsOn` in `core/images.ts`, `AreaRow.boxes` / `elsewhere` / `elsewhereGone`, `setAsideQuestion` in `core/imagePatches.ts`, `adoptImageAreas` in `services/imageEdits.ts`). Each take of an image keeps its own boxes: the image's edit gains `takeAreas` (by take number, then area id); `areas` stays as the boxes of no take yet (placed before this, or with no take chosen), which count on the take in the game and move onto it (`adoptAreas`) when a box is placed there or the take in the game changes (Choose, Un-choose; before the save, so a failed choose can leave them on the new take). A row's `box` and `placed` are those of the take in the game, so the head's count, the act's missing line (`missingText`) and `areaFractions` follow it; `boxes` has the row's box on every take still on the board, `elsewhere` the other takes when it has none on the take in the game (the chip "Place again"), `elsewhereGone` a box on a dropped take (the board's take numbers are never reused, so a dropped take is found by the board, read for images with `takeAreas`, like the patch choices). The game's manifest gets the boxes of the take being published (`areaFractionsOn` in `publish`), so choosing another take takes the old boxes out of the game in the same save and choosing the original brings them back; nothing is deleted, and Drop needs no write. The Choose, Un-choose and Drop questions of as-bo8.4 name the areas too (`setAsideQuestion` gives `leavingAreas`, `returningAreas`; `setAsideLead`, `setAsideDim` in `ui/imagesText.ts`), one question with two lists when patches and areas both leave. The Named areas panel shows the line `placeAgainLine` above its list while any row reads "Place again", and selects the first area still needing a place when the take in the game changes.

**The point of a named area** (as-5qaj; `AreaBox.point`, `checkAreaBox` in `core/images.ts`, `pointOf`, `movePoint`, `nudgePoint`, `keepPoint`, `centred` in `ui/imageAreaBox.ts`). Where RetroQuest's What's there marks a thing: a box may carry `point: { x, y }` in the same game pixels, inside the box, kept in the image's edits with the box (so each take's box keeps its own and Clear takes both). No `point` means the centre, and a point put on the centre is not stored. On the selected box the panel draws it as a full-size dot (small under 40 screen pixels each way; other boxes always show a small dot), drag it or press Alt with the arrow keys (the box's step) to move it, stopping at the box's edges; moving or resizing the box keeps the point on the same spot of the picture, pushed to the nearest edge when no longer covered (a point never moved stays central; a point placed stays placed even if the new centre falls on it). "Centre the point" on the selected row puts it back. The point is saved with the box (`PUT …/areas/:area`, `{ box: { x, y, width, height, point? } }`) and passed to the game in the same save, as the area's `mark: { x, y }` in the images manifest, fractions of the picture (as-lgp5; the game's half is rq-lcy5).

**Upscaling** (as-lneo; `core/upscale.ts`, `services/upscaler.ts`, `worker/upscale.py`). When what
bringing keeps of a take is narrower or lower than the listed size, the take is upscaled with
Real-ESRGAN on the way to the game; painting, patches and fine-tunes stay at take size, and the
game gets PNG as before. The factor is 2 (`RealESRGAN_x2plus`) when doubling the take's cut covers
the listed size, else 4 (`RealESRGAN_x4plus`), official weights of xinntao/Real-ESRGAN (BSD-3) in
`~/.cache/realesrgan/`, downloaded by the person with the commands Setup shows. The worker (torch
and spandrel through uv, the Mac's GPU, CUDA or the CPU) takes raw RGB files, runs in 512-pixel
tiles with 32 of overlap and brings the result to the size that makes the cut exactly cover the
listed size (Lanczos); the ordinary crop and colours follow. The same picture gives the same bytes.
It runs on the GPU queue, ahead of the takes still waiting there (so a made take waits for at
most the one being painted), its last two answers are kept (every patch take of an image
upscales the image's take again), and an image take closes it to free the memory. It runs after
every take is made (the take shows "bringing" meanwhile: the one being painted, when more were
asked for, then about 6 s for a 1024 take on a 48 GB M5 Pro, the trial below) and again when pictures are written anew. With its weights or uv missing, the
take is not brought: choosing it, or bringing all, says why with the download command (the weights
a take of an earlier size needs may not be the ones Setup names), and nothing is written. Versions
brought before as-lneo are not marked old; they are written again, upscaled, when the look or the
listed size changes. A take never brought that needs the upscaler is not an old look either
(as-0rhu; takeWaiting and upscaleNotice in core/images.ts): no "Old look" tag and no look-change
notice, but a notice of its own above the act's images and each image's page. While the weights it
needs are missing it says so with their download commands; once they are there it offers **Bring
them to the game**, which is Bring all (that also takes these images, unless weights are still to
be downloaded; while any are, all the waiting images wait for that one download). A take being upscaled now is not waiting unless its weights are missing.

**Worn edges** (as-5cth; `core/wornEdges.ts`, `services/wornTrim.ts`). Before a take is upscaled and
brought to the listed size, a thin worn rim is cut off it (`findWornEdges`). The rim is ragged and
mostly in the corners, so it is followed pixel by pixel: paper-pale pixels joined to the picture's edge,
looked for first as light as much worn paper is and, when that runs so deep that no window is left (a
pale sky joined to the rim), near white only
(a thread one pixel wide joins nothing, and specks within 2 px of the edge are no rim). The game gets
the largest window of the picture's shape that holds none of them, as near the middle as it fits, and
only when at least `KEEP_AT_LEAST` (80 %) of the picture stays; a portrait fading into the paper, or a
pale sky running into the rim, is left as made, and so is a picture painted on paper (an item), whose
window would still have mostly pale paper round its own edge. Reading the list looks
at the pictures on several threads at once (`services/wornRimPool.ts`). A take is looked at
once, and the answer is kept on its board entry as `trim` (null: nothing to cut). Reading the list
writes no board, so what it finds for a take whose board has no `trim` is kept in
`content-studio/cache/worn-rims.json` (as-y0ws; `core/wornRims.ts`), with the picture's size and time:
written after every 25 found and when the list has been read, and
a later start reads it instead of decoding every picture again, which on a large project was most of
the wait for it to open. A picture that changed is looked at again, one that could not be read is not
kept there, a broken or older file counts as empty, and a change to what `findWornEdges` answers
bumps `WORN_RIMS_VERSION`; `edges: "kept"` is
the person's choice to keep the rim (`trimOf` is the window to cut, null for either). `renderGame` and
`makePatchGame` crop by it, so a patch is cut as the take it lies on is. A cut take's look key carries
`e: 1` (`lookKey`, `cutKey`), the lock's `inputs.look.edges` is `"cut"`, and a picture in the game with
a rim is the old look (the notice names "worn edges are cut off") until Bring all, which cuts it.
`setEdges(projectFile, id, n, kept)` (`PUT /api/images/:id/takes/:n/edges { kept }`, in the MCP
registry) makes the game's version of the take again on a copy of its board entry, and only when that
is made writes the board (`edges`, `look`) and, for the chosen take, publishes manifest and lock
(`publish`); a missing picture answers `The edges could not be put back: the take's picture is
missing.` (or `… cut off …`) and leaves the take as it was, and a publish that fails puts the board and
the game version back. The patch takes painted on the take (`bringPatches`, those with its number as
`base`) are made again after the board is written and before the publish, so patches stay on their
things; one that cannot be made (`…: the model's picture of its patch "<title>" is missing.`) puts the
take and every patch back, as a failed publish does (`patchVersionsOn`). A patch take with a missing
picture that the game does not show now is skipped instead, and its stored game version removed when
the take's cut changed, so no version with the old cut is left to reach the game. Choosing a take does
the same before it publishes: the take is written on the board brought to the look, then its patches
are brought to it, so an old-look take never reaches the game under its old patches. A patch the game
would get with the take that cannot be made refuses the choice (`Take <n> could not be brought to the
game's look: its patch "<title>" could not be made: …`); any other one is left old, or loses its
stored version when the cut changed. One with a lost picture likewise loses its stored version when
the cut changed, unless the take is already the one in the game, which refuses. A refusal or a failed publish puts the take, its patches
and their boards back (`takeAsItIs`, which `setEdges` and Bring all use too).
`publish` itself brings the patches, so no way of putting a take's picture in the game can leave them
out: it takes the picture together with its take and board, notes on the board how that picture was
brought (`renderGame` records the look on the take it renders), and, when that is the look of now,
brings the patches painted on the take first. So a lay on that renders the picture anew brings them
too, and one of a picture still in an old look leaves them; a patch that cannot be made refuses the
lay on (`<title>: its patch "<title>" could not be made: …`). Bring all brings every take's patches
there and goes on past one that fails. Images of lists of no act have no patches.
While the press is at work its take's board is ahead of its patch takes and of the lock, so it says
which take it is (`startRecut`), and the reads that tell an old look (`readImages`, and the patches
view) compare that take's looks, its patches' among them, apart from how they are cut
(`readThroughRecuts`, `withCut`): the press brings no Old look and no notice with it, while any other
difference in look still shows (as-bm36). Boxes and spots are fractions of the game's picture, so they move with the cut:
a saved box or spot keeps the window of the take's picture it was marked on (`cut`, absent: the whole
picture), and `boxNow` / `spotNow` read it through the take's window now (`TakeSize.trim`; `recut`
maps between the two). That window is how the take's game version was really made, never merely the
rim found on its picture: a look key with `e: 1`, the lock's for the take in the game, else the
take's own (`sizeOfTake`; a publish reads the entry it is about to write). So a picture from before
the cut keeps its boxes and spots where they are, in the page and the manifest, until Bring all.
A changed spot is saved with the size and cut the page sends it with (`of`, `cut`; `effectsToSave`),
so one drawn on a page not yet told of a new cut stays on the picture it was drawn on (as-wwyw); a
save with neither is measured on the picture as it is now.
Bring all publishes the take in the game once its version is made, even when another take of the
image cannot be brought, and puts that version back when the publish is refused, so the version the
pages draw and the game's picture do not part.
A box that reaches into the rim that is cut stays while more than half of its surface is on what is
left (as-y1xu; `boxNow`): it is read trimmed to the new edge, its point at the nearest place on the
new box, on Named areas and in the manifest alike. The edits keep the whole box, so Keep the edges
brings it back, until the person changes the trimmed one. A box another listed size or shape cuts
into is still placed again, and a spot is not trimmed. An area with half or less left, or less than
the smallest box, is to be placed again (`AreaRow.onCutEdge`) and comes back, unmoved, when the
edges are kept. On Named areas such an area reads `Place again`, and the line "Boxed mostly on the
worn edge that was cut off, …" stands above the list.
`markFromArea` (the server's Remake, `planRemake`) and the UI's `gameSpace` take the window too;
the UI's `gameSpace` takes it from the patches view's `PatchedTake.trim`. Nothing is switched: a take with a rim
is cut as soon as it is looked at. The take as the page reads it (`ImageTakeView.edges`, from
`rimOfTake`: the board's `trim` or the picture's own rim, whether or not it is kept) says `cut` or
`kept` with the window once its game version is made so (a picture still in the game from before the cut shows no caption and no button until Bring all, and reads the old look). The Make tab shows it under the picture, both In the game and Comparing
(`TakeEdges.tsx`): `<size> · Worn edges cut off` with **Keep the edges**, `· Worn edges kept` with
**Cut them off** (a `PUT …/edges`, the button disabled while the game's version is made again, focus
kept on it, a refusal in red under it, and `Bringing to the game's look…` in the game picture's place until it is answered); every address of a take's game picture on Make, Patches, Named areas, Movement and the Walk through strip is built by one function (`gameAddress` in `ui/features/images/gamePicture.ts`) from everything that changes the picture (the look, the take, old or new, the edges, what is laid on, JPEG; the strip does not read the takes, so it has the edges from the image's row, which says whether the chosen take is cut), so a browser asks for it again; on the model's picture a cut take has a dashed line at the
game's edge (`gameWindow`) with the outside dimmed, and `· The dashed line is the game's edge`.

**The notices' own reading** (as-op8g; `useImageNotices`, `LookNotice.tsx`, `GET /api/images/notices`,
`ImageTakes.notices`; mockups `docs/ui/as-op8g-*.html`). The page does not take the two notices or
the run from the project summary: `GET /api/images/notices` answers them as the disk is now
(`{ lookNotice, upscaleNotice, run }`), and the notice component is the only one that reads it, so
no other hook has to know the notices exist. It is read afresh each time an act's or an image's page
is reached (keyed by that page, nothing kept, nothing shown until it is back), then every 3 s while
the page shows (every second while a run goes), so takes that land, an upscaler download and an
agent's work are seen. A failed read shows "Couldn't check whether every take has reached the
game." with Try again in place of the notices, and is not repeated by itself. When what it says
changes, the page reads the project, takes and patches again for the "Old look" tags. The project
summary still carries `lookNotice` and `upscaleNotice` for Bring all and for agents. `CONTENT_STUDIO_FAKE_IMAGES=1` puts a stand-in in its place.

**The game's look** (as-yag.5; `core/imageLook.ts`, `core/imagePixels.ts`, `services/png.ts`). The
game's version of a take is the model's stored picture (`<n>.png`, never changed) brought to the
image's exact listed size and to the style's colours, written beside it as `<n>.game.png`; the
same picture and look always give the same bytes, so it is redone from the stored picture and never
made again. The look is read from the style only: a listed `palette` wins; else `colourDepth`
(`8-bit` is the one fixed set of 8 reds × 8 greens × 4 blues, `16-bit` 32 × 64 × 32, `full` no
reduction, the default); `dithering` applies when colours are reduced (`patterned`, an 8 × 8 Bayer
matrix, by default; `flat` is the nearest colour; `scattered` is Floyd–Steinberg). A take smaller
than the listed size is upscaled first (below, _Upscaling_). The size is then a crop
to fill (the middle kept) and a box average, in plain TypeScript over a small PNG codec on
`node:zlib` (`Bun.Image` gives no pixel access), so nothing depends on the machine. `lookKey` (size,
colours, dithering) is what a picture was brought to: it is noted on the board take (`look`) and in
the lock's entry (`inputs.look`, as the style's own fields: the palette, else the colour depth, and
the dithering unless full colour; the size only when it is not the entry's own), and an image's takes are "old" (`takesOld`, what Bring all
brings) when its chosen picture, or any take whose model picture is there, was brought to another
key (one with no key was never brought). Only the chosen picture makes the image itself "old"
(`looksOld`: the Old look chip on the act page and the image's header); `lookNotice.count` counts
those images and `lookNotice.takesOnly` the images whose other takes alone are old, so an agent
reads both to know what Bring all will do. A take is
brought as soon as it is on the board (the view says `bringing` meanwhile, and Choose is off); a
style that cannot be read leaves the take as the model made it, with the sentence saying what to
fix (`explainStyleProblem`) and Choose refused. **Bring all** (`POST /api/images/bring-all`, one run
per project in memory, polled by `GET`) brings every old image's takes and its chosen picture
(clip, manifest at the listed size, lock `look`) from the stored pictures, counting `done` of
`total`; an image whose chosen take's model picture is gone fails with that reason and keeps its
old look, and the run stays in view with **Try again** until it is started again.
A patch chosen on the take in the game that the manifest leaves out because a picture it is made from is gone (`lostFromGame`) is `notShown` on its row (as-aj5u). The notice of a run that left patches out names them instead of saying the old look stays (`unshown` on the run's failure, read again with each `GET /api/images/notices`), and the Patches tab's line says the same (`unshownPatches`: a patch lying on a named one is covered by "nor any patch lying on it"). Choosing a new take writes the patch into the manifest again. A restart forgets the run, so the look notice itself carries those titles (`lookNotice.unshown`, over every image) and says the same of them in place of "Nothing needs making again." (as-8mbj). Before Bring all the game still shows such a patch, but bringing it needs the missing picture, so the look notice names it as needing a new take (`lookNotice.needTake`, `needTakePatches`; as-omjl): a patch take in the game whose patch picture is gone and whose game version is not at the current look. An old image whose chosen take cannot be rendered again is named the same way (`lookNotice.needImageTake`; as-e82d): its picture is gone, or the board has no such take (a fresh clone) and the game's picture is old. The red notice of a run that failed on such a picture names the images too (`title` on the run's failure, `bringReasons`; as-5ge8), after the other reasons. Each `GET /api/images/notices` tells a run's failures as their images are now: one goes once no patch of its image is left out and nothing of the image is still to bring (no old look, none waiting for the upscaler), so a new take chosen takes the image out of the red notice and its count without Try again, and the run forgets it, so a later change of look does not bring its reason back (as-78j5).
While a run goes, an image it has still to bring (`services/lookQueue.ts`) has `bringing` for each
take, and patch take, the game has no picture of, unless it waits for an upscaler that is not there,
so Named areas and Movement say it is on its way (as-4he6). The run holds an image's board turn for
as long as it renders its pictures; it says so (`whileRendering` in `services/takeEngine.ts`), and a
page's view then reads that board without waiting for the turn.

**The name and format of that picture** (as-lnbi; `isJpegPicture`, `gameClipName`). When the game
names the image's picture with a `.jpg` or `.jpeg` name in any case, the clip is `<clips>/<id>.jpg`,
a JPEG of fixed quality 92 (`services/jpeg.ts`, `Bun.Image`), and the manifest names that file.
The cache keeps the lossless `<n>.game.png`, which patches, marks and fine-tunes work from; the JPEG
is made only when the clip is written and when `/takes/:n/game` is served, and the same PNG gives
the same bytes, so the page shows what the game gets. A picture chosen before the game renamed it
stays in its old format until a picture is written again, a Bring of the
image included (on the page, un-choosing and choosing again writes it too); the old
file is left on disk. The picture in the game is the one the manifest names (`clipOnDisk`) and no
other; only a manifest naming neither leaves the one of either name that is there. A picture written
again for its new name records in the lock what was laid on it. Patch pictures stay PNG.

**Choosing.** **Choose** (in the image's board turn and the project's choice turn, with both the
manifest and the lock readable, or nothing is changed) writes the take's game's version (brought to
the look first if its look is old) to its clip (above), the manifest entry `{ file, width, height }`
(the listed size) and last the lock entry
`{ model, seed, take, inputs: { text, width, height, style, look }, at }`, keyed by image id, one
per line in id order (`formatImageLock`). The chosen patches' pictures, the picture, the manifest and the lock are written
together (`writeTogether` in `services/files.ts`; `patchesInGame` only says what to write): a write
that is refused (a read-only folder, a full disk) puts back those already written, or removes them
when they were not there (a file there that cannot be read is refused before it is written), so a
picture goes into the game only together with its lock, and the refusal names the file
("content-studio/images/lock.json could not be written: permission denied."; "…, and the game's files could not be put
back." if even that fails; as-mirh); a fine-tune's Choose then drops the take it added. **Accept**, in the out-of-date notice on an image's page when
what changed is its words, style or act style (`POST /api/images/:id/accept`, in the image's board
turn and the project's choice turn), writes the image's words and style now into the lock's
entry, so the chosen picture counts as made from them and the image is up to date with the same
picture; a changed size is settled by bringing the image to the game's look (Bring all to the new look redraws the chosen take at the new size and writes it into the lock, so no new take is asked for), so the notice says so and offers no Accept, and the
service refuses it (409), as it does an image with nothing changed or none chosen.

**A stopped studio** (as-gbdc, as-a4e5, as-k3uf, as-rjwx; `docs/ui/as-rjwx-*.html`). Every request
of the page goes through `fetchStudio` (`ui/api/core.ts`), and a test (`ui/api/sender.test.ts`) keeps
it the only caller of `fetch`; one that reaches no studio throws `StudioStopped` (`ui/studioStopped.ts`)
in place of the browser's "Failed to fetch". Wherever a failed request is said today, the page says
"The studio is not running. Start content-studio again in the terminal." and nothing around it: a page
that words a failure itself says the line in place of its own words (`orStudioStopped`; `unlessStopped`
where only the reason is left as text), and a failure box drops its heading and body for it
(`ui/components/NoticeText.tsx`), keeping its buttons. An answered failure keeps its own words. No line
is added where none was shown. The opening screen (the first read reached no studio) keeps its heading
and Try again, with the line under it. Play says it in two places only: a Music track row ("Couldn't
play it: the studio is not running. …") and a playing scene's Now column, in the short form "The studio
is not running" (`PlaybackView.unreached`).

The line stands only until the next action reaches the studio, or is refused too, so a page never
shows it twice (as-3zxt). `fetchStudio` announces it (`studioAction` in `ui/studioStopped.ts`) for
every request but a GET, so polls and other reads do not clear it; playing a track that reaches no
studio announces itself. A request that shows no line of its own (marking a take seen, Close of a
Make all summary) is `silent`: its refusal leaves an earlier line standing. Every action is a
`useStudioMutation` (`ui/api/core.ts`), whose "not running" error then goes; a page that keeps the
line in its own state uses `useClearedStoppedLine`, `useClearedStoppedLines` or
`useGoneAfterNextAction`, and a finished refresh that reached no studio is dismissed. A line about
something that could not be read is not an action's and clears when the read succeeds.

**An accept stays with its take** (as-9ymz, `docs/ui/as-9ymz-accept-remembered.html`). While a take is
in the game, the lock alone says what it was accepted for. When the lock's entry is about to be
replaced or removed (a choose, which includes History, Z, the Takes list and the same take brought to
a new look; Un-choose), `keepAccept` (`core/imageTakes.ts`) writes the entry's words and style onto
the board take it names, as `accepted: { words, style }`, where they differ from the take's own, and
removes it where they do not (after Undo accept). Nothing is kept for a copy, which is as current as
the image whenever it is chosen. What a take counts as made from is answered in one place,
`countedFrom(take, entry)`: the take's own size, with the words and style of the lock's entry when
it is of that take (its number, and the seed, model and size the entry records; a copy's size is not
compared), else the board's `accepted`, else its own. Choosing a take, a fine-tune of it and the
"earlier words" label ask it. Undo accept, and the comparisons that mean what the picture was really
made from, read the take's own (`madeBeforeAccept`). So what changed since the accept, and a changed
size, are all a chosen take is out of date for. The board is written before the game: when an accept cannot be saved on it, the choose or Un-choose is refused (409, naming the board) with nothing changed; a board that cannot be read does not stop Un-choose. The memory
is local like the takes, and goes with a dropped take. An agent's `POST …/choose` answers
`{ ok: true, behind }`, the reasons the take in the game is out of date for now (left out if the
image cannot be read again). A take's "earlier words" label follows the accept (as-nodk,
`takeIsEarlier`): it shows only when the take was made from other words than the image has now and
is not counted from them, by the lock's entry while it is in the game (so Undo accept brings it
back) or by the board's `accepted` once it has left. **Un-choose**
(asked first in the page) removes the manifest entry,
then the picture, then the lock entry, so a failure can be pressed again; the take stays on the board.
**Drop** removes a take that is not chosen, with no question, and refuses while the lock cannot be
read. The game's own `file` is never written or deleted. Where the pictures of the chosen image and of
the game's own are served from: `GET /api/images/:id/current` (the chosen clip, else the game's file).

**The workbench** (the Make tab of an image's page, as-kw3x.3, laid out wide in as-uucl.1; `docs/ui/as-uucl-make-wide.html`, `docs/ui/as-kw3x-image-jobs.html`, job Make)
keeps the whole round, words, make, look, choose or drop, in one frame that is as tall as its parts, so the page scrolls when the pictures are taller than the window: from the top the **band**, the **stage** and the **strip**. The band is a row of two boxes: the Prompt panel, which takes the rest of the width, and **Make takes** of 360 px (a panel under 1000 px stands them one above the other). Make takes holds
the menu "Model for new takes" (on a line of its own, which
starts on the project's model, or on the model that is here when that one is missing, with a faint
line saying so, a pick holding only while the page is open; closed it reads "FLUX.2 klein — a guess: about 20 s
a take" (or "about 25 s a take" once timed); then the count menu, 1 to 10 (`MAX_IMAGE_TAKES_AT_ONCE`, which is also the
server's limit) starting at 4 and keeping its pick while the page is open, Make N takes, Stop while takes are made, and a line
"1 to 10 at a time · about 1 min for 4 takes" (`forTakesText`)), and at its foot "What the game gets" and a line of the keys.
The strip, **Takes · N** (the takes shown, the chosen one included; see below): a thumb for each, the chosen one outlined in
green and not pressable, the compared one in the accent, takes being made and failed among them, each at its
number (`rowOrder`); it scrolls sideways and keeps the compared take in view. The heading counts the takes made
("Takes" with none). A take that failed is told only here (as-icvi, `docs/ui/as-icvi-states.html`; `PendingThumb`):
its tile, in place of the progress bar, says "Could not be made" and the studio's reason in full, with its own
**Try again** and nothing else to press. That turns the same tile back into a take being made, focus staying on
it and following to the take once it is made. A screen reader hears "Take 5 could not be made." as it fails
(`useFailedTakeNews`; not for failures already there when the page opens).
Takes are made from the words on disk, so a press of Make or of a failed take's Try again first sees the prompt saved, as
a patch's Make does: it waits for a save under way, or saves words a failed save left in the field, with
both buttons and Make's menus off meanwhile, and asks for no takes if the words could not be saved (as-95q).
**One take of a chain** (as-qyxm, `docs/ui/as-qyxm-*.html`; `takesOnMake` in `core/takeChains.ts`). A take and the fine-tunes made from it are one chain, and Make shows the take the user is at. A take is not shown when the History (`fineTuneHistory`) of a shown one leads to it, so every take is either on Make or a step in a shown take's History. The take in the game is taken first, then takes by when they were last in the game (`inGameAt` on the board, a per-board count that choosing and un-choosing write for the take leaving the game and the take arriving, `noteInGame`), then newer ones: a chain keeps showing the take the user was last at, a chain nothing is noted for shows its newest, and each branch History does not follow shows its own. With the lock unreadable the noted order alone decides, so the same takes stay hidden. A take not shown is left out of the strip, the count, ← → and full screen; nothing is deleted, and dropping a shown take brings back the step behind it, which is then compared; no other shown take goes with it (`dropFromChains` notes one that would as later than that step). The note is cache: a board that cannot be written for it alone refuses nothing. A line beside the heading (`hiddenTakesLine` in `ui/imagesText.ts`) names the takes not shown and what they are steps of, ending in a link that opens Fine-tune with History open when the take in the game is one of those, else saying which take to choose.
The stage holds the image the game uses beside one other take, always side by side and splitting the page's width in two halves with the same gap at any width. Each half has a caption line above its picture, with the buttons at the line's right end: "In the game · Take 8" with Un-choose, and "Comparing · Take 5" with the chip "new", Drop and Choose, each showing its key. A take in the game whose own picture is gone from the studio's cache is not listed (as-ujw8): while the game still has its copy, the left side shows that copy (`…/current`) under "In the game · Take n", with no Un-choose (which would delete the only picture of it left) and the line "The studio has lost the picture of take n. This is the game’s copy." (`ImageTakesView.chosenLost`; told of a picture of a list of no act also when its saved file is gone, as-8axp). A picture is as wide as its half but never wider than its own pixel size and never enlarged (CSS only, `max-width` set from the picture's size on the `img`; nothing is measured), centred in its half and aligned to its top; its height is whatever that gives, the stage never fits the window's height, and the page scrolls. The size is that of the picture shown: the game's version with "What the game gets" ticked (read from the picture once it loads, so one brought to the look before the image's size changed keeps its own size and shape), the model's picture unticked, each side on its own. A take card in the strip that has keyboard focus hands it to the take stepped to by ← and →, and leaving full screen gives it to the take compared, so only that take has a ring (as-glet; `useFollowsLooked`, as on Patches). A JPEG picture's game version is captioned "184 × 184 · JPEG" (`gameCaption`), before what is said of worn edges, on Make and on Patches (not while its game version is not shown). A frame with no picture (no take yet, "No picture yet", a take still being brought to the look) is in the image's shape and capped at the image's width. The box "What the game gets" (ticked when the page
opens; the page's own, never saved), switches every take shown, on both sides and in the strip,
between what the model made (with its size, and "cropped to fit" when it had another shape) and
what the game gets (with the game's size; in its place, while a take has none, "Bringing to the
game's look…", "Not brought to the game's look yet." or what to fix in the style). The strip's thumbs keep the image's shape. Choose moves the compared take to the left and the take chosen before
comes to be compared, marked "was chosen" for that visit. Choose and Drop show their change before
it is saved; a refused or failed one puts the page back as it was (the takes, the label and the
compared take), keeping any read of the takes that has arrived meanwhile. The compared take is the page's own
state (after a reload the newest) and does not move when a take finishes. Keys work anywhere on
the page except while typing in a field or menu (a box or button leaves them to the page; a radio
keeps its arrows), with no Command, Control or Option held, and not while Un-choose is asked: ← / →
step through the grid, which scrolls to keep the compared take in view, **C** chooses the compared
take and **D** drops it, each only when its button is on, once per press (a held key does not
repeat) and not while the last choice or drop is still being saved. Pressing Make N takes puts focus on the compared take in the
grid (on the Comparing label when there is none yet), so the switched-off button does not lose it
(as-99s). The status of an image on its act's list says "making 2 takes · about 50 s" while takes
are made, the time left rounded up like every image time (as-l00).

**Make takes for the whole act (as-23x.3).** The "Images finished" panel on an act's page has a
button, "Make 4 takes each", beside the count. `planImagesMakeAll` (`src/core/imagesMakeAll.ts`)
decides: every image with no chosen take (an out-of-date chosen image counts as chosen) that is not
already making takes gets four, on Setup's model, or on the other one when Setup's is not whole or
failed its last take (`defaultTakeModel`, as an image's own page does). With nothing to make, the
panel says "Every image has a chosen take.", or, when the game's lists disagree about some of the
act's images, names those instead, since they have no chosen take (as-3u3); the line under the act's
heading counts them too. The press always asks first,
inside the panel, and writes nothing until Make. `POST /api/image-acts/:id/make-all` plans again on
the server and queues the takes through `make` per image (one refusal stops those already queued), answering the images and takes it queued;
`POST /api/image-acts/:id/stop` stops every take of the act's images and answers how many;
`GET /api/images/model-state` gives Setup's model and each model's state. The running line is worked
out from `GET /api/images/making`, which now also counts `failed` and `stopped` takes (an image with only
those reports `takes: 0`; both live in memory until the studio restarts, and the summary line takes the difference since the press); the summary is remembered by the running studio, not on disk (as-4m0: `contentStudioImageBatches`
in `services/imageTakes.ts`, one per act, `GET /api/image-acts/:id/batch`, `POST …/batch/close`),
with the same rules as the music lists': it survives a reload and shows in every tab, until Close, a
new press or a hand start on an image of the act, and a quit forgets it.

**What is laid on a picture (as-325c; `core/imageOverlay.ts`, `services/imageOverlay.ts`, `ui/features/images/LaidOn.tsx`; screens `docs/ui/as-325c-*.html`).** An image of a game list may ask for `lettering` (a supplied `.png` with nothing behind the name, the person's own file that the studio only reads, and the box the name sits in as fractions of the picture) or `disc` (a flat colour), never both. The studio decides and places nothing. The lettering is fitted whole in its box, centred, its shape kept; the disc is the painting inside a circle whose outer edge is 8% of the shorter side in from each side, with a rim of 2.5% in cream, on the colour. The stored game version of a take stays the painting brought to the look, so a changed lettering spoils nothing: it is laid where the picture leaves the studio, in `publish` (the one writer of the clip) and in `GET …/takes/:n/game`, so every take on the stage shows what the game will get (on a JPEG picture the laid picture is what is made a JPEG, in both places). The lock's `laid` records what the written picture carries (the box and a hash of the lettering file, or the colour). `laidState` compares it with what is asked: **waiting** (the name asked and not carried: the lettering is missing, unreadable or solid, so choosing writes the lock only, and the game keeps what it had; the row's status is `waiting`, not finished, and Refresh from the game leaves it alone); **needs laying** (never while the chosen take's pictures are not on this computer, or its size is another than the listed one, which Bring all settles; neither is an old lettering said then; laid on the painting in the look it has, a new look being Bring all's; waiting with a usable lettering, or the game asking for something else than what is carried: an Images page posts `POST /api/images/lettering` `{ old: false }` by itself); **old lettering** (the file's hash changed: the person presses, `{ act, old: true }`). The lock's `unwritten` marks a choice never written, so it is still written if the game stops asking for the name. While the take is `unwritten`, a patch's choose and un-choose change the patch's board only, and Refresh from the game leaves the entry alone. A waiting picture that is also out of date keeps its status and shows the out-of-date notice. The reader keeps a decoded lettering while the file's time and size stay.

**API.** The pages are in `GET /api/project` (`summary.images`). `PATCH /api/images/:id`
(`{ words }`, null takes them back), `POST /api/images/:id/compare` (`{ choice: keep | game }`),
`PATCH /api/image-style` (`{ look }` or `{ keepOut }`); for takes
`GET` and `POST /api/images/:id/takes` (`{ count, model? }` 1 to 10, or `{ retry }`), `PUT /api/image-model`, `GET /api/images/:id/takes/:n`
(the model's picture), `…/:n/game` (the game's version), `DELETE` it (drop), `POST …/takes/:n/seen`, `POST /api/images/:id/choose` (`{ n }`),
`/unchoose`, `/accept`, `/unaccept`, `/stop`, `GET /api/images/:id/current`, `GET /api/images/making` and
`GET`/`POST /api/images/bring-all`, `POST /api/images/lettering` (above), `GET /api/images/notices` (the notices above an act's images and the run), `GET /api/image-acts/:id` (for an agent: one act's images, each with its status, the ids of the patches and named areas still to do on the take in the game, and why it is out of date), `GET /api/images/take-times`, `GET /api/images/model-state`, `GET /api/images/motion` (the project's motion renderer, below) and `POST /api/image-acts/:id/make-all` and
`/stop`; every change from
the studio's own page only.

---

### 8.8 Sound effects: the models (as-5wc.3, as-5wc.5)

Sound effects are made with Stable Audio 3 Small SFX on the CPU (§12 decision 9), by a worker of its
own, `worker/effects.py`, run with uv from `src/services/effects.ts` (`createEffectsWorker`). It is
a JSON-lines worker like the music workers, started on the first effect (the model loads in about
4 s) and stopped with the studio. An effect is a description, a length and a seed; the worker
writes a 44.1 kHz stereo 16-bit WAV, and the studio trims its trailing silence (`trimTrailingSilence`
in `src/core/wav.ts`: everything after the last frame above −59 dB, less a 20 ms tail), since the
model stops before the length asked. The effects page (§8.10) calls it.

**Where the weights are read from:** the Hugging Face cache (`HF_HOME`, else `~/.cache/huggingface`),
as the image models' are, not the studio's own folder: a half-finished download there would
otherwise show as Ready. The user downloads them once with `hf download` and a read token passed
on the command line (the repository is gated); the studio never asks for or keeps the token. The
worker loads through `worker/local_models.py`, offline (below), so it never downloads: what Setup judged whole is what loads. Whole,
interrupted and absent downloads are told apart by `hubDownload` (`src/services/hubCache.ts`). Reading the cache (`readHubCache`) and judging it (`judgeHubDownload`, pure, in `src/core/hubDownload.ts`) are apart, and the judging is tested as a table of cache states: a new state of a half-finished download is one row of it.

**One table for the models the person downloads** (as-krc7; `worker/models.json`,
`worker/local_models.py`, typed for TypeScript by `src/core/localModels.ts`). The music meter's
classifier, the effects' matching model, the image checking model (a Mac's and a PC's) and Small SFX each have their
repository and what of it must be on this computer (`needs`, a `HubNeeds`) there and nowhere else.
The studio's download checks judge by it, and the five workers load by it through `local_models`,
which takes the Hugging Face libraries offline (`HF_HUB_OFFLINE`, `TRANSFORMERS_OFFLINE`) before
any is imported, so none of them fetches anything; a needed file that is missing is said by Setup
instead. `needs.files` names the files a worker cannot load without, and
`src/core/localModels.test.ts` checks the table against each repository's recorded file list
(`test/fixtures/hub-listings/`; record it again when a repository or its row changes). A new model
of this kind is a row, a recorded list and a loader call. The models a worker fetches on first use,
which the studio says to the person (Whisper, the voice prints, Stable Audio's t5-base), are not in
the table, nor are those loaded from a folder or a file path (ACE-Step, Stable Audio Open, the
upscaler) or run by mflux (`core/imageModels.ts`).

**Two models** (as-5wc.5; `src/core/effectModels.ts`): Small SFX (`small-sfx`, about 2 s a take, CPU)
and **Stable Audio Open 1.0** (`open-1`, about 100 s a take, GPU). Open 1.0 runs on the music's
Stable Audio worker (`worker/stable_audio.py`, model Short, the folder
`~/.cache/stable-audio/stable-audio-open-1.0`) through `createOpenEffects(music)` in
`src/services/effects.ts`: the request carries `plain: true` and the description worded as `<description>,
high-quality sound effect` (`effectPrompt`), which the worker sends as it is (no "instrumental",
tempo or key), and the studio trims the take's trailing silence like Small
SFX's. One worker serves music and effects, so a `--dev` reload and the image takes' freeing of the
GPU treat it as the music's. `createEffectGenerator` sends each request, readiness check and
download check to its model's generator. Open 1.0's download is whole or absent, since a folder
can't be told whole from half (`effectDownload`).

**Without git (as-zooe).** uv installs ACE-Step's library, and Stable Audio 3 Small SFX's, from a
git address, so on a Linux PC both need git; Stable Audio Open 1.0 and Eleven Music do not. Like the
card, git is asked for on each view, press and take (`about()`: `noGit`; `ready()`), never
remembered; a Mac is never asked. A model that lacks it is marked "needs git" (after "needs the
NVIDIA card") and cannot be picked for takes; new effect takes start on Open 1.0 when that can run,
with a line saying why, and a track with such a model picked says why above Make. The red box stands,
and Make, Try again and Make all are off, only when no model can run. Setup has a "git" row under the
NVIDIA card's: "Needs attention" with `sudo apt install git` while something the project uses needs
it (ACE-Step's music; Small SFX when it is the project's effects model and the game lists effects),
"Not set up" otherwise, "Ready" once found. The Music row then says "Needs git, above.", and the
sound-effect row says Small SFX needs git, grey when that is the project's model, beside what it
says of Open 1.0.

**Stable Audio Open 1.0 on a Linux PC with an NVIDIA card (as-qbbd.3).** The PC's effects are made by
a Stable Audio worker of their own, `createPcOpenEffects` (`services/pcEffects.ts`) over
`worker/stable_audio_cuda.py`, which is `stable_audio.py` with the device `cuda`, on the card with
the most free memory, never on the processor in its place; the music's worker stays the Mac's. It has
its own uv header, since `stable-audio-tools` pins torch 2.7.1, whose wheels on PyPI (CUDA 12.6) have
nothing for an RTX 50 card: torch, torchaudio and torchvision come from PyTorch's CUDA 12.8 index.
After any error the worker answers with the error's type and ends, so the card gets its memory back,
and an image take closes it too (`onGpuFree`). The card is never remembered: it is asked for on each
view, press and take (`about()`, `ready()`). With none, the model's entry says "needs the NVIDIA
card", new takes start on Small SFX with a line saying why, and Make all and "More like this…" do
the same; only when Small SFX cannot run either is there a red box. A take whose card is out of
memory says so, and one whose card is gone says that and stops every waiting Open 1.0 take of every
effect (`CardError`, as image takes do); neither is recorded against the model. Any other failure
says the plain sentence on the take, and the tool's last line goes to the health file. A waiting take
says "waiting", not "waiting for the graphics chip" (`chip.unnamed`). Setup judges the row as on a
Mac, by the project's model; with no card it is Small SFX's row plus "Stable Audio Open 1.0 needs
the NVIDIA card, above.", grey "Not set up" when the project's model is Open 1.0, and the NVIDIA
card row names these sound effects as needing it. A take's time on a PC is `PC_OPEN_SECONDS` (30 s),
an estimate: the worker has not been run on an NVIDIA card (as-wr82).

**One GPU, and what is using it** (`services/gpu.ts`): music takes on this computer, image takes,
Whisper's checks and Open 1.0 effect takes all run on the one GPU queue, one at a time. `holdGpu`
names the use while a job runs (`gpuInUse()`: music, image, effect, recording), so the first waiting
Open 1.0 take of an effect can say "waiting for the graphics chip" with the line "Music is being made
first." and the like; the takes behind it say "waiting". Small SFX's takes stay on their own CPU queue.

**The project's model** is `effects.model` (§8.9), saved from the Sound effects row of the Models panel
(always shown in a project with an effects section, so it can be picked before the game lists any
effect; the menu lists both models by full name with their time, a model not on this computer or
partly downloaded can't be picked, one whose last effect failed can). An effect's page starts each
visit on Setup's model, or on the other when Setup's can't run and the other can (not on this
computer, partly downloaded, or its last effect failed), with a faint line saying why
(`defaultEffectModel`, as `defaultTakeModel` for images), shown only while the menu stands on that
other model; a pick lasts while the page stays open.
Each take keeps the model that made it; Try again remakes with it. The menu shows the full entry closed
too: in a narrow Takes panel it takes a line of its own, first, with Stop, the count and the button under it (as-b2t);
in a wider one it is as wide as its longest entry, never under the other menus' 360 px (as-w0j5).

**Setup's Sound-effect models row** (one row for every effects model, after Image models) is checked
afresh each time and writes nothing to the project. It is always checked, since it needs no section
of the project file, and judges each model's download and last failed effect separately, as the
image models' row does. The row is built from the list of models (`effectModelsRow` in
`core/setup.ts`, as `stableAudioRow` is for Stable Audio), so a model added to `EFFECT_MODEL_IDS`
needs no new wording. Only the project's own model makes "Needs attention", and only once the game
lists effects; before that, and for the other models, whatever is missing shows as grey "Not set up",
optional, and is not counted in the sidebar. One sentence per model that has something to say, with a
step for each download; what to fix first still wins: uv missing, then a download, then a failed
effect. When none of the models can run the row says sound effects can't be made. The last failure of each
model is kept in `content-studio/cache/effect-model-health.json` with the effect it was made on
(`createEffectHealth`: `record` when an effect fails, `clear` when one made with the model works,
nothing when one is stopped, and neither `record` nor `clear` when only the take's WAV or its board could not be written,
or its board could not be read once the WAV was, which is no news of the model); the row links the effect's page, and names no effect once the game no
longer lists it.

### 8.9 Sound effects: the list and the studio’s descriptions

The Sound effects workspace shows the game's **sound effects**: one game-wide list, as the stingers
are. This section is the reading and the studio's own descriptions (as-5wc.2); making, comparing and
choosing takes come with as-5wc.3 and as-5wc.4.

```json
"effects": {
  "from": { "shared": "tts/effects.json" },
  "model": "small-sfx",
  "clips": "audio/effects",
  "manifest": "audio/effects/manifest.json"
}
```

The format of the section, the list, the edits and the lock is in
[docs/project-files.md](project-files.md) (as-6u9.6); this section says how the studio uses them.

The `effects` section is optional; without it the page says how to add one. `model` is optional
(`small-sfx`, the default, or `open-1`): the sound-effects model an effect's new takes start on,
saved from the Sound effects row of Setup's Models panel (`PUT /api/effect-model`, `{ model, was }`,
as `images.model` is), at once and with nothing asked, over a stale `was` refused (§8.8). The
top-level `refresh.shared` (§5) is the game's command that writes the list, with the stingers, run
in the project root only when the user clicks Refresh from the game (the consumer rules in
CLAUDE.md name it). `from.shared` (the list), `clips` and `manifest` are required, and none of them
may contain `{part}` or `{language}`; `clips` and `manifest` are where the studio writes what the
game plays (§8.10). A section without one is a problem naming the path. The edits and the lock are
not named: they are at fixed places, `content-studio/effects/edits.json` (`EFFECTS_EDITS_FILE`)
and `content-studio/effects/lock.json` (`EFFECTS_LOCK_FILE`), both committed with the game.

**The list** is `[{ "id", "title"?, "text", "seconds", "loops"? }]` in the game's order, read only;
the studio reads `text` as the effect's description (`EffectEntrySchema`) and calls it that in its
pages and API. `loops` is an optional
boolean (as-5wc.6): `true` marks an effect the game plays round and round (ambience); absent or `false`, it plays once. An id is a
slug; `seconds` is positive and may be fractional. The list is read entry by entry
(`readEffectEntries`): an entry with a problem, or an id used twice (both entries), is left out and
reported with its file and place (`tts/effects.json at [2].seconds`), and the rest still show. A
file that is not a list is unreadable as a whole. The name shown is the `title` when the game gives
one, else made from the id ("door-creak" is "Door creak").

**The studio's descriptions** are the effects edits, `content-studio/effects/edits.json` (the
studio's own file, committed with the game, never the game's list), one line per effect:
`{ "<id>": { "text", "gameWas" } }`, every kind's rewording. `gameWas` is the game's description
the text was written over. From it the page derives, with nothing else stored,
that the game reworded an effect you changed (`gameWas` differs from the game's words now): the
list shows a second tag and the effect's page a notice. **Keep mine** and changing your own words
set `gameWas` to the game's present words, **Use the game's** drops the entry, so the flag goes only
when decided and survives reloads. Saving an empty text, the game's own words or null drops the
entry. The words of an effect the game dropped stay in the file, shown under the table with
**Forget** (which asks first), and come back if the game lists the id again; an id whose entry is
merely unreadable is not taken for dropped. An edits file that cannot be read (an entry still
written as `words`, say) is reported at its path and never written over.

**Status** is §8.10's: the ring and the sidebar count the effects up to date, over the readable ones only.

### 8.10 Sound effects: takes (as-5wc.4)

An effect's page is a stinger's page without the brief's tempo and key: the **Description** panel, a
green **In the game** block (the chosen take on its own, or a dashed "Nothing plays here yet"), and
the **Takes** panel (the others as cards, two to a row in take-number order).

**Takes.** A take is the description in use (the studio's over the game's) generated for the
`seconds` the game asks, with a new seed, by `EffectGenerator` (§8.8) one at a time: Small SFX's takes on their own queue
(the CPU), Open 1.0's on the GPU queue (§8.8). The model stops when its sound does, so a take ends where its sound
ends (the trailing silence already trimmed) and its **real length** is what the card shows and the
manifest keeps; the length the game asked for stays in the Description panel. Takes are made from the words on disk, so a press of Make or of a failed take's Try again first sees the description saved, as an image's does (§8.7): both buttons and Make's menus are off meanwhile, and no takes are asked for if the words could not be saved; a take retried after the words changed is made from the new words, under their hash (as-ams), and every failed take stays shown with its Try again when the words change (as-j3l). The menu is 1 to 8
takes (starts on 4, page state); a batch goes on when the page is left or reloaded and survives a
`--dev` reload, not a restart. The board is `content-studio/cache/effect-boards/<effect>.json`
(`{ next, takes: [{ n, hash, seed, model, seconds, peaks, inputs }] }`; numbers never reused, reserved
when takes are asked for), the WAV `content-studio/cache/effect-takes/<effect>/<hash>.<n>.wav`, the hash of
the description and length (the model is the take's own field). A take made for an earlier description stays a take, with no mark.
A take that fails is kept in memory as "could not be made" with **Try again**; success clears and
failure records the model's health (Setup's row, §8.8), a stopped take neither. A made take whose WAV or board
cannot be written is no failure of the model: it is "could not be made" with that file, named in the project, as its reason
("content-studio/cache/effect-boards/<id>.json could not be written: permission denied.", never the system's error or a temporary path; as-o9n9),
its WAV removed, and no failure recorded (for a board, the model worked, so an earlier failure of it is cleared; as-ct9;
for a WAV, the model's health stays as it was; as-ng94). **Stop** discards the one being made and the ones waiting.

**Compare.** "▶ The chosen, then this" plays the chosen take, one second of quiet, then the take
(`Clip.after` in `ui/player.ts`); "■ Stop", a second press or any other sound ends it.

**Choose** (no question) encodes the take to `<effect>.mp3` (stereo, 160 kbps, not levelled: effects are
short and the game sets their volume) in the clips folder, written like a music clip: a hidden
temporary file renamed in, then the manifest `{ effect: { file, duration } }` (the game's format, as
music's), the lock last, in the project's one choice turn (`services/effectClips.ts`). The lock
(`content-studio/effects/lock.json`, `{ fp, model, seed, take, inputs: { text, seconds, loops? }, at }`
per effect, one per line in id order through `formatEffectLock`, `text` read back as the
description so the fingerprint and the comparison are as before) records the
take's own inputs. **Un-choose** asks first, then takes the manifest entry, the clip and the lock
entry last out of the game as music's does (`takeOut`, as-z8i5): a failed write puts back what was
already changed, so "Nothing was changed." is true, or the red line says the game's files could not
be put back; the take stays on the board. **Drop** removes a take that is not chosen, at once; a
chosen take is refused (409), and the take's line under its buttons says why. A board that cannot be written
refuses Make takes ("No takes were made: content-studio/cache/effect-boards/<id>.json could not be written: <reason>.") and
Drop ("The take could not be dropped: … could not be written: <reason>.", the take kept) with a line naming it, never a bare
500 (as-ct9).

**Trim silence** (built, as-dgh.1; one-shot effects only, as stingers' in §8.5): a take card, and the take in the In the game block, has **Trim silence**
at the left of its bottom row (Drop and Choose at the right). It is offered only on a take made to play once for
an effect that plays once (`effectTrimOffered`); a take made to loop never has it. One press cuts the
near-silent start and end (`findTrim` with `EFFECT_TRIM_RULES` in `core/effectTrim.ts`: samples at or under 300
of 32768 are near-silence, 0.01 s of lead-in is kept, a side with under 0.02 s to cut is left alone, so cuts well
under a tenth of a second work). The take's WAV stays as generated; the cut is kept on its board entry as
`trim: { start, end }`, so it survives a reload, goes when the take is dropped, and stays through Un-choose. The
view carries `trim` (with the length left) or `trimmable` (`cut`, `nothing`, `silent`, scanned once per file and
cached in memory; absent on a take that cannot go into the game). The card shows the waveform at its full width
with the cut ends hatched, the new length (one decimal), a "trimmed" tag and a line naming the ends that lost
something, in hundredths of a second (`effectCutLine`). Play, the In the game block and "The chosen, then this"
use `GET …/takes/:file?trimmed=1`, the part between the cuts. **Choose** encodes the trimmed sound, so the
game's file holds it and the manifest the trimmed duration; Trim silence and Undo trim on the take in the game
re-commit it (`commitEffect`, keeping the lock's accepted words and time) first and write the board only if that
worked, and on a take in the game whose clip is missing change only the board. **Undo trim** is always allowed, so
a trim made before the effect began to loop is never stuck (the server refuses a new trim there). A failed
Trim silence or Undo trim says why in red under the take's buttons (in the In the game block, above the line
about Un-choose), and only about the take shown: a later fade saved or removed or Choose again that works
takes it away, and once another take (or none) is in the game it is gone for good, also when the take is chosen
again; a trim still working is never cleared (as-9rs). A board that cannot be written is a refusal that names it,
not a bare 500 ("Take n could not be trimmed: content-studio/cache/effect-boards/<id>.json could not be written.",
as-inp); on the take in the game its clip and its own manifest and lock entries are put back first, in the project's turn so what another effect chose meanwhile stays (`keepEffect`), so "The game
still plays it as it was." holds (if even that fails, the refusal carries `gameChanged` and the reason adds ", and
the game’s files could not be put back", and the line says nothing about what the game plays, as-cy8).

**Status** (`effectStatus`): "none yet" (no take on the board), "not chosen", "chosen", "changed since
chosen" (the description in use or the length differs from the chosen take's own inputs), "clip missing"
(ahead of changed), "not known" (the lock cannot be read; Choose, Drop and Un-choose wait), and, in
the list while a batch is made, "making 4 takes · about 10 s". An effect with a chosen take counts as
chosen in the subtitle, an out-of-date one included; the ring and sidebar count those chosen and
unchanged. **Accept** (`POST /api/effects/:id/accept`) counts the chosen take as made from the
description now, when the description alone changed; a changed length needs a new take (409).
`CONTENT_STUDIO_FAKE_EFFECTS=1` swaps the generator for a stand-in that makes short tones.

**Fades of a one-shot sound effect take** (as-dgh.2). The stingers' fade editor
(above, §8.5: `FadesEditorBody`, shared) on every take made to play once of an effect that plays once, and on the take in the
In the game block; a take made to loop, and every take of a looping effect, gets none (`effectFadable`, `effectFadesOf` in
`core/effectTakes.ts`), and a take keeps its saved fades while its effect loops, shown and played again when it goes back to
playing once. The lengths move in steps of 0.01 s (0.1 s with Shift; `EFFECT_FADE_STEPS` in `core/fades.ts`), a sound effect
lasting a second or two. Fades belong to the board take (`fades: { in, out, shape }` in
`content-studio/cache/effect-boards/<effect>.json`, absent when it has none), go with a drop, and are never in the lock or
manifest, so fading never marks an effect "changed". The take's WAV stays as generated. `PUT`/`DELETE
/api/effects/:id/takes/:file/fades` run in the board's turn (`setFades` in `services/effectTakes.ts`) and refuse a take made
to loop or an effect that loops, a take that is not there, lengths together longer than the take or negative, and a lock that
cannot be read; when the take is the chosen one the game's `<effect>.mp3` is written first with the faded sound
(`commitEffect` with `soundOnly`: the manifest and lock untouched) and the board second, and a board that cannot be written
puts the game's previous file back (`gameChanged` on the refusal if even that fails); the refusal names the board ("content-studio/cache/effect-boards/<id>.json could not be written.", as-v6w). **Choose** encodes `playedWav`, the take
with its fades, so the game's clip always holds the faded sound, never settings for the game to apply. Every play (the card's ▶,
the In the game block, "The chosen, then this", the editor) asks for the take with its saved fades in the address
(`heardAs`); the editor, its states and its words are the stingers', with the lock line "Choosing, dropping, fading and setting levels wait
until the sound effects lock can be read." A trim (as-dgh.1) is applied before the fades, as on stingers.

**The level of a sound effect take** (as-70m6). Every take, one that loops or plays once, has a level, 10% to 200% in steps of 5% (`EFFECT_LEVEL`, `LevelSchema` in `core/effectLevel.ts`), 100% as made. It belongs to the board take (`level` in `content-studio/cache/effect-boards/<effect>.json`, absent at 100% so a board that never had one is unchanged), goes with a drop, stays through Un-choose, and is never in the lock or manifest. The WAV stays as generated. The game's clip holds the take at its level: `playedOf` applies it last (after the cuts and the fades; `applyLevel` multiplies every sample and cuts what goes past the top flat), so Choose encodes it, and at 100% the clip is exactly what it was before. `PUT /api/effects/:id/takes/:file/level` (`{ level }`; a level out of range or off the steps is a 400) runs `setLevel` in `services/effectTakes.ts`, which is `setFades`' twin (both go through `editPlayed`): in the board's turn, refused while the lock cannot be read, the game's file written first when the take is the chosen one (`commitEffect` with `soundOnly`), the board second, the game's previous file put back when the board cannot be written. `music` has no such route (`takeRoutes` adds it only for a medium that offers `setLevel`). The studio plays a take at its level in the browser, never from the address: a clip carries `level` (`Clip.level`), the player sets it on its element (`AudioLike.level`) and `setLevel(id, level)` changes the clip playing at once, so a slider is heard while it is dragged. `createClipAudio` applies it as the element's volume at 100% or less, and above 100% through a Web Audio gain on the element (made once, with `createMediaElementSource`, since an element's volume stops at 1) or, for a loop, on the loop's own gain. The slider (`useEffectLevel`, `ui/features/effects/EffectLevel.tsx`) sits on each card and in the In the game block, under the waveform; dragging saves on letting go, the arrow keys half a second after the last press (`LEVEL_SAVE_DELAY_MS`), "Back to 100%" at once. While the slider is held, Back to 100% stays shown or hidden as it was when it was pressed and follows the level once it is let go, since it takes room from the track and showing or hiding it mid-drag would move the track under the pointer (as-n4nx). The waveform's bars follow the level and those past the top turn red; `cleanLevel` (the highest level in steps of 5%, never under 100%, from the waveform's own peak) words the warning. A failed save puts the slider back to the saved level and says why (the take in the game also says what the game still plays); the slider and Back to 100% wait, greyed, while the lock cannot be read. The Scenes page's effect levels (0–300%) are the scene's own and apply on top.

**Effects that loop** (as-5wc.6). The list's `loops` flag is read
on every read, never stored. A looping effect's take is asked of the model at `seconds` plus a seam
plus a spare second (`loopRequestSeconds` in `core/effectLoop.ts`; the seam is 1 s, at most half of a
short loop, and the spare is dropped because Small SFX fades out in its last tenth of a second to
under a second), then shaped by `shapeEffectLoop`: a sound that lasts to the length is cut at the
end of the seam and made a loop by `shapeLoop` of music, with a shorter blend (it starts that far
into the take, and its end crossfades into its start),
so the take is exactly `seconds` long and its end runs into its beginning; a sound that stops
before `seconds` is padded with silence to the length, with no crossfade (blending silence into
the loop would dip it), and the board take records `quietAt`, which the card shades and words
("Goes quiet at 6.2 s, so it loops with a gap."). It can still be chosen. A take's kind is in its
inputs (`loops`, absent = plays once, in the board and the lock) and in its hash only when it loops,
so one-shot takes keep theirs. A loop plays round on Web Audio (`createClipAudio`), the board's
and the list's ▶ alike (the list plays the chosen clip itself, the MP3 the game plays, which relies
on the encoder's gapless header); a comparison plays a loop for 2 rounds (`Clip.rounds`), a take
made to play once once. `GET …/takes/<file>?seam=1` is the last 8 seconds then the first 4, as
music's. When the game switches an effect between once and looping, the lock's inputs differ in
`loops`: the status is "changed since chosen", the box says "now loops" / "no longer loops"
(alone or after the description or length), and nothing is accepted. Takes of the other kind stay,
marked "made to play once" / "made to loop", and can be played, compared and dropped but not
chosen (the service refuses with 409). Choosing a take of the new kind clears the box.

**Make all** (as-23x.4). The list's "Effects up to date" panel
carries, beside the count, "N effects have no chosen take" and "Make 4 takes each" (`EffectsMakeAll.tsx`;
the sorting and every sentence are `src/core/effectsMakeAll.ts`). An effect is started when no take is
chosen (a chosen one whose description changed or clip is missing is left out) and it is not already
making takes; the count ignores the list's filter. The button opens a question in the panel and starts
nothing; Make posts the listed ids to `POST /api/effects/make-all`, and the service decides again who is
eligible, then calls the ordinary `make` with 4 takes per effect, so the model is a hand start's (Setup's,
else the other one when it cannot run, and the question says so). While anything is making takes the
panel shows the running line (worked out from `GET /api/effects/making`, hand starts included) and
**Stop all** (`POST /api/effects/stop-all`, every waiting or running take of the project; made takes stay).
Each time an effect drops out of `GET /api/effects/making` the page reads the project again, so its
Status says "not chosen" within one poll of its last take arriving, not when the whole press ends (as-qxya).
The service keeps the latest press in memory (`contentStudioEffectBatches`, like the entries) as the
takes it started, so `GET /api/effects/batch` can say how many were made, stopped (by Stop all or an
effect's own Stop) and failed; the page shows that as a summary, in place of the count line and button, in every tab and after a reload (as-4m0),
until Close (`POST /api/effects/batch/close`, for every tab), a new press, or takes started by hand once the
press has ended; a quit forgets it. `GET /api/effects/models` says which models can run (the question's model line and "Open Setup").

**Takes put in order by the description** (as-c3zl; `core/effectMatch.ts`, `services/effectMatcher.ts`, `worker/match_take.py`; screens `docs/ui/as-c3zl-*.html`). A local matching model, CLAP (`laion/clap-htsat-unfused`, Apache-2.0, optional like the image checking model, downloaded with `MATCH_DOWNLOAD`; its repository publishes its weights only as `pytorch_model.bin`, which the download check accepts beside the config, preprocessor and tokenizer files, and the worker loads only what is on the computer; `effectMatcherLive.test.ts`, opt-in with `CONTENT_STUDIO_LIVE_MATCH=1`, runs it for real), compares every take's sound with the effect's description in use: the cosine of the two embeddings, run on the processor by its own worker through `createTakeChecks` (`hold` nothing) and kept on the board take as `match: { score, against }`, `against` being the words it was compared with. A take whose `against` is not the words now in use is compared again, on a read of the board, so a changed description re-orders every take, earlier ones included; a comparison that fails stands as failed until the studio is restarted, never written. The page asks for an effect's takes every second while any is being made or compared (`useEffectTakes`), so a re-ordering shows without a reload. Each Make adds its count to the board's `asked` and one to `batches`, and each take landing on the board adds one to `made`, which a drop keeps (a board from before counts its takes); the line above the takes says `made`, never how many are left to list, and names the closest without a number when one was asked or fewer are listed than asked (as-gpzg); on Small SFX with the matching model a press makes three times what it asks (`takesMade`; Open 1.0, More like this, and a studio without the model make exactly what is asked), so Make all makes 12 for each effect and shows 4. The view carries `asked`, `batches`, `made`, each take's `match` and, while the model is missing, `matcher: { ok: false, message }`; the page puts the takes that are not chosen in order (`rankTakes`): the best `asked` scored takes are shown with the ones being compared at their end, the rest sit under one fold ("N more takes, further from the description", not kept when the page closes). A take is close from 0.40, fair from 0.30 and far below (`MATCH_CLOSE`, `MATCH_FAR`), and its bar is empty at 0.10 and full at 0.70 (`matchBar`). These were set by ear on 56 takes of ten of RetroQuest's effects (as-ilrs): the score agreed with the ear only loosely (within one effect the take judged better scored higher 44 of 64 times, and some effects score high for takes judged far), so the word is a rough guide. The scores are kept raw, so moving the lines re-words every take without comparing again. Without the model the page is as before with one amber line and Open Setup, and Setup's Sound-effect models row stays Ready and adds the optional line and the download step.

### 8.11 Scenes: the files the game and the studio share (as-p86)

A **scene** is a place the game plays sound in (RetroQuest: a room, with its music track): its music
loop and level, and the sound effects that play with it, how, in which state and how loud. Until
now this lived in the game's code (`ROOM_AMBIENCE`, `effectVolumes.json`). The Scenes workspace
edits it and plays it as the game would. What a person sees is the acceptance of bead as-p86.1. This section is the **contract** the game
(RetroQuest beads rq-xazj, rq-xfkn) and the studio (as-p86.2 to .4) are built against.

**Two files per act, each with one writer.** The game's refresh writes the **declarations**; the
studio writes only the **mix**. Neither is ever written by the other, so a Refresh from the game
cannot lose a setting and a Save cannot change what the game declares. Both are named in an
optional `scenes` section of the project file, in the `{part}` form of the music lists (an act is
a part); the project file is only read, so the consumer rules' list of places it is changed does
not grow.

```json
"scenes": {
  "from": { "part": "tts/{part}/scenes.json" },
  "output": { "lufs": -20, "tolerance": 2 },
  "mix": "web/src/lantern/scenes/{part}.mix.json"
}
```

The format of the section, the scene list, the mix and the scenes lock is in
[docs/project-files.md](project-files.md) (as-6u9.7); this section says how the studio uses them.

Without the section the sidebar has no Scenes workspace. Neither path may hold `{language}`. The
mix is a file of the game (the game imports or fetches it, so it takes effect the next time the
game starts), so its folder is the game's choice; the declarations are the music lists' sibling.
Refresh from the game on the Scenes page is `refresh.part` for the part, as on an
act's Music and Images pages (the game's one command for an act's lists; no new command, no new
consumer rule beyond naming this page).

**The declarations** (`scenes.from.part`, game-written, read only, in the game's order):

```json
[
  {
    "id": "act1-general-store",
    "title": "General store",
    "states": ["plain", "cat-home"],
    "triggers": ["door-opens"]
  }
]
```

- `id`: the scene's slug (`^[a-z0-9]+(-[a-z0-9]+)*$`), unique across the game's acts. RetroQuest
  uses the room's music track id (`roomTrackId`), so a scene's own track and its old
  `effectVolumes.json` key are its id.
- `title`: what the page calls it (the scene's `name` in the studio's pages and API). `states`: the scene's **named sound states**, the first being the
  game's default; `[]` or absent when the scene has none. The game names its default state: where
  a room's `soundState()` answers `''` today (GeneralStore, ForestPath) the declarations call it
  `plain` and the game reads a runtime `''` as that state (rq-xazj does the mapping, once, where
  the scene is entered; the mix always holds the names). A room whose states are all named
  (`withered`/`green`, `dim`/`lit`) lists just those, the first being the default; the studio draws
  each state under its own name, so "plain" appears only where the game names a state so. `triggers`: the names the
  game can fire in the scene; `[]` or absent when none. State and trigger names are slugs, unique
  within the scene.
- The list is read entry by entry, as the effects list is (§8.9): an entry with a problem, or an id
  used twice (both), is left out and reported with its file and place; a file that is not a list
  is unreadable as a whole. A file that is not there yet is "the game has not listed its scenes".

**The mix** (`scenes.mix`, studio-written, game-read), one object per act:

```json
{
  "scenes": {
    "act1-general-store": {
      "music": { "track": "act1-general-store", "level": 1 },
      "effects": [
        { "id": "shop-bell", "play": { "mode": "once", "afterSeconds": 1.5 }, "level": 0.6 },
        {
          "id": "glass-clink",
          "play": { "mode": "random", "everySeconds": [15, 30] },
          "level": 0.5
        },
        { "id": "cat-purr", "play": { "mode": "loop" }, "state": "cat-home", "level": 1 },
        { "id": "door-creak", "play": { "mode": "trigger", "trigger": "door-opens" }, "level": 1 }
      ]
    }
  }
}
```

- `music`: `track` is the id of a loop in the act's music list (§8.5) or of a shared loop, or `null`
  for no music; `level` is the loop's level, 0 to 3 like an effect's, 1 as chosen. The music level
  is the music's alone: it does not change the effects, which the game keeps following the music's
  fades (a crossfade, a dip under a voice) but not its level. Above 1 the game raises the music
  with a gain, not the element's volume. The shared loops are what `refresh.shared` lists;
  today it lists only stingers, which are not loops, so the menu's "shared tracks" are none until
  the game lists some. Absent `music`: what the game chooses for the scene now (its own track when
  it has a chosen take or a file of the game's own, else the act's loop) at 1. A track with neither
  plays no music; the
  scene's effects play all the same. `effects` absent or `[]`: no effects. A scene with no entry at all plays
  its own track and no effects.
- An effect's `id` is one of the game's sound effects (§8.9); the same id may appear twice in a
  scene (two ways to play it). `play` is one of `{ "mode": "loop" }` (round and round),
  `{ "mode": "random", "everySeconds": [N, M] }` (now and then: a random wait of N to M seconds
  before each start, `0 <= N <= M`; the studio's page asks for `N < M`, within 0 to 600 s, and the game reads what the file holds), `{ "mode": "once", "afterSeconds": N }` (once, N seconds after
  entering; it does not sound again until the scene is entered again), and
  `{ "mode": "trigger", "trigger": "<name>" }` (each time the game fires that trigger in the
  scene). `state`, when present, is one of the scene's states: the effect plays only while the
  scene is in it; absent means always. `level` is a number from 0 to 3, 1 being the clip as made
  (the game's `MAX_EFFECT_VOLUME`); it multiplies, as `effectVolumes.json` did, the music's and the
  player's own levels. Row order is the order of the table; it does not affect playing.
- The studio writes the whole file again with stable key order (scenes in the declarations' order,
  then any scene the game no longer declares, in their old order) and two-space indentation (a scene's entry with effects has a line to each effect, a short one is on one line, so a Save changes the lines of its own scene), through
  `writeOrRefuse`. A Save changes one scene's entry only, and only an act's file is rewritten. A
  `PUT /api/scenes/:part/:id` carries `{ scene, was }` (`was` the entry as the page read it); a
  stale `was` is refused with 409, as the model saves are (§8.8).
- **Gone from the game** is derived on every read, never stored: a state, trigger or effect id in
  the mix that the declarations or the effects list no longer have. It stays in the file, shown
  with its mark, and the game ignores it (a state not in the scene never matches; a trigger never
  fires; an unknown effect id has no clip). The studio never removes it except when the user does.
  A scene in the mix the game no longer declares is not shown and stays in the file.
- **Silent**: an effect with no chosen take (§8.10) has no clip in the manifest; the game and the
  studio play nothing for it. This too is derived.
- **Unreadable is not gone**: while `tts/effects.json` cannot be read, no effect is marked gone; while
  a declarations entry is left out for a problem, none of its states or triggers is (§8.9's rule for
  an id whose entry is merely unreadable).
- The same effect id twice in a scene is two rows with two levels: the game must key levels by row,
  not by effect id (`Ambience.setVolume`, `solo` and `audition` are id-keyed today; rq-xazj changes
  that). `afterSeconds` is 0 or more.
- A mix file that does not exist yet is an empty mix; the first Save creates it, its folder
  included. A mix file that cannot be read (not JSON, wrong shape) is reported with its file and JSON path
  per scene entry and never written over; the page shows the other scenes. An entry with a
  problem is left out and kept as it is on a Save of another scene. The game reads the mix scene by
  scene in the same way (a bad entry plays that scene as if it had none, the rest play), not as a
  whole file, so a hand edit cannot silence every scene.

**How the game plays a scene** (what the studio's play bar copies): the **effects belong to the
scene, not to its music** (rq-xazj moves them off the track's voice): they play with `track: null`
and with a track that has neither a chosen take nor a file of the game's own. Entering a scene whose music is already playing carries
the music on and swaps the effects: those of the scene left stop, those of the new one start.
Entering the scene starts its music and every effect whose state is the scene's current one (the first state at entry, unless the
game says otherwise). Loops loop; a random effect waits a random time in its range before each
start, including the first; a once effect starts after its delay. When the state changes, an effect
that plays only in the old state fades out and one that plays only in the new state fades in
(0.3 s, `STATE_FADE_SECONDS` of `ambience.ts`); the music and effects with no state carry on, and a
once effect that has sounded does not sound again. Leaving a state cancels the wait of a random or
once effect that plays only in it, and coming back starts the wait afresh (a once effect that has
not sounded waits its full `afterSeconds` again); only loops fade, a random or once effect simply
starts its wait. A trigger plays the effects bound to it at once,
once each (an effect with both a trigger and a state plays only while the scene is in that state). Changing the music's track is not something the game does mid-scene.

**Studio side** (for the children): `src/core/scenes.ts` holds the schemas, the reading of both
files entry by entry, and `summarizeScenes`, which derives gone and silent and the counts for the
list (pure, no I/O); `src/services/scenes.ts` reads the two files of every act (`resolveInRoot`,
`readJson`) and joins their problems to the project's; `saveScene` writes the mix.
**Editing** (as-p86.3): the open scene's unsaved draft lives in the page (`src/ui/sceneDraft.ts`, the
rules in the pure `src/core/sceneEdit.ts`: defaults, the red boxes and their words, `toMix`); one
scene at a time, and whatever would leave it (another scene, page or Back, Refresh from the game)
asks first, the browser asks on closing the tab. Save sends `{ scene, was }`, `was` being the entry
the page read (`SceneRow.entry`, null for none). The service re-reads the mix, refuses an unreadable
file or entry, answers `stale` with the entry now saved when `was` differs, and otherwise writes the
whole file again with only that scene replaced (its entry is written from the fields the studio knows: a field of that scene's entry it does not know is dropped on Save) (scenes in the declarations' order, then the rest in
their old order, entries that cannot be read kept as they are). The Add menu and Music menu are
offered `ScenesSummary.effects` and `SceneAct.tracks`.
The Add menu opens below its button, or above it when it does not fit below but fits above, or on
the side with more room with a shorter list when it fits neither (`placeMenu` in `core/menuPlacement.ts`,
measured to the window's bottom edge, as-c9u); typing keeps the side, a resize or scroll chooses again.

The Scenes workspace is read with the rest of the project: `ProjectSummary.scenes` (null without the
`scenes` section) carries every act's scenes, so the sidebar's counts, the page and Refresh from the
game (which invalidates the project) need no route of their own; the `PUT` above is built (`saveScene`), and
no `GET /api/scenes/:part` is built. What a scene's rows say of the rest of the studio comes from the
summaries already read: an effect is _silent_ when its lock has no chosen take, _playable_ when the
chosen take's clip is there; the music is _playable_ when the act's music list has the track with a
chosen take, or with the game's own file, that is there. A scene the mix has no entry for reads as an empty one; where the mix has no `music` the page shows the scene's own
track at 100% when the act's list has it, and "No music" otherwise (the contract's fallback to "the act's loop"
cannot be told from the files, which name no act-level loop); a scene whose entry cannot be read is listed as
"unreadable" and shows none of its rows. The page is `src/ui/features/scenes/`: a ▶ plays one clip
alone at its level through Web Audio (`src/ui/sceneClip.ts`, a gain, since levels reach 300%), over
`/api/music/tracks/:id/current` and `/api/effects/:id/current`. The unsaved scene lives in the page (one at a
time). **Playing** (as-p86.4): the rules above are `src/core/sceneEngine.ts`, a pure engine that is
told the time (seconds since the scene was entered) and answers with cues (start or stop a row's clip,
with a fade or not) and what each row is doing (`RowNow`); it takes a `random` function and has no
clock, so it is tested without audio. Rows are matched across an edit by id, play and state (not
level): an unchanged row carries on, a changed or added one begins afresh, a removed one fades out.
A random row's next wait counts from the end of its clip. `src/ui/scenePlayback.ts` runs the engine
on Web Audio: it loads every clip first (Loading…), then enters the scene, ticks every 250 ms, and
gives each sounding clip a fade gain (0.3 s on state changes, mute and solo, ■; one second for a music
crossfade) and a level gain (a level change is heard at once). `src/ui/sceneRun.ts` is the hook the
page uses (what is on the page, saved or not, is what plays; State, Mute and Solo live there and
are never saved); `src/ui/sceneNow.ts` words the Now column. Mute and solo are keyed by the row's
place in the table and by `music`. Nothing of playing survives opening another scene or a reload.
A scene's track that plays nothing says why in a chip after the Music menu (as-xdx): each act track
carries a `problem` derived on every read from what the Music page knows (`take` or `file` missing: a red
"file not there"; neither chosen nor in the game: an amber "no take chosen"; none when the lock cannot be
read), and the chip links to the track's page and follows the track chosen in the menu before saving.

**Loudness** (as-gdf.1). The project file may
say what the game's scenes should sound like: `scenes.output` is `{ "lufs": -20, "tolerance": 2 }`
(integrated LUFS and dB, both or neither; the studio calls `lufs` the target), edited by hand and
only read; without it nothing is flagged. The open
scene's **Loudness** panel and the scene list's count column show the last measure of the act.
**Measure loudness** (`POST /api/scene-loudness/:part`, with `open: { scene, entry }` when the open
scene has unsaved changes) measures every readable scene of the act in the background, one after
another, and returns at once; `GET /api/scene-loudness` says how far each running act has got
(`{ act: { done, total } }`, in memory: a quit forgets it), and the page asks once a second while any
runs. An act runs one measure at a time: the page ignores a second press until the studio has
answered the first, and a start for an act being measured is refused (409), naming the act as the
page does (Act I; as-bfng). A scene is measured in each of its states (`core/sceneLoudness.ts`, `planStateMix`): one
steady-state minute of the mix the play bar would play, with no chance in it so a figure is the
same every time. The music loops at its level; a loop effect fills the minute; a random effect
starts in the middle of its range and again after each clip and wait; a once effect sounds at its
delay if that falls inside the minute; a trigger effect is not counted (the player fires it). An
effect plays in a state if it has none or that one. Sounds with no take chosen, or no file, are left
out and named, but an effect only when the minute would have played it (`statesPlaying`), once
however many rows it has, with the states when that is only some of them ("rain in rainy and
storm"). The minute is mixed by ffmpeg (`services/sceneAudio.ts`: `amix` with each level as a
`volume`, then loudnorm's first pass, as `levelClip` measures) and the figure is the integrated
loudness (BS.1770), so silence between sparse effects is gated out as in any LUFS reading; a state
with nothing playing has no figure ("nothing plays") and is never flagged. A figure is judged
against the target in `core/sceneLoudness.ts` as it is shown (rounded to one decimal, so the figure,
the distance and the chip agree): within the tolerance is "on target", else "N dB too
quiet / too loud" by how far from the target; a scene whose states disagree is "off target" in the
list. The figures are **kept** in each act's scenes lock, `content-studio/scenes/<part>.lock.json`
(committed; scene id to `saved`, the measure of the saved scene, and `draft`, the open scene's
measure with its unsaved changes, kept beside it so Discard puts the saved figures back), written
one scene per line in id order through `formatEntriesPerLine`. Each measure remembers the scene's entry
and the clip each sound played (its take or the game's file); the page says "changed since
measured" when the saved entry or one of those clips is no longer the same, or, before Save, when
the levels on the page differ from those measured. The note then names each changed sound, old and
new (`sceneChanges` in `core/sceneLoudness.ts`), or says only that the scene changed when it can
name none. A Save makes a draft
measured from exactly the saved entry the saved figures, and drops any other draft
(`services/sceneMeasures.ts`). A lock only holds figures that can be measured again, so one that
cannot be read is reported and read as empty, never written over, and Measure loudness on its act
is refused naming it; the other acts are not affected. The figures reach the page with
`ProjectSummary.scenes` (`SceneRow.loudness`, `ScenesSummary.loudnessTarget`).

**Bringing a scene back to the target** (as-gdf.2). When
a measure puts a scene off the target, one line under the Loudness table offers a single change for
the whole scene (`suggestChange` in `core/sceneLoudness.ts`): the even dB that puts the middle of the
measured states on the target, one decimal; the closest one when no change fits every state; only as
much as keeps every level within 300%, and the line then names each state ("The scene" when it has none) still too quiet, with its own figure; nothing when the states disagree and the best change is under
0.5 dB. The press (`scaleDraft`) multiplies the music and every effect by the same factor, to a whole
percent, **on the page only**: Save keeps it, Discard undoes it. The table then shows the expected
figures (measured + dB). The page sends the move with Save (`moved: { db, measuredAt }`); if the
measure made at `measuredAt`, moved by `db`, is exactly the scene saved, `sceneSaved` keeps that
measure as the saved one with `moved: { db }`, and the figures stay the expected ones while the saved
scene is still that (`expectedFigures`) until the act is measured again. A scene changed by hand
after the press, or saved differently since the measure, gets no suggestion: while the scene has unsaved changes the
page is what the measure is compared with, saved press or not. A music with no track has no level, so the
press leaves it alone and the expected scene does too. The levels a press moved show in amber on the page
(with "was N%" for a screen reader) until saved or discarded.

**When a louder change has no room** (as-w5p). A scene that
needs to be louder while a sound is within 0.1 dB of 300% gets `suggestChange` kind `limit` instead
of nothing: a muted line, no button, naming every sound at the limit with its real level (the music
as "the music"), or saying the sounds themselves are too quiet when every playing sound is there
(`limitLine` in `ui/scenesText.ts`). A too loud scene always gets the ordinary change.

### 8.12 More like this: takes from a take (as-lijm)

A take of music (loop or stinger) or of a sound effect has **More like this…**, on its card and in
the In the game block: new takes that start from that take's sound instead of from the words alone,
follow the brief or description as it is now, and join the same list. The rules are in
`core/moreLike.ts`, the choices and the line naming the source in `ui/components/MoreLike.tsx`.

**The request** is the ordinary `POST …/:id/takes` with `like: { file, closeness }` beside `count`
and `model`. The service reads the source's WAV at the press, so dropping or moving the source
afterwards does not stop the takes, and hands each generator request `like: { wav, strength }`:
the sound as made (trim, fades and level not applied) at the length a take is now asked at (a
loop wraps round, a one-shot is followed by silence or cut, `likeSource`; a music loop's first sample
is laid `LOOP_START_SECONDS` in, where a new take's loop starts when nothing tells its windows apart;
a source is a loop, so wherever the new one is cut the source's join is not heard in it). The worker adapters write
it to a temporary file (`services/startingSound.ts`) and send `init_audio` and `init_strength`.

**What is kept.** The source gets a `uid` on its board the first time a take is made from it, and
each take made from it keeps `like: { track, title, n, uid, closeness }`. Both travel with a take
that moves, so a page can say the source was dropped, or which track it moved to (it reads the
other tracks' boards only then). A take made from a take made this way names its direct source.
Failed takes keep it too: Try again reads the source again and is refused once it has left.

**How close** is one number per model and step (`likeStrength`): for the Stable Audio models the
noise added to the take (`init_noise_level`; Open 1.0's sampler counts it as a sigma, the others
from 0 to 1), for ACE-Step how much of it is kept (`cover_noise_strength` on its `cover` task, which
skips the language model, so Balanced and Quick give the same). The native MLX diffusion ACE-Step
uses on a Mac takes no such number (every step gave the same file), so the worker runs a take from a
take on its PyTorch diffusion. ElevenLabs' music has no starting
audio, so it has no number and is greyed, as any model would be whose takes did not keep the idea.
The numbers were set by measuring takes against their source (correlation of log-mel spectrogram,
loudness envelope and chroma), not by ear; move them in that one table.

Correlation of the log-mel spectrogram with the source (1 is the same sound). ACE-Step on a 20 s
loop, where a take made from the same words alone scored about 0.55:

| Model           | Numbers asked | Close / Similar / Looser |
| --------------- | ------------- | ------------------------ |
| ACE-Step turbo  | 0.6, 0.2, 0.1 | 0.97 / 0.86 / 0.74       |
| ACE-Step XL     | 0.6, 0.2, 0.1 | 0.97 / 0.89 / 0.83       |
| ACE-Step XL sft | 0.6, 0.2, 0.1 | 0.97 / 0.85 / 0.73       |

The Stable Audio models were measured at other points than the numbers chosen, which lie between
them:

| Model                 | Measured: number → correlation                   |
| --------------------- | ------------------------------------------------ |
| Open 1.0              | 0.5 → 0.97, 2 → 0.93, 6 → 0.86                   |
| Open Small            | 0.2 → 0.92, 0.4 → 0.79, 0.6 → 0.55               |
| Small SFX (mean of 3) | 0.2 → 0.95, 0.35 → 0.92, 0.5 → 0.85, 0.65 → 0.76 |

### 8.13 Checking image takes (as-4u89)

Every image take is looked at once by a small local vision model after it is made, for the failures §12 decision 8 lists: lettering on signs, a frame or border, a page fold down the middle, and parts of the description left out. What it finds is marked on the take; nothing else changes, so a mark never stops choosing, dropping, fine-tuning or patching a take, and the game gets nothing different.

**The model** (the spike's pick; `core/takeChecks.ts` `CHECKER_REPO`, `worker/check_take.py`, `services/takeChecker.ts`). `mlx-community/Qwen2.5-VL-7B-Instruct-4bit` through `mlx-vlm` 0.8.5 (MIT), Apache-2.0 weights (the 3B of the family is under the Qwen research licence, so it is not used), 5.6 GB on disk and about 6 to 8 GB in memory. It is a line worker like Whisper and the upscaler: one process per studio run, started on the first check, loaded once, answering `{ id, text }` for `{ id, image, prompt }` (the model is its row of `worker/models.json`, §8.8), and closed with the other GPU workers when an image take needs the memory (`onGpuFree`), so it never sits beside the 42 GB of ACE-Step and Whisper. Each take is asked two questions, one after the other. The first (`checkPrompt`) carries the description the take was made from and asks for one JSON object (`lettering`, `frame`, `fold`, `missing`); the second (`letteringPrompt`) carries the description too and asks about writing alone, and the lettering marked is the second's (`withLettering`; see _Garbled lettering_ below). `parseFinding` is tolerant of other words and code fences around it, and an answer with no readable object is a failed check ("the checking model's answer could not be read"). Each key is read on its own (as-2i26): one in a shape that cannot be read is left out of the finding, so that find goes unmarked, and the others stand. An answer that had an unreadable key and gave none of the keys used from it is a failed check: `frame`, `fold` and `missing` for the first question, `lettering` for the second. One cut off before its object closed (as-w1n0: on a take dense with writing the model reads a sign and then fills the rest of its 400 tokens with line breaks) still counts for the lettering read before the cut, or for the `true` that says there is some; its other keys are taken as nothing found, so on such an answer to the first question a frame, a fold or a missing thing goes unmarked. Cut off before any lettering, it is a failed check as before. Lettering read from a cut-off first answer is marked even when the second sees none. It answers `lettering` as a list when there is writing in several places (`["Borcha", "Deer Inn"]`), which is read as one lettering, the words joined with commas; an empty list is none. Asked for everything at once, the model also calls things missing that are plainly there (as-sq5k: "lanterns" on three of four lantern halls, under every wording of the question tried), so each thing that first answer calls missing, once each, is then asked about on its own (`thingPrompt`, "Can you see X in this picture?", one request each on the same loaded model) and stays missing unless the answer starts with yes (`seesThing`); a follow-up that fails fails the whole check. Tried by hand on five pictures and 63 present and absent things, that question differed from the expected answer four times, each a no to "table set for one": on three halls with a table laid for several, and on one with a bare table and one chair. Findings already kept on a take are not looked at again. The weights are downloaded once, outside the studio (Setup says how: the Image models row is a problem, with the command, while they are missing). Not measured here: the model's accuracy on RetroQuest's ten Act I rooms, its seconds per take and its peak memory on the 48 GB Mac (the validation of the bead; fill them in here when run).

**Garbled lettering** (as-krnn, 2026-12-22). One take was seen with garbled letters on its sign and no lettering mark. Measured on 88 takes made with FLUX.2 klein at 1024 × 576, labelled by eye: 43 with writing that spells nothing (35 with it large on a sign, stone or crate, 8 with only fine print such as book spines or a distant plaque), 35 with no writing, 8 with a readable sign ("BAKERY"); two more were left out (an inn sign that reads well among a few tiny illegible plaques, and an anvil with faint marks that could not be called either way). 40 came from descriptions that ask for a sign, label or inscription and 40 from ordinary scenes, each at seeds 11 and 23, and the 8 readable ones from descriptions quoting the sign's text. The model was given the description alone, without a style text, as the studio does. A take is marked when the answer holds lettering.

| Question                                        | Garbled marked | Large | Fine print | No writing marked | Readable text quoted |
| ----------------------------------------------- | -------------- | ----- | ---------- | ----------------- | -------------------- |
| `checkPrompt` alone (before)                    | 22 of 43       | 22/35 | 0/8        | 0 of 35           | 8 of 8               |
| `letteringPrompt` as a second question (chosen) | 38 of 43       | 35/35 | 3/8        | 0 of 35           | 8 of 8               |

On each seed by itself the shares are about the same (19 of 21 and 19 of 22, from 11 of 21 and 11 of 22). Every wording was scored on all the takes, so none were held out to confirm the choice. Rewording the lettering key inside `checkPrompt` was also tried. Asking there for marks that only look like writing marked 24 to 41 of 43, but moved the other answers: something was reported missing on 11 to 30 takes against 3, often a thing plainly in the picture. Two smaller rewordings marked fewer than the question did before (17 and 13). So `checkPrompt` is unchanged, its other three answers are as they were, and the second question costs about 1.5 s a take on the 48 GB Mac. Still missed: faint fine print and squiggles on a scroll. Takes checked before this keep what was found then.

**When.** `services/takeChecks.ts` keeps a list of takes to check and runs them one at a time, each as a job on the GPU queue taking the first take of the list when its turn comes, so a take made, fine-tuned or copied now (`schedule(…, fresh)`) is checked before takes already waiting. The job covers only reading the take and the model's look: what it found is saved to the board after the GPU turn is given back, since whoever holds a board's turn may be waiting for the GPU (bringing a take to the look upscales it there), and each waiting for the other stopped all GPU work. No job on the GPU queue may wait for an image board's turn. A take made before the check existed is put at the back of the list the first time its image's board is read (`ImageTakesView`), nothing to press. Standings (`waiting`, `checking`, a failure's sentence) are in memory per studio run; a restart forgets a failure, and the next read of the board schedules the take again. While the checking model is not on this computer nothing is scheduled and the view carries `checker: { ok: false, message }`, shown as an amber line in Make takes.

**On a Linux PC with an NVIDIA card (as-qbbd.5).** mlx-vlm runs on Apple silicon only, so a PC has
its own worker, `worker/check_take_cuda.py` (transformers and bitsandbytes), behind the same
`TakeChecker` (`createPcChecker`); the questions, their reading and the list of checks are the
Mac's. The model is the Mac's in another 4-bit build, `unsloth/Qwen2.5-VL-7B-Instruct-bnb-4bit`
(Apache-2.0, 6.9 GB; `checkerCuda` in `worker/models.json`), with the same preprocessing limits
(`min_pixels`, `max_pixels`). It loads once on the card with the most free memory, never on the
processor, and is closed before an image take like any other GPU worker, so one 16 GB card holds
the two in turn. After any error the worker ends, which gives the card its memory back. A check
throws `CardError` for the card: no card (asked before the request and after a failure) is not a
failure, the take is left without a standing and its view says `no-card` until a read of the board
finds a card again and lists it; out of memory is a failed check like any other, with Check again,
and the studio does not try again by itself. Neither is recorded against the image model. A PC
without uv says nothing on the takes (`quiet`), since the red box already names uv. With no card the
view carries no `checker` line either (as-1ws1): the model could not run if it were downloaded, the
red box says there is no card, and Setup's Image models row waits for one. For the same reason a
picture to look like shows no "klein is not on this computer" line while the red box is up. The worker has
not been run on an NVIDIA card (as-wr82).

**A frame that is cut off** (as-nm2w). The check looks at the model's own picture, so while the take's game version has its worn edges cut off (its look key has `e: 1`, `isCutKey`) its view leaves the `frame` find out: no chip and no line. The finding stays on the board, so the mark is back after **Keep the edges**. A **Not a problem** pressed while the frame was left out (`wavedUnframed` on the board take) does not cover it: the take's marks show again, the frame among them, until it is waved once more. The check says only "a frame or border", so a border painted inside the rim is left out with it.

**What is kept.** On the take's board entry (`BoardTakeSchema`): `check: { found, words }`, `found` being only the kinds found (`lettering` as its text or `true`, `frame`, `fold`, `missing` as the names the description gives), `words` the description the take was made from, and `waved: true` once the person pressed Not a problem. It is the take's: it survives reloads, leaves with the take when it is dropped, and is never made again when the words change. Nothing of it is written to the game's files, the lock or the manifest.

**The page** (`ui/features/images/TakeCheckNote.tsx`, `TakeMarks.tsx`). One amber chip per kind on the small take and in the heading of the take in the game (`lettering`, `frame`, `fold`, `missing N`), none for a take waiting, being checked, with nothing found or waved away. Under the large picture, on the Comparing side and on the In the game side alike, an amber note "The check found" with a line per find (`findLine`), and **Not a problem**, which keeps `waved` on the take (chips go, the note becomes "You said this take is fine." with **Undo**; focus goes to Undo and back). Faint lines say "Waiting to be checked.", "Checking…" and "The check found nothing."; a check that failed shows its reason in red with **Check again**. Routes: `POST /api/images/:id/takes/:n/wave`, `DELETE …/wave` (Undo) and `POST …/takes/:n/check` (Check again), all from the studio's own page and registered for an agent without a question.

### 8.14 Measuring music takes (as-06a3)

Every music take is measured once after it is made, against the brief it was made from, and what clearly misses is marked on the take, so that a person might skip it without listening (how far the marks bear that out: _Against the navigator's ear_, below). Nothing else changes: a mark never stops choosing, dropping, moving, trimming or fading a take, nothing is thrown away or made again by itself, and the game gets nothing different.

**What is measured, and where "clearly misses" lies** (the spike's picks; `core/musicMeasure.ts` has each threshold as a named constant). Length, clipping, the loop's seam and how a loop ends against how it starts need no library: `measureWav` reads the take's stored WAV (the loop as shaped, the stinger as cut). Tempo, key and voice come from `worker/measure_take.py`, a uv script and line worker like the checker's (`services/musicMeter.ts`, `MusicMeter { ready(); analyse(path) }`): librosa (ISC) for tempo (`beat_track`) and key (chroma against the Krumhansl-Kessler profiles), and the Audio Spectrogram Transformer on AudioSet (`MIT/ast-finetuned-audioset-10-10-0.4593`, BSD-3-Clause; downloaded once outside the studio, Setup's Music row gives the command) for a voice: any AudioSet label naming singing, speech, vocal music, a choir, chanting, humming, rapping or yodelling scoring 0.5 or more in any 10-second window. A miss is: a tempo that no folding of the measured one (times 1, ½, 2, 3⁄2, ⅔, 4⁄3 or ¾, `TEMPO_FOLDS`) brings within 8% of the brief's bpm; a key outside the brief's neighbours (the same tonic in the other mode, and the key a fifth up and a fifth down, each with its relative key: 7 of 24, `keyFits`); a voice; the last sound ending before 90% of the asked length for a loop, 40% for a stinger, whose sound is short by nature; at least 0.1% of the samples at full scale; for a loop, the last 4 seconds (the crossfade) more than 6 dB louder or quieter than the 4 before them, a proxy for a seam the ear catches; and for a loop, its last quarter as shaped more than 6 dB louder or quieter than its first (`arcDbOf`, RMS over all channels; exactly 6 passes), so that it jumps each time it comes round, whether it built all through or only at the end. A brief with no tempo or key has none marked, and a stinger has no seam. A tempo miss marks a take only when its key misses too (as-z9yj, from _Against the navigator's ear_ below): on its own it is a fact on the facts line, with no chip, no Not a problem and no place lost in Best fit first (`marksOf`, over `judge`). The measures, libraries and thresholds above were tried on real takes (as-06a3.1, below); where the trial said a rule must move (the folded tempo and the neighbouring keys), the code carries the trial's rule (as-06a3.2).

**The trial on RetroQuest's takes** (as-06a3.1, 2026-12-21). Every stored music take on RetroQuest's boards was measured as the worker and `measureWav` measure it: 157 takes (154 loops, 3 stingers) on 58 boards, 41 of them the take in the game, all made by ACE-Step. 112 had a tempo and key in the brief they were made from, 45 had none. The whole run took about 10 minutes on the 48 GB Mac (the classifier loaded once, then about 4 seconds a take; 132-second loops are the longest). There are no dropped takes to compare with (a drop deletes the take), so the check is the takes in the game: every one of them was kept by the person who chose it, so a mark on one is a mark a person would have to wave away. Licences, checked: librosa ISC; the Audio Spectrogram Transformer weights BSD-3-Clause; torch BSD-3-Clause, transformers Apache-2.0, numpy BSD-3-Clause, soundfile BSD-3-Clause. Ruled out for their licences: essentia (AGPL-3.0, or a commercial one) and madmom (its models are CC BY-NC-SA, not for commercial use).

| Measure                                                                                                                  | Result on the 157 takes                                                        | On the 41 in the game                                                                      | Chosen                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Tempo, as built (more than 8 % off the brief)                                                                            | 78 of 112 marked                                                               | 12 of 18 marked                                                                            | Not as built: `beat_track` lands on twice the tempo (38 takes) or on 3:2 and 4:3 of it (18 more) far more often than on the brief's. Compare after folding: the measured tempo times 1, ½, 2, 3⁄2, ⅔, 4⁄3 or ¾ is within 8 % of the brief's. Marked then: 22 of 112, 2 of 18 in the game. A true half or double still passes, which is the price of a tempo the library cannot place.                                                                                                                                                                                                                                          |
| Key, as built (tonic and mode differ; the relative key passes; superseded by as-06a3.2)                                  | 61 of 112 marked                                                               | 9 of 18 marked                                                                             | Not as built: the Krumhansl-Kessler guess from a whole mix is right on 48 of 112 and relative on 3; it often has the mode wrong. Mark only a key outside the brief's neighbours. For a brief in major `X`, the passing keys are `X` major, its relative minor, the major a fifth up and its relative, the major a fifth down and its relative, and `X` minor (7 of 24 keys; a minor brief is the same with major and minor swapped, the relative major in place). Marked then: 17 of 112, 3 of 18 in the game: the weakest mark of the six, the one most likely to be waved away; the facts line still names the measured key. |
| Voice (AudioSet singing, speech, vocal music, choir, chanting, humming, rapping, yodel at 0.5 or more in any 10 seconds) | 2 of 157 (`act3-cavern-mouth.1`, `act3-tidal-causeway.3`)                      | 1 (`act3-cavern-mouth.1`, a take someone chose, so a choir-like pad may be what was heard) | Kept at 0.5: rare, and the cost of a miss is a wave.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Ends early (last sound before 90 % of the asked length for a loop, 40 % for a stinger)                                   | 0 of 157; the shortest ended at 99 % of the asked length, the stingers at 99 % | 0                                                                                          | Kept: it cannot fire on a model that always fills the length, but it costs a scan of samples already read, and another model may stop short.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Clips (at least 0.1 % of the samples at full scale)                                                                      | 0 of 157; 11 takes touch full scale at all, the most at 0.006 %                | 0                                                                                          | Kept at 0.1 %: the studio's own loudness leaves room and a take that really clipped would be far above it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Loop seam (the blend, the last 4 seconds, more than 6 dB louder or quieter than the 4 before it)                         | 5 of 154 marked (7 to 11 dB); 10 beyond 4 dB; most within 2 dB                 | 2 (`act3-collapsed-galleries.2`, `act2-whispering-glade.3`)                                | Kept at 6 dB: it marks few takes, none of them close to the line.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Loop ends louder or quieter (last quarter against the first, more than 6 dB; as-0n71, below)                             | 18 of 154 marked (16 louder, 2 quieter); median change 1.8 dB                  | 7 of the 57 in the game on 2026-12-27                                                      | Kept at 6 dB, chosen by ear.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

**A loop that ends louder or quieter than it starts** (as-0n71, measured 2026-12-27 on the 154 loops then stored for RetroQuest). The median change from the first quarter to the last was 1.8 dB and the 90th percentile 6.4 dB. Marked at more than 4 dB: 40 takes, 15 of them in the game; at more than 6 dB: 18 (16 louder, 2 quieter), 7 of 57 in the game; at more than 8 dB: 7, 3 in the game. Only 2 of the 18 also carry the rough seam mark. The navigator chose 6 dB from ten of these loops, 4 to 12 dB, played whole and coming round (`docs/ui/as-0n71-line.html`): 8 dB would leave clear builds unsaid, and 4 dB would mark a quarter of all takes.

**The window chosen per take** (as-upia, measured 2026-12-27). No uncut takes are kept, so stored 60 s loops of RetroQuest stood in as takes and were cut to shorter loops, both ways: as before (start fixed at 20 s) and by `loopWindow`. A take stored that way has no close and less spare than a generated one.

| Loops cut from takes of 55 s and more       | 30 s, fixed | 30 s, chosen | 35 s, fixed | 35 s, chosen |
| ------------------------------------------- | ----------- | ------------ | ----------- | ------------ |
| Takes                                       | 197         | 197          | 197         | 197          |
| Seam (blend against run-in) beyond 2 dB     | 55          | 6            | 56          | 10           |
| Seam beyond 4 dB                            | 20          | 2            | 15          | 2            |
| Seam beyond 6 dB (marked rough)             | 11          | 1            | 6           | 0            |
| Median seam                                 | 1.2 dB      | 0.2 dB       | 1.1 dB      | 0.2 dB       |
| Ends beyond 6 dB louder or quieter (marked) | 9           | 5            | 9           | 10           |
| Opens more than 4 dB below its own level    | 20          | 6            | 21          | 8            |

The seam is more than 1 dB worse than with the fixed start on 4 takes at 30 s (one of them was 11 dB rough either way) and 3 at 35 s. The arc figure is not judged by the choice, which looks at the blended stretches only, so it can come out worse. The one uncut 95 s ACE-Step take measured (a 60 s loop) has no seam to speak of either way.

**How well the rules tell a right brief from a wrong one.** The trial has no ground truth (a drop deletes the take), so it can say how often a measure fires, not whether a mark is right. As a check that the folded tempo and the neighbouring-key rules can still catch a wrong brief, each take was also scored against the brief of every take of another board (12,128 pairs): the folded tempo marks 46 % of those against 20 % (22 of 112) of the takes against their own brief, and the key rule 66 % against 15 % (17 of 112). The key rule therefore separates a right brief from a wrong one about four times over, the tempo rule about two times over, so the tempo chip is the weaker of the two to trust. The takes are the stored ones under RetroQuest's `content-studio/cache/music-takes/` with each board's briefs in `content-studio/cache/music/`, measured with the unchanged `worker/measure_take.py` and `measureWav` by a throwaway script that is not kept; the next piece's tests need none of it.

Two things follow for the build. First, tempo and key are the measures that carry the cost: as built they would have put a chip on most takes, and on most of the takes in the game, which would teach a person to ignore the chips; the folded tempo and the neighbouring-key rule above are what the next piece builds. Second, the measured tempo and key are still shown in the facts line whatever the rule marks, so a person can read them. Not tried: a key or tempo library other than librosa (the licence list above rules out the usual alternatives), and the takes of other models, whose tempo and key may be easier or harder to read.

**Against the navigator's ear** (as-lr5r, 2026-12-22). The navigator listened to 69 takes, all `acestep-v15-xl-sft`, on the 16 RetroQuest Act III boards that had no take chosen, without seeing any mark, and ticked the ones they would not use: 22 of the 69. 64 of them had a tempo and key in their brief; the other 5, which the tempo and key rules cannot mark, were unmarked and 1 was rejected. The same takes were then judged by the rules above. The marks do **not** catch most of the rejected takes, so they cannot be trusted to save listening: 23 takes were marked, of which 10 were rejected (43 %, against 32 % of all takes), and 12 of the 22 rejected takes carried no mark (26 % of the 46 unmarked). Skipping every marked take would have lost 13 good ones and still left 12 bad ones to hear.

| Mark                  | Marked | Rejected of those |
| --------------------- | ------ | ----------------- |
| Tempo and key         | 6      | 5                 |
| Key, without tempo    | 6      | 3                 |
| Tempo, without key    | 10     | 2                 |
| Voice                 | 1      | 0                 |
| Loop seam (any marks) | 1      | 0                 |

The seam take is also counted under tempo; ends early and clips marked nothing. A key mark says a little, above all with a tempo mark; for a tempo mark on its own there is no evidence that it helps (fewer of those takes were rejected than of takes at large), so a tempo miss marks a take only together with a key miss (as-z9yj). Why the unmarked takes were rejected was not recorded, so no new measure is proposed. These are small numbers from one listener, one act and one model, the takes with both marks come from three boards, and 7 of the 10 marked for tempo without key from two (`act3-outer-wards`, `act3-sanctum-of-the-tide`).

**When.** `services/musicTakes.ts` owns a `createTakeChecks` list (the same module the image checks use, made generic over what is looked at: `look`, `load`, `save`, an optional `hold`) on its own serial queue, not the GPU's, so it never waits for a generator or holds its memory. A take made, or moved in, is put first on the list; takes made before measuring existed are put at the back the first time their track's page is read. A loop measured before `arcDb` existed gets that one figure from its WAV before the page is first answered (no tools, no queue, no waiting line: the answer itself waits the tens of milliseconds a take it needs); a take waved away whose new figure marks it shows all its marks again, and a WAV that cannot be read leaves its take as it was. Standings (`waiting`, `measuring`, a failure's sentence) are in memory; a restart forgets a failure and the next read schedules the take again. While the tools are not on this computer nothing is scheduled and the view carries `meter: { ok: false, message }`, shown as an amber line at the top of Takes; no take carries a `measure`.

**What is kept.** On the take's board entry (`BoardTakeSchema`): `measure` with the raw figures (`bpm`, `key`, `voice`, `endsAt`, `clipShare`, `seamDb`, `arcDb`: positive ends louder, null for a stinger) and the `brief` it was measured against, so the verdicts can move without measuring again, and `waved: true` once the person pressed Not a problem. It is the take's: it survives reloads, leaves with the take when it is dropped, goes with it when it is moved, and is never made again when the brief changes. Nothing of it is written to the game's files, the lock or the manifest.

**The page** (`ui/features/music/TakeMeasure.tsx`). One amber chip per mark in the heading of a take card and of the take in the game, in the order tempo, key, voice, ends early, clips, seam, then `ends louder` or `ends quieter` (`measureView`); under the model name the facts line (`factsLine`) for every measured take (each miss written against the brief, a tempo that marks nothing included; it ends with `even loudness`, or `ends 12 dB louder than it starts`, for a loop), **Not a problem** under it for a marked one (chips go, the line stays, "You said this take is fine." with **Undo**, focus to Undo and back), faint lines for a take waiting or being measured, and the red sentence with **Measure again** for a failure. At the right of the Takes heading the **Order** switch (By number | Best fit first, `bestFitOrder`: fewest marks first, ties by number, waved takes as fitting, unmeasured after, takes being made at the end) is remembered for every track in the browser's local storage (`ui/takeOrder.ts`). Routes: `POST|DELETE /api/music/tracks/:id/takes/:file/wave` and `POST …/takes/:file/measure`, from the studio's own page and registered for an agent without a question.

### 8.13 Walk through: an act looked and listened through place by place (as-d596)

A read-only page per act (`#/walk`, `#/walk/parts/<act>?place=<id>&language=<code>`, sidebar entry
**Walk through** under Scenes) that shows what the player meets in each place, one after another. It
writes nothing: no route, no file, no setting of its own. The route's place and language are the whole
of its saved state, so a reload or Back returns to the same place, silent.

- **Places** (`walkPlaces` in `core/walk.ts`): the act's scenes in the order the game's list gives;
  when the game's list is read and empty, the act's music list (a list not yet written, or unreadable, is the page's "no places" state, not a music walk) (a place made from a track has a scene of just that
  music, `WalkPlace.sound`, and no Scene link). Portraits, items, spells, the title screen and the
  opening music are not places. A place with something missing stays.
- **Picture**: the place's image is the act's image with the scene's id. `WalkStage` shows the chosen
  take in the game's version (`useGameLook`, `gameState`), with no patches on, moving as the image's
  Movement tab moves it (`MotionStage` with the saved effects that play with no patch laid, spots and
  the slow zoom). A renderer that cannot be loaded leaves it still with an amber note; a game with no
  renderer, still with none.
- **Sound** (`useScenePlay`, the Scenes page's player): what the game plays on entering the place,
  the scene's saved mix in its first state (`playSceneOf(draftOf(scene))`), the scene's own loop when
  the mix has none. Starting is the person's (browsers refuse sound at load); after that every
  place stepped to is handed to the running playback (`update`), which fades its music in over the
  last and swaps the effects. What the page shows and plays is held at the place's first render
  (`useHeldAt`), so a change in the studio meanwhile appears at the next step and never cuts a sound.
  Leaving the page stops all sound. A step is an edit of the running scene, so an effect row
  identical in two neighbouring places goes on rather than starting again.
- **Lines**: the game does not say where a line is spoken, so a place offers the act's recorded lines
  whose text contains the place's name (`linesNaming`); with none, the act's other recorded lines,
  said so. Each press plays the next, after the last the first (`nextLine`), through `useClipPlayer`,
  and the scene dips under the voice (`createScenePlayback().duck`, `DUCK_SHARE`). A line can play
  with the place's sound stopped; stepping away stops it. A line that cannot be played stays shown
  with "Couldn’t be played" until the next press. While the act's lines are being read the cell says
  "Loading…", and when they cannot be read it says so, with why (as-lbfe), never that none is recorded.
- **The row**: a panel with a cell each for ▶, Picture, Music, Scene and the line, each thing's own
  words linking to where it is made again (the line's words to
  `#/parts/<act>/lines?line=<key>`, with its `language`: the lines page starts on All, with that
  row marked, focused and scrolled into view, whatever its status). ▶ is greyed when entering the place makes no sound
  (`somethingSounds`: no music and no effect with a clip in the first state that needs no trigger);
  an effect with no take, or whose effect, state or trigger the game no longer has, is said to be
  silent (`silentCount`).
- **Keys** (`ui/walkKeys.ts`): Space plays and stops, L plays the next line or stops the one playing;
  neither acts in a field, a dialog or menu, and Space on a button or link is that control's. ← →
  are the pager's, with its focus rules and greyed ends; the walk does not go round or on into the
  next act.

### 8.15 Meshes (as-hbbz): made and put in the game

The Meshes workspace makes the 3D meshes the game asks for, one step at a time: at each step the
person chooses a take or tries again. What a person sees, its words and its states are agreed on
epic as-hbbz and drawn in `docs/ui/as-hbbz-*.html` (journey: the pages; shared: words and states;
compare: one take above the other; sketches: a tab for each step). This section is what the parts of
that epic are built against. Built so far: the `meshes` section of the project file, the list,
manifest and lock formats ([docs/project-files.md](project-files.md), `core/meshes.ts`,
as-hbbz.3), the job that makes a stage (as-hbbz.5), Setup's row (as-hbbz.4), the Meshes pages
with the Picture and Mesh stages (as-hbbz.6, below), and words of your own and steering from a
picture take (as-hbbz.8, below), how a mesh is made (as-hbbz.9, below), and a humanoid's skeleton
and poses (as-hbbz.10, below). Turning a mesh in 3D (as-hbbz.11, below) is built
too, and so are the steps of these pages through the MCP (as-hbbz.7, below).

**The pages** (as-hbbz.6; `ui/features/meshes/`, screens `docs/ui/as-hbbz.6-*.html`). Meshes is a
side-menu entry. Its list (`GET /api/meshes`, from the same read as the project summary) has one
row per mesh with one status, the first that applies of: being made, file missing, changed since
chosen, made from another picture, in the game or mesh chosen, could not be made, picture chosen,
not chosen, none yet (`meshStatus` in `core/meshTakes.ts`). What is being made is polled apart
(`GET /api/meshes/making`), and the list is read again when the number falls. A mesh's page has the
Picture and Mesh tabs, the same pane for both: the chosen take, the one looked at beside or under
it, every take in a row, and Make. It polls while takes are being made. A mesh take's four views
are one picture, the sheet Blender renders, cut into quarters in the browser. Looking at a take not
seen before, beside the chosen one or in full screen, is told to the server, which keeps the "new"
mark across a reload. Choosing a take, on the page or through MCP, counts as looking at it, and a
chosen take is never shown as new. Which take is looked at and the count menu are not kept.

`services/meshTakes.ts` owns the takes: a board per mesh in
`content-studio/cache/mesh-boards/<id>.json` and a folder per take in
`content-studio/cache/mesh-takes/<id>/<stage>-<n>/`. The routes are `GET /api/meshes/:id`,
`POST :id/{make,retry,cancel,drop,seen,choose,unchoose,words}`, `GET :id/picture` (the chosen one) and
`GET :id/takes/:stage/:n`, `GET :id/takes/mesh/:n/model` (the take's GLB), `POST :id/settings`, and for a humanoid's poses `POST :id/poses{,/turn,/cancel,/choose,/unchoose}` and
`GET :id/poses/:n` (the take's sheet). `CONTENT_STUDIO_FAKE_MESHES=1` runs the stand-in job
with no Setup check, for trying the pages without the models.

**Words of your own** (as-hbbz.8; `core/meshWords.ts`, `services/meshEdits.ts`; screens
`docs/ui/as-hbbz.8-*.html`). `POST :id/words` takes `{ words }`, saved when the box is left and
before a Make, or `{ keep: true }`. `content-studio/meshes/edits.json` holds, per mesh, the words
and the game's words they were written over (`gameWords`, kept from the first write): when the
game's words differ from those, the page shows both and asks which to use, and the person's are
used until answered; `keep` moves `gameWords` up. Empty words, or the game's own, remove the entry.
A file that cannot be read is shown as a problem and nothing is made. Each take records the words it
was made from. The list keeps the game's words.

**Steering from a picture take** (as-hbbz.8). `make` takes `like: { take, closeness }` or
`change: { take, instruction, area? }`, for the Picture stage only, and the take records it as
`from`. The source take's concept is copied into the new take's folder as `source.png`, so dropping
the source leaves the new take whole (a failed one can then not be tried again).

- **More like this** runs the concept step from the source picture at a strength by closeness
  (`LIKE_STRENGTH`: close 0.75, similar 0.5, looser 0.26; mflux's `--image <path> <strength>`),
  with the words now in the box.
- **Change part of it** (`services/meshChange.ts`) draws the concept in place of the concept step,
  inside the same GPU turn, with the image model's patch edit (§8.7). With a mark, only pixels
  inside it change, blended at its edge; without one the whole picture may. A marked part that comes
  back as it was is recorded (`nothing`). The new take keeps the source's words. The stand-in uses a
  painter that needs no model. In the big picture, a failed take that is tried again is said to be
  waiting or being made in the picture's place until it has one; cancelled, the take being changed
  is looked at again.

The cut-out then runs as for any picture take.

**How a mesh is made** (as-hbbz.9; `core/meshSettings.ts`; screens `docs/ui/as-hbbz.9-*.html`).
The settings: height, detail (`low`, `normal`, `high`: the kind's triangles halved, as they are, or
doubled; a prop starts at `low`, 1,500 triangles, a humanoid or creature at `normal`, 6,000), for a
humanoid alone its colour texture's size (`texture`, 512 or 1024 pixels a side, starting at 512;
1024 is sharper close up and four times the memory in the game; a prop or creature is made at 512
whatever is kept or asked; as-lkbd, screens `docs/ui/as-lkbd-*.html`), colour (`picture`, or `own`: the mesh model's colours, cleaned from `mesh.glb` in place of
`coloured.glb`; the colour step still runs, so a mismatch is still refused) and facing. The line
under Colour says what the picked one does for the mesh's kind, as only a humanoid has the
picture painted on (as-jdhs).

- Height, detail, texture and colour are for new shapes. `POST :id/settings` takes all four and saves what
  is not as usual for the mesh's kind in `edits.json`, beside the words (so a prop's `normal` is
  kept and its `low` is not); the game's own height is no height of the
  person's, so an unset one follows the game's. The page saves on each change and before Make, and
  makes nothing while that fails.
- **Adjust** (`make` with `adjust: { take, height, detail, texture, colour, facing }`, one mesh take) makes a
  take with the source take's shape: its `cutout.png`, `mesh.glb`, `coloured.glb` and `solid.ply`
  are copied into the new take's folder and the job starts at `clean`, under a minute in place of
  about four (a humanoid's about a minute, as its sides are drawn again, in a turn on the GPU
  queue). The source may be dropped afterwards. A refused take, or one whose files are not on
  this computer, cannot be adjusted. The words, kind and picture are the source's; saved settings
  are not touched.
- **Facing** says where the source's front points (towards the viewer, their left, away or their
  right); the new take's `turn` is the source's plus what brings that front to the viewer
  (`FACING_TURN`, degrees counter-clockwise from above, as `normalise.py --turn` counts).
- A take records the height it was made at and, when that is not the game's, the game's
  (`gameHeight`), which is what "changed since" compares. An adjust that keeps the source's height
  keeps the source's `gameHeight`. The manifest says the height the mesh was made at; the heading
  and the list keep the game's.
- A take (and the lock) with no `texture` is 512; `--texture` gives the clean step the size, so the
  colour is baked and painted at it.
- A take (and the lock) with no `detail` was made at `normal`, whatever the kind, unlike
  `edits.json`, where none means the kind's start. Takes made before a prop started at `low` thus
  keep their meaning.

**A humanoid's poses** (as-hbbz.10; `services/meshPoses.ts`, `ui/features/meshes/PosesTab.tsx`;
screens `docs/ui/as-hbbz.10-states.html`). A humanoid's page has a third tab, open while a mesh is
chosen or in the game. Choosing a humanoid's mesh records the choice on its board, starts the poses
and opens the tab. The job's `rig` step (`blender/rig_humanoid.py`) gives a copy of the clean mesh
a skeleton, and `poses` (`blender/pose_views.py`) renders one sheet: the eight poses side by side,
a row for the front, the character's left and the back, cut up in the browser (as-31w4; screens
`docs/ui/as-31w4-*.html`).

- Meshes come with their arms at any angle, hanging to straight out, so the arm poses aim each arm
  bone at a direction rather than turning it by a fixed angle: raised out to the side and up, level
  to the front, the elbows bent toward the front, and down to 20 degrees from hanging. Arms that
  already hang closer than that are left as modelled, so they do not enter the body. The crouch
  lowers the hips by what the bent legs lifted the feet, and lays the feet flat. The sheet's
  file name carries a number that goes up when the poses are struck another way: an older sheet,
  which shows the front and the back alone (`OLD_POSE_SHEETS`), is shown until drawn again.
- **Long clothes** (as-31w4). A robe, a dress or a long skirt must not be parted into two legs.
  `core/longClothes.ts` tells it from the take's clean mesh: at most of the shins' levels (10 to
  20 % of the height) the cross-section in the middle is at least three quarters as deep, front to
  back, as at the sides. Trousers whose legs touch meet in much less, and legs that stand apart
  leave nothing in the middle. It is the only detector: nothing is stored on the take, the list and
  the page ask it (`services/meshClothes.ts`, kept while the file is unchanged), and the rig is
  told by `--long-clothes`. The rig then finds its joints as ever, and moves the leg weights of the
  cloth: left and right blend smoothly over 0.4 of the height each way, and the share that follows
  the legs runs from 0.3 at the hips through 0.8 at the knees to all of it at the ankles, the rest
  staying with the hips. The feet keep their own weights. A wide step still stretches the cloth at
  the feet, which Poses says.
- A mesh chosen into the game from poses drawn with this records `longClothes` in the lock. A
  humanoid in the game with a skeleton, long clothes and no such mark **moves the old way**
  (`movesOld`): the list and the Poses tab say "Choose again", and Poses offers it once the take's
  poses are drawn as now. Nothing in the game changes before that.
- The skeleton and the sheet are kept in the mesh take's folder, so choosing the take again shows
  them at once and dropping it throws them away. Pose jobs queue apart from the takes being made and
  wait for neither them nor the GPU.
- A mesh with an arm or foot that cannot be found is refused (the job's status 3): nothing can be
  chosen and there is no Try again. Any other failure keeps its reason, and Try again starts at the
  step that failed. Both are kept in memory until the studio restarts.
- **Choose** (`poses/choose`) writes the rigged GLB as the chosen mesh. The lock's `mesh` then
  records `takeSha`, the take's own mesh, beside `sha`, the file written, so the two can be told
  apart. **Un-choose** there takes the mesh out of the game and leaves the take chosen on the board.
  Un-choose on the Mesh tab takes back both when that take is in the game.
- A mesh in the game without a skeleton, one the game has since made a humanoid, shows its poses
  with Choose, which writes it again with its skeleton.

**A humanoid that faces the wrong way** (as-jcmp; `ui/features/meshes/FrontQuestion.tsx`; screens
`docs/ui/as-jcmp-*.html`). A mesh turned a quarter or half round is refused as if an arm were
missing, so a refusal for an arm (`armsMissing`; not one for a foot) asks on Poses which side is
the front. The four sides are drawn in the browser from the take's GLB as it is turned
(`turn/sides.ts`), since the sheet of views has no Right side; with no WebGL2 the sheet's stills
stand in and Right is blank.

- `POST :id/poses/turn { n, facing }` makes an adjusted take (above) with the source's height,
  detail, texture and colour, turned so that the side pressed faces the viewer. It waits behind any take
  being made, of this mesh too; a second turn of the same take while one runs is refused. Only the chosen take can be
  turned; any other is refused.
- Made, the new take is chosen and its poses are started in the same change of the board, so no
  read sees it chosen without them, but only while the take turned is still the chosen one. A mesh
  chosen meanwhile keeps the choice, and the turned take joins the row.
- The turn, the skeleton and the poses are shown as one piece of work. The page's view says the
  turn of the chosen take (`turning`), and the poses say which take they were turned from
  (`turnedFrom`), both kept in memory like every take under way. Cancel while it turns is the mesh
  takes' cancel; afterwards it cancels only the poses. A failed turn leaves the first take chosen,
  and Try again is the takes' retry, which makes the same turn.

**Turning a mesh** (as-hbbz.11; `ui/features/meshes/turn/`; screens `docs/ui/as-hbbz.11-*.html`).
Full screen on the Mesh tab draws the take's GLB with WebGL2: the clean mesh, or for a refused take
the uncoloured one, the same choice its sheet of views makes. Nothing is written.

- The page draws as the sheet was rendered, so the 3D picture takes the still's place without a
  jump: an orthographic camera framed as `blender/render_views.py` frames it, at its four views
  (`core/meshTurn.ts`), and the same light (below). No 3D library is used.
- `core/glb.ts` reads what Blender and the mesh maker write: triangles with normals, one picture.
- A mesh got ready is kept while the page is open; a take's number is never used again. A file that
  cannot be read, or a browser with no WebGL2, leaves the still views and says why.

**Watching a mesh move** (`ui/features/meshes/motion/`, `core/meshMotion.ts`). Poses has **Watch
it move** (M) once a take's poses are drawn: the take with its skeleton fills the screen and plays
one of ten stock movements (standing, walking, running, sprinting, a sword blow, a punch, a spell,
being hit, rolling, falling), turned and zoomed as in full screen on Mesh. Nothing is written and
nothing is made: it is drawn in the browser from the rigged GLB (`GET :id/poses/:n/model`).

- The movements are the studio's own, to show how a mesh bends; the game plays its own, and the
  screen says so. They come from Quaternius's Universal Animation Library (Standard, CC0), which is
  not kept here: `bun scripts/motions.ts <its GLB>` writes `core/stockMotions.json`.
- They are kept apart from any skeleton. For each of the rig's bones and each frame (30 a second)
  the file holds the bone's turn in the world from where it rests in the library, and where the
  hips are. `createMover` lays each arm and leg bone of the mesh the way the library's rests (the
  shortest turn; a shoulder is left as it is), then applies the frame's turn, so a mesh whose arms
  hang and one whose arms are out move alike. The hips move by the mesh's own hip height over the
  library's. Feet are not held to the ground.
- `parseRig` in `core/glb.ts` reads the bones, their rest and each corner's four weights. The
  corners are moved on the processor each frame and written over the renderer's buffers (`move`),
  so the shader and the light are those of full screen. A movement that does not go round rests
  0.7 s at its end and starts again.
- The mesh is read each time the screen opens and starts a little zoomed in; a fall seen from the
  side needs zooming out. A file that cannot be read or drawn says so with Try again; a browser
  with no WebGL2 says so.

**The light and the views of a mesh** (as-oawe; screens `docs/ui/as-oawe-*.html`). One daylight
for every game, nothing of it read from the game: a sun 55° up and 30° left of where the mesh is
looked at from, which comes round with it (and, seen from below, tilts down with the camera, so the
side facing the person is always lit), over an even fill of sRGB grey 0.62 at 0.6. A surface shows
`colour × (fill + max(0, n·sun)) + 0.01`, linear, stored as sRGB: no highlight and no tone
mapping. The numbers are `LIGHT` in `core/meshTurn.ts`, used by the page's shader, and the
constants of `blender/sheet.py`, which makes every material an emission of that formula and renders
with Eevee; a test holds the two together. The agreed drawing's pictures, made in Godot, are within
a few levels of it. The views are Front, Left and Back, level, and Three-quarter, 35° round and 45°
above; the row of takes shows the last. A mesh with no material is grey 0.8.

- **Sheets drawn in an older light** are told by their names (`OLD_SHEETS` in `meshJob.ts`):
  the number in a sheet's name goes up when it is drawn another way. They are shown until the new
  one is there. The page asks for them to be drawn again when a mesh is opened
  (`POST /api/meshes/:id/redraw`), and for the take looked at to go first.
- `services/meshRedraw.ts` draws one take at a time (its views, and a humanoid's poses, before
  which a take with long clothes is given its skeleton again in `work/rigged.glb`), apart from
  the takes being made and without the GPU's queue, with Blender run on the same scripts
  (`MeshJobs.draw`). A sheet is drawn in `content-studio/cache/mesh-redraw/` and moved into the
  take's folder whole, so a take dropped meanwhile gets nothing. Nothing else of a take changes.
- What could not be drawn is kept in memory, named on the page with Try again, and tried again
  when the mesh is next opened. The page asks for the mesh each second while drawing.

**Meshes through the MCP** (as-hbbz.7; §9). `MESH_ACTIONS` (`src/server/mcpActionsMeshes.ts`) is one
entry per change route of the Meshes pages, Refresh from the game included. An agent reads the list
(`GET /api/meshes`), what is being made (`/making`) and a mesh's page (`/:id`), which carries the
progress of its takes, and fetches the chosen picture, a take's picture or sheet of Views, and the
sheet of Poses. The mesh file is not handed over: `studio_fetch` answers pictures and sounds. The
steps go to the pages' routes, so the refusals are theirs. Drop and both Un-choose steps need
`confirmed: true` every time, though the page asks only in some states and not for Drop: no take is
deleted unconfirmed (as-uxzq), and the registry cannot see the state. Nothing else asks, and nothing
here spends credit. The un-choose question says what that stage would lose.

**The resource.** One list for the whole game, `[{ id, title?, text, kind, height }]`: `text` is the
words for the subject, `kind` is `prop`, `humanoid` or `creature`, `height` is in metres. It is read
only, written by `refresh.shared` (§5), and read entry by entry as the effects list is (§8.9). The
words carry whatever the game wants of the look; there is no style of the studio's own for meshes.
Words a person writes over the game's (part 3) are the studio's, in
`content-studio/meshes/edits.json` with the game's words they were written over (`gameWords`), as
the effects' descriptions are (§8.9); the **words in use** are those, else the game's. A `meshes`
section of the project file names the list (`from.shared`), the folder chosen meshes are written to
(`clips`, as the other media call theirs) and the `manifest`. No `{part}` or `{language}` in any of
them.

**Stages.** Each is a board of takes on the shared take engine (§4), and a later stage is made from
a take chosen in the one before.

| Stage   | Made from                            | Steps of the job                  | Choosing                                             |
| ------- | ------------------------------------ | --------------------------------- | ---------------------------------------------------- |
| Picture | the words, the kind, a seed          | concept, cutout                   | opens Mesh; nothing is made until Make               |
| Mesh    | the chosen picture, a seed, settings | mesh, colour, solid, clean, views | prop, creature: into the game; humanoid: opens Poses |
| Poses   | the chosen mesh (humanoids only)     | rig, poses                        | into the game                                        |

- **Picture.** The studio puts the words in use in a fixed framing of its own by kind (the whole
  subject from the front on plain white; a humanoid with a face, both arms held down and out, away
  from the body, hands empty: without the face named, the model draws a blank-headed mannequin
  once the arms are held out). The concept is made
  with FLUX.2 klein through mflux (§12 decision 8), and the cut-out makes the white transparent with
  no model. White clothing runs into the white backdrop with no more than a faint step between
  them, so the cut-out grows the background from the whitest points at the edge and the subject
  from everything that is not near-white, and lets them meet where the brightness steps (a step
  counting for more the nearer it is to white). The subject keeps what it reached only where that
  ends in a sharp step, so a soft shadow's rim does not count, and by the soles the shadow is
  background as it is. White with no outline at all against the backdrop is still lost. The
  cut-out is what the mesh is made from: the mesh model's own background remover is
  licensed for non-commercial use only and is never loaded.
- **Mesh.** TRELLIS.2 through its Mac port shapes the mesh, reading the picture through DINOv3
  (gated, under its own licence, which the lock records and Setup checks, as-hbbz.4); colour carries
  the picture's colours over to it (from the places where the two meet, leaving out where a dark
  texel falls on a far lighter pixel: the mesh never meets its picture to the pixel, and a dark
  band would otherwise come out pale, as-w8p7); solid closes it (with the narrowest closing of its gaps that fills the inside: the first
  whose volume reaches nine tenths of the most any closing gives, and after which no wider one
  fills more of the inside than a fiftieth of that volume at one step. A broad figure whose
  belly alone stayed hollow passed the first test, and came out of the cleaning as a crumpled
  shard. What a wider closing merely joins, such as the slot between two legs, is not counted
  as filling, so close limbs are not closed wider for it. Neither volume tells of a hollow part
  smaller than that fiftieth, a hand, or of one open as wide as it is hollow, a sleeve at the wrist,
  since closing it is joining it. So those are filled by themselves, without closing anything else
  wider: where a wider closing fills 64 or more voxels, lying together, that are shut in (a
  straight walk from each meets the surface in at least 24 of the 26 directions to a neighbour),
  they are added to the solid, with the way out as far as that closing reaches. Each such space is
  judged whole, and only added where its walls are thin, with open air (neither shut in nor filled
  by the closing that fills it) in at least a quarter of what lies within 5 voxels around: a well
  or a tunnel in a solid part stays open, while a thin-walled cup narrow enough for a closing to
  fill it is filled. The slot between two close limbs is open both ways along it and is left. A
  hollow that has three ways out or more from most of it can still pass, and one that is
  too wide for any closing, or flares, may be left or filled only in part. The surface is sampled the same way every time, so a mesh
  gives the same solid every time), and drops the
  thin scraps of ground the mesh
  model draws just above the ground beside a foot (columns of the lowest 6 layers that are at most
  3 thick, do not rest on the lowest and do not go on above them, where those that lie together
  cover at most a fifth of what the mesh covers from above, so a low table keeps its top, and
  where no more comes loose from the mesh than is dropped, so a low bar that joins two parts
  stays); Blender cleans it (triangle
  budget by kind, colour baked, standing on the ground, the list's height) and renders the four
  views. The cleaned mesh's normals are written so that each corner faces as the faces around it
  do, a broad one counting for more (`even_normals` in `normalise.py`, as-d2qq): Blender's own
  smooth normals weigh a narrow face at an edge as much as the flat face beside it, which showed
  as blotches, in the views and in the game alike. The skeleton and the painting carry them
  through; a take made before this keeps its blotches until it is made again. The clean step's
  texture layout keeps parts of the surface off each other's texture: the
  pieces the projection cuts are unfolded, and a piece that still lies on another part's texture
  (a hip under a hand, which then took the hand's colour) is cut loose and unfolded again, up to
  four times; its last line counts the faces still found sharing (the search is coarse, so
  0 means none found). A humanoid's cleaned mesh is then painted all round in the same step
  (`PAINTED` in `make_mesh.py` names the kinds; `PAINTED_KINDS` in `services/meshJob.ts` must
  name the same, which a test holds it to). Colour carries over only the picture's colours, so
  what the picture draws (a seam, a pocket, a face) is laid on the mesh; and since the picture
  shows the front alone, the other sides are drawn for it. Painted from the one picture, a mesh
  had a sharp front against plain sides and a plain back, which from any other side looked worse
  than no painting. Four commands follow the cleaning:
  - `blender/render_sides.py` renders the cleaned mesh flat, with no light, from its front, its
    right side, its back and its left side (`work/side_<degrees>.png`).
  - `sides_to_draw.py` bends the mesh's own cut-out picture onto the front render
    (`work/bent.png`): the two are laid on each other by their outlines' boxes and then by a
    smoothed flow between them (scikit-image's TV-L1, twice, at half size), since a generated
    mesh is never quite its picture's shape and a face has to land on the mesh's face. The three
    other renders are cleaned of speckles and thin lines, and each colour in them is moved to the
    colour the bent picture shows where the front render has it. The four are laid side by side
    on one sheet of 2048 by 1024 (`work/sides_start.png`), each as wide as its figure needs.
    When the bent picture shares less than 0.85 of the front render's outline, no sheet is laid
    out: it leaves `work/paint.json` saying nothing was painted, prints that, and the step ends
    there with success (`run_step` in `make_mesh.py` stops at that report), so the picture model
    is not run for a painter that would paint nothing.
  - The picture model (FLUX.2 klein 4B) draws over the whole sheet in one go
    (`work/sides_drawn.png`; 8 steps, half of the start picture kept, the mesh's seed): drawn
    together, the sides get the front's hair, skin and clothes. Its words name no subject, as the
    sheet shows it. This is why a humanoid's clean step waits its turn on the GPU queue
    (`runsAModel`), with the workers that hold the graphics chip's memory closed first; it takes
    some 30 s and about 32 GB with mflux's cache held to 4 GB.
  - `paint_all_round.py` paints the four pictures on the mesh. Each drawn side is shown only
    where its render shows the mesh and takes its broad colours from the sheet it was drawn over
    (the model drifts in colour), keeping what it draws. Each picture lies where its render
    does, so a point of the mesh is found in it by the render's camera. A picture paints the
    points nearest to the eye that face it, counting for more the more squarely it sees them
    (the way the surface looks is rounded over the faces' edges, or each face's edge would
    show), and the mesh's own picture counts for three drawn ones. Where one part stands in
    front of another (a hand before the hip) a picture paints neither near the edge between
    them, as its edge is seldom where the mesh's is. What no picture paints (the crown of a
    head, under an arm) takes the middle colour of the painted points nearest to it on the mesh.
    The shape is never touched.

  What the four commands hand to one another (`Step.between`) is removed before the step, as
  its outputs are: the picture model writes beside a file that is there, not over it, and an
  earlier cleaning's sheet would be painted on. Sides that were not drawn stop the step. The
  white a drawn side leaves inside its render's outline counts as ground and is not painted,
  unless the place was pale before it was drawn over (a white shirt). Cleaning is timed, and
  guessed, apart for a mesh that is painted (`mesh-clean-painted` in `core/takeTimes.ts`, guessed
  47 s) and one that is not (`mesh-clean`, 5 s), by the take's kind and colour (`paintsMesh`). A
  cleaning that was to paint and painted nothing is not timed: it drew no sides.
  A drawn side that shares less than 0.8 of its render's outline is left out, and a bent picture
  that does not fit the front leaves the mesh unpainted (above): the program prints that and it
  is no failure. Blender not finishing is still said as such: the painting is not
  run on a mesh that was never written.
  The take says what was not painted (as-je59; screens `docs/ui/as-je59-*.html`). The painting
  leaves `work/paint.json` (`{"unpainted": "all"}`, or the drawn sides left out of `left`,
  `right` and `back`, none when painted all round; the mesh's own sides, 270 degrees being
  `left`, the side the Left view shows), a file of the clean step (`STEP_FILES`), removed before
  it runs again. The studio keeps it as `unpainted` on the take on the board; an adjusted take
  has its own. Nothing is said of a take with no or an unreadable report, among them every take
  made before this. The Mesh tab says it beside the take's name, under its views (with why), in
  the row ("Not painted" or "Partly painted") and in full screen; the take can be chosen like
  any other.
  A prop and a creature are not painted: a prop's picture shows it from above and with depth,
  and a hoop came out broken where a painting from its one picture ended; a creature was not
  tried. A mesh made with its own colours is not painted either. The picture's light and shadow
  are painted with
  it. A prop takes
  about four minutes on the development Mac, nearly all in the mesh step.

- **A mesh that does not match its picture** is refused by the colour step. That is a result, not a
  failure, and the step says which it is (its own exit code, not its message): a mesh that does not
  line up, or one the picture shows too little of, is refused; anything else that stops it has
  failed. For a refusal the job renders the views of the uncoloured mesh, and the take stays on the
  board as "Does not match its picture", to be looked at or dropped, never chosen.
- **Poses.** The skeleton is added to the chosen mesh and rendered in the pose views. It has no
  seed, so trying again means another mesh take. A creature gets no skeleton.

**Setup's Meshes row** (as-hbbz.4; `core/meshSetup.ts`, `services/meshSetup.ts`; screens
`docs/ui/as-hbbz.4-*.html`), after Image models. With no `meshes` section it is grey "Not used",
and on a computer other than a Mac with Apple silicon grey "Not yet", with nothing probed. Else
it is Ready in one sentence, or a problem that lists every thing, ticked or with its numbered
steps: uv (only while missing), Blender (`blender --version`, 5.3 or newer), the mesh maker, the
mesh model, the picture reader and the picture model (the Image models row's FLUX.2 klein, and
`mflux-generate-flux2`). The **mesh maker** is the TRELLIS.2 Mac port in `$TRELLIS_MAC`, else
`trellis-mac` beside the game's folder (outside the project, as the models' caches are: the studio
only reads it). It must be a git checkout at the pinned commit (`MESH_MAKER_COMMIT`), and set up
all the way: its `.venv` and stubs, the five packages of its fast parts, and the old
`rope_embeddings` call gone from its picture reader. Its own `setup.sh` reports success with the fast
parts unbuilt (they need C++20 and Eigen) and that call unchanged, so the steps fix both after it.
The mesh model and the picture reader are judged in the Hugging Face cache by the files the mesh
maker loads (`MESH_MODEL_REPOS`, `PICTURE_READER`). Having the gated reader proves permission, so
Hugging Face is never asked. Nothing is installed or saved. `worker/mesh/make_mesh.py` looks for
the port beside the studio's repository instead, so whatever runs the job hands it the folder found
here as `TRELLIS_MAC`.

**The job.** One interface in `src/services/` (`MeshJobs` in `meshJob.ts`, as-hbbz.5):
`run(request, { signal, onProgress })` makes a stage of a mesh in the take's own folder (the words
for a picture, the chosen cut-out for a mesh, the chosen GLB for the poses; a seed but for the
poses; later the words of part 3, the take to steer from, and the settings of part 4), says as each
step starts and ends, and ends with the take's files, with a refusal (the files it has and the
reason), with a failure (the step and the reason) or cancelled. `from` starts again at a step. The
stand-in (`meshJobFake.ts`) is the same job with steps that write their files at once. The step
logic and the Python programs are in `worker/mesh/`; the Blender scripts are in `blender/`, a
folder of their own with the GPL licence, and run as separate programs. The real job runs each step
as one process, `worker/mesh/make_mesh.py --only <step>`, in a process group of its own, so a
cancel (or a step past an hour) kills what is running and everything it started, and no model stays
in memory between steps. The program ends with 0 (done), 3 (the colour step refused the mesh) or 1
(failed), and the last line of its errors says why; a Blender that was ended before its script was
done (a signal, a crash, an interrupt: it gives no reason of its own) is said as "Blender closed
before it was done.", never as the last line it logged. The same program without `--only` makes one mesh
by hand, from the words to the views (and a humanoid's rig), and writes nothing outside the folder
it is given (`worker/mesh/README.md`).

- **One at a time.** Mesh jobs run one after another; the concept and mesh steps, and a humanoid's clean step, also wait their
  turn on the GPU queue (§8.8), with the workers that hold its memory closed first, so a take behind
  other work says "Waiting for another take to finish": a job with no step begun is waiting. The
  line that names what is using the chip does not name a mesh job yet.
- **Progress** is polled like every job (§9). A mesh take shows the five parts the journey draws:
  "Picture cut out" (ticked from the start: the cut-out is the chosen picture), "Shaping the mesh"
  (mesh), "Colouring it" (colour), "Cleaning it up" (solid, clean) and "Taking its views" (views).
  The time left comes from how long each step has taken on this computer
  (`content-studio/cache/take-times.json`), with built-in figures before there are any.
- **Leaving the page** does not stop it: jobs are kept in memory as other takes are, surviving a
  `--dev` reload and not a restart. A job begun after a reload runs the reloaded code: of the
  workers that hold a model only the processes are kept across a reload (`services/keptWorkers.ts`),
  so a model is not loaded again and what puts a request to it is built anew, with the queues and
  what is waiting or being made kept. The line worker itself (`services/lineWorker.ts`) and what it
  was first made with (command, time limit, environment, messages) run as they were until a restart. A poses job that ends as done without its sheet has failed, and says so.
- **Cancel** removes the unfinished take and its files; takes already made stay. A step that fails
  leaves "Could not be made" with its reason and Try again, which starts again at the step that
  failed, with the same seed and the files already made, so a late failure does not shape the mesh
  again.

**Takes** are in `content-studio/cache/`: a board per mesh with its picture and mesh takes, and a
folder per take holding every file its steps made, the generated mesh and the solid included. A
later job can then start from a later step, so a changed height or detail (part 4) need not shape
the mesh again, and part 6 can turn the take's GLB in 3D. Numbers are never reused. Drop removes the
take and its folder; a chosen take cannot be dropped. A folder that neither a board lists nor memory
holds a waiting, running or failed take for (a job the studio was stopped in) is removed at start.

**What is kept in the game's repository.**

- The chosen picture: `content-studio/meshes/pictures/<id>.png`, committed, so a teammate and a
  cleared cache still have what the mesh was made from. It is the studio's file, not the game's.
- The chosen mesh: `<clips>/<id>.glb`, one file, the rigged one for a humanoid.
- The manifest the game reads: `{ "<id>": { "file", "kind", "height" } }`.
- The lock, `content-studio/meshes/lock.json`, one entry per mesh on a line in id order: `picture`
  (the chosen picture: take, seed, words, kind, the whole prompt sent, models and licences,
  checksum) and `mesh` (what is in the game: take, seed, the picture's take and checksum, the words
  and kind of that picture, the height, the other settings, models and licences, the checksums of
  the files written). It is the game's record of where the mesh came from.

Choosing a mesh into the game writes the GLB through a hidden temporary file renamed in, then the
manifest, the lock last, and a failed write puts back what was changed, as for sound effects
(§8.10). Un-choose asks first and takes the manifest entry, the file and the lock's `mesh` out; the
take stays.

Choosing a picture writes its file the same way and then the lock's `picture`. Choosing another
replaces both. Un-choosing it asks nothing, takes both out and keeps the take. A mesh already in the
game stays there, with no notice about the picture until one is chosen. The Mesh tab still opens
whenever a mesh is chosen or it holds takes, ones being made or failed ones, with only Make off;
with none of these it is dimmed again ("Choose a picture first").

**The record names the mesh's own picture** (as-015l). Putting a mesh in the game, choosing it again
included, also chooses the picture it was made from: the picture file and the lock's `picture` are
written with it, and put back with it if a write fails. That picture's prompt, seed and models are
kept with its take alone, so when the take is dropped, or its file is not on this computer, the mesh
is chosen all the same and the chosen picture stays. A humanoid's choice waiting for its poses
changes neither.

A humanoid's mesh chosen but not yet through Poses is noted on its board alone: what is in the game
stays until a choice in Poses replaces it, is still counted and marked as in the game, and cannot be
dropped. The kind the game lists now decides where a choice goes, not the kind the take was made
as. Choosing the take already in the game, for a humanoid too, ends the waiting choice and writes
its file again.

**The studio runs no game engine.** It writes the GLB and the manifest and nothing else. Importing
the file, its import settings and a humanoid's bone map are the game's, done by the game's own
tools. So the batch command has no `import` or `bones` step, and no `lock` step: the lock above is the
studio's.

**What is compared** (the out-of-date notices, §4). Nothing is made again by itself.

- A take's picture inputs are the words and the kind; a mesh's are its picture, the height, the kind
  and the settings. A take says "The game has changed this since the take was made." when the game's
  words, kind or height are no longer what they were when the take was made. Each take keeps the
  game's words of that moment, on the board and in both parts of the lock, also when it was made
  from the person's own. The person's own rewording is not a change by the game. The agreed sentence
  names no old and new value: an exception to §4's rule.
- A mesh made from another picture than the chosen one says "Made from picture 2, not the chosen
  picture 3.": after another picture is chosen over it, or when its own could not be chosen with it.
- Either way the mesh stays in the game until another is chosen. Neither a new model nor a new
  version of a step marks anything: the lock records what was used.

## 9. Server API

**When a takes page asks again** (as-eo97). The takes view of music, of sound effects and of images each says `busy`: whether anything is still running for those takes. The service sets it from the same read that builds the view: takes waiting or being made, and the background jobs on the takes (music's measuring, sound effects' comparing, images' checking and bringing to the game's look). One rule, `takesPoll` in `src/ui/api/takeHooks.ts`, reads the takes again each second while it is true. A new background job on takes is added to the service's `busy`; the page needs no change. The patches and fine-tunes queries, the list status queries and Make all have their own conditions.

Every route is in `src/server/routes/`, one file per medium (`narration`, `music`, `images`, `meshes`, `effects`, `scenes`, `setup`), composed in `startServer`; what they share is built once in `context.ts`. The take actions of music and of sound effects (list, make, serve, drop, fades, choose, trim, un-choose, accept, stop) are declared once, in `src/server/takeRoutes.ts` (`takeRoutes(c, { base, service, bodies })`), and their client hooks once, in `src/ui/api/takeHooks.ts` (`takeActions`, `useTakeAction`); each medium's file instantiates them and keeps its own extras (music's move and remove). Make all, its batch, Close and Stop all, which music, sound effects and images all have, are declared once in `src/server/makeAllRoutes.ts` (`makeAllRoutes(c, { base, stop, service, body?, stopRefuses? })`) and `src/ui/api/batchHooks.ts` (`useBatch`, `useMakeAllRequest`, `useStopAllRequest`, over a `MakeAllMedium`; the server's is `MakeAllRoutesMedium`). A file served as it is goes through `fileResponse` in `shared.ts`. Images share the part that goes by the image id alone (`takeListRoutes`: list, make, un-choose, accept, stop, and the same four client hooks on `useTakeAction`, with `alsoStale` naming the patches and fine-tunes queries); their numbered takes (choose, drop, serve, game, seen), patches and fine-tunes differ in shape and keep their own routes and hooks beside them. Tests follow the same split (`src/server/<medium>.test.ts`, with `test-support.ts`), and the client's hooks are in `src/ui/api/<medium>.ts`, so a change to one medium touches that medium's files; a new rule of the stylesheet goes at the end of its feature's section, nothing follows the line that ends the sections, and a rule with a class that only one section's folders of `ui/features/` name stands in that section and nowhere else, above the sections or in another (`styles.test.ts` reads the UI's sources for this, so a component's classes belong to the folder it is in, even where another feature draws it). Changes (POST, PUT, PATCH, DELETE) are taken only from
the studio's own page (§2). A running job's progress is polled (`GET /api/parts/:part/jobs/latest`,
`GET /api/jobs/:id`); nothing is pushed to the page, and the UI reads the project again when its
window regains focus.

**Opening a project (as-4nhv; `docs/ui/as-4nhv-states.html`, `core/opening.ts`).** The page's first read of the project is `GET /api/project/opening`: newline-delimited JSON, first the `plan` (name, part label, number of languages, and the steps the project has, each with the number of acts it is read in), then an `at` before each step and act (`done` acts loaded so far, the act being read, and the dialog's language, by its English name as the agreed words have it, in a project with several), and last `loaded` with what `GET /api/project` answers. `loadWorkspace` reports them as it reads, in its own order (characters, dialog a language at a time, music, images, sound effects, scenes); the images are read a list at a time, everything about an act's images before the next, so its count moves when the work is done. A step that throws ends the stream with `failed` (the step, the act, the cause without its error code, and the file) (`services/opening.ts`). A clips folder that cannot be read is one: the music and sound effects loaders list theirs, and `loadWorkspace` lists the images one for that alone (as-78d0), since the images' status comes from the lock and nothing else would notice; a file that only has a mistake is a problem in the summary, as before. The page (`ui/api/openingProject.ts`, `ui/components/OpeningView.tsx`) keeps the state under its own query key and draws the checklist after half a second; each step is an equal share of the bar, filled by its acts. A failed step waits for Try again (no retry, no read on focus), and an answer cut off is a studio that stopped. Every later read of an open project is `GET /api/project`.

**A read that fails on the disk (as-5ior; `docs/ui/as-5ior-*.html`).** One place on each side. The server's catch-all (`server/index.ts`) answers any route that throws with 500 and `{ error: { cause, file? } }` (`readFailure`, worded as a failed step of the opening is; a refused write keeps its own sentence), so no route catches for itself and `server/readFailed.test.ts` calls every read route of a project whose folders cannot be read. On the page, `getJson` (`ui/api/core.ts`) is the one reader of such an answer (`ReadFailed`; a 409 is an answer that says why in its body), and with no cause it says "The studio gave no reason. The terminal it runs in may say more.", never a route or a status. Where a page or panel has room it shows the amber box (`ReadFailedBox` in `ui/components/ReadFailedNotice.tsx`; `Read` draws a query with it): "… could not be read" in place of the content, or "… could not be read again" above what an earlier read gave. In a row, a table cell, under a take or in a window it is one red line (`ReadFailedLine`, `LinesUnread`). A box over shown content that names the same folder as the project's own box ("The project could not be read again") is left to that one, and a stopped studio is its one line, not a box. The box and line go by themselves at the next read that works: coming back to the window counts (`ui/windowFocus.ts`: the tab becoming visible or the window getting focus), and the queries that do not read on focus do while they are in error. Planning (`GET /api/parts/:part/plan`) with a voice check reads the whole project, so any of its clips folders can stop it; a generation job that fails this way is said under the Generate button (as-gpig). Nothing is written. A read never calls what it may not read damaged, empty or not there: the takes boards and folders, the spending record, an audition, designs, ruled-out voices, what Whisper heard, a line's takes and the voices added on ElevenLabs are checked first (`assertReadable`, `assertFolderReadable` in `services/files.ts`), so none of them is written over either. The project file is checked before every read of the API (`needsProjectFile` in `server/context.ts`), so an open page keeps what it shows; the opening and a change still say it in their own words. A picture there is no permission to read is never said to be missing (as-8tt5): the views of an image check the chosen take's picture first, as does a patch for the picture of the image it is to look like (`assertPictureReadable` in `services/chosenPicture.ts`), and the Images lists say nothing of the look of an image whose takes folder or chosen picture may not be read (`picturesUnreadable`): no look notice, no Old look mark and nothing for Bring all. Named areas and Movement show the box of a failed takes or patches read (as-7ddx; `usePicturesUnread` in `ui/features/images/GameLook.tsx`): in the tab's place when nothing was read before, or when a picture on show then fails to load, so no empty box stands and no un-choosing is advised; otherwise above what was read. Movement's picture comes from the takes, so a failed patches read alone never takes its tab's place. A picture that fails to load reads both again, to say why at once; failed pictures are asked for again when a read works again. Everywhere else a file that may not be read is listed by name among the problems, as `readJson` reports it, and a save refused for it says why. A file or folder there is no permission for is said as "permission denied" everywhere, never the system's code (as-t4pf; `unreadMessage` and `errorText` in `core/failure.ts`): a problem's message is those two words alone beside the file, and any other error's message goes through `errorText`. A stopped studio is said over shown content on the pages that emptied for it (Audition, a character's page, the planning panel, Spending, Changes, Setup, Settings); elsewhere the next action says it.

**An action that fails on the disk (as-xiai).** `fetchStudio` (`ui/api/core.ts`) reads the same 500 for every change: where it names a file it throws `ActionFailed` (`ui/studioStopped.ts`), whose message is the file and why (`content-studio/cache/auditions: permission denied`; a refused write its own sentence), so no action shows a status code. A page that says a failed action in words of its own says them through `orStudioStopped`, `unlessStopped`, `notStartedLine` or `stopFailedLine`, which add that message when the words do not already hold it. Two answers to a change would not name it on their own, and `nameUnreadable` (`server/unreadable.ts`, on every change route) does: a 404 while one of the game's lists the route looks things up in may not be read becomes that list's 500, and a take's 409 with problems and no line of its own is given one. A refusal for a lock, manifest, style or mix that may not be read adds the file and why (`unread` in `services/files.ts`), and a trim of an unreadable take fails as any read does.

**The MCP endpoint (as-8e1z.1).** `POST /mcp` (`src/server/mcp.ts`) is the studio's MCP server for an AI agent: stateless Streamable HTTP, JSON-RPC 2.0 written by hand (`initialize`, `ping`, `tools/list`, `tools/call`, batches; `GET` and `DELETE` answer 405). Its read tools are: `studio_pages` lists what can be read, by the page of the web UI that shows it; `studio_read { path }` answers the JSON a page's GET route answers; `studio_fetch { path }` answers an image or a sound as an MCP `image` or `audio` block, so the agent can look at and listen to it. For a sound it also adds a text block before the audio (as-amma): its length and loudness in LUFS (`measureSound` in `services/audio.ts`, ffmpeg on a temporary copy outside the project), and for the Narration page's sounds (line clips, originals, takes, cleaned copies, audition takes) the words Whisper heard on the decoded WAV, in the `?language=` of the path (`soundFacts` in `services/soundFacts.ts`; the project's `whisperModel`, the shared transcriber, nothing when `generate.transcriber` is "none", said in words). The audio block exists for a client that can hear; the text is for one that cannot. A sound that cannot be measured is said so in that block, in one plain line (`Could not measure it: the file is not audio ffmpeg can read.` for bytes ffmpeg cannot decode, never ffmpeg's log; as-4mgn), and the file is still handed over. A scene is fetchable as a sound too (as-8e1z.7): `GET /api/scenes/:part/:id/mix` (`?state=` a sound state, the scene's first when absent) renders one minute of the saved mix as a WAV (`renderScene` in `services/sceneLoudness.ts`, `ffmpegSceneRender` in `sceneAudio.ts`): the same parts and the same minute the measure takes (`planScene`), ending in the plain mix with no loudnorm, so its LUFS is the figure the Scenes page shows (padded with silence to the full minute when nothing loops; 16-bit, so a mix summing past full scale clips in the file though not in the measure). It renders into a temporary file outside the project and writes nothing; 404 for no such scene, 400 for a state it lacks (naming its states), 409 when nothing plays. When the mix leaves parts out (an effect that would play in the asked state with no take chosen or no file, a music track likewise), the route says so in an `x-studio-without` header and `studio_fetch` adds a text line after the facts, `Left out of this mix: rain in storm, which has no take chosen.`, in the Scenes page's own phrases (`planScene` with the asked state; as-whz4). The Scenes page does not use it. What may be read is `READABLE` in `src/server/mcpReadable.ts`, one entry per GET route of the API with its page, and a test holds it to the route table (`studioRoutes` in `index.ts`), so a new GET route is classified before it passes. The tools call the studio's own GET routes over the loopback, so an agent sees exactly what the UI gets, through the same Host check and handlers; they write nothing. Origin: an MCP client is no browser and sends none, so `/mcp` is the one POST accepted without it; a browser always sends an Origin on a cross-site POST, and one that is not the studio's own is refused (403), so no web page can reach it, and the steps `studio_act` does (below) are out of a page's reach. `bin/content-studio.ts` prints the command that connects an agent (`claude mcp add --transport http content-studio <url>/mcp`). The area children of as-8e1z add `studio_act`, which does things. A route's body is written once, as the zod schema the route checks it with, and the texts about it are made from that schema (`core/bodyText.ts`; as-i828): the shape, `{ count, model? } or { retry }`, and `Allowed: <field> is <type> …`, with choices, number ranges, what lies inside, the value used when a field is left out, and the words a schema cannot say, written on the schema's field or body with `.meta({ description })` (what `null` does, where `was` is read; the five model saves' ids in `core/modelBodies.ts`). An action in the registry names its route's schema as its `body`, which `studio_pages` shows as `<shape>. Allowed: …`; the one route that takes a form (clone-voice) has its words instead. A body a route refuses answers `expected <shape>: <path>: <problem>. Allowed: …` (`badBody` in `shared.ts`), so an agent corrects it at once; a test sends every action with a schema a body that does not fit and holds the answer to the registry's schema. A well-formed body naming a model id the studio does not know answers 409 with the model save's `Allowed: …` sentence at the end of its problem (as-f9yt).

**No clip is deleted unconfirmed (as-uxzq).** An entry's `confirm` is the line the refusal names, or a `ConditionalConfirm` for a step that asks only for some bodies: `when`, which `studio_pages` shows as its `confirm`, and `line(body)`, null for a call that goes ahead (`confirmLine` in `mcpActions.ts` resolves both). `mcpActions.test.ts` holds the registry to it: every step either carries `confirm` or is in that test's list of steps that ask nothing, because removing a clip or take is not what they do, so a new step fails until it is one or the other. The list names the side effects that drop takes without a question, as their pages do (a brief save and using a fine-tune).

**Open pages follow an agent (as-a3qu).** Each step `studio_act` does that the route accepted adds one to `agentChanges.count` (in the route context, in memory, from 0 at start), which `GET /api/agent-changes` answers as `{ count }` (listed in `NOT_READABLE`: page plumbing, no state). The app calls `useAgentChanges` (`followAgentChanges` in `src/ui/api/core.ts`) once, so every page is covered: it polls that route every 2 s (skipped while the tab is hidden) and, when the count differs from the last one seen, invalidates every query (but the Fish credit, whose read calls Fish and which only spending changes) so the open page reads its state again. Nothing new shows on screen; a refused or failed step counts nothing. Changes by other means (a second tab, the disk) are not followed.

Takes are cached in `content-studio/cache/takes/<key>.mp3`, the key a hash of the take's model (the audition model on the board, the free one for the cast voice's page take and tries, ElevenLabs' audition model for an ElevenLabs voice's, with its voice settings), voice,
spoken phrase and settings, so a take is recorded once. Auditions: `POST /api/auditions/:id/start` takes `{ spendUpTo }` on a paid audition model and `{ creditsUpTo }` for ElevenLabs voices' takes; `GET`, `POST` (`{ amount?, credits? }`, a fresh sitting) and `DELETE /api/auditions/:id/sitting` and `POST …/sitting/add` (`{ amount }` or `{ credits }`, the first credits giving a sitting its ElevenLabs half) are the audition's money; a board take is `POST /api/characters/:id/takes` with `{ voice, board: true }`; sessions are kept in `content-studio/cache/auditions/`.
Every route of a character, its
voice, takes, audition and ruled-out voices takes `?language=` (the source language when absent or
not declared), and casting changes that language only. So does every route under
`/api/parts/:part` that reads or writes a language's files (its lines' heard, note, check, accept,
record, try, takes and take files, cues and their moves, the plan, adopt, jobs and `jobs/latest`),
and `PATCH /api/pronounce` and `PATCH /api/sound-alike`, which save that language's own table or
groups.

```
GET    /api/project                              the project summary, or the project file's problems
GET    /api/project/opening                      the same, a JSON event to a line as it is read (§9, opening)
GET    /api/settings                             the project file as written and its schema, or why it cannot be read
PUT    /api/settings                             { key, value, was } one setting of the project file (§5)
GET    /api/settings/effect?key=&value=          what saving that value (JSON) would affect; writes nothing
GET    /api/narration/progress?language=         each act's ok lines out of all, in a language
GET    /api/parts/:part?language=                the part in a language (default: the first), every line
                                                 with its status and reason, and each language's progress
POST   /api/parts/:part/adopt                    write lock from existing clips
GET    /api/parts/:part/clips/:file?language=    a clip from the part's clips folder (that language's)
POST   /api/parts/:part/refresh                  run refresh.part (its result names the act's loops added and removed)
GET    /api/line-checks                          why no line can be recorded or checked here now, or null (§8.2)
GET    /api/parts/:part/lines/:key/heard         what Whisper heard of the line's take, if kept
PATCH  /api/parts/:part/lines/:key/note          the user's note on the line ({ note }; empty removes)
POST   /api/parts/:part/lines/:key/try           hear the line with a cue ({ cue }; with `at`, at that gap inside the line): a take, nothing saved
POST   /api/parts/:part/lines/:key/record        record one line into the clips, manifest and lock ({ confirmedCost } on a paid model, else 409 with the ceiling)
POST   /api/parts/:part/lines/:key/accept        accept a weak line's clip as it is (lock `accepted`)
POST   /api/parts/:part/lines/:key/check         check a weak line's clip again with Whisper (no new audio)
GET    /api/parts/:part/lines/:key/takes         the line's extra takes, newest first, current or stale
POST   /api/parts/:part/lines/:key/takes         one more take into the cache; a paid draft model asks for `{ confirmedCost }`
GET    /api/parts/:part/lines/:key/takes/:file   a take's audio (`<id>.wav`)
DELETE /api/parts/:part/lines/:key/takes/:file   drop the take (`:file` is the take's id)
POST   /api/parts/:part/lines/:key/takes/:id/use make the take the line's clip (as a recording)
PATCH  /api/parts/:part/cues/:key                line cue ({ cue }; empty: the style again)
PATCH  /api/parts/:part/cues/:key/inside         a cue at a gap inside the line ({ at, cue, text }; empty cue: remove;
                                                 refused when `text` is no longer the line's words)
POST   /api/parts/:part/cues/:key/move           an orphaned cue to a line ({ to }; null: remove)
PATCH  /api/parts/:part/scene-cues               a scene's cue ({ scene, cue }; empty: remove)
POST   /api/parts/:part/scene-cues/move          an orphaned scene cue to a scene ({ from, to }; null: remove)
GET    /api/parts/:part/plan?speaker=&weak=1&stage=final   scope → plan (no side effects)
POST   /api/parts/:part/jobs                     run a plan ({ kind: record | measure | check, stage: draft | final,
                                                 speaker, keys, orphans, retakeWeak }; one job per part and
                                                 language at a time; the server plans it afresh); a paid
                                                 one with { confirmedCost }, else 409 with
                                                 { reason: confirm | credit | price, ceiling }
GET    /api/parts/:part/jobs/latest              the part's latest job in the language asked for
GET    /api/jobs/:id                             a job's progress (polled while it runs)
DELETE /api/jobs/:id                             cancel
POST   /api/characters/:id/level                 set a voice's level (`{ level }`, 10 to 200) and the lines in the game to it: { ok, job } or { ok: false, problems }
POST   /api/characters/:id/cleaned-lines/(clean|put-back|stop)  clean a voice's lines in the game, put them back, or stop cleaning
GET    /api/characters/:id/cleaned-lines         how many of a voice's lines in the game are cleaned, which, each line's level, and the jobs
GET    /api/parts/:part/originals/:file          the original kept for a cleaned line (`?language=`)
PATCH  /api/characters/:id                       style, speed, keywords, phrase or clean (one per request)
POST   /api/cleaned                              make a cleaned copy to hear ({ part, file } or { take }): { ok, name } or { ok: false, message }
GET    /api/cleaned/:file                        a cleaned copy (`<key>.mp3`)
GET    /api/characters/:id/voice                 the cast voice from Fish, its take, the phrase (one lookup, no search)
POST   /api/characters/:id/takes                 record a take ({ voice, board? })
GET    /api/takes/:file                          a recorded take (`<key>.mp3`; an ElevenLabs take is served as WAV)
GET    /api/characters/:id/ruled-out             voices ruled out for it, the latest first
DELETE /api/characters/:id/ruled-out             forget them all
DELETE /api/characters/:id/ruled-out/:voice      allow one again
GET    /api/auditions/:id                        the audition in progress, with phrase and takes
DELETE /api/auditions/:id                        stop it without casting
POST   /api/auditions/:id/start                  an audition: cast voice on the shortlist, nothing to hear
POST   /api/auditions/:id/own                    the voices on the user's own Fish account (§8.1)
POST   /api/auditions/:id/move                   shortlist, unlist or drop a voice ({ voice, move })
POST   /api/auditions/:id/undo                   undo the last drop
POST   /api/auditions/:id/more                   more candidates to hear ({ provider? }: Fish's library by default, or ElevenLabs')
POST   /api/auditions/:id/add                    a voice by its id ({ voice })
POST   /api/auditions/:id/cast                   write a shortlisted voice to cast.json ({ voice })
GET|POST|DELETE /api/auditions/:id/sitting       the audition's money (above); POST …/sitting/add adds to it
POST   /api/characters/:id/clone-voice           a private voice on the Fish account from recordings (multipart: title, voices)
POST   /api/characters/:id/cast-voice            cast a voice no audition holds ({ voice, name }); ends an audition going on
GET    /api/characters/:id/designs               the description the design box starts with, and what an ElevenLabs design would say and cost (eleven: { text, credits }, null without an audition phrase)
POST   /api/characters/:id/design                have Fish design voices ({ description, spendUpTo: 0.01 }), or ElevenLabs ({ description, provider: 'elevenlabs', creditsUpTo }); 409 until the cost is confirmed and covered
GET    /api/elevenlabs/account                   the plan's account and what running recordings and auditions hold of it
GET    /api/elevenlabs/voices/freeable           the voices the studio added that nothing uses
POST   /api/elevenlabs/voices/free               remove them ({ voices })
PUT    /api/elevenlabs/tts                       ElevenLabs' voice settings ({ tts, was }; refused while something records)
PATCH  /api/pronounce?language=                  a language's pronunciation table ({ table, was }: whole)
PATCH  /api/sound-alike?language=                a language's sound-alike groups ({ groups, was })
GET    /api/models                               the stage models, the dialog's size, clips by model, and what is busy
PATCH  /api/models                               the draft/final takes on s1 to s2.1-pro ({ takes }; refused if the file's s1 takes differ)
PUT    /api/models/:stage                        one Fish stage's model ({ model, was }; refused if the file differs, the model is unpriced or s1, or something is recording)
PUT    /api/models/elevenlabs/:stage             one ElevenLabs stage's model ({ model, was }; refused as above)
PUT    /api/music/model                          the project's music model ({ model, was })
PUT    /api/image-model                          the project's image model ({ model, was })
PUT    /api/effect-model                         the project's sound-effects model ({ model, was }; stale `was` 409)
PATCH  /api/fish-tier                            { tier } the Fish tier (or null) in content-studio/cache/settings.json
PATCH  /api/take-fade                            { seconds } the take fade in content-studio/cache/settings.json
GET    /api/credit                               the Fish account's API credit (dollars)
GET    /api/setup                                what the machine and project lack (§10)
GET    /api/spending                             paid recordings: totals per part, running ones live, or the record's problems
GET    /api/changes                              git status of project paths
POST   /api/music/tracks/:id/keep-mine           keep the studio's brief over the game's changed one (404 for a track nobody lists)
GET    /api/music/tracks/:id/takes               a track's takes, those being made, failures, and whether takes can be made
POST   /api/music/tracks/:id/takes               { count } or { retry } queue takes (409 and why if the generator is not ready)
POST   /api/music/tracks/:id/takes/cost          the same body: what that would cost ({ price }) or the refusal it would give; changes nothing (§9)
POST   /api/music/lists/:id/make-all/cost        what Make all would cost, would refuse, or { unchanged } for nothing to make; changes nothing (§9)
POST   /api/music/tracks/:id/choose              { file } make a take the track's music: levelled, encoded, manifest and lock written (409 and why if it cannot)
POST   /api/music/tracks/:id/remove              remove an orphan's music: clip, manifest, lock, board, takes, brief changes (404 if it is not one)
GET    /api/music/clips/:file                    a music clip (a plain .mp3 in the music clips folder)
POST   /api/music/tracks/:id/stop                stop the takes: the one being made ends and is discarded, the waiting ones are cancelled
POST   /api/music/tracks/:id/trim                { file, undo? } cut the near-silence of a stinger take, or give it back as generated; rewrites the game's file when it is the one in the game (409 and why if it cannot)
POST   /api/music/tracks/:id/move                { file, to } move a take to the track `to` of the same kind: `{ ok, n }` its new number (409 and why if it cannot)
DELETE /api/music/tracks/:id/takes/:file         Drop: take it off the board and delete its file (409 if it is not on the board)
POST   /api/music/tracks/:id/takes/:file/wave        Not a problem: the marks of the measuring go away for the take (DELETE: Undo; 409 for a take not measured)
POST   /api/music/tracks/:id/takes/:file/measure     measure a take again after its measuring failed
GET    /api/music/making                         what is being made, by track ({ takes, left seconds }), for the lists' status
GET    /api/music/tracks/:id/takes/:file         a take's WAV (?seam=1: its seam)
PUT    /api/music/tracks/:id/takes/:file/fades  save a stinger take's fades (DELETE removes them); GET …/takes/:file?fadeIn&fadeOut&shape hears them
POST   /api/music/stingers/refresh               run refresh.shared; the stingers added and removed
POST   /api/effects/refresh                      run refresh.shared; the effect ids added and removed
POST   /api/images/lists/:id/refresh             run refresh.shared; the images of that list added and removed
PATCH  /api/effects/:id                          the studio's description of a sound effect ({ description }; null or empty: the game's)
POST   /api/effects/:id/keep-mine                keep the studio's words after the game reworded the effect
POST   /api/effects/:id/forget                   delete the words of an effect the game no longer lists
GET    /api/effects/:id/takes                    the effect's takes, those being made and failed
POST   /api/effects/:id/takes                    make takes ({ count, model? } 1–8, or { retry })
GET    /api/effects/:id/takes/:file              a take's WAV (?seam=1: its seam, the last 8 seconds then the first 4)
DELETE /api/effects/:id/takes/:file              drop a take that is not chosen
PUT    /api/effects/:id/takes/:file/fades        save a one-shot take's fades ({ in, out, shape }; DELETE removes them); GET …/takes/:file?fadeIn&fadeOut&shape hears them
PUT    /api/effects/:id/takes/:file/level       save a take's level ({ level }, 0.1 to 2 in steps of 0.05); the game's clip is written again when the take is the chosen one
POST   /api/effects/:id/choose|unchoose|accept|stop   choose a take ({ file }), take it back, accept a changed description, stop the batch
POST   /api/effects/:id/trim                     { file, undo? } cut the near-silence of a one-shot take, or give it back as generated; rewrites the game's file when it is the one in the game (409 and why if it cannot)
GET    /api/effects/clips/:file                  a chosen clip (plain `.mp3` only)
GET    /api/effects/:id/current                  the clip the game plays for the effect
GET    /api/effects/making                       the batches being made, by effect
GET    /api/effects/models                       which sound-effects models can run, and the project's
POST   /api/effects/make-all                     four takes for each listed effect with no chosen take ({ ids })
POST   /api/effects/stop-all                     stop every take waiting or being made
GET    /api/effects/batch                        what the latest make-all made, stopped and failed (null: none)
POST   /api/effects/batch/close                  forgets that summary (Close)
GET    /api/music/lists/:id/batch                the latest make-all of a list; POST …/batch/close forgets it
PUT    /api/effect-model                         the project's sound-effects model ({ model, was }; stale `was` 409)
PATCH  /api/music/tracks/:id                     change one of a track's brief, seconds, bpm or key ({ brief } and the like)
POST   /api/music/tracks/:id/accept|unchoose     accept a changed brief; take the chosen take back
GET    /api/music/tracks/:id/current             the clip the game plays for the track
GET    /api/music/model-state                    whether the music model can make takes, and why not
POST   /api/music/lists/:id/make-all|stop        make takes for every track of a list with none chosen; stop them
```

Images' and scenes' routes are described with them:

- **Images** (§8.7, its **API** paragraph): `/api/images/…`, `/api/image-acts/:id/…` and
  `PATCH /api/image-style`.
- **Scenes** (§8.11): `PUT /api/scenes/:part/:id`, `POST /api/scene-loudness/:part`,
  `GET /api/scene-loudness` and, for an agent, `GET /api/scenes/:part/:id/mix`.

---

## 10. Errors and safety

- A lock that cannot be read is one value in core for music, sound effects and images alike
  (`LockRead` in `core/lockRead.ts`, as-4bp0): `{ read: true, entries }` or `LOCK_UNREAD`, and
  `lockEntry(lock, id)` says chosen, not chosen, or unknown. The services build it (an invalid
  lock is unread, a missing one is read and empty) and the summaries take it, so a page cannot say
  "none yet" or "not chosen" about a file it could not read. The views a page reads carry what is
  chosen the same way (as-xmde, `Chosen` in `core/lockRead.ts`): `{ known: true, take }`, the take
  `null` when nothing is chosen, or `{ known: false }`, with no `take` to read until `known` has
  been asked, so a control that ignores the unread case does not typecheck. It is `chosen` on the
  takes views of music, sound effects and images, on the image patches view (the take the patches
  lie over) and on each of its patches, and on `ImageRow` (`PatchRow.chosenArea` likewise); no
  take in a view carries a flag of its own, and there is no helper that answers "not chosen" while
  unread. `TrackRow.current` and `EffectRow.current` carry an `unknown` kind, and Make all's plan
  for sound effects has no lists when unread (`MakeAllPlan`). An unreadable images lock reads
  "not known" on the act's list (amber, as music's and effects' are), the act's heading gives no count, and Make all offers nothing and says so (`ImagesMakeAllPlan` `lock-unread`).
  An image's own page does the same (as-su3y): the Make and Patches tab chips read "not known", also
  when the act's list was read before the lock broke and only the image's own takes or patches
  (fetched on arrival by the pager) find it unread (`JobTabsInput.chosen`, as-b3od), the
  "In the game" side is an amber block with an empty frame and no claim about a take (the frame as wide as the take
  beside it, and the block's padding counted in the room the pictures are fitted to, down and
  across, so the hint is never clipped by the workbench and the block, painted inside its column,
  keeps the stage's gap from the take beside it and the panel's padding from its border, as-t5h6), and the
  Patches and Named areas tabs say which take is not known instead of asking for one to be chosen.
  The Patches heading then gives only the count the game asks for ("Patches · 2", in its usual
  colour) and the chips over a wide picture have no dot (as-50ju).
- An invalid project file or resource opens the UI on an error page that names the file, the path
  in the JSON, and what is wrong (from zod), instead of failing on the command line.
- Missing tools and a missing API key are shown on the **Setup** page (`GET /api/setup`, built):
  ffmpeg, uv for Whisper (off when `generate.transcriber` is `none`; a problem off Apple silicon
  and Linux). A Linux PC (as-qbbd.4) has a first row for its NVIDIA card (`services/nvidia.ts`:
  what `nvidia-smi` reports), needed for Whisper, and a second for git as §8.5 says (as-zooe); the Ubuntu commands for ffmpeg and uv in place
  of brew; the Music generator row as §8.5 says for a PC; the image models row as §8.7 says for a PC; the Meshes row as §8.15 says; and the sound-effect models row as §8.8 says for a PC,
  the Fish key in the environment or the env file (read on every check, as `env` above says), whether
  Fish answers (the server's credit
  lookup, only with a key), Requests at once (`generate.parallel` against the Fish account's limit
  from the setting `fishTier` (§5): ready up to 5 with no tier, a problem above it until the tier is
  chosen, and above the chosen tier's limit; off without a key; saving the tier checks again,
  which asks Fish once more), the optional `refresh.part` and, with a `music` section, the music
  generator (Apple silicon, uv, and the two model folders of the project's music model, Balanced's
  `acestep-v15-xl-turbo` and `acestep-5Hz-lm-4B` by default, in `$ACESTEP_CHECKPOINTS` or
  `~/.cache/ace-step/checkpoints`; downloaded outside the studio, about 28 GB for Balanced; when
  the project's model is a Stable Audio one, only the machine and uv) and, in a row of its own, the
  optional Stable Audio Open models in `~/.cache/stable-audio` ("Not set up" until they are there,
  "Needs attention" only when the project's music model is one that is missing, with three numbered
  steps: accept the licence, make a read token, download), with an `images` section the image models
  (**Image models**: mflux, and for FLUX.2 klein 4B, Z-Image-Turbo and Qwen-Image whether the whole download is in the Hugging Face cache,
  `HF_HUB_CACHE`, else `$HF_HOME/hub`, else `~/.cache/huggingface/hub` (`imageModelDownload`: `absent` with no folder; `whole` when the snapshot `refs/main` names, the revision last set out for (every snapshot when there is no ref; an update that stopped reads as unfinished even beside a whole older revision), holds a
  `.safetensors` file, no link in it points at a missing blob, every shard a `*.safetensors.index.json` names is there, no part is still waiting (no folder with a `config.json` or shards lacks its index or single weights file, and every part a `model_index.json` lists has something in its folder, where the snapshot has that file, and every file mflux fetches is there that the repository's listing `trees/<revision>.json` names, where there is a listing: the `.safetensors` and `.json` files of a folder holding weights and everything in `tokenizer/`, what the model's `needs` (`src/core/hubDownload.ts`: `MFLUX_NEEDS` for the image models, which is mflux's download patterns; the models of `worker/models.json` carry their own) takes, since the listing also names what mflux never fetches, so a part that lost some of its files is partial too; a snapshot mflux fetched by pattern has no `model_index.json`, so with no listing either, a part whose folder has not appeared cannot be told unless `needs.files` names its files, as small-sfx's does) and no blob is `.incomplete` (a leftover from an interrupted download does not count when the finished blob it was an attempt at is beside it, Hugging Face naming each attempt `<blob>.<random>.incomplete`, nor once a shard index vouches for the snapshot);
  else `partial`), and whether the model's last take failed (the studio's own memory, `content-studio/cache/image-model-health.json`, one entry per model with the
  image, take and the last line of the image tool's error, written when a take fails and removed when a take with that model works; a stopped take is no failure;
  it survives a restart). "Ready" with every model whole and no failed take; Qwen-Image is an optional extra unless it is the project's model: missing or partly downloaded it leaves "Ready" as it is, with an Optional line and download step of its own above Qwen Image Edit's; a model that is partly downloaded, not on the computer or failed: "Not set up" (Optional)
  when it is not the project's model (klein and Z-Image-Turbo; Qwen-Image only for a failed take), "Needs attention" when it is the project's model or no model can run (and mflux itself; the project's model is named first, the models in place close the sentence), the incomplete download beating
  a failed take (a remembered failure of a model that is not whole is ignored); with no model able to run the download step lists only klein and Z-Image-Turbo, Qwen-Image's own Optional step after it (in the main step when it is the project's model); each with numbered steps ("Finish the download", "Download it") and the commands, and a failed take with the tool's error line, a link to the image
  while it is in the game's lists, and what clears it; the two model menus (Setup's Images row, an image's "Model for new takes") mark "— download incomplete"
  (not pickable) and "— last take failed" (pickable), and an image's new takes start on the first whole model, in menu order, when the project's failed its last take or is not whole; "Not used" without an `images` section. While a listed image is larger than its take and the upscaler weights it needs are not in `~/.cache/realesrgan` (as-lneo, §8.7), the row is "Needs attention" with "The upscaler for the game’s pictures is not on this computer." and a step with their `curl` commands), and two optional ElevenLabs rows (§8.6):
  its key ("Not set up" until there is one, saying where it goes) and its account (asked only with a
  key: the plan, the credits left of its allowance and when they renew, what may be billed
  beyond them, the voice slots used, and what the plan allows), each with what to do about it.
  Checked afresh each time the page opens and on Check again; the sidebar, on every page, counts
  the problems from a check at most five minutes old and never on a window focus, so the studio
  does not ask Fish more than it did. The CLI still warns about ffmpeg, and recording says so.
- Writes outside the project root throw. Deleting clips (orphans) always needs confirmation.
- Fish errors (no credit, voice removed) mark the line as failed with the reason; the rest of the
  job carries on. Too many requests at once (429: Fish allows 5 at a time until $100 has been
  paid in, 15 until $1,000, then 50, as its pricing page said on 2026-10-25; it sends no
  `Retry-After`) is not an error: the client asks again after 1 s, then 2, 4, 8, 16 and 32 s, and
  only then gives up, saying to lower `generate.parallel` or wait for other work on the key. The
  studio itself never has more than `generate.parallel` TTS requests in flight (one limiter for
  lines and audition takes alike), so a 429 means `parallel` is set above the tier, or something
  else uses the same key.
- The studio never runs `git add`, `commit` or `push`.

---

## 11. Testing

- `core/` is covered by `bun test` unit tests: fingerprint stability, planner statuses and reasons,
  spoken-text building, chunking, alignment (ported from `test_narrate.py`), audition state
  transitions.
- `services/` are tested against fakes (`FishClient`, `ElevenLabsClient`, `Transcriber`, and the
  music, image and effect generators; fake workers in `test/fixtures/`), plus opt-in live tests,
  each behind its own env flag and skipped without it:
  - `CONTENT_STUDIO_LIVE=1`: real Whisper (`transcriber.test.ts`; macOS with uv, `say` and ffmpeg);
  - `CONTENT_STUDIO_LIVE_MUSIC=1`: the local music models (`musicLive.test.ts`; uv and the models);
  - `CONTENT_STUDIO_LIVE_ELEVENLABS=1` with `ELEVENLABS_API_KEY`: one paid Eleven Music take
    (`musicLive.test.ts`);
  - `CONTENT_STUDIO_LIVE_IMAGES=1`: one take with each image model through mflux
    (`imagesLive.test.ts`);
  - `CONTENT_STUDIO_LIVE_MESH=1`: one prop from words to the views of its mesh
    (`meshJobLive.test.ts`; what `worker/mesh/README.md` lists);
  - `CONTENT_STUDIO_LIVE_EFFECTS=1`: real Small SFX (`effectsLive.test.ts`; uv and the model
    downloaded).
- A studio has no local worker (the music, effects and image generators, the upscaler, the checkers,
  meter, matcher, transcriber and voice printer) and no model folder unless it is given one, and a
  service given no folder finds nothing downloaded there. Only the production start
  (`bin/content-studio.ts`, through `localWorkers` and `thisComputersFolders`) names the real ones, so
  a test gets a fake by passing it and never reads this computer's downloads; a new local worker is
  wired there and no test opts out of it.
- Services and the server API are tested against temporary repositories on disk, made with
  `tempRepo` and `projectJson` in `test/helpers.ts`, never against a real consumer. The folders
  `tempRepo` and `tempDir` (`test/tempDirs.ts`) make are removed by the run (`test/cleanup.ts`,
  preloaded by `bunfig.toml`). `bun run test` (`scripts/run-tests.ts`) also gives the whole run a
  temporary folder of its own and removes it afterwards, which takes a folder that work left
  running has made again; a plain `bun test` can leave such a one.
  `test/fixtures/sample` is the sample project `bun run dev` opens.
  A test copies it with `copySample` (`test/sample.ts`), which leaves its env files behind, and the
  same preload takes both API keys out of the run's environment (`test/keys.ts`; an opted-in live
  ElevenLabs run keeps its key where only that test reads it), so no other test can use a
  developer's key.
- CI takes ffmpeg and ffprobe from one pinned build, downloaded and checksummed by
  `scripts/ci-ffmpeg.sh` and kept in the Actions cache under that file's hash; a step before the tests
  fails when they are not on the path, because the tests that need them would skip.
- System tests are `test/system/<ID>.test.ts`, one per requirement of `.cerebro/requirements.md`,
  named by its ID. Each starts the studio's real server on a temporary game with every provider and
  model faked (`startStudio` in `test/system/studio.ts`; ffmpeg is the real one) and drives it as
  the page does (its requests) or as an agent does (MCP). A requirement about the page itself
  (OVW-3) renders the real app in happy-dom against that server, with its requests going to it. A
  test of Setup also fakes what Setup looks at on the computer (`ServerOptions.computer`: its tools
  and platform, its environment and its Stable Audio folder).
- UI: pure helpers (`src/ui/*.ts`) have unit tests, and component tests (`*.test.tsx`) cover every
  workspace's pages and panels (lines, characters, audition, music, images, effects, scenes, setup)
  and shared components (sidebar, pager, tips). There is no browser test.
- System: `test/system/<ID>.test.ts` proves one requirement of `.cerebro/requirements.md` end to
  end, on the studio started for real on a temporary game with the providers and models faked, and
  driven as a person or an agent drives it (`.cerebro/test-architecture.md`).
- A component test renders into a DOM from `@happy-dom/global-registrator`, registered by the test
  file itself before it imports React, so the other suites run without one, and taken down with
  `unregisterDom` (`test/dom.ts`), which first lets React finish what it had scheduled.
- `bun run test`, in CI and in `bun run check`, runs the test files side by side in one worker
  process per core, each file in its own global; CI checks format and types in a job beside it.
  Test files therefore share no file, port or global. The time limit per test is 20 s, not Bun's
  5 s, for the tests that wait on ffmpeg or a server while every core is busy.

- **Greyed controls explain themselves** (as-6v7r). No control uses the native `disabled` attribute
  (an `<option>` may): it is spread `off(reason, …)` from `src/ui/off.ts`, which writes `aria-disabled`,
  `aria-description` and `data-why` from the first reason that applies, so the reasons are written in the
  order to deal with them (Setup or the computer, then something to do on the page, then something to wait
  for). The one `WhyTip` layer, mounted in `App`, shows that reason in a tip on hover, focus or tap, and
  makes the control inert (click, keys, change); the control stays reachable with Tab. A control that is
  only dimmed and still pressable, a language tab with nothing yet, spreads `tipOnly(reason)` instead:
  the same tip, no `aria-disabled`, no inertness, and no browser `title` (as-cls4). `offGuard.test.ts`
  fails on any native `disabled` or hand-written `aria-disabled`.
  A control with keyboard focus (`:focus-visible`) keeps its tip when the pointer leaves, until focus
  moves on or Esc, since the browser also reports the pointer over whatever a page change moves under it
  while it rests (arrowing onto a dimmed language tab switches the page, as-4ywm); a tip on a control the
  mouse focused goes with the pointer as before.
  The tip lets the pointer through (`pointer-events: none`), so a control it happens to cover, as in a
  bar that wraps in a narrow window, can still be pressed (as-qpps): a press there hides the tip and
  goes to that control. `WhyTip` keeps the tip while the pointer is inside the tip's box, measured on
  `pointerover` and `pointermove`, so it can still be moved onto and read, even over a control with a
  tip of its own; a move over another control with a tip, while a tip not held by focus is up (off the
  box onto a control it covered, say), shows that control's tip. Only the pointer
  arriving over a control shows its tip, never a move on it, so a tip closed with Esc stays closed
  while the pointer rests there, and a move starts the linger but never puts it off. The whole rule is
  one pure function, `tipReaction` in `src/ui/off.ts` (facts in; show, keep, hide soon or nothing out),
  tested without a DOM; `WhyTip` gathers the facts and carries out the answer (as-bb3k).

---

## 12. Decisions

1. **Characters are shared by name across parts.** The same name in two parts is one character
   with one voice. Different voices need different names (`narrator-act1`, `narrator-act2`).
   Hence one project-wide `cast.json`.
2. **UI framework: React.**
3. **Models: any priced model, at every stage.** The project file already has `audition`, `draft` and `final`
   model stages; paid models are allowed for every stage (§8.4).
4. **Music is generated locally with ACE-Step 1.5.** No hosted music API has a lasting free tier
   with rights to use the result (ElevenLabs Music's free plan is non-commercial; others give
   signup credits only). Of the open models, MusicGen's weights are non-commercial (CC-BY-NC) and
   Stable Audio Open is limited to 47 seconds and stronger at effects than at melody; ACE-Step's
   code and weights are MIT-licensed, it makes full instrumental tracks, and it runs on Apple
   Silicon. Tracks are chosen from takes, since every generation differs. Stable Audio Open was added later
   (as-ui4) as an alternative for stingers and short loops, with the same weights-outside-the-studio rule;
   ACE-Step stays the one that makes the game's act loops. ElevenLabs Music was added later beside
   them, paid (decision 7).
5. **ACE-Step's XL turbo model with the 4B language model** (the spike, on a MacBook M5 Pro
   with 48 GB, MLX). A 96-second take takes 2 to 4 minutes with it, about a minute more for the
   first after a start, while the models load; the length matters little (with the 1.7B language
   model a 10-second take took 33 to 55 seconds, a 96-second one 52 to 67). The 1.7B language model
   takes about 1¼ minutes a take, and the XL sft model at 50 steps (where the turbo model allows no
   more than 8) about 6½, up to three times turbo's wait. (Careful is made at those 50 steps. §8.5
   gives today's measured times, which replace this spike's for every model.) In a blind test of one brief, two takes
   from each (indicative only), the two judged worst were the 1.7B's, and sft was not clearly better
   than turbo. The quality is fair rather than good, so a board of several takes is how a good one
   is found. The chosen models take about 28 GB on disk, downloaded once, outside the studio for
   now. Not measured: whether the music follows the tempo and key asked for (ACE-Step takes them as
   given), whether a crossfaded seam is heard (judged on the board), and stingers beyond a fanfare
   and a game-over phrase.
6. **The game lists the music it needs.** As with characters and lines, the game says which loops
   each act has and which stingers the whole game has, with a first brief for each; the studio only
   makes them, and keeps its own changes to a brief beside the game's. Hence no adding or removing
   of tracks in the studio, and a track the game drops becomes an orphan.
7. **ElevenLabs beside Fish and the local music models, per voice and per model.** Asked for by the
   user (October 2026) for its quality, in narration and in music. A character's voice belongs to
   one provider, so a game can mix them and nothing recorded with Fish changes; each provider has
   its own stage models. ElevenLabs' plans include characters and bill dollars beyond them (checked by hand), so its recordings are confirmed in characters against what the plan has left, with the
   dollars of any overage; music takes show their price but are not confirmed, as each costs cents.
   This reverses decision 4's reason for staying local, not its outcome: the local models stay the
   free default. Music through the API needs a paid plan, and commercial use Starter or above,
   within ElevenLabs' indie-game limits; Setup says so.
8. **Images are made locally with FLUX.2 klein 4B and Z-Image-Turbo, through mflux** (the spike,
   on a MacBook M5 Pro with 48 GB, MLX, mflux 0.20.0). Ten Act I rooms of RetroQuest, each
   made at 1024×576 with seed 42 from a style text and the room's description, the model loaded once and MLX's cache cleared after each take (klein's times are with the reworded style text below; schnell's without clearing the cache):

   (Klein's 15 GB is what mflux fetches by itself; Setup's `hf download` command fetches the whole
   repository, about 24 GB, which is the size Setup gives.)

   | Model                     | Steps | Time per take | Memory (MLX peak) | On disk | Licence           |
   | ------------------------- | ----- | ------------- | ----------------- | ------- | ----------------- |
   | FLUX.2 klein 4B           | 4     | 6–9 s         | 20 GB             | 15 GB   | Apache-2.0        |
   | Z-Image-Turbo             | 9     | 33–66 s       | 37 GB             | 31 GB   | Apache-2.0        |
   | FLUX.1 schnell (not used) | 4     | 13–19 s       | 41 GB             | 31 GB   | Apache-2.0, gated |

   Clearing the cache matters for Z-Image-Turbo, which took about 80 s a take without it, and makes no clear difference to klein (5–10 s without it, same text). Even so, Z-Image-Turbo's first step takes 14–25 s on every take after the first, against about 7 s on the first, not explained.
   Klein follows each description most closely (the Dream's man lifting the child and the faceless
   figure, the field's withered crops) and is by far the fastest; Z-Image-Turbo paints the cleanest
   gouache but leaves out parts of a description; schnell's rooms do not hold together as a set
   (half flat poster on a cream ground, half painted). Both klein and Z-Image-Turbo are kept, at
   the navigator's choice: klein for speed and closeness to the brief, Z-Image-Turbo for its
   painting. Which one is the project's main model, and making takes with the other, came with
   as-yag.7. Klein 9B was left out: its weights are non-commercial. As with music, the weights are
   downloaded once, outside the studio. No free image API is kept as a fallback, since a local take
   costs nothing.

   **Memory beside the other workers.** With ACE-Step and Whisper both loaded, 42 of the 48 GB were in use (§8.5), so an image worker cannot stay loaded beside them, nor the two image models beside each
   other (57 GB). So an image take (`services/images.ts`, as-yag.2) is one process of the model's own mflux command (`mflux-generate-flux2` for klein, `mflux-generate-z-image-turbo`; plain `mflux-generate` refuses both), started for the take and gone when it ends, which also gives every take a clean MLX cache (the cache clearing above). A klein take, new or edit, also caps what MLX keeps cached at 4 GB (`--mlx-cache-limit-gb`, `cacheLimitGb` in `core/imageModels.ts`; as-rk4t), so the other apps keep their memory: on the 48 GB Mac (mflux 0.20.0) the peak went from about 39 GB to 22–25 GB, for a new picture and an edit of 1920 × 1088 alike, from 18 to 15 GB for an edit of a 512 × 512 window, and only from about 39 to 30 GB for a new picture that takes another image's layout (as-6qpr.3), with no clear cost in time (the runs varied more than the cap did); 2 GB peaked at 19 to 23 GB and 8 GB at about 26 GB, both in times within the same spread, so 4 GB stays: 2 GB freed too little more to tell from the noise, with less cache to reuse. An mflux too old to know the flag fails the take with the advice to upgrade it. Z-Image-Turbo and the Qwen models are not capped: it frees little there and costs Z-Image-Turbo about 10 s a take. It waits its turn on the GPU queue with music and Whisper (`makeImageTake`), and when its turn comes `freeGpu` closes the idle Whisper and music workers (registered with `onGpuFree`), as the music router closes the other music family; they start again with their next request, so the cost of an image take is the reload of whatever is used next. The two image models never share memory, being separate processes one after the other.

   **One look holds across a set through the shared style text**, not through the palette. Klein's
   and Z-Image-Turbo's ten rooms each read as one set from the same style text. The text is the
   only place to say what not to draw: mflux runs none of these models with a negative prompt
   (Z-Image-Turbo and schnell ignore one, FLUX.2 refuses it), so what the studio does with the
   style file's `avoid` list is as-yag.3's to settle; written into the text as "no …", it worked.
   The text also draws what it names: "gentle lantern light" put a lantern in most rooms, and
   "like an old picture book" made klein paint an open book with a fold down the middle, with
   lettering on signs. Reworded to "soft warm light", "one single full-bleed image with no fold,
   frame or border" and "no text or lettering anywhere", the folds, lettering and stray lanterns
   went and the set still held. The soft, worn-page edges remain; cropping to the game's size can
   take them off. Lettering, a frame or fold and what a description leaves out are found by a small vision model that marks the takes (§8.13). RetroQuest's style text was reworded this way (rq-mh5r).

   **Qwen-Image, a third model for takes** (as-epo). `Qwen/Qwen-Image` (the weights `mflux-generate-qwen`
   loads with `--base-model qwen-image`; 54 GB on disk, Apache-2.0), made from words, picked per image
   or as the project's main model like the other two. Tried on the 48 GB Mac at 1024×640: at
   8-bit it swapped (44 GB of swap, about 3 min a step, an hour a take), so the studio runs it
   with `--quantize 4 --steps 20`: about 228 s a take from a cold start, peak memory footprint
   38.6 GB, a clean painterly picture. The starting guess is 4 min (`STARTING_SECONDS['qwen-image']`),
   replaced by timed takes. Setup treats it as an optional extra unless it is the main model
   (`core/setup.ts`); patches keep Qwen Image Edit.

   **Colours: RetroQuest keeps full colour.** as-yag.5's looks on three of klein's rooms
   (`colours.jpg`, and `colours-detail.png` at full size): 16-bit looks the same as full colour;
   the shared 8-bit set (8×8×4) with patterned dithering shows its pattern and a yellow-green cast,
   a clear retro look; the game's six listed colours turn walls red and green, patterned or flat.
   The navigator chose full colour for RetroQuest, so rq-qtbi removes the palette from its style
   file; until then, as-yag.5 would bring its images to the six colours. Not measured: quantised
   weights (`--quantize 8`), which would lower the memory, and how far a set holds across acts
   rather than within one.

9. **Sound effects are made locally with Stable Audio 3 Small SFX, on the CPU; Stable Audio Open
   1.0 is kept as a second effects model** (the spike, as-5wc.1, on a MacBook M5 Pro with
   48 GB). Ten RetroQuest-style effects (footsteps, a door creak, a pickup chime, a UI click, forest
   ambience, a sword draw, a chest opening, a fireplace, coins, distant thunder; 1 to 10 seconds),
   each from the same text with both models:

   | Model                           | Runs on | Time per take | Memory                 | On disk                               | Licence                                    |
   | ------------------------------- | ------- | ------------- | ---------------------- | ------------------------------------- | ------------------------------------------ |
   | Stable Audio 3 Small SFX        | CPU     | 1.7–2.5 s     | 5.3 GB (process, peak) | 6.5 GB                                | Stability AI Community, plus Gemma's terms |
   | the same, on the GPU (MPS)      | GPU     | 0.3–0.9 s     | not measured           | the same                              | the same                                   |
   | Stable Audio Open 1.0 (`Short`) | GPU     | 95–112 s      | 20 GB (MPS, allocated) | about 5 GB used (15 GB as downloaded) | Stability AI Community                     |

   The two memory figures are measured differently (the process's peak resident memory; the GPU
   memory torch allocated) and are only roughly comparable. The navigator judged both models usable
   by ear, with no clear preference. Small SFX is the default for its speed: its time grows only a
   little with the length (a 1 s click in 1.7 s, a 10 s ambience in 2.5 s), and on the CPU it
   needs no turn on the GPU queue, so an effect can be made while the GPU is busy, though slower:
   beside an Open 1.0 take on the GPU, a CPU take took 7–12 s. Small SFX loads in about 4 s with
   its weights cached. Open 1.0 always makes its full 47 seconds at 100 steps whatever is asked,
   hence its time; it is kept at the navigator's choice, as a second take when Small SFX misses,
   and needs nothing new: it is already downloaded and runs in `worker/stable_audio.py` on the GPU
   queue. The music worker makes its takes the same way, so Short's music takes are as slow, about
   105 s, as §8.5 now says.

   **How it runs.** Small SFX loads through Stability's `stable-audio-3` library (git
   `790793b`, 0.1.0; not on PyPI), `StableAudioModel.from_pretrained("small-sfx", device="cpu")`,
   `generate(prompt, duration, seed)` at its defaults (8 steps, guidance 1), which returns
   44.1 kHz stereo. That library pins torch 2.7.1 and numpy 2, while the Stable Audio Open worker
   pins numpy below 2 (§8.5), so effects get a worker of their own, not a third model family in
   `worker/stable_audio.py`. Loading Small SFX with that worker's stable-audio-tools 0.0.20 (or
   that library's unreleased main, which Stability says can load it) was not tried. The weights
   come from the gated `stabilityai/stable-audio-3-small-sfx`, accepted once by the user on Hugging
   Face, and `from_pretrained` downloads them into the Hugging Face cache with the user's token.
   That departs from §8.5's rule for Stable Audio Open (its own folder in `~/.cache/stable-audio`,
   no token read); as-5wc.3, which built the effects worker, chose the Hugging Face cache (§8.8). Stability also
   publishes the weights ungated for MLX (`stable-audio-3-optimized`), not tried.

   **The takes' edges.** Every Small SFX take ends in silence (the last 10 ms below −59 dB), and
   the one-shots stop well before the length asked: a 3 s door creak by about 2.2 s, a 2 s sword
   draw by 0.95 s, a 1 s click by 0.4 s. The long sounds (ambience, fire) fill nearly all their
   length and then fade out themselves in their last tenth of a second to under a second, so no
   take loops as it is. The one-shots start within 0.13 s, most of them quietly (−41 to −63 dB in
   the first 10 ms); the chime and one of the sword draws start at once (−17 to −30 dB), and the
   ambience starts at full level. So a one-shot take's trailing silence can be trimmed (as-dgh.1), and
   an effect that loops (ambience) gets a crossfaded seam as the music loops do (as-5wc.6, §8.5). Two of Open 1.0's ten takes were cut off at the end (footsteps and ambience, −15 to
   −28 dB in the last 10 ms).

   Ruled out before the spike: ElevenLabs Sound Effects (the Free plan's output is non-commercial;
   a paid plan may come later, as for music, decision 7), MMAudio, Meta's AudioGen and Sony's
   Woosh (non-commercial weights) and TangoFlux (research use only). Not measured: memory beside
   ACE-Step and Whisper (42 of the 48 GB in use with both loaded, §8.5; Small SFX adds about 5),
   Small SFX's memory on the GPU, its time beside a running Whisper check, offline loading
   (`HF_HUB_OFFLINE`) once downloaded, and effects RetroQuest actually lists.

10. **Narration stays at 64 kbps** (as-kojd). The default came from RetroQuest's `narrate.py`
    and had never been compared by ear. In a blind test (December 2026), one line each from six
    of RetroQuest's voices was encoded at 64, 96 and 128 kbps from the same WAV, the way the
    studio writes a clip (mono, levelled to −16 LUFS, so through both MP3 encodes), in a hidden
    random order: the listener heard no difference. At 64 kbps the game's narration (2,899 clips,
    about 6 hours 11 minutes) is about 180 MB; by its length it would be about 267 MB at 96 and
    357 MB at 128. A higher rate would cost that space for nothing heard. The takes were made
    with Fish's free `s2.1-pro-free`, not the game's final `drama-3`, and no ElevenLabs voice
    was heard.
11. **A brief is worded for the model that reads it** (as-951b). Each maker documents its own
    caption style, so the request (never the brief, the lock or any file) is worded per model
    (`core/requestWording.ts`; wording in §8.5). The same brief and seed were made twice (today's
    wording, the new one) and heard blind, in a shuffled order, by the navigator (December 2026,
    13 pairs on RetroQuest's briefs, loudness matched): ACE-Step Careful (3 pairs), Stable Audio
    Open 1.0 as music (3) and as effects (3) sounded equal; Small SFX was better with the new
    wording on one effect and worse on another (4 pairs, two equal), so it keeps the description as
    written. Eleven Music was not tested: the account was on the free plan, which has no Music
    API, so it keeps today's wording until a paid plan allows a listen. A template judged equal is
    kept: it is the maker's documented style, and costs nothing.
12. **A patch can be painted from another image's chosen take as a reference, with FLUX.2 klein
    but not in practice with Qwen Image Edit** (as-87qg.1, spike, December 2026, MacBook M5 Pro
    with 48 GB, mflux). Both edit models take a second picture as mflux's second `--image-paths`
    (the window first, the reference second), and the words only add "It looks the same as in the
    second picture." Tried on RetroQuest's own pictures, the window cut as the studio cuts it
    (`editWindow` on a 1920 × 1080 take), three seeds each on klein:
    - **Time and memory** (peak memory footprint of the process, from `/usr/bin/time -l`). Klein,
      416 × 448 window: 8.4 to 9.0 s with the reference against 8.2 s without it, 20.0 GB (17.1 GB
      without); 400 × 416: 5.6 to 6.3 s, 17.4 GB (16.7 GB without); 896 × 1080, the deer's whole
      window: 28.5 to 32.7 s, 28.3 GB (the same without: 27.4 s, 28.3 GB). So a reference costs a
      few GB and little time; a patch with a large window is bounded by the window, not the
      reference. Qwen Image Edit 2511 (8 bits, 40 steps, guidance 4), one try at 416 × 448: 8 min
      4 s, 38.7 GB, about 58 times klein's time on the same window, and past the 48 GB Mac's
      comfort once anything else is open.
    - **Does it keep the look?** Character: yes, on klein, in all three seeds, for the deer
      (brown coat, white chest, the portrait's face) and for Patches, the black cat with green eyes,
      even when the words said "dog" (the reference won over the words, so the words should not
      contradict it). Without the reference (one seed each), the same words gave a generic stag and a terrier. Thing:
      weaker. A small framed photograph came out as a frame with a hint of two figures in one seed
      and a plain frame in another; a small object needs a window with room for it. Qwen, in its one try, kept the
      cat's look (dark coat, green eyes) but repainted the whole window, as the trial for the epic
      found.
    - **Decision.** Go for FLUX.2 klein; Qwen Image Edit is not used with a reference picture, for
      its time and memory. The studio adds the "looks the same" sentence itself; the patch's words never carry it. The build is as-87qg.2; a thing (not a character) is a known weaker case,
      which the agreed page does not say anything about.

13. **A new take can be painted to look like another image in two ways, both with FLUX.2 klein:
    given the other picture for the same character or thing, started from it for the whole
    picture** (as-6qpr.1, trial, December 2026, MacBook M5 Pro with 48 GB, mflux 0.20).
    RetroQuest's own words, style and chosen takes, judged by eye beside the same seed from the
    words alone. Takes were at a long side of 1920, RetroQuest's `takeSize` (1920 × 1088,
    1440 × 1920, 1920 × 1920); the default 1024 was not tried. Of Make's three models only klein can
    be given another picture to look at (the edit command, with that picture as its only
    `--image-paths`); all three can start from one (`--image <picture> <strength>`). mflux turns a
    strength into a whole step to start at, `max(1, int(steps × strength))`, so a strength means
    nothing without the step count.
    - **Same character or thing: klein, given the picture.** The subject kept the other picture's
      look in all five pairs, two seeds each: Patches the black cat from her portrait in her bag
      picture, Grandmother from her portrait in the cottage, the deer on a forest path, and two
      things, the lantern drawn lit from its unlit picture and the fishing rod with a magnet, which
      kept the bamboo rod where the words alone drew another rod. So a thing, the weaker case for
      patches, works here. **It keeps its own scene only where the words and the other picture
      differ.** A scene the description states that is unlike the other picture's stayed its own
      (the cottage, the forest path, a night fireplace, a chair, an item's parchment). Where the two
      are alike (two interiors, two forests) the take copies the other picture's scene, framing and
      colours, its objects and people included. What the description leaves open also comes from
      the picture: background, pose and composition (the rod lies as it lay; a portrait whose words
      name no background takes the other portrait's, and a different person's face with it). The
      studio cannot prevent either. Sentences added to the prompt ("The character or thing shown in
      the picture appears here looking exactly the same…", "…looks the same as in the picture",
      "do not copy the background…", "It has the same scene, framing and colours…") gave nearly the
      same take at the same seed, so **wording cannot separate the two ways**. Where words and
      picture plainly differ (a patchwork ginger coat in the words, a black cat in the picture, one
      try), the words won; as-87qg.1's "dog" lost to its picture, so the two should not contradict.
    - **The whole picture: klein, started from it at its own 4 steps, strength 0.26** (step 1 of 4,
      the same for any strength under 0.5). In four pairs, two seeds each, the take took the other
      picture's layout and framing, loosely in one pair (Mira's hut from the shed) and clearly in
      the others, and often its colours, and still showed what its description says: the herbs,
      bottles and woman around a door and a table; the path and vine alcove inside the glade's dark
      framing; the cottage's table and dark doorway. It is painted like the game's other klein
      pictures. **The other picture's subject partly comes along**: started from Grandmother's
      portrait, Mira's "village healer in middle age" came out old and silver-haired,
      though not with Grandmother's face. One seed of the hut drew the woman twice. Eight steps at
      step 2 gave nearly the same takes; further along (step 3 of 8) the description was mostly
      lost, and at half way (step 2 of 4) the take was a near copy.
    - **The other models as a start.** Z-Image-Turbo also did it, at strength 0.6 (step 5 of its
      9), but its pictures are painted noticeably unlike the game's klein ones and it took 42 to 49
      GB (58 GB for one 1920 × 1920 take at 0.4), past what the Mac holds without swapping.
      Qwen-Image was weak at 0.4 and a near copy at 0.7 (20 steps; nothing between tried, at 4 to 12
      minutes a take).
    - **The two ways are not always what their names say.** Where the pictures' subjects differ,
      given the picture its subject comes along whole (Grandmother for Mira's words), and started
      from it only in part. **Where the two pictures show alike places the choice is the wrong way
      round**: the same character or thing way copies the other scene, objects and all, more closely
      than the whole picture way does.
    - **Cost.** klein given a picture, against words alone: 35 s against 27 s at 1920 × 1088, 48
      against 37 s at 1440 × 1920, 77 against 56 s at 1920 × 1920. Started from a picture: 35 to
      60 s at 1920 × 1088 and 55 to 75 s at 1440 × 1920; two pairs timed back to back at
      1920 × 1088 took 42 s each against 33 and 54 s from words, so no difference was measured. Peak memory footprint (before klein's cache cap, as-rk4t) is 38 to 39 GB
      in all three. 1920 × 1920 was not started from a picture with klein.
    - **Decision.** **Same character or thing: go**, with FLUX.2 klein, promising the subject's
      look and not a scene of its own: an alike picture's scene is copied (as-6qpr.2). **Whole
      picture: go**, with FLUX.2 klein started from the picture, strength 0.26 at 4 steps, promising
      a resemblance and not a copy (as-6qpr.3, whose words for the two choices must allow for alike
      places). Z-Image-Turbo and Qwen-Image are used for neither, so both are greyed while an image
      is picked, whichever the choice.

**Focus after Stop all (as-dxo).** On the four Make-all panels
(Music, Stingers, Images, Sound effects) Stop all is greyed with `aria-disabled` while the stop is under
way, so it keeps focus and its words. `useStopFocus` (`src/ui/components/useStopFocus.ts`) remembers whether
focus was on Stop all when the running line ends, whether by the stop or by the takes finishing, and then
moves it to the summary's Close, or to the panel's button (the panel itself without one) when there is no
summary; focus anywhere else is left alone. A refused or unreachable stop keeps the running line and Stop
all and shows "The takes could not be stopped. They are still being made; try again." (when it reached no
studio, the line of **A stopped studio**) under the panel until
the next press, the end of the takes, or a reload. Nothing is persisted.

**An image's page in tabs** (as-kw3x.2; `ui/imageJobs.ts`, `ui/features/images/ImageJobTabs.tsx`, `docs/ui/as-kw3x-image-jobs.html`). Under the title and the notices the page has a row of tabs, Make, Fine-tune, Patches, Named areas and Movement (Patches and Named areas only when the game asks for them; Movement is last and on every image), each with its icon, a state chip (`imageJobTabs`: the chosen take, the unseen fine-tunes, patches chosen and areas placed, "making…" on a tab that is not open while its work runs) and its key 1 to 5 (`jobAtKey`, heard anywhere except in a field or menu and with Command, Control or Option held). The page opens on Make and remembers nothing. Every job's section stays mounted and the closed ones are `hidden`, so their state and running work survive a switch; `TakesSection`'s page-wide keys take `active` and act only in the open tab. The state is read from the same queries the sections use.

**The Fine-tune screen** (as-kw3x.4; `ui/features/images/FineTunePanel.tsx`, `fineTuneHistory` in `core/imageFineTunes.ts`). As of as-uucl.2 (`docs/ui/as-uucl.2-fine-tune.html`) every control sits above the picture and the picture takes the panel's whole width, up to the pixels the image keeps of it and never stretched (`max-width`, `margin-inline: auto`; `markedFit`), and narrower when that would make it taller than 92% of the window's height (`.whole-in-view`, as-bt1m.1; see Pictures on an image's page), so the whole picture can be in view and a mark dragged from corner to corner. Top to bottom: the band (the words with the line saying how the picture is marked, with its link and "Clear the mark", the edit model menu, the count menu (1 to 10, starting at 4), "Make N fine-tunes" and Stop, then the History button with Undo and any refusal), the bar (the caption, Before / after (S), Drop (D) and Choose (C)), the picture with the selected fine-tune laid over it and the dashed mark, and the strip "Fine-tunes". `.fine-job` is a plain column: no height taken from the window (see Pictures on an image's page). The keys are heard anywhere on the page while the tab is the open one (← → step, C, D, S, Z; focus on a card follows the step, and leaving full screen gives it to the card looked at, as-solo), never in a field or menu; ⌘A marks the whole picture, with a menu focused too, and is left to the browser in a field text is typed into. **History** (the button "History (N) ▾", `HistoryMenu.tsx`, a popover under it about twelve lines tall that scrolls, opens with focus on the step in the game, and closes on Esc, a click outside, the button, a chosen step, another picture in the game or the tab going away; focus returns to the button) is derived, nothing is stored: the chain of the chosen take by the takes' `fineTunedFrom` (to the take made from the prompt, or from the game's own image; a dropped take ends it), extended to the newest take that descends from the chosen one, so the steps after it stay listed, dimmed, to redo. **Undo** (Z) and a click on a step are the ordinary choose of that take (`POST …/choose`: picture, manifest, lock; its own areas and patches return with it). A fine-tune from an earlier step is the newest take, so History follows its branch and the left-behind takes stay among the takes. Choosing and the steps are off while a choose is being saved, the lock cannot be read or the style needs fixing. **Drop** (D, a failed card's Drop, a made card's Stop) takes the card off the page at the press, and the next can be dropped while that is still on its way (`useDropAtOnce`, as-6lvp; Patches' Drop is the same); choosing and the steps wait for the answers, and a refused or failed drop brings the card back with the reason, which stands under the strip and, while the strip reaches below the window, stays at the window's foot (`DropFailedLine`, `.drop-failed`, as-je02; on Patches too). What is on its way out is kept for the page, not the panel, so it stays gone on coming back and on Patches' full screen.

**The Named areas job** (as-kw3x.6, laid out again in as-uucl.4; `NamedAreasPanel.tsx`, `ui/areaReveal.ts`, `docs/ui/as-uucl.4-named-areas.html`). Top to bottom: the heading with the count, the line for areas boxed on a cut-off worn edge (`CUT_EDGE_LINE`, once), the Place again line (`placeAgainLine`), the bar, the picture, its caption. The picture is as wide as Fine-tune and Patches draw the chosen take (`markedFit`; the image's own size while there is none; `aspect-ratio` the image's shape), left-aligned and never upscaled, and, as on Fine-tune and Patches (`FitPicture`, `.whole-in-view`; see Pictures on an image's page), never taller than 92% of the window's height less the pinned bar's (`--bar-height`, measured by the panel after every drawing; as-zkky), so a box can reach all of it in view. While the picture is loading its box has the image's own width. The bar (`.named-areas-bar`) is `position: sticky; top: 0` on an opaque panel colour: one button per area in the list's order, each with its title and mark (the id is its tooltip), wrapping onto as many lines as it needs, and for the chosen area only, at the row's end, "<title>:", "Centre the point" and "Clear"; under it the box "What the game gets" (_What the game gets_, below), "Patches on the picture", a switch per patch with a chosen take (a patch with none is greyed, "No take chosen yet"), and "Hold S to hide the areas". DOM order is the Tab order: the area buttons, the chosen area's buttons, the switches. The switches are the panel's own state, never saved. Holding S (heard on the window while the tab is open, not while typing, not with Command, Control or Option; released on key-up, on the window losing focus and on leaving the tab) stops drawing the boxes, names and points; patches switched on stay. Choosing an area (a button or a box) scrolls the page smoothly, just far enough (`revealDelta`, 8 px under the bar), only when none of its box is in sight, measured once the chosen area's buttons are drawn in the bar. A drag never scrolls the page: the pointer is held inside the window and below the bar (`clampToWindow`), so a box stops at what is in view.

**The Movement job** (as-r0py.1; `core/motion.ts`, `services/motionRenderer.ts`, `ui/motionModule.ts`, `ui/features/images/MovementPanel.tsx`, `MotionStage.tsx`, `MotionControls.tsx`, `docs/ui/as-r0py.1-movement.html`). The last tab of every image's page shows the chosen take moving as the game shows it, drawn by the game's own motion renderer, so the studio holds no effect of its own. The project names the renderer in `images.motion` (a module inside the project root; the contract is in docs/project-files.md: `EFFECT_TYPES`, read by `parseEffectTypes`, and `createMotionScene()`). `GET /api/images/motion` answers `readMotionRenderer`: `{ named: false }`, the module and what it imports bundled in memory by `Bun.build` for the browser (`{ named: true, ok: true, code }`), or `{ named: true, ok: false, file, message }` with the build's own error, a missing file or an import from outside the project root; nothing is cached or written, so Try again picks up an edit. The page imports the code through a `data:` URL (`loadMotionModule`), checks it, and drives the scene as the game's picture does: one canvas over the picture, a frame loop calling `step` and `draw`, `resize` with the picture's own size, `setEffects` when a switch changes. The slow zoom is the studio's own CSS drift, tuned per image (as-zg6g, below); Pause holds both. The picture is the chosen take, as the game gets it or as the model made it (_What the game gets_, below), else the game's own file; the Patches switches lay each patch's chosen take over it; the Effects switches put an effect in the game (§ below), with no spot. Full screen is the browser's Fullscreen API on the picture's wrapper, with the same state in a floating panel; Space pauses, F opens full screen, F or Esc leaves it (a held F does nothing, as-ftul). The stage fits the window (as-0234; `docs/ui/as-0234-movement-portrait.html`): `.movement-wrap` sits centred in a dark `.movement-frame` and is as wide as the column or, when that would make it taller than `--movement-room` (the window's height less where the frame starts and the caption below it, measured by `movementRoom` on every resize, never under 240 px; and, only where the list is stacked under the picture, at least the window less what sits between the image's tabs and the frame, the room when scrolled to the tabs, up to 480 px, so a narrow window that stacks the sidebar above the page still shows the picture large, as-l7wb), as wide as that height gives at the picture's shape (`--ar`), so a tall picture shrinks and the Pause and Full screen buttons stay in view; the two buttons share one row along the stage's foot (`.movement-buttons`, not there while a spot is drawn, see An effect's spot), Pause at the left and Full screen at the right, which wraps on a stage too narrow for both; `MovementPanel` measures the room after every render and resize and sets `--movement-room` on the picture column, the CSS holding a fallback; the empty and "not known" stages are fitted the same way (`data-empty`, as-uwoi), except where the list is stacked under them, where they stay as wide as the column; the caption says "Paused · Space plays · F for full screen" whenever the movement is paused (`takeCaption`), and while a spot is drawn (not in full screen, whose panel has its own) the drawing bar's first button is Pause / Play on the same state as Space (as-cxnx), left out of the delete question; nothing persists. Leaving the tab puts every patch switch back off and arriving plays. **The list's own box** (as-uwoi; `docs/ui/as-uwoi-height.html`): where the patches and effects sit beside the picture, the page does not scroll, so the picture stays whole while an effect low in a long list is tuned. `MovementPanel` reads whether the stylesheet put the list beside the picture (the two start level), then counts the padding under the panel below the stage too and sets `--movement-side-height` on `.movement-side`, which scrolls inside it: from where the picture starts to the window's bottom (`movementSideRoom`), never shorter than the picture column, so in a window too short for the 240 px floor the page scrolls as before. It is measured again after every render, window resize and resize of anything else on the page above. When the effect's row the person last acted on grows (switched on, a slider move adding Reset, the Shows menu or the spot adding a line, as-5evo), the box is scrolled just far enough to show the whole row (`scrollWithin`), the box keeps its scroll position while another tab is open (nothing is kept across a reload, and another image starts at the top), and a stacked list has no box: the page scrolls. The tab has no state chip and is on every image, with or without a renderer named; its title counts the effects in the game (`movementTitle`). While the images lock cannot be read (as-e96i) the page hands `MovementPanel` its one answer, `imageChosen`, as `chosen`, and the tab has no take to read then: an amber frame holds the Make tab's words in place of the picture (no caption, no Pause, no Full screen, no keys), the patches read "<title> · not known" and cannot be switched on, and the Effects group lists the saved ones read-only; nothing is saved from the tab.

**Effects chosen and tuned** (as-r0py.2; `docs/ui/as-r0py.2-effects.html`). An Effects switch means "in the game" for this image, and an effect that is on shows one slider per setting, in the renderer's range, with Reset while one differs from the starting value. Every switch change, and every slider on letting go (each step with the keyboard), is saved at once: `PUT /api/images/:id/effects` takes the whole set `{ [type]: { on, settings } }` and `setImageEffects` writes it to `images.<id>.effects` in the images edits (`applyEffects`; kept while off, and kept when the renderer no longer has the type, which the tab lists with Remove), then passes the ones that are on to the game in the same save: `syncImageEntries` (which also brings the areas up to date) sets the manifest entry's `effects`, a list of `{ kind, settings }` by kind, as `setEffects` takes them (`effectsForGame`, `withEffects`). Choosing a take and Refresh from the game keep it up to date the same way. The server never runs the renderer, so the page decides what to save: a first switch-on writes every setting at its starting value; a moved slider or Reset writes values held to the renderer's range (`effectValues`); a saved value outside the range stays as saved, shown at the nearest end with a note, until that effect is touched, and the game's renderer clamps what it is given and skips a kind it does not have (the sample renderer does). The picture follows the sliders live (`MotionStage` calls `setEffects(specs, instant)` with the new values, instant when only values changed). **An effect tied to a patch** (as-r0py.3; `docs/ui/as-r0py.3-patch-tie.html`): an on effect has a Shows menu (Always, or While a patch is laid); the choice is saved with the effect as `patch` and `patchTitle` (the title names a patch the game later drops) and goes to the game as `patch` on its entry in `effects`. The rules are `tieState` / `effectPlays` in `core/motion.ts`: the preview runs a tied effect only while its patch's switch is on (choosing the patch lays it; "Lay it" does too), the sliders dim otherwise, a patch with no chosen take can be tied to but never laid, and a tie to a patch the game no longer lists is kept and flagged until another choice. Patch switches stay unsaved. **Shown only while a patch is not laid** (as-9h3w; `docs/ui/as-9h3w-shows-not-laid.html`): the menu holds a pair per patch, "While … is laid" and "While … is not laid"; the second is saved as `unlessPatch` (with `patchTitle`, never together with `patch`) and goes to the game as `unlessPatch`. `tieState` marks it `without`; `effectPlays` runs it while the patch is not laid or has no take, and not while it is laid or gone. Choosing it switches that patch off in the preview, and "Take it off" does the same.

**The slow zoom** (as-zg6g; `core/zoom.ts`, `docs/ui/as-zg6g-slow-zoom.html`). The game plays a slow zoom on an image (4 to 60 s each way, 0 to 10 %, 16 s and 3 % when none is saved), and the Movement tab's first group, Slow zoom, tunes it: a switch ("Zoom in and out") and, on, two sliders ("Each way" in whole seconds, "How far" in 0.5 % steps). It is the studio's own, so it shows whatever the renderer does. It is saved as `zoom: { on, seconds, percent }` in the image's edits (`ZoomEditSchema`, no range checked so a hand edit still loads; off keeps the values) by `PUT /api/images/:id/zoom` (`{ zoom }`, null takes it away: Reset), as you go like the effects but with a save of its own, and `syncImageEntries` exports it on the manifest entry in the same save, on choosing a take and on Refresh from the game: `zoom: { seconds, percent }`, `zoom: null` when off, no key when nothing is saved (a value out of the game's range goes as saved; the game clamps and the group says what it plays). The stage gets a `ZoomLook` (`zoomLook`) and sets `--zoom-seconds`, `--zoom-scale` and the drift as custom properties on `.movement-zoom`; off, paused or while a spot is drawn it holds still. Nothing saved reads as on at 16 s and 3 %, with no chip and no Reset; once a zoom is saved (also off, also edited by hand) the "Saved" chip stays beside the heading ("Saving…" while a save runs). The preview plays what the game plays (4 to 60 s, 0 to 10 %; the slider's low end of how far is 0.5 %). While the images lock cannot be read the group is a read-only line. The tab's title still counts only the effects.

**The game's shape** (as-m157; `placement` in `EffectTypeSchema`, `gameShapes`, `spotView` in `core/motion.ts`, `fixed` in `EffectEditSchema`, `docs/ui/as-m157-game-shape.html`). Every row's spot line says whose shape the effect plays in: the game's (the renderer's `placement` for that type: shapes, `"whole"`, or absent, "the game doesn't say where") or your own (a `spot` saved in the image's edits, so a shape saved before this change is your own from the start). Pointing at a row outlines the game's shape dashed lilac (`--game-shape`; the picture's edge for `"whole"`), your own solid with the game's faint beneath, nothing otherwise. "Draw your own" starts from a copy of the game's shape kept in the panel's `Drawing.draft`: nothing is saved until the first change (a drag, a corner out, a shape added or deleted, the mark moved), which makes the copy the effect's own `spot` and saves it at once; Finish with no change saves nothing; where the game doesn't say, drawing starts empty. Drawing (Draw your own, and Change on your own shape) opens with the first shape picked (as-ujnw), so its corners show and can be dragged at once, and Delete this shape is in the bar from the start. Deleting the only shape goes straight back to placing corners (as-ko8f), as on an empty spot. The renderer is handed a `spot` only for your own shape, so the game's shape is placed by the game. "Back to the game's" removes the shapes and the mark at once and offers Undo for 8 seconds (until the next action on the row, a tab switch or a reload); a failed save puts the shapes back. A renderer that says `"fixed"` gets no drawing: a shape drawn earlier is kept in the edits but not played nor exported, with Remove it; since choosing a take and Refresh export effects on the server, where the renderer is not loaded, each save from the tab stamps `fixed: true` on such an effect and `effectsForGame` leaves its `spot` and `mark` out. The contract is per effect type, not per image.

**An effect's spot** (as-r0py.4; `docs/ui/as-r0py.4-spot.html`, `core/spot.ts`, `ui/features/images/SpotOverlay.tsx`). An effect may play only inside one or more closed straight-sided shapes (`spot`, each shape at least three `[x, y]` corners as fractions of the picture, 0 to 1), kept with the effect's settings in the image's edits (`EffectEditSchema`, also while the effect is off) and exported with it in the manifest's `effects` (`GameEffect.spot`, only for an effect that is on). It travels in the same `PUT /api/images/:id/effects` set as the settings, so there is no route of its own and saving is as you go. On the Movement tab each row has a spot line ("Spot: the game's · Draw your own", "Spot: your own, 2 shapes · Change · Back to the game's", see The game's shape above); drawing is the panel's `Drawing` state (the effect, the corners being placed, the picked shape, a delete being asked) with a bar above the picture (holding, unseen in the one grid cell with what it says and shows now, the words of every drawing step and its widest row of buttons, so it keeps one height while drawing and the picture under it does not move as the steps change, as-mwfn; the buttons shown sit on one top edge at the top of that room, so a narrow window's Keep it and Delete stay side by side, as-vz3h; the delete question's two sit on the room's last line, so they never come up under the Delete this shape just pressed, as-aikk) and `SpotOverlay` over it, in screen pixels measured with a ResizeObserver, which reports clicks as fractions (pick, place, close on the first corner with three placed, drag a corner within 10 px, double-click to take one out; Pause and Full screen are not on the stage while a spot is drawn, so the overlay takes every press anywhere on the picture, one element and no raised layer, as-tldl; they return when drawing ends); the geometry is pure in `core/spot.ts`. The preview plays every effect, spotted or not, in the one scene on the one canvas (`EffectCanvas`), as the game does, so the renderer decides which effect lies over which (RetroQuest's ripples redraw the painting under the glints; on canvases of their own the later effect covered the earlier, as-mb0l), and hands the renderer the spot with each (`setEffects` takes `{ kind, settings, spot }`, as-gpy0): the game's renderer places the effect on its shapes and decides how far it reaches from them (smoke drifts past them), so the studio clips nothing itself (the sample renderer clips each spotted effect to its shapes, and its ripples paint their spot opaque, under the others, so a layering bug shows on the sample) and the preview matches the game; while drawing, only the drawn effect is handed to the renderer and plays, the others taken out until drawing ends (a spot with no shape yet shows nothing), the slow zoom stops (`data-still`), and Finish, Esc (on the tab), switching images or leaving the tab leaves drawing, dropping a shape not yet closed with a note (Esc, or Stop this shape, while corners are placed stops only that shape; with no shape left in the spot the bar then says to press Add a shape, since clicks place nothing until then, as-nfkb). Full screen offers everything the tab does for spots (as-cx8w; `docs/ui/as-cx8w-full-screen-spot.html`): its floating panel's rows carry the same spot links, and pressing one turns the panel into the drawing box (the bar's words and buttons, `drawBox`, in place of the patches and effects, with no Esc sentence and a "Stop this shape" button while corners are placed, since Esc leaves full screen); Hide folds the panel to a strip that says what is drawn and keeps Finish, a failed save opens a folded panel, and the overlay is drawn inside the stage, which in full screen is the picture's own box (at least the screen's size, centred, so the cropped picture, the effect canvas and the overlay share one set of fractions); the panel is stacked above the overlay (which takes every press on the picture, as on the tab), so its buttons stay reachable while corners are placed. Opening or leaving full screen no longer ends drawing: the same effect, picked shape and half-placed corners carry over. The panel has a grip (⋮⋮) that moves it anywhere on the screen, held fully inside it (`clampFloat`, re-checked when the window or the panel changes size); where it was left is kept in the browser only (`localStorage` key `content-studio.movement-float`, `floatPlace.ts`), top right when nothing is kept. Pointing at or focusing an effect's row on the tab outlines its shapes (inside the zoom, so they move with the picture). A failed save of a spot says so in its own words. **A spot when the game lists another size** (as-4zq6; `spotNow` beside `boxNow` in `core/areaSpace.ts`, `effectsToSave`, `effectsOnOldPicture` in `core/images.ts`). A saved spot keeps the size it was drawn at (`of`, as a named area's box does) and is read onto the listed size through a take's own picture, so it stays on the same things: that is what the tab shows and the game gets. Before the take in the game is replaced or unchosen, `rebaseSpots` writes each spot as it reads on the listed picture through the outgoing take, so the new take shows it at the same place and later size changes are cut through the picture the game then has; one that no longer fits is marked `anotherTake` and not read through another take. The effects written on choosing a take are read through that take. One with a corner or its mark off the new picture, or that cannot be told (another shape and no take's picture, or saved without `of` and a take made for another size), comes to the page as `lost`: the game plays the effect where it places it, the row says "Your shape no longer fits the picture: draw it again.", and the edits keep the old shape (it returns with the old size) until a new one is drawn. A spot sent back as it was shown stays as saved. A changed one is measured on the `of` sent with it (none, as from an agent: the listed size), so a page not yet told of a new size cannot pass old fractions off as new ones; the tab takes the effects anew when the listed size changes, or when the worn edges of the take in the game are cut off or kept (as-9zhy). A spot saved without `of` is read as drawn for the chosen take's size, so one saved long ago is accepted again on a take made for the new size, as a named area's box is. A lost shape is dropped by drawing one and going back to the game's. While the entry in the game is still of another size (before Bring all), each effect keeps the spot the entry has. **The light's mark** (as-9r3a; `docs/ui/as-9r3a-spot-light.html`, `mark` in `EffectEditSchema`, `middleOf`, `moveMark`, `nudgeMark` in `core/spot.ts`): an effect with a spot may also have `mark: [x, y]` (fractions of the picture, 0 to 1, anywhere on it, inside the shapes or not), where its light comes from; absent, the renderer uses the middle of the shapes (`middleOf`, the box round every corner, is only where the studio draws an unmoved mark). It is saved in the same `PUT …/effects` set as the spot, exported on the manifest effect as `mark` (only for an effect with a spot that is on, `effectsForGame`) and handed to `setEffects` beside `spot`. While drawing, the yellow mark (dot in a dashed ring, drawn above the corners) is dragged on the overlay, or moved by Alt with the arrows (1% of the picture a press), each saved at once; a press on it that goes nowhere picks the shape under it, and it cannot be grabbed while a new shape is being placed. A moved mark stays on the same spot when shapes change; "Light from the middle" removes it, and so does taking away the last shape or Back to the game's. The spot line says "light from a marked point" when it is stored, and pointing at a row shows it as a small dot.

**Full screen for looking** (as-zz1t; `ui/features/images/useFullScreenLook.tsx`, `docs/ui/as-zz1t-*.html`). On the Make, Fine-tune and Named areas tabs F puts the tab's picture in the browser's full screen (Patches has one of its own, below). Each panel hands the hook what the tab shows now (its name and the picture, or the tab's own message while the game's version is not there) and how ← and → step; on Make a JPEG picture's game version is named "Take 3 · 184 × 184 · JPEG", the size its caption shows (as-lnbi); with no picture it hands none, F does nothing and the tab leaves "F full screen" out of its keys. The picture is drawn whole and as large as fits (`LookBox`; Make's one picture by `object-fit: contain`), unlike Movement's, which fills the screen and crops; its name shows at the foot for two seconds on opening and after each arrow. On Fine-tune, S also switches between the picture before and after the fine-tune there, as on the tab (as-o7g9; the panel's `onKey` on what it hands the hook, naming the picture again each press); C, D and Z do nothing. Nothing else works there: a listener on the window in the capture phase takes every key, so no tab, pager or job-tab handler hears one, and no pointer handler is on the overlay. F, Esc or the browser leaving full screen close it, and focus returns to where it was (a panel may name another place, as Fine-tune and Make do, as-solo, as-glet). F is not heard while typing, with Command, Control or Option held, or while a dialog or question is on the page (one kept in a closed tab does not count). Movement's full screen is its own and is not this one.

**Patches' full screen** (as-mrxj; `ui/features/images/PatchFullScreen.tsx`, `patchFull.ts`, `docs/ui/as-mrxj-*.html`). F on Patches fills the screen with the image's chosen take and every switched-on patch laid over it (the game's order, a patch on top of another after it), in the version the tab is set to, with a floating panel: the image's patches, each with a tick, the picked one with `‹ Take n of m ›` and Choose, and the keys (↑ ↓ patch, ← → every take of it, wrapping and switching it on, Space on/off, C choose, H fold to one line, F or Esc close). m is the newest take's number, so a take keeps the name the tab gives it. The rules are pure in `patchFull.ts`: a patch not picked shows its chosen take, or with none the one it was left at. Only Choose changes anything (the same request, question and refusals as the tab; a take laid over the picture is marked seen, as on the tab). The tab's amber and red lines stand under the picked patch, and a take not in the game's look is left out with its reason there; where the image itself cannot be shown, the tab's message stands on black with the panel. The overlay belongs to `GamePatchesPanel`, so it outlives moving between patches, and on closing opens the patch picked last on the tab at its take, on or off; focus returns to where it was before F, or to that patch; from a take card it moves on to the take now looked at. The panel is dragged by its grip as Movement's is (`useDragFloat`), its place kept under `content-studio.patches-float`; nothing else is kept. As in the other full screens the page hears no key and Tab moves nowhere (outside the question), so Space can never press a button: the keys do all the panel does.

**Pictures on an image's page** (as-5wln, replaced by as-uucl.1 to .4; `FitPicture` in `ui/features/images/FitPicture.tsx`). Every picture is as wide as its panel, up to its own pixel size. Make never fits its to the window's height, so a tall one scrolls the page. Fine-tune, Patches and Named areas (as-zkky) also cap the picture's width so that it is never taller than 92% of the window's height (as-bt1m.1), so the whole of it can be in view to mark it. The three draw its box with `FitPicture` (as-5068), which takes the shape shown, the take, the image's size and, on Named areas, the pinned bar's height (`--bar-height`). All three draw one take at one width (as-fuaz): `markedFit` (`core/imagePixels.ts`) gives the width rule the narrower of the take's shape (what Fine-tune shows) and the image's (what Named areas and Patches' game view show), so that either fits the window whole, and caps it at the pixels the image keeps of the take across (`max-width`), so that no view enlarges it; nothing a tab puts beside or around the picture may take width from its panel. The one width rule is `.whole-in-view`, `width: min(100%, calc((92dvh - var(--bar-height, 0px)) * var(--picture-ratio, 1)))`, so a change to how a picture fits is made there once. The Movement tab is not on that rule: it fits its stage to the room below where its frame starts, which `MovementPanel` measures, with a floor and full screen (as-0234, below). Make sizes its pictures by width (see The workbench); Fine-tune, Patches and Named areas have their own sections.

**What the game gets, on Named areas and Movement** (as-nfth; `ui/gameLook.ts`, `ui/features/images/GameLook.tsx`, `docs/ui/as-nfth-states.html`). Both tabs have the box of Make and Patches, ticked on arrival, each tab its own tick while the page is open, nothing saved: on Named areas first on the line of patch switches, on Movement in a group "Picture" first in the list (and so in the full-screen panel). It is there whenever the image has a chosen take. Ticked, the picture is the take's game version (`/takes/:n/game`) with each patch switched on as its own (`…/patches/:patch/takes/:n/game`); unticked it is the model's, cut to the game's shape (`object-fit: cover`, the same centred crop as `cropWindow`; `rendererSource` cuts the picture handed to the motion renderer too, and hands it the laid patches that have loaded with it, as `patches()`, each cut the same way, so an effect that redraws the picture lays them over what it redraws as the game does and does not paint the bare painting over a patch; the scene is handed the picture anew when a patch is laid, lifted or loaded, and a paused canvas is painted again, as-eszr), so boxes and spots, saved as fractions, stand on the same things in both. Where the game has no picture of the take, the reason stands in its place with "Show what the model made" (being brought, waiting for the upscaler, not brought, the style to fix, or a picture that is gone or cannot be read): no model picture takes its place unasked, areas cannot be picked and spots cannot be drawn. A patch with none is left out, named by an amber line and marked beside its switch. A picture of an old look is shown, chip "Old look", and stays up while the new one is made, unless it was brought for an image of another shape than the one listed now (as-srtb; the size its look names, `reshaped` in the views): it is cut differently from what boxes and spots are saved against, so a message stands in its place ("made for another size"), a patch like it is left out with its line and mark, and while it is being brought again, or a Bring all run has still to bring it, the tab says so. One of the same shape lines up and stays. The views say what `look` cannot (`gameStanding` in `services/upscaler.ts`): `held` ('current' | 'old') on a take being brought that already has a picture, and `why` ('lost' | 'upscaler') on one that has none. The picture's address changes with the look and between old and new only, so a landing picture replaces it by itself; the patches query is polled while a patch take is being brought. Choosing a take whose stored game picture cannot be decoded makes it again. Named areas' full screen (as-zz1t) shows what the tab shows: the same pictures as the box chooses, or, while the game's picture is not there, the message's two sentences in place of it, with no button and no line for a patch that is left out.

**Patches' picture** (as-uucl.3, as-bt1m.1; `ui/features/images/PatchWorkbench.tsx`, `.patch-bench`, `.patch-band`, `.patch-row`, `.patch-picture` in `styles.css`). It reads top to bottom as the controls band (the words on the left; the model, count, Make, Stop and key hints on the right, stacked in a panel under 701 px), the take's row ("Looking at Take n" with Patch off/on, Drop and Choose or Un-choose pushed right, which the Un-choose question replaces while open, so the picture stays in view), the picture, and the takes. The open patch's box has no padding at its sides, and the list of a portrait image is beside it only with room for both (above; `useRoom` measures the panel and the window, also as the tab opens). The picture's box is as wide as Fine-tune draws the take, in the game view and the model's alike, so ticking "What the game gets" never changes its width, at the shape of what is shown (`FitPicture`), and never taller than 92% of the window's height (`.whole-in-view`, as-bt1m.1), so the whole picture can be in view and a mark dragged over all of it; the page scrolls for the takes below. The game's picture is the browser's pixelated enlargement of it, and the placeholder for a look still being brought takes the same box. An old game picture made for another shape than the image now has (as-tcn8; `otherShape` in `ui/gameLook.ts`) is not shown with the box ticked: whether it is the image's take, a patch underneath or the take laid over it, Named areas' message and "Show what the model made" stand in the picture's place (below), so nothing can be dragged on it, and the take's close-up is left empty. Full screen shows the message's sentences, with its panel. Make still shows it.

**Sound effects and Scenes through the MCP (as-8e1z.5).** The `studio_act { method, path, body?, confirmed? }` tool does a step of a page of the web UI by calling the studio's own route over the loopback with the studio's own Host and Origin, after the step is found in `ACTIONS` (`src/server/mcpActions.ts`; `matchAction` takes a method and a route template, with the same refusal of `..` and encoded slashes as reading). So the zod body checks, 409 refusals and the consumer rules apply as for the page, and a refusal comes back as `isError` with the status and the reason. The Sound effects and Scenes steps are `EFFECTS_AND_SCENES_ACTIONS` (`src/server/mcpActionsEffectsScenes.ts`), one entry per change route of `effectsRoutes` and `scenesRoutes` (and the take and Make all routes they instantiate): Refresh from the game, an effect's description (set, keep mine, forget), takes (make, choose, un-choose, accept, stop, drop, fades, level, trim), Make all (make, close the report, stop all), measuring a part's loudness and saving a scene's mix. A test holds the list to the route table. Where the page asks the person to confirm (forget a description, un-choose a take, Make all) and for dropping a take (the page drops on the click; deleting is confirmed here, §10; see No clip is deleted unconfirmed below), the entry carries `confirm` and `studio_act` refuses until the call says `confirmed: true`, which the agent sets only once the user agreed; nothing changes before. The Scenes page's unsaved-changes dialog guards a browser draft and has no counterpart: a save is one call. The Sound effects model row (`PUT /api/effect-model`) and the Scenes page's Refresh from the game (`POST /api/parts/:part/refresh`, the route of Refresh dialog) belong to the Setup entry and to the one entry of the part route, which as-8e1z.4 lists under Images (the other children reuse it, never list it twice). `POST /api/scene-loudness/:part` takes `{}` when no scene is open.

**Images through the MCP (as-8e1z.4).** The Images steps are `IMAGE_ACTIONS` (`src/server/mcpActionsImages.ts`), one entry per change route of `imagesRoutes` (and the take and Make all routes it instantiates), through `studio_act` as above: the image style, an image's words, its act style, settling a changed game description, named areas, effects, zoom, takes (make, mark seen, choose, un-choose, accept, stop, drop, copy another image), Make all and Bring all, patches (remake, take, choose, un-choose, stop, keep) and fine-tunes (make, use, drop). Refresh from the game on an act's Images page is `POST /api/parts/:part/refresh` with the act's id (the route of Refresh dialog and of the Music and Scenes pages' Refresh too), listed here until the Setup and Narration entries land, when the duplicate test in `mcpActionsImages.test.ts` makes whoever lands second drop one; the model row is `PUT /api/image-model`. A test holds the list to the route table. Make all, and choosing, un-choosing and dropping a take (an image's or a patch's), carry `confirm`: the page asks a question before Make all, and for the rest only when patches or named areas would be set aside, but the server does not enforce that question, so the registry asks every time, and a drop deletes a clip (§10). Image making spends no credit, so no entry carries a cost.

**Music and Stingers through the MCP (as-8e1z.3).** `MUSIC_ACTIONS` (`src/server/mcpActionsMusic.ts`) adds every change route of the Music and Stingers pages to `ACTIONS`, held to the route table by a test: a track's brief (`PATCH`, keep mine), takes (make and retry, stop, choose, un-choose, accept, drop, fades, trim, move), removing a track the game no longer lists, Make all with its batch close and stop, and Refresh from the game for the stingers (an act's is the part route, listed once, under Images). The music model's save (`PUT /api/music/model`) is listed under Setup, where the UI shows it. The web UI asks first for un-choose and for removing a track, so those entries carry `confirm`; so does dropping a take, which deletes its file though the page's Drop does not ask (as-uxzq). Moving a take has no question in the UI and none here. Music has one paid model, ElevenLabs' `eleven`, whose price the UI shows on the button: an entry with `spends` (new takes or a retry, Make all) needs `confirmed: true` when a call could spend credit. `mcp.ts` holds none of the conditions for that: before it asks, it posts the same body to the route's cost check, `<path>/cost` (`POST /api/music/tracks/:id/takes/cost`, `POST /api/music/lists/:id/make-all/cost`; added by `takeListRoutes` and `makeAllRoutes` for a service with a `cost` method, from the studio's own origin only), which parses the body as the step does and runs the step's own checks (`MusicTakes.cost` and `makeAllCost`, sharing `checkMake` and `planPress` with `make` and `makeAll`) without queueing or writing anything. It answers the refusal the step would give, passed on as any refusal is (`<status> <body>`; a track or list that is not there is a 404 naming it, "There is no track <id>."), or a `SpendCheck` (`core/spendCheck.ts`): `{ ok, price }`, the paid model's price a minute (null when free), which the question names; or `{ ok, unchanged }` for a Make all that would make nothing, which `studio_act` answers at once without calling the step, so nothing can start unasked in between. Reserving the take numbers is checked too: a broken board, and a board folder that refuses writes (`refuseUnwritable`, which looks and writes nothing; a full disk shows only when the step writes). An answer it cannot tell is asked about, and a spending entry with no cost check is refused there; a test holds every spending entry to one. A call already confirmed goes straight to the step, which refuses by itself. A new spending step marks its entry `spends` and gives its service `cost`, and writes no check in `mcp.ts`. The web UI does not call the cost checks. Saving the model spends nothing and asks nothing. A call that needs a confirmation sends nothing. `/mcp` answers 415 to a request that is not `application/json`, so a page of another site, which cannot send JSON without a preflight the server never answers, cannot reach it even with no Origin.

**Setup and Narration through the MCP (as-8e1z.2).** The steps of the Setup and Narration pages are `SETUP_AND_NARRATION_ACTIONS` in `src/server/mcpActionsNarration.ts`: one entry per non-GET route of `setupRoutes` and `narrationRoutes`, bar the part's Refresh dialog (`POST /api/parts/:part/refresh`) and the Music model (`PUT /api/music/model`, saved from Setup's Models panel), which the Images and Music lists carry as one route each. Each has the body in a few words, where a step can spend credit naming the amount confirmed in it (`confirmedCost` / `confirmedCredits` or `spendUpTo` / `creditsUpTo`, which the route checks as for the page), and `confirm` where the page asks the person (deleting a take or an audition, cleaning lines in the game and putting them back, a level, freeing ElevenLabs voices, casting, forgetting all ruled-out voices, the model switch and a changed model or voice setting under recorded lines); deleting a take asks here though the page's Drop does not, since no clip is deleted unconfirmed. A record batch (`POST /api/parts/:part/jobs`) asks only when its `orphans` is not empty, naming how many clips it deletes; a measure or check job, and a batch with no orphans, goes ahead (as-uxzq). A test holds the list to those route tables. `studio_act` also takes `files` (base64 recordings) for the one form route, clone-voice. A path that would reach another route once the URL is parsed (a tab or newline in a name) is refused, both in the matcher and by comparing the URL's path.
