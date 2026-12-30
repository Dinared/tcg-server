import type { GameSources } from '../../server/sources.ts'
import { Cries } from './cries.ts'
import { pokemonNews } from './news.ts'
import { SpriteFiles } from './sprites.ts'

/** Where more about Pokémon cards comes from. */
export const sources: GameSources = { plugin: 'pokemon', news: d => pokemonNews(d), voices: (dir, d) => new Cries(dir, d), sprites: (dir, d) => new SpriteFiles(dir, d) }
