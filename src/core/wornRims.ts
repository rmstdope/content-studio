/**
 * The worn rims the studio has found, kept in its cache so a later start need not decode every
 * picture again (as-y0ws).
 */
import { z } from 'zod'

/**
 * Bumped when `findWornEdges` answers differently or the file's shape changes: a file of another
 * version is not read, and every picture is looked at again.
 */
export const WORN_RIMS_VERSION = 1

/** By `<image id>/<take>`: the rim found, and the picture's size and time when it was. */
export const WornRimsSchema = z.object({
  version: z.literal(WORN_RIMS_VERSION),
  rims: z.record(
    z.string(),
    z.object({
      size: z.number(),
      modified: z.number(),
      rim: z
        .object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() })
        .nullable(),
    }),
  ),
})
