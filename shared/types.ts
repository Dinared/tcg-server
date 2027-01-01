/** What one player is told about a card. `front` is null whenever that player may not see it. */
export interface CardView {
  id: string
  /** Whose card it is, and who has it now. */
  owner: number; holder: number
  /** 'table', 'hand' or the name of a pile. */
  zone: string
  /** Place in the zone: 0 is the bottom. */
  index: number
  faceUp: boolean
  x: number
  z: number
  /** Quarter turns clockwise. */
  turn: number
  counters: Record<string, number>
  note: string; hover: boolean; still: boolean; on: string | null
  /** An earlier stage, exactly under the card it is attached to. */
  under?: boolean
  /** What `tax` of our plugin counts, once it was used. */
  tax?: number
  front: CardFront | null
  /** It is gone when it leaves the table. */
  token?: boolean
  /** Picture of its own back, for cards that have one. */
  back: string | null
}
/** `url` answers 202 while the picture is still on its way. */
export interface CardFront { energyIcons?: true; url: string; name: string; text: string; /** What the keywords in the text mean, one line for each. */ explained?: string[]; /** Lackey's script: buttons on the card. */ script?: string; sound?: string; /** For our plugins: what kind of card it is, what it evolves from, and how much damage it takes. */ kind?: string; from?: string; extraHosts?: string[]; limit?: number; tags?: string[]; /** For cards that can be beaten: their attack, if the game has it, and their defense or HP, as printed. */ vitals?: { power?: string; health: string }; /** Only for cards in play: their art, for the hologram. */ art?: CardArt; /** Only for cards in play: two pictures of what is on them, to stand over the card. */ sprite?: SpritePair }
/** One side of a sprite. `x` and `y` move the picture, as parts of its width and height, where its feet are not in the middle of its bottom edge. */
export interface SpriteSide { url: string; x?: number; y?: number }
/** The front and the back of one species. `height` is how tall it stands, 0 to 1 of the most there is room for. */
export interface SpritePair { species: number; height: number; front: SpriteSide; back: SpriteSide }
/** A picture of its own, or a part of the picture of the card: left, top, right and bottom, 0 to 1. */
export type CardArt = { url: string } | { at: [number, number, number, number] }

/** Where a player's camera is and looks, seen from their own seat. Shared so others can see them lean in. */
export interface Gaze { eye: number[]; yaw: number; pitch: number }

/** Role of a seated participant at a table. Card games use 'player'; asymmetric modes such as TTRPGs may also use 'gm'. */
export type SeatRole = 'player' | 'gm'
/** Who is viewing a room: a seated participant with a role, or a spectator (`seat: null`). */
export interface Viewer { seat: number | null; role: SeatRole }

/** `tens` is the second die of a D100; `any` is a blank die that shows whatever number was drawn. */
export type DieKind = 'd3' | 'd4' | 'd6' | 'd8' | 'd10' | 'tens' | 'd12' | 'd20' | 'coin' | 'any'
/** Rectangular drop area on the table where dice are thrown. `yaw` matches Seat.yaw (0 = near edge throwing toward -z). */
export interface RollArea { x: number; z: number; width: number; depth: number; yaw: number }
/** Axis-aligned box obstacle resting on the table surface (card piles, GM screen, props). */
export interface RollObstacle { x: number; z: number; width: number; depth: number; height: number }
export type RollRequest =
  | { dice: DieKind[]; area: RollArea; obstacles?: RollObstacle[]; /** Size of coins. */ coin?: number }
  | { dice: DieKind[]; seat: number; seats: number; /** Size of coins. */ coin?: number; piles: { x: number; z: number; h: number }[] }
export interface RollResult {
  dice: { kind: DieKind; value: number; /** What it counts for: a D10 showing 0 is a ten. */ label: string; /** Fixed turn of the drawn die inside the simulated one. */ turn: number[] }[]
  coin?: number
  fps: number
  /** One entry per frame; 7 numbers (position, rotation) per die. */
  frames: number[][]
}

export interface PluginStatus {
  id: string; url: string; date: string; message?: string; checked: number; cards: number
  pictures: { total: number; have: number; missing: number }
  warnings: string[]
  /** Cards that the plugin itself does not have yet. */
  news?: { cards: number; previews: number; from: string; checked: number; error?: string } | null
  busy: { text: string; done: number; of: number } | null
  error: string | null
}
/** What the deck editor needs to know about a plugin. */
export interface EditorInfo {
  /** Columns of the card data; `values` when there are only a few different ones. */
  columns: { name: string; values?: string[] }[]
  formats: string[]; zones: string[]; packs: { title: string; kind: string; open: boolean }[]
}
export interface EditorCard extends FoundCard { /** Not out before this day. */ preview?: string; /** Its picture as deck files name it. */ image: string }
export interface DeckAnswer { title?: string; game?: string; zones: { name: string; cards: { n: number; card: EditorCard }[] }[]; missing: string[] }
export interface FoundCard { id: number; set: string; front: CardFront }

/** What the person who runs the server sees. */
export interface DiskUse { label: string; size: number; /** The part that is the same file as in another folder, such as Lackey's. */ shared: number }
export interface TableInfoLine { id: string; plugin: string; players: string[]; used: number; open: boolean; here: number; locked: boolean; size: number }
export interface AdminStatus { use: DiskUse[]; free: number; tables: TableInfoLine[]; backups: string[]; /** Unused tables are deleted after so many days; 0 is never. */ days: number }
