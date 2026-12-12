/** The line the page says when a request reaches no studio. */
export const LINE = 'The studio is not running. Start content-studio again in the terminal.'

/** `fetch` with the studio stopped in the terminal: every request rejects, as the browser does. */
export const unreached = (() =>
  Promise.reject(new TypeError('Failed to fetch'))) as unknown as typeof fetch
