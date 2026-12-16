/** A part's title as the pages name it: up to the colon (`Act I: The Call` → `Act I`). */
export function shortTitle(title: string): string {
  const colon = title.indexOf(':')
  return colon > 0 ? title.slice(0, colon) : title
}
