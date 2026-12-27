export type ZoneName = 'deck' | 'hand' | 'discard' | 'table'

/** What one player is told about a card. `front` is null whenever that player may not see it. */
export interface CardView {
  id: string
  owner: number
  zone: ZoneName
  /** Place in the zone: 0 is the bottom. */
  index: number
  faceUp: boolean
  x: number
  z: number
  /** Quarter turns clockwise. */
  turn: number
  damage: number
  front: CardFront | null
}
export interface CardFront { url: string; name: string; text: string }

/** Where a player's camera is and looks, seen from their own seat. Shared so others can see them lean in. */
export interface Gaze { eye: number[]; yaw: number; pitch: number }

export type DieKind = 'd6' | 'd20' | 'coin'
export interface RollRequest { dice: DieKind[]; seat: number; seats: number; piles: { x: number; z: number; h: number }[] }
export interface RollResult {
  dice: { kind: DieKind; value: number; /** Fixed turn of the drawn die inside the simulated one. */ turn: number[] }[]
  fps: number
  /** One entry per frame; 7 numbers (position, rotation) per die. */
  frames: number[][]
}
export interface DemoData { back: string; decks: CardFront[][]; portraits: string[] }
