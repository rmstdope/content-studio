/** How finely a mesh is shaped. */
export const MESH_DETAILS = ['low', 'normal', 'high'] as const
/** A mesh's colours: matched to the picture, or as the mesh model painted it. */
export const MESH_COLOURS = ['picture', 'own'] as const
/** Which way a mesh's front points, seen from above with the viewer below it. */
export const MESH_FACINGS = ['towards', 'left', 'away', 'right'] as const

/** How finely a mesh is shaped. */
export type MeshDetail = (typeof MESH_DETAILS)[number]
/** A mesh's colours. */
export type MeshColour = (typeof MESH_COLOURS)[number]
/** Which way a mesh's front points. */
export type MeshFacing = (typeof MESH_FACINGS)[number]

/** The degrees about the up axis, counter-clockwise from above, that bring each front to the viewer. */
export const FACING_TURN: Record<MeshFacing, 0 | 90 | 180 | 270> = {
  towards: 0,
  left: 90,
  away: 180,
  right: 270,
}

/** How new shapes of a mesh are made; a height of null follows the game's. */
export interface MeshSettings {
  height: number | null
  detail: MeshDetail
  colour: MeshColour
}

/** The settings of a mesh nothing has been set for. */
export const USUAL_SETTINGS: MeshSettings = { height: null, detail: 'normal', colour: 'picture' }

/** The settings from what is kept of a mesh, which is only what is not as usual. */
export function meshSettings(
  kept: { height?: number; detail?: MeshDetail; colour?: MeshColour } | undefined,
): MeshSettings {
  return {
    height: kept?.height ?? null,
    detail: kept?.detail ?? USUAL_SETTINGS.detail,
    colour: kept?.colour ?? USUAL_SETTINGS.colour,
  }
}

/** A height as typed, "0.8", "0,8" or "0.8 m"; null when it is not one above 0. */
export function parseHeight(text: string): number | null {
  const typed = text.trim().replace(/\s*m$/, '').replace(',', '.')
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(typed)) return null
  const metres = Number(typed)
  return metres > 0 && Number.isFinite(metres) ? metres : null
}
