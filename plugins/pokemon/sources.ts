import type { GameSources } from '../../server/sources.ts'
import { pokemonNews } from './news.ts'

/** Where more about Pokémon cards comes from. */
export const sources: GameSources = { plugin: 'pokemon', news: d => pokemonNews(d) }
