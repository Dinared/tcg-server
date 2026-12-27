import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Refused } from './game.ts'

export const LARGEST = 1_500_000
/** All shared pictures together. */
const MOST = 500e6
/** Width and height of a JPEG, PNG or WebP, or null for anything else. */
export function pictureSize(b: Uint8Array): { type: 'jpg' | 'png' | 'webp'; w: number; h: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), text = (at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n))
  if (b.length < 40) return null
  if (v.getUint32(0) === 0x89504e47 && text(12, 4) === 'IHDR') return { type: 'png', w: v.getUint32(16), h: v.getUint32(20) }
  if (text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') {
    if (text(12, 4) === 'VP8 ') return { type: 'webp', w: v.getUint16(26, true) & 0x3fff, h: v.getUint16(28, true) & 0x3fff }
    if (text(12, 4) === 'VP8L') { const n = v.getUint32(21, true); return { type: 'webp', w: (n & 0x3fff) + 1, h: ((n >> 14) & 0x3fff) + 1 } }
    if (text(12, 4) === 'VP8X') return { type: 'webp', w: 1 + (v.getUint32(24, true) & 0xffffff), h: 1 + (v.getUint32(26, true) >> 8) }
    return null
  }
  if (v.getUint16(0) !== 0xffd8) return null
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null
    const m = b[i + 1]
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { type: 'jpg', h: v.getUint16(i + 5), w: v.getUint16(i + 7) }
    i += m === 0xff ? 1 : 2 + v.getUint16(i + 2)
  }
  return null
}

/** Portraits and playmats: the only files players can share. Named after their content, so the same picture is kept once. */
export class Uploads {
  private dir: string; private size: number; private most: number
  constructor(dir: string, most = MOST) { this.dir = dir; this.most = most; mkdirSync(dir, { recursive: true }); this.size = readdirSync(dir).reduce((n, f) => n + statSync(join(dir, f)).size, 0) }
  add(bytes: Uint8Array): string | null {
    const p = pictureSize(bytes); if (!p || !p.w || !p.h || p.w > 2048 || p.h > 2048 || bytes.length > LARGEST) return null
    const name = `${createHash('sha256').update(bytes).digest('hex').slice(0, 32)}.${p.type}`, to = join(this.dir, name)
    if (existsSync(to)) { const now = new Date(); utimesSync(to, now, now); return name }
    if (this.size + bytes.length > this.most) throw new Refused('The server has no room for more pictures')
    writeFileSync(`${to}.part`, bytes); renameSync(`${to}.part`, to); this.size += bytes.length
    return name
  }
  /** Deletes pictures no table uses, if they are older than this. */
  tidy(used: Set<string>, before: number) {
    this.size = 0
    for (const f of readdirSync(this.dir)) { const s = statSync(join(this.dir, f)); if (!used.has(f) && s.mtimeMs < before) unlinkSync(join(this.dir, f)); else this.size += s.size }
  }
  path(name: string) { return /^[0-9a-f]{32}\.(jpg|png|webp)$/.test(name) ? join(this.dir, name) : null }
}
