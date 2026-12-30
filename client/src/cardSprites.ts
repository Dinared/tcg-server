import type { Scene, Texture, Vector3 } from 'three'
import type { CardFront, CardView } from '../../shared/types.ts'
import type { CardPose } from './actionCam.ts'

/** A card as it is drawn in this picture: also one that an animation moves, or a copy of one that has left the table. */
export interface DrawnCard { id: string; /** Null for a copy. */ view: CardView | null; front: CardFront | null; faceUp: boolean; pose: CardPose }
export interface SpriteFrame {
  /** Every card drawn on the table, from `CardTable.drawn()`. Not those in a hand. */
  cards: Iterable<DrawnCard>
  /** Where the camera that draws the table is. */
  eye: Vector3
  /** During a close look with an animation, the cards that take part: no others have a sprite. Null when there is none. */
  only: ReadonlySet<string> | null
  /** No sprites at all, such as in a close look at a card to read it. */
  hidden: boolean
  /** The card you point at or drag. A sprite in front of it becomes faint. */
  pointed: string | null
}

/** Stands a picture of the Pokémon on each card in play: its front or its back, by where you look from. */
export class CardSprites {
  constructor(_scene: Scene, _redraw: () => void, _load?: (url: string) => Promise<Texture>) {}
  /** Call it right before each picture that is drawn, once the cards and the camera are in their places. */
  update(_frame: SpriteFrame): void {}
  /** Whether both pictures of this card are here, so that it needs no hologram art. */
  ready(_front: CardFront | null): boolean { return false }
  dispose(): void {}
}
