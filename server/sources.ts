import type { Downloads } from './downloads.ts'
import type { NewsSource } from './news.ts'
import { ownCode } from './ownCode.ts'
import type { Elsewhere } from './pictures.ts'

/** Where the server finds more about the cards of one game. It lies beside its plugin.json as sources.ts. */
export interface GameSources {
  /** The Lackey plugin it is for. */
  plugin: string
  /** Newer cards, formats and boosters. */
  news?(downloads: Downloads): NewsSource
  /** Better pictures. */
  pictures?(downloads: Downloads): Elsewhere
}
export const sources = await ownCode<GameSources>('sources', 'sources')
