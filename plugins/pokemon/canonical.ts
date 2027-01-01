import type { CardPrinting, PrintingCatalog } from '../../server/rules/code.ts'
import { cardTitle } from './names.ts'

/** A card whose wording is wanted, with the fields of the printing being played. */
export interface TextCard { name: string; fields?: Record<string, string> }

const fieldOf = (fields: Record<string, string> | undefined, key: string): string | undefined => {
  if (!fields) return undefined
  for (const name in fields) if (name.toLowerCase() === key) return fields[name]
  return undefined
}
/** A printing that is announced but not out yet is not the one played with. */
const isPreview = (printing: CardPrinting) => !!fieldOf(printing.fields, 'preview')?.trim()
const newer = (a: CardPrinting, aAt: number, b: CardPrinting, bAt: number): boolean => {
  if (a.releaseDate && b.releaseDate && a.releaseDate !== b.releaseDate) return a.releaseDate > b.releaseDate
  if (typeof a.order === 'number' && typeof b.order === 'number' && a.order !== b.order) return a.order > b.order
  return aAt > bAt
}

/** Only Trainers and Special Energy inherit errata text across printings; Pokemon of the same name are distinct cards. */
const textCategory = (fields: Record<string, string> | undefined): 'trainer' | 'special-energy' | null => {
  const stage = (fieldOf(fields, 'stage') ?? '').trim()
  if (!stage) return fieldOf(fields, 'hp')?.trim() ? null : 'trainer'
  if (/^(Trainer|Supporter|Item|Stadium)/i.test(stage)) return 'trainer'
  if (/^Energy\s*-\s*Special/i.test(stage)) return 'special-energy'
  return null
}

/**
 * The newest printing of the same card that a catalog knows, by release date or set order.
 * Pokemon cards never inherit another printing's text because distinct Pokemon share a name,
 * and Special Energy printings match only Special Energy printings (never Basic Energy).
 * Cards the catalog does not know (invented cards in offline tests) have none.
 */
export function newestPrinting(card: TextCard, catalog?: PrintingCatalog): CardPrinting | undefined {
  if (!catalog) return undefined
  const category = textCategory(card.fields)
  if (!category) return undefined
  const title = cardTitle(card.name)
  const printings = catalog.printings(title).filter(printing => cardTitle(printing.name) === title && textCategory(printing.fields) === category && !isPreview(printing))
  if (!printings.length) return undefined
  let best = printings[0]!, bestAt = 0
  for (let at = 1; at < printings.length; at++) {
    const printing = printings[at]!
    if (newer(printing, at, best, bestAt)) { best = printing; bestAt = at }
  }
  return best
}

/**
 * The text an older printing is played with: the newest printing of the same card name
 * says what it does, as new sets' card errata do. A card with no catalog entry keeps its
 * own printed wording.
 */
export function canonicalText(card: TextCard, catalog?: PrintingCatalog): string {
  const newest = newestPrinting(card, catalog)
  const text = newest ? fieldOf(newest.fields, 'text') : undefined
  return text !== undefined ? text : fieldOf(card.fields, 'text') ?? ''
}
