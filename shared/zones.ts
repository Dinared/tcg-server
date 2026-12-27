import type { PluginInfo } from './lackey/plugininfo.ts'

/** Where cards can be, apart from the table itself. Each player has one of each. */
export interface Zone {
  /** 'hand' for the hand, otherwise the plugin's own name for it. */
  key: string; label: string
  /** Who sees the cards in it. */
  owner: boolean; others: boolean
  /** Place on the mat, seen from the player. */
  x: number; z: number
}
export interface ZoneSet { zones: Zone[]; /** Where cards are drawn from. */ deck: string; discard: string | null; loads: Record<string, { to: string; shuffle: boolean }> }

export const TABLE = 'table', HAND = 'hand'
/** Two columns of three at the edges first; only games with many zones use more of the mat. */
const SPOTS = [2.65, -2.65, 1.9, -1.9, 1.15, -1.15].flatMap(x => [-0.24, 0.74, -1.22].map(z => ({ x, z })))

/** Turns the zones of any Lackey plugin into places on a mat. */
export function zonesOf(info: Pick<PluginInfo, 'zones' | 'deckZones'>): ZoneSet {
  // Shared zones follow in phase 4.
  const own = info.zones.filter((z, i) => !z.shared && info.zones.findIndex(q => q.label === z.label) === i), keyOf = (label: string) => (/^hand$/i.test(label) ? HAND : label === TABLE ? `${label} ` : label)
  const zones: Zone[] = own.map(z => ({ key: keyOf(z.label), label: z.label, owner: z.owner, others: z.others, x: 0, z: 0 }))
  if (!zones.some(z => z.key === HAND)) zones.unshift({ key: HAND, label: 'Hand', owner: true, others: false, x: 0, z: 0 })
  const piles = zones.filter(z => z.key !== HAND), known = (label: string | null | undefined) => piles.find(z => z.label === label)
  const deck = known(info.deckZones[0]?.loadsTo) ?? piles.find(z => /deck|library/i.test(z.label)) ?? piles[0]
  if (!deck) throw new Error('this plugin has no deck')
  const discard = piles.find(z => z !== deck && /discard|graveyard|trash|dead/i.test(z.label)) ?? null
  const order = [deck, ...(discard ? [discard] : []), ...piles.filter(z => z !== deck && z !== discard)]
  order.forEach((z, i) => Object.assign(z, SPOTS[i % SPOTS.length]))
  const loads: ZoneSet['loads'] = {}
  for (const d of info.deckZones) { const to = d.loadsTo && zones.find(z => z.label === d.loadsTo); if (to) loads[d.label.toLowerCase()] = { to: to.key, shuffle: d.shuffle } }
  loads.deck ??= { to: deck.key, shuffle: true }
  return { zones, deck: deck.key, discard: discard?.key ?? null, loads }
}

/** The name a hidden card goes by: only where it lies. The server never sends anything else about it. */
export const placeId = (seat: number, zone: string, index: number) => `~${seat}.${index}.${zone}`
export function parsePlace(id: string) { const m = /^~(\d+)\.(\d+)\.(.+)$/s.exec(id); return m ? { seat: Number(m[1]), index: Number(m[2]), zone: m[3] } : null }
