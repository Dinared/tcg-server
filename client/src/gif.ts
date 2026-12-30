/** One picture of an animation: all its pixels, and how long it is shown in milliseconds. */
export interface GifFrame { rgba: Uint8ClampedArray; ms: number }
export interface Gif { width: number; height: number; frames: GifFrame[] }

/** Whether these bytes begin as a GIF does. */
export const isGif = (b: Uint8Array) => /^GIF8[79]a$/.test(String.fromCharCode(...b.subarray(0, 6)))

/** Unpacks the pixels of one picture (LZW): numbers in its palette, `size` of them at most. */
function unpack(data: Uint8Array, bits: number, size: number): Uint8Array {
  const out = new Uint8Array(size), clear = 1 << bits, before = new Uint16Array(4096), last = new Uint8Array(4096), stack = new Uint8Array(4097)
  for (let i = 0; i < clear; i++) last[i] = i
  let width = bits + 1, next = clear + 2, old = -1, first = 0, held = 0, have = 0, n = 0
  for (const byte of data) {
    held |= byte << have; have += 8
    while (have >= width) {
      const code = held & ((1 << width) - 1); held >>>= width; have -= width
      if (code === clear) { width = bits + 1; next = clear + 2; old = -1; continue }
      if (code === clear + 1 || code > next || (code === next && old < 0)) return out
      // A code that is only made by this very step ends in the pixel it begins with.
      let c = code, k = 0; if (code === next) { stack[k++] = first; c = old }
      while (c > clear) { stack[k++] = last[c]; c = before[c] }
      stack[k++] = first = last[c]
      while (k && n < size) out[n++] = stack[--k]
      if (n === size) return out
      if (old >= 0 && next < 4096) { before[next] = old; last[next++] = first; if (next === 1 << width && width < 12) width++ }
      old = code
    }
  }
  return out
}

/**
 * Reads all pictures of a GIF, each as it looks on the screen. Browsers only do this themselves on secure pages, which a table in the home network is not.
 * It stops at `most` pixels in all, but always reads the first picture. A file that is cut short gives the pictures before the cut; one without any throws.
 */
export function decodeGif(b: Uint8Array, most = 8e6): Gif {
  if (!isGif(b)) throw new Error('not a GIF')
  const short = (i: number) => b[i] | b[i + 1] << 8, width = short(6), height = short(8), frames: GifFrame[] = []
  let at = 13; const palette = (flags: number) => { const from = at; at += 3 * (2 << (flags & 7)); return b.subarray(from, at) }
  const shared = b[10] & 0x80 ? palette(b[10]) : null
  let screen = new Uint8ClampedArray(width * height * 4), clear = -1, ms = 100, after = 0
  /** The end of a chain of blocks, and what is in them. */
  const blocks = () => { const parts: Uint8Array[] = []; while (at < b.length && b[at]) { parts.push(b.subarray(at + 1, at + 1 + b[at])); at += b[at] + 1 } at++; const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let n = 0; for (const p of parts) { all.set(p, n); n += p.length } return all }
  while (at < b.length && b[at] !== 0x3b) {
    const kind = b[at++]
    if (kind === 0x21) {
      const label = b[at++], x = blocks()
      // As in browsers, a picture with hardly any time gets a tenth of a second.
      if (label === 0xf9 && x.length >= 4) { const time = x[1] | x[2] << 8; ms = time < 2 ? 100 : time * 10; clear = x[0] & 1 ? x[3] : -1; after = x[0] >> 2 & 7 }
      continue
    }
    if (kind !== 0x2c || at + 10 > b.length || (frames.length && (frames.length + 1) * width * height > most)) break
    const left = short(at), top = short(at + 2), w = short(at + 4), h = short(at + 6), flags = b[at + 8]; at += 9
    const colours = flags & 0x80 ? palette(flags) : shared, bits = b[at++], data = blocks(); if (at > b.length || !colours || bits < 1 || bits > 8) break
    const pixels = unpack(data, bits, w * h), kept = after === 3 ? screen.slice() : null
    let row = 0; const rows: number[] = []
    if (flags & 0x40) for (const [from, step] of [[0, 8], [4, 8], [2, 4], [1, 2]]) for (let y = from; y < h; y += step) rows.push(y)
    for (; row < h; row++) {
      const y = top + (rows.length ? rows[row] : row); if (y >= height) continue
      for (let x = 0; x < w && left + x < width; x++) { const c = pixels[row * w + x]; if (c !== clear) { const o = (y * width + left + x) * 4; screen[o] = colours[c * 3]; screen[o + 1] = colours[c * 3 + 1]; screen[o + 2] = colours[c * 3 + 2]; screen[o + 3] = 255 } }
    }
    frames.push({ rgba: screen.slice(), ms })
    if (kept) screen = kept
    else if (after === 2) for (let y = top; y < Math.min(height, top + h); y++) screen.fill(0, (y * width + left) * 4, (y * width + Math.min(width, left + w)) * 4)
    clear = -1; ms = 100; after = 0
  }
  if (!frames.length) throw new Error('a GIF without pictures')
  return { width, height, frames }
}
