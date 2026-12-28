import { type Downloads, HttpError } from '../../server/downloads.ts'

/** What Scryfall has of a card: the whole card, and only its art. */
export type Shot = 'large' | 'art_crop'
interface Side { name: string; image_uris?: Record<string, string> }
interface Found extends Side { card_faces?: Side[] }
/** "[tle] Goblin (R 1/1)" and "Goblin" are the same name; so are names that differ in accents or punctuation. */
const bare = (s: string) => s.replace(/^\[[^\]]*\]\s*/, '').replace(/\s*\([^)]*\)$/, '').normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()

/** What Scryfall said about cards of which only one of the two pictures was fetched so far, or is being fetched. */
export type Answers = Map<string, Promise<Record<string, string> | undefined>>

/**
 * Magic pictures as large scans (672 x 936) from Scryfall, a free card database, or only their art. The same answer has the addresses of both, so it is kept for the other one.
 * Picture names of the plugin are Scryfall's set and number, such as `tle/226`. The name must fit too, so a wrong number never shows a wrong card.
 */
export async function scryfall(downloads: Pick<Downloads, 'get'>, file: string, name: string, api = 'https://api.scryfall.com', shot: Shot = 'large', answers: Answers = new Map()): Promise<Uint8Array> {
  const key = `${file} ${name}`, had = answers.get(key), asked = had ?? find(downloads, file, name, api)
  if (had) answers.delete(key); else { answers.set(key, asked); if (answers.size > 1000) answers.delete(answers.keys().next().value!) }
  let url: string | undefined; try { url = (await asked)?.[shot] } catch (e) { answers.delete(key); throw e }
  if (!url) throw new HttpError(404, api)
  return downloads.get(url)
}
/** The addresses of all pictures of a card. */
async function find(downloads: Pick<Downloads, 'get'>, file: string, name: string, api: string): Promise<Record<string, string> | undefined> {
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
  const sides = card.card_faces ?? [], own = sides.find(f => bare(f.name) === bare(name))
  return own?.image_uris ?? (own || bare(card.name) === bare(name) ? card.image_uris ?? sides[0]?.image_uris : undefined)
}
