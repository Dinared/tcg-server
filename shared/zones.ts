import type { PluginInfo } from './lackey/plugininfo.ts'

/** Where cards can be, apart from the table itself. Each player has one of each, except shared ones: there is one for everybody. */
export interface Zone {
  /** 'hand' for the hand, otherwise the plugin's own name for it, with a star in front when it is shared. */
  key: string; label: string
  /** Who sees the cards in it. */
  owner: boolean; others: boolean
  shared: boolean
  /** Place on the mat, seen from the player. Shared zones: place beside the table. */
  x: number; z: number
  /** Its cards lie side by side instead of on a pile. */
  grid?: { columns: number; rows: number; step: [number, number] }
}
/** Where the card with this number lies, from the place of the zone. */
export function cell(z: Zone, index: number) { const g = z.grid; return g ? { x: index % g.columns * g.step[0], z: Math.floor(index / g.columns) % g.rows * g.step[1], layer: Math.floor(index / (g.columns * g.rows)) } : { x: 0, z: 0, layer: index } }
export interface ZoneSet { zones: Zone[]; /** Where cards are drawn from. */ deck: string; discard: string | null; loads: Record<string, { to: string; shuffle: boolean }> }

export const TABLE = 'table', HAND = 'hand'
/** The seat number under which shared zones are kept. */
export const SHARED = 99
export const seatOf = (zone: string, seat: number) => (zone.startsWith('*') ? SHARED : seat)
/** How a sentence names a shared zone. Magic calls its own simply "Shared". */
export const sharedName = (z: Pick<Zone, 'label'>) => (/shared/i.test(z.label) ? `${z.label} zone` : `shared ${z.label}`)
/** Two columns of three at the edges first; only games with many zones use more of the mat. */
const SPOTS = [2.65, -2.65, 1.9, -1.9, 1.15, -1.15].flatMap(x => [-0.24, 0.74, -1.22].map(z => ({ x, z })))

/** Turns the zones of any Lackey plugin into places on a mat. */
export function zonesOf(info: Pick<PluginInfo, 'zones' | 'deckZones'>): ZoneSet {
  const once = info.zones.filter((z, i) => info.zones.findIndex(q => q.label === z.label && q.shared === z.shared) === i)
  const keyOf = (z: { label: string; shared: boolean }) => (z.shared ? `*${z.label}` : /^hand$/i.test(z.label) ? HAND : z.label === TABLE || z.label.startsWith('*') ? ` ${z.label}` : z.label)
  const zones: Zone[] = once.map(z => ({ key: keyOf(z), label: z.label, owner: z.owner || (z.shared && z.others), others: z.others, shared: z.shared, x: 0, z: 0 }))
  if (!zones.some(z => z.key === HAND)) zones.unshift({ key: HAND, label: 'Hand', owner: true, others: false, shared: false, x: 0, z: 0 })
  const piles = zones.filter(z => z.key !== HAND && !z.shared), known = (label: string | null | undefined) => piles.find(z => z.label === label)
  const deck = known(info.deckZones[0]?.loadsTo) ?? piles.find(z => /deck|library/i.test(z.label)) ?? piles[0]
  if (!deck) throw new Error('this plugin has no deck')
  const discard = piles.find(z => z !== deck && /discard|graveyard|trash|dead/i.test(z.label)) ?? null
  const order = [deck, ...(discard ? [discard] : []), ...piles.filter(z => z !== deck && z !== discard)]
  order.forEach((z, i) => Object.assign(z, SPOTS[i % SPOTS.length]))
  const all = zones.filter(z => z.shared); all.forEach((z, i) => { z.x = 0.75 + Math.floor(i / 4) * 0.8; z.z = (i % 4 - (Math.min(4, all.length) - 1) / 2) * 1.05 })
  const loads: ZoneSet['loads'] = {}
  for (const d of info.deckZones) { const to = d.loadsTo && zones.find(z => z.label === d.loadsTo); if (to) loads[d.label.toLowerCase()] = { to: to.key, shuffle: d.shuffle } }
  loads.deck ??= { to: deck.key, shuffle: true }
  return { zones, deck: deck.key, discard: discard?.key ?? null, loads }
}

/** The name a hidden card goes by: only where it lies. The server never sends anything else about it. */
export const placeId = (seat: number, zone: string, index: number) => `~${seat}.${index}.${zone}`
export function parsePlace(id: string) { const m = /^~(\d+)\.(\d+)\.(.+)$/s.exec(id); return m ? { seat: Number(m[1]), index: Number(m[2]), zone: m[3] } : null }
