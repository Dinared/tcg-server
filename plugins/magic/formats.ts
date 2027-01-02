import { clockwise } from '../../shared/layout.ts'
import type { FormatLegality, FormatRules } from '../../server/rules/formats.ts'
import { field } from '../../server/cardDb.ts'
import { turns } from './turns.ts'
import { opening } from './opening.ts'
import type { Print } from '../../server/game.ts'

export const formats = [
  'Standard', 'Pioneer', 'Modern', 'Legacy', 'Vintage', 'Pauper',
  'Commander', 'Brawl', 'Two-Headed Giant', 'Planechase', 'Archenemy',
  'Draft', 'Sealed', 'Casual / Freeform',
] as const
export type MagicFormat = typeof formats[number]

export interface MagicConfiguration {
  version: number
  format: MagicFormat
  seats: number[]
  edition?: string
  startingHand: number
  initialStats: { Life: number }
  seatStats?: Record<number, Record<string, number>>
  freeMulligans: number
  skipFirstDraw: boolean
  commanderTax: number
  commanderDamage: number | null
  teams?: number[][]
  sharedLife?: boolean
  sharedTeamLoss?: boolean
  poisonLoss?: number
  manualOnly?: boolean
  planarDecks?: boolean
  fixedStarter?: number
  schemeOwner?: number
}

export function configuration(format: MagicFormat, seats: number[], edition?: string): MagicConfiguration {
  const ordered = clockwise(seats)
  const multiplayer = ordered.length > 2, commander = format === 'Commander', brawl = format === 'Brawl'
  if (format === 'Two-Headed Giant') {
    const valid = ordered.length >= 4 && ordered.length % 2 === 0
    if (valid) {
      const teamSize = ordered.length / 2
      const teams = [ordered.slice(0, teamSize), ordered.slice(teamSize)]
      const life = 30 + 15 * (teamSize - 2)
      const poisonLoss = 15 + 5 * (teamSize - 2)
      return {
        version: 1, format, seats: ordered, edition, startingHand: 7, initialStats: { Life: life },
        freeMulligans: 1, skipFirstDraw: true,
        commanderTax: 0, commanderDamage: null,
        teams, sharedLife: true, sharedTeamLoss: true, poisonLoss,
      }
    }
    return {
      version: 1, format, seats: ordered, edition, startingHand: 7, initialStats: { Life: 30 },
      freeMulligans: multiplayer ? 1 : 0, skipFirstDraw: true,
      commanderTax: 0, commanderDamage: null,
      manualOnly: true,
    }
  }
  if (format === 'Planechase') {
    return {
      version: 1, format, seats: ordered, edition, startingHand: 7, initialStats: { Life: 20 },
      freeMulligans: multiplayer ? 1 : 0, skipFirstDraw: ordered.length === 2,
      commanderTax: 0, commanderDamage: null,
      planarDecks: true,
    }
  }
  if (format === 'Archenemy') {
    const archenemySeat = ordered.length ? Math.min(...ordered) : 0
    const at = ordered.indexOf(archenemySeat)
    const rotated = at >= 0 ? [...ordered.slice(at), ...ordered.slice(0, at)] : ordered
    const valid = rotated.length >= 2
    return {
      version: 1, format, seats: rotated, edition, startingHand: 7, initialStats: { Life: 20 },
      seatStats: { [archenemySeat]: { Life: 40 } },
      freeMulligans: multiplayer ? 1 : 0, skipFirstDraw: ordered.length === 2,
      commanderTax: 0, commanderDamage: null,
      fixedStarter: archenemySeat, schemeOwner: archenemySeat,
      ...(valid ? { teams: [[archenemySeat], rotated.slice(1)] } : { manualOnly: true }),
    }
  }
  const life = commander ? 40 : brawl ? (multiplayer ? 30 : 25) : 20
  return {
    version: 1, format, seats: ordered, edition, startingHand: 7, initialStats: { Life: life },
    freeMulligans: multiplayer || brawl ? 1 : 0, skipFirstDraw: ordered.length === 2,
    commanderTax: commander || brawl ? 2 : 0, commanderDamage: commander ? 21 : null,
  }
}

export function tableWarnings(format: MagicFormat, seats: number[]): string[] {
  if (format === 'Two-Headed Giant' && (seats.length < 4 || seats.length % 2 !== 0)) {
    return ['Two-Headed Giant requires an even number of at least 4 players']
  }
  if (format === 'Archenemy' && seats.length < 2) {
    return ['Archenemy requires at least 2 players']
  }
  if (format === 'Planechase' && seats.length < 2) {
    return ['Planechase requires at least 2 players']
  }
  return []
}

type Entry = { zone: string; print: Print }
const baseName = (name: string) => name.replace(/ \([^()]*\)$/, '')

const key = (name: string) => baseName(name).toLowerCase()
const freeLand = /^(?:plains|island|swamp|mountain|forest)$/

// Subtract by English name, once per physical copy. The order of the remaining list is preserved.
function subtract<T>(items: T[], name: (item: T) => string, used: string[]) {
  const counts = new Map<string, number>()
  for (const n of used) counts.set(key(n), (counts.get(key(n)) ?? 0) + 1)
  return items.filter(item => {
    const k = key(name(item)), n = counts.get(k) ?? 0
    if (!n) return true
    counts.set(k, n - 1)
    return false
  })
}
export function poolRemainder(cards: Print[], pool: Print[]) {
  return subtract(pool, p => p.name, cards.map(p => p.name))
}

function checkLegality(format: MagicFormat, names: string[], copies: Map<string, number>, source?: FormatLegality) {
  if (!source) return ['Card legality could not be verified']
  const { db, plugin, sets } = source
  const issues: string[] = []
  const banned = new Set(db.marked(plugin, names, 'Banned', format))
  const restricted = db.marked(plugin, names, 'Restricted', format)
  const unknown = new Set(sets ? [] : db.unrated(plugin, names))
  const outside = db.illegal(plugin, names, sets ? { sets } : { legal: format })
  if (banned.size) issues.push('Includes banned cards')
  if (restricted.some(n => (copies.get(key(n)) ?? 0) > 1)) issues.push('Multiple copies of a restricted card')
  if (outside.some(n => !banned.has(n) && !unknown.has(n))) issues.push('Cards outside the format')
  if (unknown.size) issues.push('Some cards have no legality data')
  if (sets) issues.push('Only set eligibility is available. Bans and restrictions could not be fully verified')
  return issues
}

const isPlane = (p: Print) => /^Plane\b/i.test(field(p, 'type').trim())
const isPhenomenon = (p: Print) => /^Phenomenon\b/i.test(field(p, 'type').trim())
const isScheme = (p: Print) => /^(?:Ongoing\s+)?Scheme\b/i.test(field(p, 'type').trim())

function planarIssues(cards: Print[]): string[] {
  const issues: string[] = []
  if (cards.length < 10) issues.push('Planar deck must have at least 10 cards')
  let phenomena = 0, invalid = false, duplicate = false
  const seen = new Set<string>()
  for (const p of cards) {
    const plane = isPlane(p), phenom = isPhenomenon(p)
    if (!plane && !phenom) invalid = true
    if (phenom) phenomena++
    const k = key(p.name)
    if (seen.has(k)) duplicate = true
    seen.add(k)
  }
  if (invalid) issues.push('Planar deck may only contain plane and phenomenon cards')
  if (phenomena > 2) issues.push('Planar deck may contain at most 2 phenomenon cards')
  if (duplicate) issues.push('Planar deck cannot have duplicate cards')
  return issues
}

function schemeIssues(cards: Print[]): string[] {
  const issues: string[] = []
  if (cards.length < 20) issues.push('Scheme deck must have at least 20 scheme cards')
  let invalid = false, tooMany = false
  const counts = new Map<string, number>()
  for (const p of cards) {
    if (!isScheme(p)) invalid = true
    const k = key(p.name), n = (counts.get(k) ?? 0) + 1
    counts.set(k, n)
    if (n > 2) tooMany = true
  }
  if (invalid) issues.push('Scheme deck may only contain scheme cards')
  if (tooMany) issues.push('Scheme deck may contain at most two copies of any scheme')
  return issues
}

/** Only aggregate reasons leave the server. Inspect the loaded list, never the current piles. */
export function deckWarnings(
  format: MagicFormat,
  cards: Entry[],
  library: string,
  legality?: FormatLegality,
  pool?: string[],
  seatContext?: { seat: number; seats: number[] },
): string[] {
  if (!cards.length) return ['No deck loaded']
  if (format === 'Casual / Freeform') return []
  const main = cards.filter(c => c.zone === library).length
  if (format === 'Draft' || format === 'Sealed') {
    const issues = []
    if (main < 40) issues.push('Fewer than 40 cards in the main deck')
    if (cards.some(c => c.zone !== library && !/^side(board)?$/i.test(c.zone))) issues.push('Cards outside the main deck and sideboard')
    if (!pool) issues.push('No pool submitted. Card availability could not be verified')
    else if (subtract(cards, c => c.print.name, pool).some(c => !freeLand.test(key(c.print.name)))) {
      issues.push('Deck and sideboard exceed the submitted pool')
    }
    return issues
  }
  const commandCards = cards.filter(c => c.zone === 'Command'), command = commandCards.length
  const side = cards.length - main - command, singleton = format === 'Commander' || format === 'Brawl'
  const isVariant = format === 'Two-Headed Giant' || format === 'Planechase' || format === 'Archenemy'
  const issues: string[] = []
  if (singleton) {
    const size = format === 'Commander' ? 100 : 60
    if (main + command !== size) issues.push(`Expected ${size} cards including the commander`)
    if (!command || command > 2) issues.push('Check the number of cards in the command zone')
    else issues.push(...commanderIssues(format, commandCards.map(c => c.print), cards.filter(c => c.zone !== 'Command').map(c => c.print)))
    if (side) issues.push('Sideboards are not allowed')
  } else {
    if (main < 60) issues.push('Fewer than 60 cards in the main deck')
    if (side > 15) issues.push('More than 15 sideboard cards')
    if (format === 'Planechase') {
      issues.push(...planarIssues(commandCards.map(c => c.print)))
    } else if (format === 'Archenemy') {
      const isArchenemy = !seatContext || !seatContext.seats.length || seatContext.seat === Math.min(...seatContext.seats)
      if (isArchenemy) issues.push(...schemeIssues(commandCards.map(c => c.print)))
      else if (command) issues.push('Only the archenemy may have a scheme deck')
    } else if (command) {
      issues.push('Cards in the command zone')
    }
  }
  const copies = new Map<string, number>(), names = new Set<string>(), allowed = new Map<string, number>()
  const checked = format === 'Planechase' || format === 'Archenemy' ? cards.filter(c => c.zone !== 'Command') : cards
  for (const { print } of checked) {
    names.add(print.name)
    const name = key(print.name)
    if (isBasic(print)) continue
    const lim = copyLimit(print)
    if (lim !== undefined || !allowed.has(name)) allowed.set(name, lim ?? (singleton ? 1 : 4))
    copies.set(name, (copies.get(name) ?? 0) + 1)
  }
  if ([...copies].some(([n, count]) => count > allowed.get(n)!)) issues.push(singleton ? 'Duplicate nonbasic cards' : 'More than four copies of a nonbasic card')
  // The news feed has no Brawl column, so neither its card pool nor its bans can be checked.
  if (format === 'Brawl') return [...issues, 'Brawl card pool and ban list could not be verified']
  if (isVariant) return issues
  return [...issues, ...checkLegality(format, [...names], copies, legality)]
}

const isBasic = (p: Print) => /\bbasic\b.*\bland\b/i.test(field(p, 'type')) || /^(?:Snow-Covered )?(?:Plains|Island|Swamp|Mountain|Forest)$|^Wastes$/i.test(key(p.name))
const NUMBERS: Record<string, number> = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
}
/** Copy exceptions printed on the card itself, such as "A deck can have any number of cards named ...". */
function copyLimit(p: Print) {
  const m = /\bA deck can have (any number of|up to (\w+)) cards named\b/i.exec(field(p, 'text'))
  if (!m) return undefined
  return m[2] ? (NUMBERS[m[2].toLowerCase()] ?? (/^\d+$/.test(m[2]) ? Number(m[2]) : undefined)) : Infinity
}

const LAND_COLORS: Record<string, string> = { Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G' }
/** Colors of mana producible by basic land subtypes in the card's type line (903.5d). */
function basicLandColors(p: Print): Set<string> {
  const out = new Set<string>()
  for (const m of field(p, 'type').matchAll(/\b(Plains|Island|Swamp|Mountain|Forest)\b/g)) out.add(LAND_COLORS[m[1]])
  return out
}

/** Color identity (903.4, 903.4c): ColorID from the card data, else mana symbols in cost and rules text (without reminder text) plus the card's colors. */
export function colorIdentity(p: Print): Set<string> | undefined {
  const id = field(p, 'colorid'), cost = field(p, 'cost'), text = field(p, 'text'), color = field(p, 'color')
  if (id) return new Set(id.match(/[WUBRG]/g))
  if (!cost && !text && !color && !field(p, 'type')) return undefined
  const rulesText = text.replace(/\([^()]*\)/g, '')
  const out = new Set<string>()
  for (const symbol of `${cost} ${rulesText}`.matchAll(/\{([^}]*)\}/g)) for (const c of symbol[1].match(/[WUBRG]/g) ?? []) out.add(c)
  if (/^[WUBRG,\s/]+$/.test(color)) for (const c of color.match(/[WUBRG]/g) ?? []) out.add(c)
  return out
}

/** Whether a card may be a commander on its own, or undefined without card data (903.3, 903.12c). */
export function canCommand(p: Print, format: 'Commander' | 'Brawl' = 'Commander') {
  const type = field(p, 'type').split(' // ')[0], text = field(p, 'text').split(' // ')[0]
  if (!type && !text) return undefined
  if (/\bcan be your commander\b/i.test(text)) return true
  if (!/\bLegendary\b/.test(type)) return false
  return /\bCreature\b|\bVehicle\b/.test(type)
    || (/\bSpacecraft\b/.test(type) && !!field(p, 'power') && !!field(p, 'toughness'))
    || (format === 'Brawl' && /\bPlaneswalker\b/.test(type))
}

const frontText = (p: Print) => field(p, 'text').split(' // ')[0]
const frontType = (p: Print) => field(p, 'type').split(' // ')[0]
const isBackground = (p: Print) => /\bLegendary\b/.test(frontType(p)) && /\bEnchantment\b/.test(frontType(p)) && /\bBackground\b/.test(frontType(p))
const hasChooseBg = (p: Print) => /(?:^|\| |, )Choose a Background(?:$| \||,)/.test(frontText(p))
const partnerVariants = (t: string) => {
  const out = new Set<string>()
  for (const m of t.matchAll(/(?:^|\| |, )Partner[-—]([^|,]+)/gi)) out.add(m[1].trim().toLowerCase())
  if (/(?:^|\| |, )Friends forever(?:$| \||,)/i.test(t)) out.add('friends forever')
  return out
}

/** Whether two cards may share the command zone: partner, partner—[text], partner with, friends forever, a background or a Doctor's companion (702.124). */
function pair(a: Print, b: Print) {
  const [ta, tb] = [frontText(a), frontText(b)]
  const plain = (t: string) => /(?:^|\| |, )Partner(?:$| \||,)/.test(t)
  if (plain(ta) && plain(tb)) return true
  const va = partnerVariants(ta), vb = partnerVariants(tb)
  if ([...va].some(v => vb.has(v))) return true
  const withName = (t: string, other: Print) => new RegExp(`Partner with ${baseName(other.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(t)
  if (withName(ta, b) && withName(tb, a)) return true
  if ((hasChooseBg(a) && isBackground(b)) || (hasChooseBg(b) && isBackground(a))) return true
  const hasDocComp = (p: Print) => /(?:^|\| |, )Doctor's companion(?:$| \||,)/.test(frontText(p)) && /\bLegendary\b/.test(frontType(p)) && /\bCreature\b/.test(frontType(p))
  const isDoctor = (p: Print) => /\bLegendary\b/.test(frontType(p)) && /\bCreature\b/.test(frontType(p)) && /[-—]\s*Time Lord Doctor\s*$/.test(frontType(p))
  return (hasDocComp(a) && isDoctor(b)) || (hasDocComp(b) && isDoctor(a))
}

function commanderIssues(format: 'Commander' | 'Brawl', commanders: Print[], deck: Print[]) {
  const issues: string[] = []
  const eligible = commanders.map(p => canCommand(p, format))
  if (eligible.includes(undefined)) issues.push('Commander eligibility could not be verified')
  else if (eligible.some((ok, i) => !ok && !(commanders.length === 2 && isBackground(commanders[i]) && hasChooseBg(commanders[1 - i])))) issues.push('Ineligible commander')
  if (commanders.length === 2 && !eligible.includes(undefined) && !pair(commanders[0], commanders[1])) issues.push('Two commanders that cannot be partners')
  const identities = commanders.map(colorIdentity)
  if (identities.includes(undefined)) return [...issues, 'Color identity could not be verified']
  const allowed = new Set([...identities.flatMap(s => [...s!]), ...commanders.flatMap(p => [...basicLandColors(p)])])
  const brawlBasicColors = new Set<string>()
  let outsideIdentity = false, missingIdentity = false
  for (const p of deck) {
    const id = colorIdentity(p)
    if (!id) { missingIdentity = true; continue }
    const landColors = basicLandColors(p)
    if (format === 'Brawl' && allowed.size === 0 && isBasic(p) && landColors.size === 1) {
      if ([...id].some(c => !landColors.has(c))) outsideIdentity = true
      else {
        for (const c of landColors) brawlBasicColors.add(c)
        if (brawlBasicColors.size > 1) outsideIdentity = true
      }
      continue
    }
    if ([...id, ...landColors].some(c => !allowed.has(c))) outsideIdentity = true
  }
  if (outsideIdentity) issues.push("Cards outside the commander's color identity")
  if (missingIdentity) issues.push('Some cards have no color identity data')
  return issues
}

const limited = 'At least 40 main cards. Players can attach their full pool in Load a deck.'
const commanders = 'Put commanders in the command zone. Eligibility and color identity are checked from card data where available.'
const twoHeaded = 'Two teams of two adjacent players with 30 shared life, shared turns and skipped first draw. Stays manual unless there is an even count of at least 4 players.'
const planechase = 'Put at least 10 plane and phenomenon cards (at most 2 phenomena, singleton) under Planar: in your deck list.'
const archenemy = 'Seat 1 is the archenemy (40 life, goes first) with at least 20 scheme cards (at most 2 copies each) under Schemes: in their deck list.'
export const zoneAliases: Record<string, string> = {
  planar: 'Command',
  'planar deck': 'Command',
  scheme: 'Command',
  schemes: 'Command',
  'scheme deck': 'Command',
}
export const formatRules: FormatRules = {
  plugin: 'magic', formats, zoneAliases, configuration, tableWarnings, deckWarnings, poolRemainder, opening, turns,
  hints: {
    Draft: limited, Sealed: limited, Commander: commanders, Brawl: commanders,
    'Two-Headed Giant': twoHeaded, Planechase: planechase, Archenemy: archenemy,
    'Casual / Freeform': 'No format restrictions.',
  },
}
