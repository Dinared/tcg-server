import { cardTitle, deckCardName } from './names.ts'

/** One card in a deck list; `fields` are those of its printing. */
export interface DeckCard { name: string; fields?: Record<string, string> }
export type DeckIssueRule = 'minimum-basic' | 'copy-limit' | 'prism-star'
/** One reason a deck does not follow the game's building rules. */
export interface DeckIssue {
  rule: DeckIssueRule
  message: string
  /** Canonical name the issue is about, when it is about one name. */
  name?: string
  count?: number
  limit?: number
}
export interface DeckValidation { ok: boolean; issues: DeckIssue[] }

const fieldOf = (fields: Record<string, string> | undefined, key: string): string => {
  if (!fields) return ''
  for (const name in fields) if (name.toLowerCase() === key) return fields[name] ?? ''
  return ''
}
const isBasicPokemon = (card: DeckCard) => /^(Basic|Baby)/.test(fieldOf(card.fields, 'stage'))
/** Basic Energy is not limited by name; every Special Energy card is. */
const isBasicEnergy = (card: DeckCard) => {
  const stage = fieldOf(card.fields, 'stage')
  return /^Energy/.test(stage) && !/^Energy\s*-\s*Special/i.test(stage)
}
const isPrismStar = (card: DeckCard) => {
  const stage = fieldOf(card.fields, 'stage')
  return stage.includes('(Prism Star)') || /\bPrism Star$/.test(cardTitle(card.name))
}

/**
 * Checks a Pokemon deck's cards against the deck-construction rules: at least one Basic
 * Pokemon, four copies per card name (Basic Energy exempt, Special Energy included), one
 * Prism Star card per name, and LEGEND halves and V-UNION pieces counted together under
 * the one printed name. Other deck rules, such as format legality or physical card size,
 * need catalogue or tournament metadata and are checked elsewhere.
 */
export function validatePokemonDeck(cards: readonly DeckCard[]): DeckValidation {
  const issues: DeckIssue[] = []
  const groups = new Map<string, { name: string; count: number; prism: number }>()
  let basics = 0
  for (const card of cards) {
    if (isBasicPokemon(card)) basics++
    const name = deckCardName(card.name)
    if (!name) continue
    let group = groups.get(name)
    if (!group) groups.set(name, group = { name, count: 0, prism: 0 })
    if (!isBasicEnergy(card)) group.count++
    if (isPrismStar(card)) group.prism++
  }
  if (basics === 0) issues.push({ rule: 'minimum-basic', message: 'A deck needs at least one Basic Pokemon.' })
  for (const group of groups.values()) {
    if (group.count > 4) issues.push({ rule: 'copy-limit', name: group.name, count: group.count, limit: 4, message: `${group.name}: ${group.count} cards in the deck, but a deck may have at most 4 with that name.` })
    if (group.prism > 1) issues.push({ rule: 'prism-star', name: group.name, count: group.prism, limit: 1, message: `${group.name}: ${group.prism} Prism Star cards with that name, but a deck may have only 1.` })
  }
  return { ok: issues.length === 0, issues }
}
