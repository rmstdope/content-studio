# as-7ddx — the Axis guard refused the cleanup of a locked test folder

**What happened:** To check the server's answers, a producer copied the sample project to its
scratchpad, set `content-studio/cache/image-takes` to `chmod 000` and started the studio on it in
the background. The command that would have stopped the server, unlocked the folder and removed the
copy was refused twice by the Axis content-exclusion guard: "Cannot inspect Git metadata:
Permission denied (os error 13)". The message forbids working around it, so the server (port 47813)
and the locked folder were left for the navigator.

**Why:** Not established. The command was run from the scratchpad folder that held the locked
directory, which may be what the guard could not read.

**Cost:** A process and a locked folder left behind for a person to clean up.

**Prevent by:** A check against a locked folder should be a test with `tempRepo`, which unlocks and
removes it itself, not a studio started by hand with `chmod 000` across tool calls.

**Seen before:** No earlier retrospective names this refusal.
