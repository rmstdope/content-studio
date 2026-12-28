/**
 * The thread that looks at one take's picture for a worn rim (`wornRimPool.ts`): it reads and
 * decodes the file itself, so only the path and the answer cross between the threads.
 */
import { findWornEdges } from '../core/wornEdges'
import { decodePng } from './png'
import { errorText } from '../core/failure'

declare var self: Worker

self.onmessage = async ({ data: path }: MessageEvent<string>) => {
  try {
    self.postMessage({ rim: findWornEdges(decodePng(await Bun.file(path).bytes())) })
  } catch (error) {
    self.postMessage({ error: errorText(error) })
  }
}
