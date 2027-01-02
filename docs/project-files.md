# Content Studio's files

This is the reference for the files Content Studio reads and writes in a game's repository: what
each one is for, who writes it, and every field it holds. It is written for the people who set a
game up for the studio and for the game's own code that reads what the studio makes.

The examples start from the studio's sample project (`test/fixtures/sample`), a tiny game with
three acts in English, Swedish and German, with values added where the sample leaves a field at its
default, so that every field is shown.

> **Status.** This is version 2 of the format, and every part of it is in effect: the project
> file (its top level and the `narration`, `music`, `images`, `meshes`, `effects` and `scenes` sections),
> the game's lists, the studio folder `content-studio/` with its `.gitignore`, edits, locks and
> cache, and what the game plays. The studio reads no earlier version (epic as-6u9).

## The four kinds of file

Every file belongs to one of four kinds, and the format follows that split:

| Kind                    | Written by     | Read by    | Where                                |
| ----------------------- | -------------- | ---------- | ------------------------------------ |
| **The project file**    | you, and Setup | the studio | `content-studio.json`                |
| **The game's lists**    | the game       | the studio | wherever the game keeps them         |
| **The studio's own**    | the studio     | the studio | the studio folder, `content-studio/` |
| **What the game plays** | the studio     | the game   | wherever the game wants them         |

- **The game's lists** say what there is to make: the lines of dialog, the music tracks, the
  images, the sound effects and the scenes. The game writes them, usually with an extractor that
  its project file names under `refresh`, and the studio never changes them.
- **The studio's own files** hold what a person decided in the studio (_edits_) and what was made
  from what (_locks_). They live in one folder with a fixed layout, and are committed with the game.
  Only the cache in it is not.
- **What the game plays** is the clips, each folder's manifest, and the scenes' mixes. Their paths
  are the game's choice, so the project file names them.

The project file names the game's paths only. Everything the studio owns is found by convention
inside the studio folder, so every game's studio folder looks the same.

## Words used throughout

- A **part** is a chapter of the game: RetroQuest calls them acts. Path templates use `{part}` for
  the part's id.
- A **language** is one the game is narrated in, by its code (`en`, `sv`). The first one listed is
  the **source language**; the others are translations of it. Narration paths use `{language}`.
- An **item** is one thing in a game's list: a line, a track, an image, an effect or a scene. Every
  item has an `id`, unique in its kind, that names it in every file.
- A **take** is one attempt at making an item. The take the game plays is the _chosen_ one.

## The project file: `content-studio.json`

The file in the game's root that tells the studio where everything is. The studio finds it by
walking up from the folder it is started in. Its Settings page shows every setting in it, each
named and explained as its JSON Schema (`$schema`) does, and changes some of them one at a time;
the others are changed on Setup, on Characters or here in the file.

```json
{
  "$schema": "https://raw.githubusercontent.com/rmstdope/content-studio/main/schema/content-studio.schema.json",
  "version": 2,
  "name": "Sample Quest",
  "description": "A tiny project for working on the studio.",
  "env": ".env",
  "partLabel": "Act",
  "parts": [
    { "id": "act1", "title": "Act I: The Lantern" },
    { "id": "act2", "title": "Act II: The Road" },
    { "id": "act3", "title": "Act III: The Crown" }
  ],
  "languages": ["en", "sv", "de"],
  "refresh": {
    "part": "sh tools/refresh.sh {part}",
    "shared": "sh tools/refresh-shared.sh"
  },
  "narration": {
    "from": { "part": "tts/{part}/{language}/script.json" },
    "models": {
      "fish": { "audition": "s2.1-pro-free", "draft": "s2.1-pro-free", "final": "s2.1-pro-free" },
      "elevenlabs": { "audition": "eleven_v3", "draft": "eleven_v3", "final": "eleven_v3" }
    },
    "output": { "codec": "mp3", "bitrate": "64k", "channels": 1, "lufs": -16 },
    "generate": {
      "fish": { "temperature": 0.7, "topP": 0.7, "speed": 1 },
      "elevenlabs": { "stability": 0.5, "similarityBoost": 0.75, "style": 0 },
      "minHeard": 0.9,
      "minAlike": 0.55,
      "paceLimit": 1.5,
      "takes": 3,
      "chunkLimit": 400,
      "parallel": 4,
      "transcriber": "mlx-whisper",
      "whisperModel": "mlx-community/whisper-large-v3-turbo",
      "soundAlike": { "en": [["Lyria", "Liria"]] },
      "sceneCueSpeakers": ["narrator"]
    },
    "audition": {
      "phrase": {
        "en": "Come in out of the rain, child. Sit by the fire, and I will tell you how it all began."
      },
      "candidatesPerRound": 5,
      "searchLanguage": "en"
    },
    "clips": "audio/narration/{part}/{language}",
    "manifest": "audio/narration/{part}/{language}/manifest.json"
  },
  "music": {
    "from": { "part": "tts/{part}/music.json", "shared": "tts/stingers.json" },
    "model": "balanced",
    "clips": "audio/music",
    "manifest": "audio/music/manifest.json"
  },
  "images": {
    "from": {
      "part": "tts/{part}/images.json",
      "lists": [{ "id": "steam", "title": "Steam", "file": "tts/steam/images.json" }]
    },
    "takeSize": { "longSide": 1920 },
    "model": "klein",
    "motion": "web/src/motion.ts",
    "clips": "web/public/images/generated",
    "manifest": "web/public/images/generated/manifest.json"
  },
  "meshes": {
    "from": { "shared": "tts/meshes.json" },
    "clips": "web/public/meshes",
    "manifest": "web/public/meshes/manifest.json"
  },
  "effects": {
    "from": { "shared": "tts/effects.json" },
    "model": "small-sfx",
    "clips": "audio/effects",
    "manifest": "audio/effects/manifest.json"
  },
  "scenes": {
    "from": { "part": "tts/{part}/scenes.json" },
    "output": { "lufs": -20, "tolerance": 2 },
    "mix": "web/scenes/{part}.mix.json"
  }
}
```

### The top level

| Field                                            | What it is                                                                                   | Default  |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------- | -------- |
| `$schema`                                        | The JSON Schema of this file, so an editor completes fields and flags mistakes.              | none     |
| `version`                                        | The format's version. This document describes `2`. The studio refuses any other, or none.    | required |
| `name`                                           | The game's name, shown in the studio.                                                        | required |
| `description`                                    | What the game is, in a sentence or two. Shown on Setup.                                      | `""`     |
| `env`                                            | The file holding the API keys (`FISH_AUDIO_API_KEY`, `ELEVENLABS_API_KEY`). Never committed. | `".env"` |
| `partLabel`                                      | What the game calls a part, in the studio's words ("Act", "Chapter").                        | `"Part"` |
| `parts`                                          | The parts in play order: `{ id, title }` each. The id is letters, digits, `-` and `_`.       | required |
| `languages`                                      | The languages the game is narrated in. The first is the source language.                     | `["en"]` |
| `refresh`                                        | The game's commands that write its lists (below).                                            | none     |
| `narration`                                      | Narration: the dialog and its voices (below).                                                | required |
| `music`, `images`, `meshes`, `effects`, `scenes` | The other sections, one per kind of content. Each is optional.                               | none     |

`refresh.part` writes one part's lists, of every kind; `{part}` in it is replaced by the part's id.
`refresh.shared` writes every list that belongs to no part: the images of no part, the stingers, the meshes and the sound effects
alike, so a game with several extractors for them runs them all in this one command. The studio runs one of them, in the project root, only
when you press **Refresh** on a page that shows a list it writes, and never otherwise.

### The sections

Every section has the same skeleton. A field a kind of content has no use for is simply absent.

| Field              | What it is                                                                                                                          |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `from`             | The game's lists: `part`, a path with `{part}` for a list per part; `shared`, a path for one list for the whole game. At least one. |
| `models` / `model` | The models takes are made with. Narration has a model per provider and stage; the other kinds have one.                             |
| `output`           | What the made file must be: format, loudness, size.                                                                                 |
| `generate`         | How takes are made and checked.                                                                                                     |
| `clips`            | The folder the chosen takes are written to, for the game to play.                                                                   |
| `manifest`         | The manifest in that folder, which the game reads.                                                                                  |

Paths are relative to the project root and may not leave it. A path that differs per part contains
`{part}`; with more than one language, every narration path contains `{language}`. Music, images,
meshes, effects and scenes are the same in every language, so their paths never do.

### `narration`

| Field                                            | What it is                                                                                                                                                                                            | Default                                   |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `from.part`                                      | Each part's dialog, per language.                                                                                                                                                                     | required                                  |
| `models.fish.audition` / `draft` / `final`       | The Fish model of each stage. Any whose price the studio knows.                                                                                                                                       | `s2.1-pro-free`                           |
| `models.elevenlabs.audition` / `draft` / `final` | The ElevenLabs model of each stage, for characters cast with an ElevenLabs voice.                                                                                                                     | `eleven_v3`                               |
| `output.codec`                                   | `mp3`.                                                                                                                                                                                                | `mp3`                                     |
| `output.bitrate`                                 | The MP3 bitrate.                                                                                                                                                                                      | `64k`                                     |
| `output.channels`                                | `1` or `2`.                                                                                                                                                                                           | `1`                                       |
| `output.lufs`                                    | The loudness each clip is levelled to, in integrated LUFS; `null` leaves it as made.                                                                                                                  | `null`                                    |
| `generate.fish`                                  | Fish's voice settings: `temperature` and `topP` (0 to 1), `speed` (more than 0).                                                                                                                      | 0.7, 0.7, 1                               |
| `generate.elevenlabs`                            | ElevenLabs' voice settings: `stability` (0, 0.5 or 1), `similarityBoost` and `style` (0 to 1).                                                                                                        | 0.5, 0.75, 0                              |
| `generate.minHeard`                              | The share of a line's words Whisper must hear for a take to pass.                                                                                                                                     | `0.9`                                     |
| `generate.minAlike`                              | How alike a take must sound to the character's cast voice to pass (0 to 1).                                                                                                                           | `0.55`                                    |
| `generate.paceLimit`                             | How many times slower or faster than the character usually speaks a take may be and still pass.                                                                                                       | `1.5`                                     |
| `generate.takes`                                 | How many takes of a line are tried before the best is kept.                                                                                                                                           | `3`                                       |
| `generate.chunkLimit`                            | The longest piece sent in one request, in characters; 100 or more.                                                                                                                                    | `400`                                     |
| `generate.parallel`                              | How many requests run at once.                                                                                                                                                                        | `4`                                       |
| `generate.transcriber`                           | `mlx-whisper` checks each take; `none` makes one unchecked take.                                                                                                                                      | `mlx-whisper`                             |
| `generate.whisperModel`                          | The Whisper model.                                                                                                                                                                                    | `mlx-community/whisper-large-v3-turbo`    |
| `generate.soundAlike`                            | The game's own words that sound the same, by language: groups of two or more words or phrases. Whisper writing one for another still counts as heard. Saved from the Words that sound the same panel. | `{}`                                      |
| `generate.sceneCueSpeakers`                      | The speakers whose lines follow their scene's cue.                                                                                                                                                    | `["narrator"]`                            |
| `audition.phrase`                                | The standard audition phrase, by language. A language without one borrows a character's longest line. Each must fit in one piece (`chunkLimit`).                                                      | the phrase above, for the source language |
| `audition.searchLanguage`                        | The language the voice library is searched in for the source language's voices.                                                                                                                       | `en`                                      |
| `audition.candidatesPerRound`                    | How many voices an audition round brings in.                                                                                                                                                          | `5`                                       |
| `clips`                                          | The folder of a part's clips, per language.                                                                                                                                                           | required                                  |
| `manifest`                                       | That folder's manifest.                                                                                                                                                                               | required                                  |

### `music`

| Field               | What it is                                                                                                                                        | Default    |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| `from.part`         | Each part's loops.                                                                                                                                | none       |
| `from.shared`       | The stingers: short pieces for the whole game, at most 10 seconds each.                                                                           | none       |
| `model`             | The music model takes are made with (`balanced`, `quick`, `quickest`, `careful`, `short`, `shortest`, `eleven`); a take can be made with another. | `balanced` |
| `clips`, `manifest` | Where the chosen takes go.                                                                                                                        | required   |

### `images`

| Field               | What it is                                                                                                                                                                     | Default  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| `from.part`         | Each part's images. An image several parts list is one image.                                                                                                                  | required |
| `from.lists`        | Lists of images of no part (`id`, `title`, `file`), each on a page of its own (below).                                                                                         | none     |
| `model`             | The image model takes are made with: `klein`, `z-image-turbo` or `qwen-image`; a take can use another.                                                                         | `klein`  |
| `takeSize.longSide` | The longer side new takes are painted at, in pixels (256 to 2048). Takes already made keep their size.                                                                         | `1024`   |
| `motion`            | The game's motion renderer, a module in the project (see below). Read only.                                                                                                    | none     |
| `clips`, `manifest` | Where the chosen pictures go, one `<id>.png` each (`<id>.jpg`, a JPEG, where the game names the picture `.jpg` or `.jpeg`), and a chosen patch's `<id>.<patch>.png` beside it. | required |

The look every image shares is the studio's own, in the images edits (below).

**Lists of no part.** `from.lists` names pictures that belong to no act, such as a shop's art:
`[{ "id": "steam", "title": "Steam", "file": "tts/steam/images.json" }]`. `id` is a slug that no
part has, `title` is the name of the list's page, and `file` (no `{part}` and no `{language}`) is a
list in the same form as a part's images, written by `refresh.shared`. No part's style addition is
added to these images, and any `patches` and `areas` they list are ignored. An image in such a list
and in any other list is a clash: it is made and chosen from neither until the game lists it once.

**The motion renderer.** `motion` is a path inside the project to a TypeScript or JavaScript module
that the studio bundles in memory (with what it imports, all inside the project) and runs in the
browser on an image's Movement tab, so an image moves as the game shows it. The module exports
`EFFECT_TYPES`, a list of `{ type, title, spot, placement?, settings: [{ id, title, min, max, step, default }] }`
(each `type` once, each `default` between `min` and `max`; `spot` is no longer read, `placement` says where the game puts the effect when no spot is given: a list of shapes in the same form as a `spot` below, `"whole"` for the whole picture, `"fixed"` when the game cannot place the effect anywhere else, or absent when the renderer does not say; the Movement tab shows it on every effect's row, starts a shape drawn in the studio from a copy of it, and, for `"fixed"`, offers no drawing and neither plays nor exports a shape drawn earlier), and `createMotionScene()`, which returns
a scene: `resize(width, height, { width, height })` (the canvas, and the picture's own size),
`setEffects(specs, instant)` with `specs` of `{ kind, settings?, spot?, mark? }` (`mark`, with a `spot`, is `[x, y]` as fractions of the picture: where the effect's light comes from, for glints, clouds or a glow; absent, the middle of the shapes; `spot` as in the manifest below: the shapes, each a list of `[x, y]` corners as fractions of the picture, that the effect is placed on, as the game places it; how far the effect reaches from them is the renderer's, so smoke may drift past its shapes where fire stays inside them; the studio does not clip the canvas itself, so a renderer that ignores `spot` plays the effect over the whole picture; it ignores a `kind` the renderer does not have, since the studio keeps exporting an effect whose type the renderer dropped until the user presses Remove), `step(ms)`, `draw(ctx)` and
`isEmpty()`, and optionally `setSource({ image, width, height, patches })`, for effects that redraw the picture (see below). The studio draws the slow zoom itself. A module that resolves, through a symlink, to a file outside the project (a linked package store) is refused. Without `motion` the Movement tab says the
project names no renderer.

**Redrawing the picture, and its patches.** The studio draws the picture and its laid patches under
the renderer's canvas, so what the renderer redraws covers a patch unless it draws the patch too.
`setSource` hands it what to redraw: `image`, anything `drawImage` takes, `width` × `height` pixels
(cut to the game's shape; these need not be the numbers `resize` was given for the picture), and
`patches()`, which returns the patches laid over the picture now, in the order the game lists
them, each also something `drawImage` takes, cut to the same shape as `image`; draw each over the whole of
what you redraw, in that order. A patch that is switched off, or whose picture has not loaded, is
not in the list. Call `patches()` in `draw` rather than keeping what it returned.

`setSource` is called when the scene is made, if the picture has loaded by then, and again whenever
the picture loads (another take, or the model's picture in place of the game's), a patch is laid or
lifted, or a laid patch's picture loads. So a copy the renderer made of `image`, with or without
patches, must be made again on each call. `draw` can be called before the first `setSource`: draw
nothing of the picture until then. A paused canvas is drawn again after a patch changes.

The manifest lists each chosen image as `"cottage": { "file": "cottage.png", "width": 640, "height": 400 }`.
When a take of one of its patches is chosen, the entry also has `patches`, keyed by patch id and
with the same fields as an image: `"patches": { "bread-taken": { "file": "cottage.bread-taken.png",
"width": 640, "height": 400 } }`. The patch's picture is transparent, exactly the size of the image's,
in the game's look, and holds only the dots that differ from the image's own picture, each fully
solid or fully transparent. A patch's `width` and `height` are always those of its picture: when the
game lists another size, the entry keeps them until the picture is made again. An image with no patch
in the game has no `patches` key, so a game that ignores patches reads the manifest as before.
Choosing another take of the image takes its patches out of the list and their pictures out of the
folder, and choosing the original take brings both back.

### `meshes`

| Field               | What it is                                               | Default  |
| ------------------- | -------------------------------------------------------- | -------- |
| `from.shared`       | The game's one list of meshes.                           | required |
| `clips`, `manifest` | Where the chosen meshes go, and the game's list of them. | required |

No path has `{part}` or `{language}`: the meshes are the whole game's.

### `effects`

| Field               | What it is                                                                                         | Default     |
| ------------------- | -------------------------------------------------------------------------------------------------- | ----------- |
| `from.shared`       | The game's one list of sound effects.                                                              | required    |
| `model`             | The effects model takes are made with: `small-sfx` or `open-1`; a take can be made with the other. | `small-sfx` |
| `clips`, `manifest` | Where the chosen takes go.                                                                         | required    |

### `scenes`

| Field              | What it is                                                                                                                   | Default  |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------- | -------- |
| `from.part`        | Each part's scenes, with their states and triggers.                                                                          | required |
| `output.lufs`      | The loudness a scene should sit at, in integrated LUFS. Given with `tolerance`, or neither; without them nothing is flagged. | none     |
| `output.tolerance` | How far a scene may be off it, in dB (0 or more).                                                                            | none     |
| `mix`              | Each part's mix: what plays in each scene and how loud. Written by the studio, read by the game.                             | required |

## The game's lists

Every list is a JSON array of items, in the game's order. All lists share three fields:

| Field   | What it is                                                                                                                                                                 |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`    | The item's id, unique in its kind. It names the item's clip, so it is a safe file name: lower-case letters, digits and `-` (a line's id may also hold upper case and `_`). |
| `title` | What the studio calls the item. Optional where the id says enough (lines, effects).                                                                                        |
| `text`  | The game's own words the item is made from: what a line says, what a track, image or effect is.                                                                            |

Fields only one kind has sit beside them. A list that is there and empty means the game asks for
none; a list that is missing means the game has not written it yet.

### A line

A line of dialog (`narration.from.part`):

```json
[
  {
    "id": "a1",
    "title": "The lantern",
    "speaker": "narrator",
    "text": "The lantern still burns.",
    "scene": "lantern-hall"
  }
]
```

`title` is the game's own, and the studio does not use it. `speaker` names the character as the cast does. `scene` is the name of the scene the line belongs
to, if any, as the dialog gives it; the scenes' cues are kept under that name, and it need not be a
declared scene's id.
Between languages, lines are matched by `id`.

### A track

A music track (`music.from.part`, `music.from.shared`):

```json
[
  {
    "id": "village-lane",
    "title": "Village lane",
    "text": "gentle recorder and fiddle, a walk in the morning, unhurried and bright",
    "seconds": 90,
    "bpm": 84,
    "key": "D major",
    "plays": "The lane through the village",
    "file": "audio/game-music/village-lane.wav"
  }
]
```

`seconds` is how long a take is. `bpm` and `key` are optional. `plays` says where the game plays it.
`file` is the music the game plays now, when it is not one the studio made.

### An image

An image (`images.from.part`):

```json
[
  {
    "id": "silver-stag-inn",
    "title": "The Silver Stag Inn",
    "text": "A low timber inn at dusk, lantern light in every window, a silver stag on the sign.",
    "width": 320,
    "height": 200,
    "file": "web/public/images/inn.png",
    "saveTo": "steam/store/header.png",
    "patches": [
      { "id": "bread-taken", "title": "Bread taken", "text": "Remove the bread from the table" },
      {
        "id": "fountain-dry",
        "title": "Fountain dry",
        "text": "No water in the fountain",
        "area": "fountain",
        "over": "bread-taken"
      }
    ],
    "areas": [{ "id": "fountain", "title": "Fountain" }]
  },
  {
    "id": "store-header",
    "title": "Store header",
    "text": "A hooded figure holds a child in the rain.",
    "width": 920,
    "height": 430,
    "lettering": {
      "file": "steam/lettering.png",
      "x": 0.04,
      "y": 0.25,
      "width": 0.46,
      "height": 0.5
    }
  },
  {
    "id": "icon-first-word",
    "title": "The First Word",
    "text": "A small ball of light above cupped hands.",
    "width": 256,
    "height": 256,
    "disc": { "colour": "#2f5488" }
  }
]
```

`width` and `height` are the picture the game shows, in pixels. `file` is optional, as for tracks.

`saveTo` is optional and read only for an image of a list of no part (`images.from.lists`): the
`.png` or JPEG (`.jpg`, `.jpeg`) file, from the game's folder, that a chosen take is saved as,
instead of with the pictures the game shows; its name decides which it is written as. Folders that
are missing are made. A place outside the game's folder, one two
images share, one that is neither, or one in `content-studio/`, `.git/` or on the images
manifest, means that image cannot be made or chosen until the game fixes it.

`patches` is optional (absent or `[]` means the image needs none): the small changes the game lays
over the image when it needs them, in the game's order. Each has an `id` (a slug, used once in the
image), a `title` and `text`, the words for the edit, and optionally `area`, the id of one of the
image's named areas, whose place the patch starts from, and `over`, the id of another patch of the
image that this one lies on top of. The studio shows them on the image's page,
lets the user reword them, makes takes of them and puts the chosen one in the game. An image several parts list must list the
same patches (id, title and words; the order may differ), or the lists disagree.

`lettering` and `disc` are optional, and an image has at most one: what the studio lays over the
chosen take as it writes it. `lettering` asks for the supplied lettering: `file`, a `.png` inside
the project with nothing behind the name (the person puts it there; the studio only reads it), and
the box the name sits in, `x`, `y`, `width` and `height` as fractions of the picture, the whole
lettering fitted inside it, centred, its shape kept. `disc` asks for the painting in a pale disc
with a cream rim, inset 8% on each side, on the flat `colour` (`#rrggbb`). Until the lettering file
is there, readable and see-through, a picture that asks for it is chosen but not written. An image
several parts list takes the first part's.

`areas` is optional (absent or `[]` means none): the named areas the game wants placed on the image,
in the game's order, each an `id` (a slug, used once in the image) and a `title`; the game never
gives coordinates. The studio shows them on the image's page and in the act's list as placed or
still to place. An image several parts list must list the same areas (id and title; the order may
differ), or the lists disagree.

### A sound effect

A sound effect (`effects.from.shared`):

```json
[
  {
    "id": "rain",
    "title": "Rain",
    "text": "Steady rain on a tin roof",
    "seconds": 8,
    "loops": true
  }
]
```

`seconds` is its length. `loops` is true for an effect that plays round and round; absent, it plays
once.

### A mesh

A mesh (`meshes.from.shared`):

```json
[
  {
    "id": "oak-chest",
    "title": "Oak chest",
    "text": "An oak chest with iron bands",
    "kind": "prop",
    "height": 0.6
  }
]
```

`text` says what it is. `kind` is `prop`, `humanoid` or `creature`, and `height` is how tall it
stands, in metres.

### A scene

A scene (`scenes.from.part`):

```json
[
  {
    "id": "lantern-hall",
    "title": "Lantern hall",
    "states": ["plain", "rainy"],
    "triggers": ["door-opens"]
  }
]
```

`states` are the scene's states, the first being the default; `triggers` the moments the game can
fire. Both are lists of ids.

## The studio folder: `content-studio/`

Everything the studio owns, in a folder beside the project file whose name and layout are the same
in every game. The studio writes its `.gitignore` when it starts, if there is none:

```
content-studio/
  .gitignore              written by the studio: keeps cache/ out of git
  narration/
    cast.json             the characters and pronunciations
    act1.edits.json       a part's cues, in the source language
    act1.sv.edits.json    … and in another language
    act1.lock.json        what each of a part's clips was made from
    act1.sv.lock.json
    act1.cleaned.json     the lines cleaned of noise in the game, and when
    originals/act1/       the clips as they were before cleaning (act1.sv/ in another language)
  music/
    edits.json            the studio's changes to the tracks
    style.json            the words every track is made from
    lock.json             the chosen take of each track
  images/
    edits.json            the look, and the studio's changes to the images
    lock.json             the chosen take of each image
  meshes/
    lock.json             the chosen picture and mesh of each mesh
    pictures/<id>.png     each chosen picture, which the mesh is made from
  effects/
    edits.json            the studio's changes to the effects
    lock.json             the chosen take of each effect
  scenes/
    act1.lock.json        each scene's measured loudness
  cache/                  not committed
```

A file of a language besides the source has the language's code before `.edits`, `.lock` or
`.cleaned`; the source language's has none, even in a game with one language, so adding a language never renames
a file. There is one lock beside
each manifest or mix the game reads: per part (and language) for narration and scenes, one for the
whole game for music, images, meshes and effects, whose clips share one folder (and an image or track may be
listed by several parts).

### Edits

What a person decided. An edit never repeats what the game's list already says: it holds only what
differs, by item id.

**A rewording** is the studio's own words for an item, over the game's, kept with the game's words
it was written over:

```json
{ "text": "Rain hammering on a tin roof, heavy and close", "gameWas": "Steady rain on a tin roof" }
```

When the game's words change, `gameWas` no longer matches, and the studio shows both so you can
keep yours or take the game's. Every kind's rewording has this shape.

#### `narration/cast.json`

Every speaker, keyed by the name the dialog's `speaker` uses, and how
words are said.

```json
{
  "speakers": {
    "narrator": {
      "voice": "7d805071401d4b738334f332a8c320c2",
      "voiceName": "Old man bible storytelling",
      "style": "[warm, gentle storyteller]",
      "speed": 0.9,
      "clean": true,
      "level": 80,
      "audition": { "keywords": ["old", "male", "warm"], "phrase": "Sit by the fire." },
      "languages": {
        "sv": {
          "voice": "e48a…",
          "voiceName": "Berättaren",
          "speed": 1,
          "phrase": "Sitt vid elden.",
          "clean": false,
          "level": 120
        }
      }
    }
  },
  "pronounce": {
    "en": { "Act I:": "Act One:", "Lyria": "LEER-ee-a" }
  }
}
```

| Field               | What it is                                                                                               |
| ------------------- | -------------------------------------------------------------------------------------------------------- |
| `speakers`          | The characters, by the name the dialog's `speaker` uses.                                                 |
| `voice`             | The voice's id at its provider (`eleven:` before an ElevenLabs id); absent while uncast.                 |
| `voiceName`         | The voice's name, shown in the studio.                                                                   |
| `style`             | How the character speaks, as a cue: what each line gets unless it has its own.                           |
| `speed`             | The character's own speaking speed (0.5 to 2), in place of the project's.                                |
| `clean`             | `true`: new recordings of the character are cleaned of background noise.                                 |
| `level`             | How loud the voice plays, in percent (a whole number, 10 to 200; 100 when absent).                       |
| `audition.keywords` | What a voice search for the character looks for.                                                         |
| `audition.phrase`   | The character's own audition phrase, in place of the project's.                                          |
| `languages`         | The casting in a language besides the source: `voice`, `voiceName`, `speed`, `phrase`, `clean`, `level`. |
| `pronounce`         | By language: written words → how they are spoken, applied in the order listed.                           |

A speaker's casting in the source language is its own fields, and its casting in another language
is under `languages`, so a game with one language never sees language codes there. The tables
that belong to the whole project (`pronounce` here, `soundAlike` and `audition.phrase` in the
project file) are keyed by language, the source included.

A character is the same in every part. To give one a different voice in a part, the game names the
speaker differently (`narrator-act2`).

#### `narration/<part>.edits.json`

A part's cues.

```json
{
  "cues": {
    "a1": "[hushed, the words almost breathed]",
    "a4": "[ashamed] I did it. [resolute] I will fix it."
  },
  "scenes": {
    "lantern-hall": "[slow, like opening an old storybook]"
  }
}
```

`cues` replaces the character's style for one line, by line id: a cue alone, or the line's words
with cues placed between them. `scenes` gives a scene's lines a cue, for the speakers in
`generate.sceneCueSpeakers`; a line's own cue wins. In a language besides the source, a line
follows the source language's cue until its own file gives it one.

#### `music/edits.json`

The studio's changes to tracks, by track id.

```json
{
  "village-lane": {
    "text": "recorder and fiddle, a bright morning walk",
    "gameWas": "gentle recorder and fiddle, a walk in the morning, unhurried and bright",
    "seconds": 60,
    "bpm": 90,
    "key": "G major",
    "actStyle": false
  }
}
```

Each field is optional: `text` and `gameWas` together, `seconds`, `bpm` (30 to 300, `null` for none),
`key` (`null` for none) and `actStyle` (only ever `false`: the act's style is left out of this loop).

#### `music/style.json`

The words every track is made from, the studio's own: `game` for the whole game, and `acts`, the
words added for each act's loops, by part id. Both are optional.

```json
{
  "game": "small folk group: lute, recorder, hand drum, warm and close",
  "acts": { "act1": "homely and unhurried, late-day warmth" }
}
```

#### `images/edits.json`

The look of every image, and the studio's changes to images.

```json
{
  "style": {
    "look": "Flat 16-colour pixel art, hard edges, a limited warm palette.",
    "keepOut": "text, letters, modern objects, gradients",
    "palette": ["#0d0d1a", "#1f1f3d"],
    "colourDepth": "16-bit",
    "dithering": "patterned",
    "parts": { "act1": "Warm late-day light" }
  },
  "images": {
    "cellar-door": {
      "text": "A heavy iron-banded door at the foot of a worn stair.",
      "gameWas": "A heavy iron-banded door at the foot of a stair.",
      "partStyle": "act2",
      "areas": {
        "door": {
          "x": 40,
          "y": 20,
          "width": 60,
          "height": 120,
          "point": { "x": 70, "y": 90 },
          "of": { "width": 320, "height": 200 },
          "cut": { "x": 10, "y": 6, "width": 236, "height": 148 }
        }
      },
      "takeAreas": {
        "2": {
          "door": {
            "x": 42,
            "y": 22,
            "width": 60,
            "height": 118,
            "point": { "x": 72, "y": 90 },
            "of": { "width": 320, "height": 200 },
            "cut": { "x": 10, "y": 6, "width": 236, "height": 148 }
          }
        }
      },
      "effects": {
        "dust": {
          "title": "Dust",
          "on": true,
          "patch": "bread-taken",
          "patchTitle": "Bread taken",
          "settings": { "amount": 1.25 },
          "spot": [
            [
              [0.1, 0.5],
              [0.4, 0.5],
              [0.25, 0.9]
            ]
          ],
          "mark": [0.8, 0.05],
          "of": { "width": 320, "height": 200 },
          "cut": { "x": 10, "y": 6, "width": 236, "height": 148 }
        },
        "smoke": {
          "on": false,
          "unlessPatch": "bread-taken",
          "patchTitle": "Bread taken",
          "settings": { "amount": 1 },
          "fixed": true,
          "anotherTake": true
        }
      },
      "zoom": { "on": true, "seconds": 30, "percent": 8 },
      "patches": {
        "bread-taken": {
          "text": "Take the loaf off the table, leave only crumbs",
          "gameWas": "Remove the bread from the table",
          "like": { "image": "bread", "title": "Bread" }
        }
      }
    }
  }
}
```

| Field                                    | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Default                      |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| `style.look`                             | What every image looks like.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | required                     |
| `style.keepOut`                          | What no image may hold.                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `""`                         |
| `style.palette`                          | The only colours a picture may use, as `#rrggbb`.                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `[]`: any                    |
| `style.colourDepth`                      | `full`, `16-bit` or `8-bit`, when no palette is listed.                                                                                                                                                                                                                                                                                                                                                                                                                                              | `full`                       |
| `style.dithering`                        | `flat`, `patterned` or `scattered`: how in-between shades are made when colours are reduced.                                                                                                                                                                                                                                                                                                                                                                                                         | `patterned`                  |
| `style.parts`                            | A part's addition to the look, by part id.                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `{}`                         |
| `images.<id>.text`, `gameWas`            | A rewording.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | none                         |
| `images.<id>.patches.<patch>`            | A rewording of a patch the game asks for: `text` and `gameWas`, as for an image. Kept when the game stops asking.                                                                                                                                                                                                                                                                                                                                                                                    | none                         |
| `images.<id>.patches.<patch>.like`       | The other image the patch is to look like: `{ image, title }`, its id and its title when it was picked (shown when the game no longer lists it). Alone, or beside `text` and `gameWas`. New takes are painted to look like that image's take in the game.                                                                                                                                                                                                                                            | none                         |
| `images.<id>.areas.<area>`               | The box marked for a named area: `{ x, y, width, height }`, whole game pixels (the image's listed size, or for one larger than 1920×1080 its shape fitted inside that; at least 4 each way, inside the picture), and optionally `point: { x, y }`, where the game marks the thing, inside the box (absent: the centre). Boxes of no take yet; they go with the take chosen. Kept when the game stops asking. `of: { width, height }` is the size, in the same pixels, the box was marked in (below). | none                         |
| `images.<id>.areas.<area>.cut`           | The part of the take's own picture (`x`, `y`, `width`, `height`, in its pixels) the box was marked on when the take's worn edges were cut off. Absent: the whole picture. The box is read through the take's cut as it is now, so Keep the edges brings back one that lay on the rim. One that reaches into a cut rim is read trimmed to the new edge while more than half of it is left; the saved box stays whole.                                                                                 | none                         |
| `images.<id>.effects.<type>`             | An effect of the game's motion renderer for this image: `{ on, settings }`, `settings` by setting id. `on` puts it in the game; off keeps the values. Optionally `patch` (a patch id of the image) and `patchTitle`: the effect shows only while that patch is laid; or `unlessPatch` (a patch id) with `patchTitle`: it shows only while that patch is not laid (never both); kept when the game stops listing the patch. Kept when the renderer stops having the type.                             | none                         |
| `images.<id>.effects.<type>.title`       | What the renderer called the effect when it was saved, to name it when the renderer is not there.                                                                                                                                                                                                                                                                                                                                                                                                    | none                         |
| `images.<id>.effects.<type>.spot`        | The shapes drawn in the studio that the effect plays inside, as in the images manifest below.                                                                                                                                                                                                                                                                                                                                                                                                        | none                         |
| `images.<id>.effects.<type>.mark`        | With a spot, where the effect's light comes from, when moved from the middle of the shapes.                                                                                                                                                                                                                                                                                                                                                                                                          | none                         |
| `images.<id>.effects.<type>.of`          | The size, in the game's pixels, the spot and mark were drawn at (`width`, `height`). When the game lists another size they are moved to stay on the same things; where they no longer fit, the spot is kept here, not passed to the game, and asked for again.                                                                                                                                                                                                                                       | none                         |
| `images.<id>.effects.<type>.cut`         | The same for the spot and mark: the part of the take's own picture (`x`, `y`, `width`, `height`) they were drawn on when its worn edges were cut off. Absent: the whole picture.                                                                                                                                                                                                                                                                                                                     | none                         |
| `images.<id>.effects.<type>.anotherTake` | `true` when the spot no longer fitted at the time another take was chosen: it is asked for again until the listed shape is the one in `of`.                                                                                                                                                                                                                                                                                                                                                          | none                         |
| `images.<id>.effects.<type>.fixed`       | `true` when the renderer said the game cannot place the effect elsewhere: the shape is kept but not passed on.                                                                                                                                                                                                                                                                                                                                                                                       | none                         |
| `images.<id>.zoom`                       | The image's slow zoom: `on`, and the `seconds` and `percent` kept for when it is.                                                                                                                                                                                                                                                                                                                                                                                                                    | none                         |
| `images.<id>.takeAreas.<take>.<area>`    | The same boxes, kept per take (by take number), so each take has its own.                                                                                                                                                                                                                                                                                                                                                                                                                            | none                         |
| `images.<id>.partStyle`                  | Which part's addition the image uses: a part id, or `null` for none (today's `actStyleFrom` and `actStyleOff`).                                                                                                                                                                                                                                                                                                                                                                                      | the first part that lists it |

**A box and the image's size.** A box is kept as it was marked, with `of`, and read against the size
the game lists now: it is carried onto the part of the take's picture that size is cut from, so it
frames the same thing. One that is no longer wholly on the picture (or under 4 pixels) counts as not
placed, and is kept: it returns if the size does. With no take board on this computer only a size of the
same shape can be told, and another shape counts as not placed. A box saved without `of` is used as it is while the
size measures the same as the one its take was made for, and counts as not placed otherwise.

The studio reads the style and each image's edit apart. A bad `images.<id>` (say, `text` without
`gameWas`, a patch's edit without its `gameWas`, or a box that is not four whole numbers) drops only that image's edit (all of it), and the image shows the game's words; a bad `style` is
taken as none, and the rewordings are kept. Each is shown as a problem at its path. While any part
of the file cannot be read, the studio refuses every save to it, so nothing in it is lost.

#### `effects/edits.json`

The studio's changes to effects, by effect id: a rewording, with its `text` and `gameWas`.

```json
{ "rain": { "text": "Rain hammering on a tin roof", "gameWas": "Steady rain on a tin roof" } }
```

The studio writes it one effect per line. While the file cannot be read, the studio shows the
game's words, reports the problem at its path and refuses every save to it, so nothing in it is
lost.

#### `meshes/edits.json`

The words a person wrote for a mesh in place of the game's, by mesh id. `words` is what pictures
are made from. `gameWords` is what the game said when they were written, or when the person last
kept them over new words of the game's; while the game says something else the mesh's page asks
which to use. A mesh without `words` is made from the game's.

An entry also holds what the person set for new shapes of the mesh, and only what is not as usual:
`height` in metres (absent: as tall as the game says), `detail` (`low`, `normal` or `high`; absent:
`low` for a prop, `normal` for a humanoid or creature), `texture` (`1024`, a humanoid's colour
texture in pixels a side; absent: 512) and `colour` (`own`, the mesh model's
colours; absent: matched to the picture). `words` and `gameWords` go together; a mesh with nothing
of its own has no entry.

<!-- prettier-ignore -->
```json
{
 "iron-lantern": {"height":0.8,"detail":"high","colour":"own"},
 "gate-guard": {"texture":1024},
 "oak-chest": {"words":"A low oak chest with wide iron bands and a big brass lock","gameWords":"An oak chest with iron bands and a brass lock"}
}
```

### Locks

What each chosen take was made from, so the studio can say when an item has changed since. Every
lock is an object keyed by item id, written one entry per line in id order, so choosing a take is a
one-line change in a diff.

The locks of music, images and effects share these fields:

| Field    | What it is                                                                                       |
| -------- | ------------------------------------------------------------------------------------------------ |
| `fp`     | A fingerprint of everything the take was made from.                                              |
| `model`  | The model that made it.                                                                          |
| `seed`   | The seed it was made from, where the model takes one.                                            |
| `take`   | Its number among the item's takes.                                                               |
| `inputs` | What it was made from, in the clear. Accepting a change since (Accept) puts the new values here. |
| `at`     | When it was made or chosen.                                                                      |

What `inputs` holds is each kind's own, and so is what else an entry records.

#### The music lock

`music/lock.json`. `inputs` holds `text`, `kind` (`loop` or `stinger`), `seconds`, `bpm` and `key`
(`null` for none), and `style`, the style words the take was made with (`game` and `act`, either
empty; absent for a take made without a style). An entry also records `list`: the part whose list the track came from, or
`shared` for a stinger. Beside them are `fp`, `model`, `seed`, `take` and `at`.

<!-- prettier-ignore -->
```json
{
 "village-lane": {"fp":"1f0a6c9be4d27a35","model":"balanced","seed":41,"list":"act1","take":3,"inputs":{"text":"recorder and fiddle, a bright morning walk","kind":"loop","seconds":60,"bpm":90,"key":"G major","style":{"game":"small folk group","act":"homely and unhurried"}},"at":"2026-11-04T09:41:12.004Z"}
}
```

#### The images lock

`images/lock.json`. An entry is `model`, `seed`, `take`, `inputs`, `at` and, for an image of a list
of no part, `saved`; it has no `fp`, since the inputs are compared as they are. `saved` is what the
studio wrote: `file`, the path from the game's folder, and `sha`, the SHA-256 of its bytes (a file
there with other bytes is not the studio's, and is asked about before it is replaced). `inputs` holds:

- `text`, `width` and `height`: the words and the size the take is for.
- `style`: `look`, `keepOut` and `part`, the words the take was made with, `part` being the part's
  addition as written, `null` for none. Absent for a take made without a style.
- `look`: what the picture was brought to: `palette` when there is one, else `colourDepth`, and
  `dithering` unless full colour; `width` and `height` only when the picture was brought to another
  size than the entry's own, as when a take made before the game changed the image's size is chosen
  after it; `edges: "cut"` when the take's worn edges were cut off before it was brought (as-5cth).
  Absent for a picture never brought to a look.

Beside `inputs` is `laid`, what the written picture carries over the take, absent when nothing was
laid on it: `{ "lettering": { file, x, y, width, height, version } }`, the box it was laid in and a
hash of the lettering file (`version`), or `{ "disc": { "colour" } }`. `unwritten: true` marks a
take that was chosen but never written into the game, because its lettering was not usable. With
it, `replaces: { file, sha }` is a file the user agreed the waiting take may replace, as it was
then. A chosen
picture that is `unwritten`, or asks for the lettering and has no `laid.lettering`, is waiting.

<!-- prettier-ignore -->
```json
{
 "store-capsule": {"model":"klein","seed":4,"take":2,"inputs":{"text":"The inn at dusk.","width":920,"height":430},"unwritten":true,"replaces":{"file":"steam/store/capsule.png","sha":"5d41402abc4b2a76"}},
 "store-header": {"model":"klein","seed":9,"take":1,"inputs":{"text":"A hooded figure holds a child in the rain.","width":920,"height":430},"laid":{"lettering":{"file":"steam/lettering.png","x":0.04,"y":0.25,"width":0.46,"height":0.5,"version":"9f2a11c3"}},"at":"2026-12-26T09:00:00.000Z"},
 "store-small": {"model":"klein","seed":4,"take":1,"inputs":{"text":"A hooded figure holds a child in the rain.","width":462,"height":174},"unwritten":true,"at":"2026-12-26T09:00:30.000Z"},
 "icon-first-word": {"model":"klein","seed":3,"take":1,"inputs":{"text":"A small ball of light above cupped hands.","width":256,"height":256},"laid":{"disc":{"colour":"#2f5488"}},"at":"2026-12-26T09:01:00.000Z"},
 "cellar-door": {"model":"klein","seed":7,"take":2,"inputs":{"text":"A heavy iron-banded door at the foot of a worn stair.","width":320,"height":200,"style":{"look":"Flat 16-colour pixel art","keepOut":"text, letters","part":null},"look":{"palette":["#0d0d1a","#1f1f3d"],"dithering":"patterned"}},"at":"2026-11-04T09:50:03.120Z"},
 "header": {"model":"klein","seed":9,"take":3,"inputs":{"text":"The hooded figure and the child.","width":920,"height":430},"at":"2026-12-26T10:00:00.000Z","saved":{"file":"steam/store/header.png","sha":"9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"}},
 "inn": {"model":"klein","seed":8,"take":1,"inputs":{"text":"A low timber inn at dusk.","width":320,"height":200,"look":{"colourDepth":"16-bit","dithering":"flat","width":640,"height":400,"edges":"cut"}},"at":"2026-11-04T09:52:47.001Z"}
}
```

#### The meshes lock

`meshes/lock.json`. An entry holds `picture`, the chosen picture, `mesh`, what is in the game, or
both. Both have the `take` and `seed`, the `words` it was made from, the game's words then
(`gameWords`), the `kind`, the `models` with their `name` and `licence`, the `sha` (SHA-256) of the
file written, and `at`. `picture` also has the whole `prompt` sent. `mesh` also has the `height`
it was made at, in metres, and the `picture` it was made from (its `take` and `sha`), and, only
when not as usual: `gameHeight` (what the game said, when the mesh was made another height),
`detail` (`low` or `high`; absent: normal, whatever the kind, so a prop made at its usual Low has
it), `texture` (`1024`, the pixels a side of its colour texture; absent: 512), `colour` (`own`) and `turn`, the degrees (90, 180 or 270) it was turned from how it was
generated.
A humanoid's GLB is its take's mesh with a skeleton added: then `sha` is the checksum of the file
written and `takeSha` that of the take's mesh, which says which take is in the game. `longClothes`
(`true`, or absent) says that skeleton holds the mesh's long clothes together; a humanoid in long
clothes without it was chosen before that and moves the old way until chosen again.

<!-- prettier-ignore -->
```json
{
 "gate-guard": {"mesh":{"take":1,"seed":12,"picture":{"take":1,"sha":"9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"},"words":"A gate guard","gameWords":"A gate guard","kind":"humanoid","height":1.8,"texture":1024,"models":[{"name":"TRELLIS.2","licence":"MIT"}],"sha":"60303ae22b998861bce3b28f33eec1be758a213c86c93c076dbe9f558c11c752","takeSha":"9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08","longClothes":true,"at":"2026-11-04T10:08:02.000Z"}},
 "oak-chest": {"picture":{"take":2,"seed":4217,"words":"An oak chest","gameWords":"An oak chest with iron bands","kind":"prop","prompt":"An oak chest, whole, from the front, on plain white","models":[{"name":"FLUX.2 klein","licence":"Apache-2.0"}],"sha":"9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08","at":"2026-11-04T09:56:41.790Z"},"mesh":{"take":3,"seed":88,"picture":{"take":2,"sha":"9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"},"words":"An oak chest","gameWords":"An oak chest with iron bands","kind":"prop","height":0.8,"gameHeight":0.6,"detail":"high","colour":"own","turn":90,"models":[{"name":"TRELLIS.2","licence":"MIT"}],"sha":"60303ae22b998861bce3b28f33eec1be758a213c86c93c076dbe9f558c11c752","takeSha":"9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08","at":"2026-11-04T10:05:31.480Z"}}
}
```

#### The effects lock

`effects/lock.json`. `inputs` holds `text`, `seconds` and `loops` (absent for a take made to play
once). Beside them are `fp`, `model`, `seed`, `take` and `at`.

<!-- prettier-ignore -->
```json
{
 "rain": {"fp":"8c67d33efba8d9af","model":"small-sfx","seed":29507973,"take":2,"inputs":{"text":"Steady rain on a tin roof","seconds":8,"loops":true},"at":"2026-11-04T09:56:41.790Z"},
 "wind-howl": {"fp":"b6b1e1b80690ed14","model":"small-sfx","seed":2067760593,"take":1,"inputs":{"text":"Wind howls through a stone gap","seconds":10},"at":"2026-11-04T10:05:31.480Z"}
}
```

Two more locks record something else, in the same layout.

#### The narration lock

`narration/<part>[.<language>].lock.json`, by line id. It keeps short hashes, which say what
changed, and the values themselves, which say what they were. A line has one clip, so it has no
`take` or `seed`.

| Field      | What it is                                                                                  |
| ---------- | ------------------------------------------------------------------------------------------- |
| `fp`       | A fingerprint of everything the clip was made from.                                         |
| `voice`    | The voice that spoke it.                                                                    |
| `model`    | The model that made it.                                                                     |
| `hashes`   | Short hashes of its `cue`, its `text`, what was `said` and the voice `settings`.            |
| `made`     | The values it was made from (below); absent for a clip made before they were kept.          |
| `heard`    | The share of the words Whisper heard, 0 to 1; absent for an adopted clip.                   |
| `alike`    | How alike the kept take sounds to the character's cast voice, 0 to 1; absent until checked. |
| `takes`    | How many takes were tried.                                                                  |
| `level`    | The level the clip is at, in percent, as recorded or as set on it since; no key means 100.  |
| `adopted`  | `true` for a clip made before the studio.                                                   |
| `accepted` | `true` when a weak clip was accepted as it is.                                              |
| `at`       | When it was recorded.                                                                       |

In `made`: `voiceName`, the voice's name in the cast; `cue`, the line's opening cue; `inside`, the
cues placed inside its words (`at` words come before each `cue`), absent when there are none;
`text`, the words as shown; `said`, the words as spoken; `settings`, the voice and output settings
as one string.

<!-- prettier-ignore -->
```json
{
 "a1": {"fp":"5d2c1a9e0b7f4c63","voice":"7d805071401d4b738334f332a8c320c2","model":"s2.1-pro-free","hashes":{"cue":"9a0c","text":"41be","said":"77d2","settings":"c013"},"made":{"voiceName":"Old Tom","cue":"[weary]","inside":[{"at":1,"cue":"[sighs]"}],"text":"Back to the boat!","said":"Back to the boat!","settings":"[0.7,0.7,1,200,\"mp3\",128,1]"},"heard":0.82,"alike":0.88,"takes":3,"level":80,"accepted":true,"at":"2026-11-04T08:12:09.511Z"},
 "a2": {"fp":"e4b7092c6d1a8f35","voice":"7d805071401d4b738334f332a8c320c2","model":"s2.1-pro-free","hashes":{"cue":"9a0c","text":"d5f1","said":"0b6a","settings":"c013"},"adopted":true,"at":"2026-10-01T12:00:00.000Z"}
}
```

#### The scenes locks

`scenes/<part>.lock.json`, by scene id. It records the loudness each scene was measured at, not a
take: under `saved` for the mix as saved and `draft` for unsaved changes (each `null` when there is
none), each with `measuredAt`, the mix `entry` measured (as in the part's mix below: its `music`
with `track` and `level`, and its `effects`, each `id`, `play` with `mode`, `everySeconds`,
`afterSeconds` or `trigger`, `state` and `level`), the `clips` each sound came from, `states`
(`state` and `lufs` each), what was left `without`, an `error` when it could not be measured, and
`moved`, with the `db` it moved by, after a suggested change. While a part's lock cannot be read,
its scenes show no figures and the studio refuses to measure that part, so nothing in it is lost.

<!-- prettier-ignore -->
```json
{
 "lantern-hall": {"saved":{"measuredAt":"2026-11-04T10:20:00.000Z","entry":{"music":{"track":"lantern-hall","level":0.8},"effects":[{"id":"rain","play":{"mode":"loop"},"state":"rainy","level":0.6},{"id":"drip","play":{"mode":"random","everySeconds":[4,9]},"level":1},{"id":"bell","play":{"mode":"once","afterSeconds":2},"level":1},{"id":"door-creak","play":{"mode":"trigger","trigger":"door-opens"},"level":1}]},"clips":{"rain":"take 2"},"moved":{"db":-1.5},"states":[{"state":"rainy","lufs":-20.4}],"without":["drip, which has no take chosen"],"error":null},"draft":{"measuredAt":"2026-11-04T10:31:00.000Z","entry":{"music":{"track":null,"level":1},"effects":[{"id":"rain","play":{"mode":"loop"},"state":"rainy","level":0.8},{"id":"drip","play":{"mode":"random","everySeconds":[4,9]},"level":1},{"id":"bell","play":{"mode":"once","afterSeconds":2},"level":1},{"id":"door-creak","play":{"mode":"trigger","trigger":"door-opens"},"level":1}]},"clips":{"rain":"take 2"},"moved":{"db":2},"states":[{"state":"rainy","lufs":null}],"without":[],"error":"ffmpeg failed"}}
}
```

### `narration/<part>.cleaned.json`

The record of a part's lines cleaned of background noise in the game (a language besides the
source has its code before `.cleaned`), by line id. `at` is when the clip that was cleaned was
made (its lock entry's `at`), so a line recorded again no longer counts as cleaned. `original` is
the name of the file holding the clip as it was, in `narration/originals/<part>[.<language>]/`, kept
for putting it back. A part with no cleaned lines has no record.

```json
{
  "a1": {
    "at": "2026-11-04T08:12:09.511Z",
    "original": "a1.mp3"
  }
}
```

### The cache

`cache/` holds the studio's working state on this machine: audition takes and sessions in progress,
the voices ruled out, every take not chosen, notes on lines, what Whisper heard, and your own
settings (`cache/settings.json`: how much you have paid Fish, which sets how many requests it takes
at once, and how long takes fade when played in the studio), what paid recordings cost
(`cache/spending.json`), how long image takes took on this computer (`cache/take-times.json`) and which
take pictures have a worn edge to cut off (`cache/worn-rims.json`, so opening the project need not
look at every picture again).
None of it is the game's. The cache
keeps no copy of the image style: the style is the studio's own, so there is no game style to
compare it with. Deleting the
cache loses unfinished work and these settings, never what the game plays. Its layout is the
studio's own and may change.

## What the game plays

The studio writes the chosen takes into the folders the project file names, with a manifest beside
them, and writes nothing else there. The game reads the manifests, keyed by item id:

| Manifest  | An entry                                                     |
| --------- | ------------------------------------------------------------ |
| Narration | `{ file, speaker, duration, words }`                         |
| Music     | `{ file, duration }`                                         |
| Images    | `{ file, width, height, patches?, areas?, effects?, zoom? }` |
| Effects   | `{ file, duration }`                                         |
| Meshes    | `{ file, kind, height }`                                     |

Durations are in seconds, and `file` is the name of a file in the manifest's own folder.

### The narration manifest

`words` are the line's words in order, each a `word` with the `start` and `end` of when it is said,
in seconds. `speaker` is the line's.

```json
{
  "a1": {
    "file": "a1.mp3",
    "speaker": "narrator",
    "duration": 1.84,
    "words": [{ "word": "The", "start": 0.08, "end": 0.21 }]
  }
}
```

### The music manifest

Each track's `file` and its `duration`.

```json
{ "village-lane": { "file": "village-lane.mp3", "duration": 60.02 } }
```

### The effects manifest

Each effect's `file` and its `duration`.

```json
{ "rain": { "file": "rain.mp3", "duration": 8 } }
```

### The meshes manifest

Each chosen mesh's `file` (a `.glb`), its `kind` and its `height` in metres.

```json
{ "oak-chest": { "file": "oak-chest.glb", "kind": "prop", "height": 0.6 } }
```

### The images manifest

Each image's `file`, `width` and `height`, and what is below when there is any. `patches` are
described under `images` in the project file above.

```json
{
  "inn": {
    "file": "inn.png",
    "width": 320,
    "height": 200,
    "patches": {
      "bread-taken": { "file": "inn.bread-taken.png", "width": 320, "height": 200 }
    },
    "areas": {
      "fountain": {
        "x": 0.25,
        "y": 0.25,
        "width": 0.5,
        "height": 0.5,
        "mark": { "x": 0.5, "y": 0.4 }
      }
    },
    "effects": [
      {
        "kind": "dust",
        "settings": { "amount": 1.25 },
        "patch": "bread-taken",
        "spot": [
          [
            [0.1, 0.5],
            [0.4, 0.5],
            [0.25, 0.9]
          ]
        ],
        "mark": [0.8, 0.05]
      },
      { "kind": "smoke", "settings": { "amount": 1 }, "unlessPatch": "bread-taken" }
    ],
    "zoom": { "seconds": 30, "percent": 8 }
  }
}
```

**An image's named areas.** When the game's list asks for named areas on an image (`areas`) and some
are placed in the studio, the image's manifest entry gains `areas`, keyed by the area's id, each the box's
`x`, `y`, `width` and `height` as fractions of the picture (0 to 1, six decimals), so they survive a change of
size, and `mark`, `{ x, y }` as fractions too, when the area has a point placed (absent: the centre). Only position is passed, no title, and only for areas the list currently asks for; an image with
none placed has no `areas` key. The studio writes it when a box is placed, moved, resized or cleared, and on
Refresh from the game for the act. While the entry has another size than the list (the new picture is not
in the game yet), its `areas` are left as they are, with the picture they were written for. A game that does not read `areas` is unaffected.

**An image's effects.** The entry of an image with effects switched on in the studio gains `effects`, a list of `{ "kind": "dust", "settings": { "amount": 1.25 } }` in kind order: exactly the `specs` the game's renderer takes in `setEffects`, plus `"patch": "<patch id>"` on an effect tied to a patch: the game shows it only while that patch is laid (a game that does not read `patch` shows it always), or `"unlessPatch": "<patch id>"`: the game shows it only while that patch is not laid (as-9h3w; a game that does not read `unlessPatch` shows it always). The game's renderer should hold each setting to its own range, and its `setEffects` should skip a `kind` it does not have: an effect whose type the renderer dropped stays in the manifest until the user removes it in the studio. An effect with a spot also has `"spot"`, a list of shapes, each a list of at least three `[x, y]` corners as fractions of the picture (0 to 1 across and down, so any size fits): `{ "kind": "dust", "settings": {…}, "spot": [[[0.1, 0.5], [0.4, 0.5], [0.25, 0.9]]] }`. The effect is placed on the shapes (a point in any of them), and the game's renderer decides how far it reaches from them (smoke may drift past them); the studio's preview hands the renderer the same `spot` in `setEffects`. An effect with a spot may also have `"mark": [0.8, 0.05]` (as-9r3a): where its light comes from, as fractions of the picture, anywhere on it; absent, use the middle of the shapes; the preview hands the renderer the same `mark`. An effect with no `spot` plays where the game's renderer places it (its `placement`; over the whole picture where it says nothing). A `spot` in the manifest is always one the user drew in the studio, which overrides the renderer's own placement until the user goes back to the game's; an effect whose renderer says `"fixed"` never has one. The key is absent when none is on. The studio writes it when an effect is switched or tuned, when a take is chosen, and on Refresh from the game.

**An image's zoom.** The entry of an image with a slow zoom saved in the studio gains `zoom`:
`{ seconds, percent }`, how long one drift takes and how much bigger the picture gets, or `null`
when the zoom is switched off. The key is absent when none is saved. The studio writes it when it
is changed, when a take is chosen, and on Refresh from the game.

### A part's mix

A part's mix (`scenes.mix`) says what plays in each of a part's `scenes`, by scene id:

```json
{
  "scenes": {
    "lantern-hall": {
      "music": { "track": "lantern-hall", "level": 0.8 },
      "effects": [
        { "id": "rain", "play": { "mode": "loop" }, "state": "rainy", "level": 0.6 },
        { "id": "drip", "play": { "mode": "random", "everySeconds": [4, 9] }, "level": 1 },
        { "id": "bell", "play": { "mode": "once", "afterSeconds": 2 }, "level": 1 },
        { "id": "door-creak", "play": { "mode": "trigger", "trigger": "door-opens" }, "level": 1 }
      ]
    }
  }
}
```

`music.track` is a track id, or `null` for silence; absent, the scene plays the track with its own
id at level 1. A `level` is 0 to 3, 1 being the clip as made. Each of a scene's `effects` has an `id`, and its `play` is one of
`{ "mode": "loop" }`, `{ "mode": "random", "everySeconds": [min, max] }`,
`{ "mode": "once", "afterSeconds": n }` or `{ "mode": "trigger", "trigger": id }`; `state` limits it
to one of the scene's states.

## How the studio writes

- Every file is written whole, through a temporary file and a rename, so a crash never leaves half
  of one.
- Keys are written in a stable order and the layout a file already has is kept, so a change is a
  small diff. Locks are one entry per line.
- The studio writes only the files above, inside the project root. It never changes git (it only
  reads `git status`, for the Changes page), and it runs the game's commands only from a
  **Refresh** you press.
- It never deletes a clip without asking you first.
