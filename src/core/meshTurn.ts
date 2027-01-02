/**
 * How a mesh is looked at while it is turned (§8.15): the angle and closeness, and what each
 * gesture does to them, and the light it is looked at in. The views are the ones
 * `blender/render_views.py` renders the stills from, and the light is `blender/sheet.py`'s.
 */

/**
 * The four still views, as `MESH_VIEWS` names them: the degrees round the up axis, and the degrees
 * they are looked down on from.
 */
const VIEWS = [
  [0, 0],
  [90, 0],
  [180, 0],
  [35, 45],
] as const

/**
 * The daylight every mesh is shown in: a sun `sunHeight` degrees up and `sunAside` to the left of
 * where it is looked at from, and an even fill of the grey `fillGrey` (as stored) at
 * `fillStrength`. A surface shows its colour times the fill and what faces the sun, plus `sheen`,
 * all linear; no highlight.
 */
export const LIGHT = {
  sunHeight: 55,
  sunAside: 30,
  fillGrey: 0.62,
  fillStrength: 0.6,
  sheen: 0.01,
} as const

const radians = (degrees: number) => (degrees * Math.PI) / 180

/**
 * The sides of a mesh beside its front, as the question which side is the front shows them: the
 * degrees round the up axis each is seen from, and the way the front then points (`MeshFacing`).
 */
export const QUESTION_SIDES = [
  { name: 'Left', degrees: 90, facing: 'right' },
  { name: 'Back', degrees: 180, facing: 'away' },
  { name: 'Right', degrees: 270, facing: 'left' },
] as const

/** How close it can be looked at, the whole mesh being 1. */
export const MOST_ZOOM = 6

/** A mesh as it is looked at. */
export interface Turn {
  /** Where the camera is round the up axis, in radians; 0 looks at the front. */
  azimuth: number
  /** Where the camera is up or down, in radians: π/2 is straight above. */
  elevation: number
  zoom: number
  /** Where the middle of the picture is, in widths right of and below the middle of the square. */
  x: number
  y: number
  /** The view it is at; null once turned. */
  view: number | null
}

/** A view with the whole mesh showing. */
export function atView(view: number): Turn {
  const [azimuth, elevation] = VIEWS[view]!
  return {
    azimuth: radians(azimuth),
    elevation: radians(elevation),
    zoom: 1,
    x: 0,
    y: 0,
    view,
  }
}

/** A side looked at level, the whole mesh showing: `degrees` round from the front. */
export function atSide(degrees: number): Turn {
  return { ...atView(0), azimuth: radians(degrees), view: null }
}

const clamp = (value: number, most: number) => Math.max(-most, Math.min(most, value))

/**
 * Turned as a drag does, `right` and `down` in radians: the mesh follows, so the camera goes the
 * other way round it, and up to see it from above. It is never rolled.
 */
export function turnBy(turn: Turn, right: number, down: number): Turn {
  return {
    ...turn,
    azimuth: turn.azimuth - right,
    elevation: clamp(turn.elevation + down, Math.PI / 2),
    view: null,
  }
}

/**
 * Closer or further by `factor` round the point `px`, `py` (widths from the middle of the square),
 * which stays where it is, as long as the picture's edges stay outside the square.
 */
export function zoomAt(turn: Turn, factor: number, px: number, py: number): Turn {
  const zoom = Math.max(1, Math.min(MOST_ZOOM, turn.zoom * factor))
  const by = zoom / turn.zoom
  const most = (zoom - 1) / 2
  // `+ 0` so a picture pushed back to the middle is at 0, not at -0.
  return {
    ...turn,
    zoom,
    x: clamp(px - (px - turn.x) * by, most) + 0,
    y: clamp(py - (py - turn.y) * by, most) + 0,
  }
}

/** The still view closest to the side it is looked at from. */
export function nearestView(turn: Turn): number {
  const away = (view: number) => {
    const by = turn.azimuth - atView(view).azimuth
    return Math.abs(Math.atan2(Math.sin(by), Math.cos(by)))
  }
  return VIEWS.map((_, view) => view).reduce((a, b) => (away(b) < away(a) ? b : a))
}

/** The view it is at, or the nearest to it. */
export const shownView = (turn: Turn) => turn.view ?? nearestView(turn)

/** The view before or after the one shown. */
export function stepView(turn: Turn, by: number): Turn {
  const views = VIEWS.length
  return atView((shownView(turn) + by + views) % views)
}

/** A direction in the mesh's own axes: x to its left seen from the front, y up, z to the front. */
export type Vector = [number, number, number]

/** Which way the picture's right and top, and the camera, lie from the mesh. */
export function turnCamera({ azimuth, elevation }: Turn): {
  right: Vector
  up: Vector
  toCamera: Vector
} {
  const [sa, ca] = [Math.sin(azimuth), Math.cos(azimuth)]
  const [se, ce] = [Math.sin(elevation), Math.cos(elevation)]
  return {
    right: [ca, 0, -sa],
    up: [-sa * se, ce, -ca * se],
    toCamera: [sa * ce, se, ca * ce],
  }
}

/**
 * Where the sun stands, from the mesh. It comes round with the side looked at, and from below it
 * tilts down with the camera, so that side is lit.
 */
export function sunDirection({ azimuth, elevation }: Turn): Vector {
  const round = azimuth - radians(LIGHT.sunAside)
  const up = radians(LIGHT.sunHeight) + Math.min(0, elevation)
  return [Math.sin(round) * Math.cos(up), Math.sin(up), Math.cos(round) * Math.cos(up)]
}

/** The middle of a mesh's box, and how much of the world the whole square holds, as the stills do. */
export function framing(min: Vector, max: Vector): { centre: Vector; size: number } {
  return {
    centre: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
    size: Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) * 1.05,
  }
}
