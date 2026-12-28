import type { GameSources } from '../../server/sources.ts'
import { magicNews } from './news.ts'
import { type Answers, scryfall } from './pictures.ts'

/** Where more about Magic cards comes from. */
export const sources: GameSources = {
  plugin: 'magic', news: d => magicNews(d),
  pictures: d => { const answers: Answers = new Map(); return (file, card, art) => scryfall(d, file, card, undefined, art ? 'art_crop' : 'large', answers) },
}
