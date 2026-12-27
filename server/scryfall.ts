import { type Downloads, HttpError } from './downloads.ts'

interface Side { name: string; image_uris?: Record<string, string> }
interface Found extends Side { card_faces?: Side[] }
/** "[tle] Goblin (R 1/1)" and "Goblin" are the same name; so are names that differ in accents or punctuation. */
const bare = (s: string) => s.replace(/^\[[^\]]*\]\s*/, '').replace(/\s*\([^)]*\)$/, '').normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()

/**
 * Magic pictures the plugin's own server does not have, as large scans (672 x 936) from Scryfall, a free card database.
 * Picture names of the plugin are Scryfall's set and number, such as `tle/226`. The name must fit too, so a wrong number never shows a wrong card.
 */
export async function scryfall(downloads: Pick<Downloads, 'get'>, file: string, name: string, api = 'https://api.scryfall.com'): Promise<Uint8Array> {
  const m = /([a-z0-9]{2,6})\/(?:temp_)?([^/]+?)(?:\.\w+)?$/i.exec(file), none = () => new HttpError(404, api); if (!m) throw none()
  const card = JSON.parse(Buffer.from(await downloads.get(`${api}/cards/${m[1].toLowerCase()}/${encodeURIComponent(m[2])}`, 2e6)).toString()) as Found
  // They ask programs to leave a little time between questions.
  await new Promise(r => setTimeout(r, 150))
  const sides = card.card_faces ?? [], side = sides.find(f => bare(f.name) === bare(name)), url = (side?.image_uris ?? (side || bare(card.name) === bare(name) ? card.image_uris ?? sides[0]?.image_uris : undefined))?.large
  if (!url) throw none()
  return downloads.get(url)
}
