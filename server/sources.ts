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
/** One side of a sprite: its picture on disk, where its feet are as parts of its size, and when the picture last changed. */
export interface SpriteFile { path: string; x: number; y: number; changed: number }
/** What stands over a card in play: two sides of one species, and how tall it stands, 0 to 1 of the room there is. */
export interface SpriteOf { species: number; height: number; front: SpriteFile; back: SpriteFile }
/** The pictures to stand over the cards of one game. */
export interface Sprites {
  /** The sprite of a card by its name, or null if there is none. */
  of(name: string): SpriteOf | null
  /** Where one side is once it is here. Asking for it queues a download; `waiting` while it comes, null if there is none. */
  open?(path: string, who: string, priority: number): string | 'waiting' | null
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
  /** Pictures to stand over cards of this game, kept in this folder and downloaded as needed. */
  sprites?(dir: string, downloads: Downloads): Sprites
}
export const sources = await ownCode<GameSources>('sources', 'sources')
