import type { Downloads } from './downloads.ts'
import type { NewsSource } from './news.ts'
import { ownCode } from './ownCode.ts'
import type { Elsewhere } from './pictures.ts'

/** The sounds that cards of a game make themselves. */
export interface Voices {
  /** Gets ready. Until then nothing is heard. */
  open(): Promise<void>
  /** The numbers of what is on a card. */
  of(name: string): number[]
  /** Where the recording lies, once it is here. Null if there is none. */
  path(id: number): Promise<string | null>
}
/** Where the server finds more about the cards of one game. It lies beside its plugin.json as sources.ts. */
export interface GameSources {
  /** The Lackey plugin it is for. */
  plugin: string
  /** Newer cards, formats and boosters. */
  news?(downloads: Downloads): NewsSource
  /** Better pictures. */
  pictures?(downloads: Downloads): Elsewhere
  voices?(dir: string, downloads: Downloads): Voices
}
export const sources = await ownCode<GameSources>('sources', 'sources')
