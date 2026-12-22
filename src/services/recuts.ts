/**
 * The takes whose worn edges a press is cutting off or keeping right now, so that the pages do not
 * tell what the press has half written as an old look (as-bm36). On `globalThis`, so a `--dev`
 * reload keeps them.
 */

/** A take being cut or kept: take `take` of image `image` in the repository at `root`. */
interface Recut {
  root: string
  image: string
  take: number
}

function shared(): { going: Set<Recut>; watchers: Set<(recut: Recut) => void> } {
  const global = globalThis as unknown as { contentStudioRecuts?: ReturnType<typeof shared> }
  return (global.contentStudioRecuts ??= { going: new Set(), watchers: new Set() })
}

/**
 * Says that take `take` of the image is being cut or kept, before anything of it is written; the
 * answer ends that, once all of it is.
 */
export function startRecut(root: string, image: string, take: number): () => void {
  const recut = { root, image, take }
  const { going, watchers } = shared()
  going.add(recut)
  for (const watch of watchers) watch(recut)
  return () => void going.delete(recut)
}

/**
 * Runs `read`, telling it which take of each image was being cut or kept at any moment since the
 * read began. The map grows while the read goes on, so ask it after reading what a press writes.
 */
export async function readThroughRecuts<T>(
  root: string,
  read: (recuts: ReadonlyMap<string, number>) => Promise<T>,
): Promise<T> {
  const recuts = new Map<string, number>()
  const watch = (recut: Recut) => {
    if (recut.root === root) recuts.set(recut.image, recut.take)
  }
  const { going, watchers } = shared()
  watchers.add(watch)
  try {
    going.forEach(watch)
    return await read(recuts)
  } finally {
    watchers.delete(watch)
  }
}
