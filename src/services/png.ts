import { deflateSync, inflateSync } from 'node:zlib'
import type { Pixels } from '../core/imagePixels'

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]

/** The CRC-32 table of the PNG chunks. */
const CRC = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

/** The CRC-32 of `bytes`. */
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (const b of bytes) c = CRC[(c ^ b) & 255]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** One PNG chunk: length, type, data and CRC. */
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

/** The PNG of `pixels`: 8-bit RGB (the studio's pictures are opaque), no filtering, so it is the same bytes every time. */
export function encodePng(pixels: Pixels): Uint8Array {
  return encode(pixels, 3)
}

/** The PNG of `pixels` with their transparency: 8-bit RGBA, for a patch laid over a take. */
export function encodeTransparentPng(pixels: Pixels): Uint8Array {
  return encode(pixels, 4)
}

/** The PNG of `pixels` with 3 (RGB) or 4 (RGBA) samples per pixel. */
function encode(pixels: Pixels, samples: 3 | 4): Uint8Array {
  const { width, height, data } = pixels
  const raw = new Uint8Array(height * (1 + width * samples))
  for (let y = 0; y < height; y++) {
    let o = y * (1 + width * samples)
    raw[o++] = 0
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      for (let c = 0; c < samples; c++) raw[o++] = data[i + c]!
    }
  }
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header.set([8, samples === 4 ? 6 : 2, 0, 0, 0], 8)
  const parts = [
    Uint8Array.from(SIGNATURE),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', new Uint8Array()),
  ]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

/** The size of a PNG from its first 33 bytes, without reading the rest; throws for anything else. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } {
  if (bytes.length < 33 || SIGNATURE.some((b, i) => bytes[i] !== b)) {
    throw new Error('The picture is not a PNG.')
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

/** The samples per pixel of each PNG colour type. */
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

/** The Paeth predictor of PNG filter 4. */
function paeth(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

/**
 * Takes PNG filter `filter` off the row of `stride` bytes at `to` in `rows`, in place: the rows
 * above it are done already, and storing in a byte array wraps past 255. One loop per filter and
 * nothing allocated, since this runs for every byte of every picture.
 */
function unfilter(rows: Uint8Array, filter: number, to: number, stride: number, channels: number) {
  const end = to + stride
  // Where the bytes with a neighbour to the left begin; the first row has none above.
  const second = to + channels
  const first = to === 0
  if (filter === 1) {
    for (let i = second; i < end; i++) rows[i]! += rows[i - channels]!
  } else if (filter === 2) {
    if (!first) for (let i = to; i < end; i++) rows[i]! += rows[i - stride]!
  } else if (filter === 3) {
    for (let i = to; i < end; i++) {
      const left = i >= second ? rows[i - channels]! : 0
      const up = first ? 0 : rows[i - stride]!
      rows[i]! += (left + up) >> 1
    }
  } else if (filter === 4) {
    for (let i = to; i < end; i++) {
      const left = i >= second ? rows[i - channels]! : 0
      const up = first ? 0 : rows[i - stride]!
      const upLeft = !first && i >= second ? rows[i - stride - channels]! : 0
      rows[i]! += paeth(left, up, upLeft)
    }
  } else if (filter !== 0) throw new Error('The PNG uses a filter the studio does not know.')
}

/**
 * Puts a `tRNS` chunk's transparency into `data`: a palette's alpha by entry (entries past the
 * list stay opaque), or the one grey or RGB value that is see-through.
 */
function applyTransparency(
  data: Uint8Array,
  rows: Uint8Array,
  type: number,
  transparency: Uint8Array,
) {
  // Each value is two bytes, of which 8-bit pictures use the low one.
  const key = (c: number) => transparency[c * 2 + 1]
  for (let d = 0, n = 0; d < data.length; d += 4, n++) {
    if (type === 3) data[d + 3] = transparency[rows[n]!] ?? 255
    else if (type === 0 && rows[n] === key(0)) data[d + 3] = 0
    else if (type === 2 && [0, 1, 2].every((c) => rows[n * 3 + c] === key(c))) data[d + 3] = 0
  }
}

/** The RGBA pixels of unfiltered `rows` of colour `type` (0, 2, 3 or 4). */
function toRgba(rows: Uint8Array, pixels: number, type: number, palette: Uint8Array): Uint8Array {
  const channels = CHANNELS[type]!
  const data = new Uint8Array(pixels * 4)
  for (let s = 0, d = 0; d < data.length; s += channels, d += 4) {
    if (type === 2) {
      data[d] = rows[s]!
      data[d + 1] = rows[s + 1]!
      data[d + 2] = rows[s + 2]!
    } else if (type === 3) {
      const index = rows[s]! * 3
      data[d] = palette[index] ?? 0
      data[d + 1] = palette[index + 1] ?? 0
      data[d + 2] = palette[index + 2] ?? 0
    } else data[d] = data[d + 1] = data[d + 2] = rows[s]!
    // Only RGBA and grey-with-alpha carry transparency; every other picture is opaque.
    data[d + 3] = type === 4 ? rows[s + 1]! : 255
  }
  return data
}

/**
 * The pixels of a PNG: 8 bits per sample, any colour type, not interlaced (what the image models
 * write). A picture with transparency keeps its alpha (a patch's); the look ignores it. Anything
 * else throws a sentence saying why.
 */
export function decodePng(bytes: Uint8Array): Pixels {
  if (bytes.length < 33 || SIGNATURE.some((b, i) => bytes[i] !== b)) {
    throw new Error('The picture is not a PNG.')
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let width = 0
  let height = 0
  let depth = 0
  let type = 0
  let interlace = 0
  let palette: Uint8Array = new Uint8Array()
  let transparency: Uint8Array | null = null
  const idat: Uint8Array[] = []
  for (let at = 8; at + 12 <= bytes.length;) {
    const length = view.getUint32(at)
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    const data = bytes.subarray(at + 8, at + 8 + length)
    if (name === 'IHDR') {
      width = view.getUint32(at + 8)
      height = view.getUint32(at + 12)
      depth = data[8]!
      type = data[9]!
      interlace = data[12]!
    } else if (name === 'PLTE') palette = data
    else if (name === 'tRNS') transparency = data
    else if (name === 'IDAT') idat.push(data)
    else if (name === 'IEND') break
    at += 12 + length
  }
  const channels = CHANNELS[type]
  if (!width || !height || channels === undefined) throw new Error('The PNG has no usable header.')
  if (depth !== 8 || interlace !== 0) {
    throw new Error(
      'The PNG is not 8 bits per colour and non-interlaced, which is all the studio reads.',
    )
  }
  const joined = new Uint8Array(idat.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const part of idat) {
    joined.set(part, offset)
    offset += part.length
  }
  const raw = inflateSync(joined)
  const stride = width * channels
  if (raw.length < height * (stride + 1)) throw new Error('The PNG is cut short.')
  const rows = new Uint8Array(height * stride)
  for (let y = 0; y < height; y++) {
    const from = y * (stride + 1)
    const to = y * stride
    rows.set(raw.subarray(from + 1, from + 1 + stride), to)
    unfilter(rows, raw[from]!, to, stride, channels)
  }
  // RGBA rows are already the pixels.
  const data = type === 6 ? rows : toRgba(rows, width * height, type, palette)
  if (transparency) applyTransparency(data, rows, type, transparency)
  return { width, height, data }
}

/** The bytes of the PNG at `file`, or null when it cannot be read or decoded. */
export async function readablePng(file: string): Promise<Uint8Array | null> {
  try {
    const bytes = new Uint8Array(await Bun.file(file).arrayBuffer())
    decodePng(bytes)
    return bytes
  } catch {
    return null
  }
}
