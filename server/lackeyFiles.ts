/** Lackey's checksum: bytes as signed numbers without line ends, minus one, kept below 100,000,000. */
export function checksum(b: Uint8Array): number {
  let s = -1
  for (let i = 0; i < b.length; i++) { const x = b[i]; if (x !== 10 && x !== 13) s += x > 127 ? x - 256 : x }
  return s % 100_000_000
}

const IMAGE = /\.(jpe?g|png|gif|bmp|webp|tiff?|tga)$/i, ALLOWED = /\.(txt|xml|dek|jpe?g|png|gif|bmp|webp|tiff?|tga|wav|mp3|ogg|pdf)$/i
/** Lackey assumes .jpg when a picture has no known ending. */
export const withEnding = (file: string) => (IMAGE.test(file) ? file : `${file}.jpg`)

/** A path that stays inside its folder, or null. */
export function safePath(p: string): string | null {
  const parts = p.replaceAll('\\', '/').split('/').filter(q => q && q !== '.')
  if (!parts.length || parts.length > 12 || p.length > 400 || parts.some(q => q === '..' || /[\0-\x1f<>:"|?*]/.test(q))) return null
  return parts.join('/')
}
export type Place = { kind: 'file' | 'image'; path: string }
/** Lackey runs on Windows, where upper and lower case are the same. We store everything in lower case. */
const lower = (kind: Place['kind'], path: string): Place => ({ kind, path: path.toLowerCase() })
/** Decides where a listed file may go. Everything outside the plugin's own folder is kept apart, so plugins cannot touch each other or us. */
export function place(dest: string): Place | null {
  const p = safePath(dest); if (!p || !ALLOWED.test(p)) return null
  const own = /^plugins\/[^/]+\/(.+)$/i.exec(p)
  if (own) { const img = /^sets\/setimages\/(.+)$/i.exec(own[1]); return img && IMAGE.test(img[1]) ? lower('image', img[1]) : lower('file', own[1]) }
  return /^(images|sounds)\//i.test(p) ? lower('file', `_shared/${p}`) : null
}

/** Pictures are recognised by their content: error pages and junk also get saved as .jpg. */
export function isPicture(b: Uint8Array): boolean {
  const at = (i: number, ...x: number[]) => x.every((v, k) => b[i + k] === v)
  return b.length > 60 && (at(0, 0xff, 0xd8, 0xff) || at(0, 0x89, 0x50, 0x4e, 0x47) || at(0, 0x47, 0x49, 0x46, 0x38) || at(0, 0x42, 0x4d) || (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)))
}
export const looksLikeWebPage = (b: Uint8Array) => /^\s*(<!doctype html|<html)/i.test(Buffer.from(b.subarray(0, 300)).toString('latin1'))
