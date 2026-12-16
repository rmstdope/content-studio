# as-mrxj

## F does not enter full screen when Claude in Chrome presses it

**What happened:** Checking the Patches full screen in Chrome, pressing F through the extension did nothing: no overlay, no error. The overlay opened once `requestFullscreen`, `exitFullscreen` and `document.fullscreenElement` were replaced by stubs from the page's console.

**Why:** Not established. Most likely the browser refuses `requestFullscreen` for the extension's key press, and the studio then closes the overlay at once, as it should.

**Cost:** A few browser round trips before the look could be judged.

**Prevent by:** A step in `.claude/skills/verify-content-studio`: for a full-screen view, say that the person presses F (or stub the three calls before pressing it), and that a stubbed look does not show the real full screen.

**Seen before:** No.
