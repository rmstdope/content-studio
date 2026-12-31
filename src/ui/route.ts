import { useEffect, useState } from 'react'

/**
 * The Music pages: none chosen (the first list), an act's loops, the stingers (either only those
 * that need attention, with `show`), the Style page, or one track.
 */
export type MusicRoute =
  | { view: 'music'; page: null }
  | { view: 'music'; page: 'act'; part: string; show?: 'attention' }
  | { view: 'music'; page: 'stingers'; show?: 'attention' }
  | { view: 'music'; page: 'style' }
  | { view: 'music'; page: 'track'; track: string }

/**
 * The Images pages: none chosen (the first act), an act's images (only those that need attention,
 * with `show`), the Style page, or one image.
 */
export type ImagesRoute =
  | { view: 'images'; page: null }
  | { view: 'images'; page: 'act'; part: string; show?: 'attention' }
  | { view: 'images'; page: 'style' }
  | { view: 'images'; page: 'image'; image: string; from?: string }

/** The Sound effects pages: the list (only what needs attention, with `show`), or one effect. */
export type EffectsRoute =
  | { view: 'effects'; page: null; show?: 'attention' }
  | { view: 'effects'; page: 'effect'; effect: string }

/** The Meshes pages: the list, or one mesh with the tab open. */
export type MeshesRoute =
  | { view: 'meshes'; page: null }
  | { view: 'meshes'; page: 'mesh'; mesh: string; tab?: 'picture' | 'mesh' | 'poses' }

/** The Scenes pages: none chosen (the first act), or an act's scenes with the open one. */
export type ScenesRoute =
  { view: 'scenes'; page: null } | { view: 'scenes'; page: 'act'; part: string; scene?: string }

/** The Walk through pages: none chosen (the first act), or an act with the open place and the language of its lines. */
export type WalkRoute =
  | { view: 'walk'; page: null }
  | { view: 'walk'; page: 'act'; part: string; place?: string; language?: string }

/**
 * Where the UI is: a part's overview or its lines, every character, one character's page or its
 * audition, or the project's uncommitted changes.
 */
export type Route =
  | { view: 'part'; part: string | null; language?: string }
  | { view: 'lines'; part: string; language?: string; line?: string }
  | { view: 'characters'; language?: string; section?: 'sound-alike' }
  | { view: 'changes' }
  | { view: 'spending' }
  | { view: 'setup'; section?: 'models' | 'voice' }
  | { view: 'settings'; section?: string }
  | MusicRoute
  | ImagesRoute
  | EffectsRoute
  | MeshesRoute
  | ScenesRoute
  | WalkRoute
  | { view: 'character'; character: string; language?: string }
  | { view: 'audition'; character: string; language?: string }

/**
 * The route in a location hash: `#/parts/act1`, `#/parts/act1/lines` (either with `?language=sv`; the lines with `?line=a1`, the line to show), `#/characters`,
 * `#/characters/mira`, `#/characters/mira/audition` (these two too with `?language=sv`), `#/changes`, `#/spending`, `#/setup`, `#/settings` (with `?section=music`, the card to go to; `#/setup` and `#/characters` take a `?section=` too, the panel to go to), `#/music`, `#/music/parts/act1`, `#/music/stingers` (these two with `?show=attention`), `#/music/style`, `#/music/tracks/victory`, `#/images`, `#/images/parts/act1` (with `?show=attention`), `#/images/style`, `#/images/items/silver-stag-inn` (with `?from=act1`, the act it was opened from), `#/effects` (with `?show=attention`), `#/effects/items/door-creak`, `#/meshes`, `#/meshes/items/oak-chest` (with `?tab=`), `#/scenes`, `#/scenes/parts/act1` (with `?scene=act1-general-store`, the open scene), `#/walk`, `#/walk/parts/act1` (with `?place=` the open place and `&language=`); anything else is the
 * default part.
 */
export function parseRoute(hash: string): Route {
  const [path = '', query] = hash.replace(/^#/, '').split('?')
  const language = new URLSearchParams(query).get('language') ?? undefined
  const from = new URLSearchParams(query).get('from') ?? undefined
  // Only what needs attention, on a list page; left out of the route when the whole list is shown.
  const show =
    new URLSearchParams(query).get('show') === 'attention' ? { show: 'attention' as const } : {}
  const [, first, second, third] = path.split('/')
  if (first === 'changes') return { view: 'changes' }
  if (first === 'spending') return { view: 'spending' }
  if (first === 'setup') {
    const section = new URLSearchParams(query).get('section')
    return section === 'models' || section === 'voice'
      ? { view: 'setup', section }
      : { view: 'setup' }
  }
  if (first === 'settings') {
    const section = new URLSearchParams(query).get('section')
    return section ? { view: 'settings', section } : { view: 'settings' }
  }
  if (first === 'music') {
    if (second === 'parts' && third) {
      return { view: 'music', page: 'act', part: decodeURIComponent(third), ...show }
    }
    if (second === 'tracks' && third) {
      return { view: 'music', page: 'track', track: decodeURIComponent(third) }
    }
    if (second === 'style') return { view: 'music', page: 'style' }
    return second === 'stingers'
      ? { view: 'music', page: 'stingers', ...show }
      : { view: 'music', page: null }
  }
  if (first === 'meshes') {
    const tab = new URLSearchParams(query).get('tab')
    return second === 'items' && third
      ? {
          view: 'meshes',
          page: 'mesh',
          mesh: decodeURIComponent(third),
          ...(tab === 'picture' || tab === 'mesh' || tab === 'poses' ? { tab } : {}),
        }
      : { view: 'meshes', page: null }
  }
  if (first === 'effects') {
    return second === 'items' && third
      ? { view: 'effects', page: 'effect', effect: decodeURIComponent(third) }
      : { view: 'effects', page: null, ...show }
  }
  if (first === 'scenes') {
    if (second !== 'parts' || !third) return { view: 'scenes', page: null }
    const scene = new URLSearchParams(query).get('scene') ?? undefined
    const part = decodeURIComponent(third)
    return scene
      ? { view: 'scenes', page: 'act', part, scene }
      : { view: 'scenes', page: 'act', part }
  }
  if (first === 'walk') {
    if (second !== 'parts' || !third) return { view: 'walk', page: null }
    const place = new URLSearchParams(query).get('place') ?? undefined
    return {
      view: 'walk',
      page: 'act',
      part: decodeURIComponent(third),
      ...(place && { place }),
      ...(language && { language }),
    }
  }
  if (first === 'images') {
    if (second === 'parts' && third) {
      return { view: 'images', page: 'act', part: decodeURIComponent(third), ...show }
    }
    if (second === 'items' && third) {
      const image = decodeURIComponent(third)
      return from
        ? { view: 'images', page: 'image', image, from }
        : { view: 'images', page: 'image', image }
    }
    return second === 'style' ? { view: 'images', page: 'style' } : { view: 'images', page: null }
  }
  if (first === 'characters') {
    if (!second) {
      const panel =
        new URLSearchParams(query).get('section') === 'sound-alike'
          ? { section: 'sound-alike' as const }
          : {}
      return { view: 'characters', ...(language && { language }), ...panel }
    }
    const character = decodeURIComponent(second)
    const view = third === 'audition' ? 'audition' : 'character'
    return language ? { view, character, language } : { view, character }
  }
  if (first === 'parts' && second) {
    const part = decodeURIComponent(second)
    const view = third === 'lines' ? 'lines' : 'part'
    const line = view === 'lines' ? new URLSearchParams(query).get('line') : null
    return {
      view,
      part,
      ...(language && { language }),
      ...(line && { line }),
    }
  }
  return { view: 'part', part: null }
}

/** The hash for a route. */
export function routeHref(route: Route): string {
  const show = 'show' in route && route.show === 'attention' ? '?show=attention' : ''
  if (route.view === 'changes') return '#/changes'
  if (route.view === 'spending') return '#/spending'
  if (route.view === 'setup') return `#/setup${route.section ? `?section=${route.section}` : ''}`
  if (route.view === 'settings') {
    const section = route.section ? `?section=${encodeURIComponent(route.section)}` : ''
    return `#/settings${section}`
  }
  if (route.view === 'music') {
    if (route.page === 'track') return `#/music/tracks/${encodeURIComponent(route.track)}`
    return route.page === 'act'
      ? `#/music/parts/${encodeURIComponent(route.part)}${show}`
      : route.page === 'stingers'
        ? `#/music/stingers${show}`
        : route.page === 'style'
          ? '#/music/style'
          : '#/music'
  }
  if (route.view === 'meshes') {
    if (route.page === null) return '#/meshes'
    const tab = route.tab ? `?tab=${route.tab}` : ''
    return `#/meshes/items/${encodeURIComponent(route.mesh)}${tab}`
  }
  if (route.view === 'effects') {
    return route.page === 'effect'
      ? `#/effects/items/${encodeURIComponent(route.effect)}`
      : `#/effects${show}`
  }
  if (route.view === 'scenes') {
    if (route.page === null) return '#/scenes'
    const scene = route.scene ? `?scene=${encodeURIComponent(route.scene)}` : ''
    return `#/scenes/parts/${encodeURIComponent(route.part)}${scene}`
  }
  if (route.view === 'walk') {
    if (route.page === null) return '#/walk'
    const asked = new URLSearchParams()
    if (route.place) asked.set('place', route.place)
    if (route.language) asked.set('language', route.language)
    const query = asked.toString()
    return `#/walk/parts/${encodeURIComponent(route.part)}${query ? `?${query}` : ''}`
  }
  if (route.view === 'images') {
    if (route.page === 'image') {
      const from = route.from ? `?from=${encodeURIComponent(route.from)}` : ''
      return `#/images/items/${encodeURIComponent(route.image)}${from}`
    }
    return route.page === 'act'
      ? `#/images/parts/${encodeURIComponent(route.part)}${show}`
      : route.page === 'style'
        ? '#/images/style'
        : '#/images'
  }
  const query = route.language ? `?language=${encodeURIComponent(route.language)}` : ''
  if (route.view === 'characters') {
    const panel = route.section ? `${query ? '&' : '?'}section=${route.section}` : ''
    return `#/characters${query}${panel}`
  }
  if (route.view === 'character')
    return `#/characters/${encodeURIComponent(route.character)}${query}`
  if (route.view === 'audition')
    return `#/characters/${encodeURIComponent(route.character)}/audition${query}`
  const part = encodeURIComponent(route.part ?? '')
  if (route.view === 'part') return `#/parts/${part}${query}`
  const line = route.line ? `${query ? '&' : '?'}line=${encodeURIComponent(route.line)}` : ''
  return `#/parts/${part}/lines${query}${line}`
}

/**
 * A page's check on a move of the address, `delta` entries along the session history (1 for a new
 * entry or Forward, -1 for Back, 0 when unknown): true when it has undone the move to ask first.
 */
type Hold = (delta: number) => boolean

let hold: Hold | null = null

/** The key in `history.state` that numbers each entry, so a move tells how far it went. */
const AT = 'contentStudioAt'

/** The number of the entry the router follows. */
let here = 0

/**
 * The number of the entry the browser is at. An entry without one is new, and is given `fresh`;
 * the rest keep theirs, across Back, Forward and reloads.
 */
function entryAt(fresh: number): number {
  const state: unknown = window.history.state
  const kept = typeof state === 'object' && state !== null ? state : {}
  const known: unknown = Reflect.get(kept, AT)
  if (typeof known === 'number') return known
  window.history.replaceState({ ...kept, [AT]: fresh }, '')
  return fresh
}

/**
 * Lets the open page stop the route from following a move of the address (a page with unsaved
 * changes asks first). Returns what to call when the page goes away. The router asks it, so the
 * answer comes before anything of the other page is rendered, whatever the order of the browser's
 * listeners.
 */
export function holdRoute(check: Hold): () => void {
  hold = check
  return () => {
    if (hold === check) hold = null
  }
}

/**
 * The current route, following the location hash. It numbers every history entry it sees in
 * `history.state` (under `contentStudioAt`), so a hold is told how far each move went.
 */
export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash))
  useEffect(() => {
    // A fresh page load is the last entry; a reloaded one kept its number.
    here = entryAt(window.history.length - 1)
    const update = () => {
      // A move to an entry never seen before is a new one, pushed after the one the user was at.
      const at = entryAt(here + 1)
      if (hold?.(at - here)) return
      here = at
      setRoute(parseRoute(window.location.hash))
    }
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  return route
}
