/** The five Cute Bugs species, so their cards are known without any download, or with cries off. */
export const BUILT_IN = new Map<string, number>([['caterpie', 10], ['metapod', 11], ['butterfree', 12], ['venonat', 48], ['venomoth', 49]])

/** As the list writes names: small letters, and hyphens for all that is no letter. */
export const slug = (s: string) => s.replace(/♀| female\b/gi, '-f').replace(/♂| male\b/gi, '-m').normalize('NFD').replace(/[\u0300-\u036f'’.:]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
/** Which Pokémon are on a card, by their number: words around its name do not count, and "A & B" are two. `all` adds names to the built-in ones. A card with none or several names has no single species. */
export function speciesOf(name: string, all: Map<string, number> = new Map()): number[] {
  const id = (s: string) => all.get(s) ?? BUILT_IN.get(s)
  return [...new Set(name.replace(/ \([^()]*\)$/, '').split(' & ').flatMap(part => {
    const words = slug(part).split('-')
    // The longest name counts, as one can begin like another.
    for (let n = Math.min(4, words.length); n > 0; n--) for (let i = 0; i + n <= words.length; i++) { const got = id(words.slice(i, i + n).join('-')); if (got) return [got] }
    return []
  }))]
}
