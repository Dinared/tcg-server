import { type Downloads, HttpError } from './downloads.ts'

interface Side { name: string; image_uris?: Record<string, string> }
interface Found extends Side { card_faces?: Side[] }
/** "[tle] Goblin (R 1/1)" and "Goblin" are the same name; so are names that differ in accents or punctuation. */
const bare = (s: string) => s.replace(/^\[[^\]]*\]\s*/, '').replace(/\s*\([^)]*\)$/, '').normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()

/**
 * Magic pictures as large scans (672 x 936) from Scryfall, a free card database.
 * Picture names of the plugin are Scryfall's set and number, such as `tle/226`. The name must fit too, so a wrong number never shows a wrong card.
 */
export async function scryfall(downloads: Pick<Downloads, 'get'>, file: string, name: string, api = 'https://api.scryfall.com'): Promise<Uint8Array> {
  const m = /([a-z0-9]{3,6})\/(?:temp_)?([^/]{1,10}?)(?:\.(?:jpe?g|png))?$/i.exec(file), none = () => new HttpError(404, api); if (!m) throw none()
  const ask = async (number: string) => {
    try { return JSON.parse(Buffer.from(await downloads.get(`${api}/cards/${m[1].toLowerCase()}/${encodeURIComponent(number)}`, 2e6)).toString()) as Found }
    // They ask programs to leave a little time between questions.
    finally { await new Promise(r => setTimeout(r, 150)) }
  }
  // The plugin writes the sides of a card as 116a and 116b. There are also cards that really have a letter.
  const side = /^(\d+)[ab]$/i.exec(m[2])?.[1]
  let card: Found
  // Scryfall tells `1701D` from `1701d`, the plugin writes everything small.
  const big = m[2].toUpperCase(), other = side ?? (big !== m[2] && /^\d+[a-z]$|-/.test(m[2]) ? big : undefined)
  try { card = await ask(m[2]) } catch (e) { if (!other || !(e instanceof HttpError) || e.status !== 404) throw e; card = await ask(other); if (side && !card.card_faces?.some(f => f.image_uris)) throw none() }
  const sides = card.card_faces ?? [], own = sides.find(f => bare(f.name) === bare(name)), url = (own?.image_uris ?? (own || bare(card.name) === bare(name) ? card.image_uris ?? sides[0]?.image_uris : undefined))?.large
  if (!url) throw none()
  return downloads.get(url)
}
