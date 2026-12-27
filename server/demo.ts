import { randomInt, randomUUID } from 'node:crypto'
import { closeSync, openSync, readdirSync, readFileSync, readSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { CardFront, DemoData } from '../shared/types.ts'

/** Phase 1 only: borrows some pictures from the installed Lackey (read only) until phase 2 brings the real card store. */
const LACKEY = process.env.LACKEY_DIR ?? join(homedir(), 'Games/LackeyCCGWin')
const files = new Map<string, string>()
const cache = new Map<string, CardFront[]>()

/** Lackey sometimes saves junk under an image name, so look inside. */
function isJpeg(path: string) {
  let fd: number
  try { fd = openSync(path, 'r') } catch { return false }
  try { const b = Buffer.alloc(3); readSync(fd, b); return b.equals(Buffer.from([0xff, 0xd8, 0xff])) } finally { closeSync(fd) }
}
const publish = (path: string) => { const id = randomUUID(); files.set(id, path); return `/img/${id}` }
export const imagePath = (id: string) => files.get(id)

function pool(game: 'pokemon' | 'magic'): CardFront[] {
  const known = cache.get(game)
  if (known) return known
  const sets = join(LACKEY, 'plugins', game, 'sets'), out: CardFront[] = []
  const lists = game === 'pokemon' ? ['carddata2.txt', 'carddata.txt'] : ['modern-expansions3.txt']
  for (const file of lists) {
    const [head, ...rows] = readFileSync(join(sets, file), 'utf8').split(/\r\n|\r|\n/)
    const text = head.split('\t').indexOf('Text')
    for (const row of rows) {
      const c = row.split('\t')
      if (c.length < 3 || c[2].includes(',')) continue
      const path = join(sets, 'setimages', c[1], `${c[2]}.jpg`)
      if (out.length < 400 && isJpeg(path)) out.push({ url: publish(path), name: c[0], text: (c[text] ?? '').replaceAll(' | ', '\n') })
    }
  }
  if (!out.length) throw new Error(`no ${game} card images found in ${sets}`)
  cache.set(game, out)
  return out
}

let shared: { backs: Record<string, string>; portraits: string[] } | undefined
export function demo(game: 'pokemon' | 'magic', players: number, size: number): DemoData {
  const dir = join(LACKEY, 'images/avatars')
  shared ??= {
    backs: Object.fromEntries(['pokemon', 'magic'].map(g => [g, publish(join(LACKEY, 'plugins', g, 'cardback.jpg'))])),
    portraits: ['wolf', 'penguin', 'tiger', 'bear', 'bird', 'jaguar'].filter(n => readdirSync(dir).includes(`${n}.png`)).map(n => publish(join(dir, `${n}.png`))),
  }
  const p = pool(game)
  return {
    back: shared.backs[game],
    portraits: ['/demo/portrait.png', ...shared.portraits],
    decks: Array.from({ length: players }, () => Array.from({ length: size }, () => p[randomInt(p.length)])),
  }
}
