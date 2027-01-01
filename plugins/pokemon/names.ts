/** Card-name helpers shared by deck construction and card-text lookup. */

const SET_SUFFIX = / \([^()]*\)$/

/** The card's printed name, without the parenthetical set or face tag a catalog adds. */
export const cardTitle = (name: string): string => name.trim().replace(/\s+/g, ' ').replace(SET_SUFFIX, '')

/**
 * The name a deck's four-copy limit counts by. A Pokemon LV.X shares the name of the
 * Pokemon it levels up. Every other part of the printed name, including owner prefixes,
 * Forme, seas, Unown's exact name, BREAK, Strike and mask words, and LEGEND, stays.
 */
export const deckCardName = (name: string): string => cardTitle(name).replace(/\s+LV\.?\s*X$/i, '').trim()
