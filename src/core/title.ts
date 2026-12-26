/** A part's title as the pages name it: up to the colon (`Act I: The Call` → `Act I`). */
export function shortTitle(title: string): string {
  const colon = title.indexOf(':')
  return colon > 0 ? title.slice(0, colon) : title
}

/** What names the act in "…'s style": its short title; a list of no act has no style of its own. */
export function actStyleName(list: { title: string; ownList?: true }): string {
  return list.ownList ? 'an act' : shortTitle(list.title)
}
