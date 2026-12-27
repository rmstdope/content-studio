# as-98dj

## A clean validation run did not show that the tests still left a temporary folder

**What happened**: the first change removed each file's folders in an `afterAll`, and the
validation (`TMPDIR=<empty folder> bun run check`) left no `content-studio-test-` folder, twice.
The reviewer ran it once and got one: a take's measuring, left running in the background, saved its
board after the folder was removed and made the folder again.

**Why**: the plan treated a removed folder as gone, and did not ask whether work a test starts can
outlive the test. `replaceFile` makes missing parent folders, and nothing waits for the measuring.

**Cost**: a second commit and a second review round.

**Prevent by**: a plan for test cleanup names what can still be running when the cleanup runs, or
removes from outside the test process (`scripts/run-tests.ts` now does).

**Seen before**: no.
