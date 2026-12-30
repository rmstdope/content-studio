# as-qbbd.4: narration lines checked on a Linux PC

## Tests green on a Mac were red on Linux CI

**What happened.** `bun run check` passed on the Mac; CI's Test job failed two server tests
(`src/server/index.test.ts`, `src/server/images.test.ts`). The review found it, not the gate.

**Why.** Both read `/api/setup` with the real computer's platform. Setup had only one answer for
"not a Mac" until this bead gave Linux its own rows.

**Cost.** A red pull request and one extra round.

**Prevent by.** A server test that asserts what Setup says passes `computer: MAC`
(`src/server/test-support.ts`) rather than taking the machine it runs on. A change that makes a
page differ by platform searches the tests for readers of that page before the pull request.

**Seen before.** Not established.

## The Axis content-exclusion guard failed on an ordinary command

**What happened.** A command that appended to a test file, ran it and read it back was refused
twice with "Axis guard could not safely evaluate this call: No such file or directory (os error
2)". Separately, commands holding backticks, `${` or brace expansion, even inside a search
pattern or a heredoc, were refused as ones it cannot analyse.

**Why.** Not established for the first. The second is the guard's documented limit.

**Cost.** A stop to ask the navigator, and several rewritten commands.

**Prevent by.** Builders edit files with the editing tool and keep each shell command simple, with
literal paths.

**Seen before.** Not established.
