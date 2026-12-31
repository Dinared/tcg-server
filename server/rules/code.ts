import type { GameCard, Print } from '../game.ts'
import { ownCode } from '../ownCode.ts'
import type { Choice, Gate, GateState } from './gate.ts'
import type { ActionDraft } from '../battle.ts'

/** One thing a card can do now by the rules of its plugin. `id` is the card, `key` tells the options of one card apart. */
export interface CardOption { id: string; key: string; label: string; cost?: string; damage?: string; text?: string; /** Used instead of an attack. */ instead?: true }

/**
 * What the server asks the code of one game, which lies beside its plugin.json as rules.ts. The server itself knows no game: neither its words nor its cards.
 */
export interface GameCode {
  /** The Lackey plugin it is for. */
  plugin: string
  /** The questions that set up a game. */
  setup?: Gate<SetupSubject>
  /** What a card of the opening hand may do before the coin for who begins, and how many of it; null if its text does not say so. */
  beforeCoin?(card: { name: string; fields: Record<string, string> }): { only: number } | null
  /** Carries out what cards say. */
  cards?: {
    /** What a card does once it is played, or null if the players have to do it. */
    read(card: { name: string; fields: Record<string, string> }): unknown
    /** Begins with that, or says why it cannot. `count` is how many cards were played together as one. */
    begin(card: { seat: number; id: string; name: string; text: string; /** It came from the hand of its player, not from an effect. */ fromHand?: boolean; count?: number }, play: unknown, first: number, t: PlayTable): Carried | string
    /** What a card from the hand does instead of what its text says, when that text cannot be read: null if nothing replaces it. */
    instead?(seat: number, id: string, t: PlayTable): unknown
    /** Goes on until somebody has to be asked, and says whether it is over. */
    run(e: Carried, t: PlayTable): boolean
    asks(e: Carried, t: PlayTable): PlayQuestion | null
    /** Null if the answer does not fit the question. */
    answer(e: Carried, seat: number, a: { port: string; value?: number; ids?: string[] }, t: PlayTable): true | /** Why it does not do. */ string | null
    /** Whose deck has to be shuffled when it is stopped half way. */
    shuffles(e: Carried): number[]
    /** Begins an attack with whatever card can do that, or says why there is none. `free` goes against the limits. With `id` only the attacks of that card count. */
    attack?(seat: number, first: number, free: boolean, t: PlayTable, id?: string): Carried | string
    /** The cards in play that have an attack they can use now, or something that is used instead of one, by their ids. */
    attackers?(seat: number, t: PlayTable): string[]
    /** What attacks the cards of a player can use now, in the order `attack` asks them. */
    attackOptions?(seat: number, t: PlayTable): CardOption[]
    /** What abilities the cards of a player can use now, and which of them are used instead of an attack. */
    abilityOptions?(seat: number, t: PlayTable): CardOption[]
    /** The place in the question of an attack begun by `attack` that has this key, or null if there is none. */
    attackAt?(e: Carried, key: string, t: PlayTable): number | null
    /** The same for an ability begun by `ability`. */
    abilityAt?(e: Carried, key: string, t: PlayTable): number | null
    /** Begins with what a card in play lets its player do, or with a question if there is more than one or no `id`. */
    ability?(seat: number, id: string | null, first: number, free: boolean, t: PlayTable): Carried | string
    /** Takes the card in the place in front back, for what that costs, or says why it cannot. */
    retreat?(seat: number, first: number, free: boolean, t: PlayTable): Carried | string
    /** How much a card in play can take, with all that changes it, or 0 if nothing is known about that. */
    limit?(c: GameCard, t: PlayTable): number
    /** How many cards may be on the Bench of a player now, if it is not the number of places their plugin has. */
    bench?(seat: number, t: PlayTable): number
    /** How many prizes are taken for a card, if `n` go by its own text. `by` is the one whose attack beat it, if one did. */
    spoils?(c: GameCard, by: GameCard | null, n: number, t: PlayTable): number
    /** Where the Prize cards for a card go, if not into the hand of the player who takes them. Unset means the hand. */
    prizeTo?(c: GameCard, by: GameCard | null, t: PlayTable): 'discard' | 'lost' | null
    /** What becomes of a condition when a phase recovers from it. Unset does what the rules say by themselves. */
    recover?(c: GameCard, why: string, coin: boolean, counter: string | undefined, t: PlayTable): Recovering | undefined
    /** Which of its conditions stay when it evolves or devolves, by their names in `texts`. None stay when unset. */
    keeps?(c: GameCard, change: 'evolve' | 'devolve', t: PlayTable): string[]
    /** Where a beaten card in play and what is attached to it go, if not to the discard pile. Unset means the discard pile. */
    departs?(c: GameCard, by: GameCard | null, t: PlayTable): { card?: 'discard' | 'lost' | 'deck'; attached?: 'discard' | 'lost' | 'deck'; /** Nobody takes a prize for it. */ free?: true } | null
    /** Who chooses what comes to the front for a player whose card there was beaten, if not that player. Asked only while there is a choice. */
    heirsBy?(seat: number, t: PlayTable): number | null
    /** What was said to happen at the end of a turn, before anything between turns. Returns what waits for the players, if anything. */
    ending?(t: PlayTable): Carried | void
    /** What cards in play do between turns by themselves. */
    between?(t: PlayTable): void
    /** The same, for what is only about those that did not recover: after the coins for that. */
    remained?(t: PlayTable): void
    /** Somebody may be beaten, whatever did it: what a card still does then waits with `later`. */
    falls?(t: PlayTable): void
    /** What a card does because it was just played from the hand: begins with that, or says that the player has to do it. */
    arrives?(card: GameCard, how: 'bench' | /** Onto the bench, but not played from the hand by its player: from a deck, for example. */ 'landed' | 'evolve' | /** From the bench to the front. */ 'front' | /** `by` went from the front to the bench in the turn of its player: this card or another one. */ 'back' | /** `by` was attached to it or to another card, or is the card itself. */ 'fed' | /** An attack of `by` beat it, or what it is attached to. */ 'beaten' | /** The other player is done with a card from their hand that `heeds` knows. */ 'heeded', first: number, t: PlayTable, by?: GameCard, victim?: GameCard): Carried | { byHand: string } | null
    /** How many cards of a kind can be attached to a card, if a text says something else than the limits. */
    holds?(c: GameCard, kind: string, t: PlayTable): number | null
    /** Whether a limit lets one more card be attached to a card that got one of that sort this turn. */
    twice?(c: GameCard, t: PlayTable): boolean
    /** The limits that let cards of one command be attached together beyond the count, or null. */
    together?(cards: GameCard[], to: GameCard, t: PlayTable): string[] | null
    /** How many cards of a limited kind a player may play in a turn, if cards say more than the usual rule does. */
    allowance?(seat: number, t: PlayTable): Record<string, number> | undefined
    /** An additional match for an evolution played from hand. Timing limits still apply. */
    extraHost?(host: GameCard, next: GameCard, t: PlayTable): boolean
    /** Whether a text lets this card evolve now, in its first turn or in the turn it came into play, and if `next` is given, into that card. */
    evolves?(c: GameCard, t: PlayTable, next?: GameCard): boolean
    /** Whether a card goes to the hand of its player when it is discarded from play. */
    returns?(p: Print): boolean
    /** Why somebody cannot play a card from the hand now because of what other cards say, or null. */
    bars?(seat: number, card: { name: string; fields: Record<string, string> }, t: PlayTable, /** What it would be attached to, or evolve. */ to?: GameCard): string | null
    /** What other cards do before a card from the hand is played. Begins with that; if the card is no longer in the hand when it ends, the play does not happen. */
    before?(seat: number, card: { id: string; name: string; fields: Record<string, string> }, t: PlayTable): Carried | null
    /** Whether a card that was just played from the hand comes to nothing and is discarded, by what other cards say. This may flip coins. `free` does not count it for the limits of the turn. */
    /** The kind that an attached card counts as for the limits, if that is not the printed one. */
    countsAs?(card: GameCard, t: PlayTable): string | null
    /** Whether a card lying face down in play still counts as one of the game's live cards, though its front stays hidden. */
    mon?(card: GameCard, t: PlayTable): boolean
    /** Before a card in play changes, such as by an evolution: what its text says happens first. False if the change does not happen. */
    beforeChange?(card: GameCard, what: 'evolve', t: PlayTable): boolean
    /** Whether cards of the other players may answer when this one was played from a hand. */
    heeds?(card: { fields: Record<string, string> }): boolean
    foiled?(seat: number, card: { name: string; fields: Record<string, string> }, t: PlayTable): 'counts' | 'free' | null
    /** How many cards of the hand are played as one with this card, if its text says so: how many in all, whether that is required, and where in `hand` the same ones are. */
    playGroup?(card: Print, hand: Print[]): { n: number; must?: true; same: number[] } | null
    /** Where a card of the hand may be put down while setting up, if not as a basic card by its fields: active, bench or both; null if not by a text. `second` is whether its player goes second. */
    starts?(card: Print, second: boolean): ('active' | 'bench')[] | null
    /** Which of these cards comes into play together with this one, as they are only one card there, or -1. */
    mate?(card: Print, among: Print[]): number
    /** Puts right what cannot stay as it is by what cards say. Asked after everything that is done, unless a card is still being carried out. Returns what waits for the players, if anything. */
    tidy?(t: PlayTable): Carried | void
    /** The label of the zone for cards that do not come back into the game. */
    lost?: string
    /** An opaque token for a card's printed type accent, for the client's shared battle animations. */
    accent?(card: { name: string; fields: Record<string, string> }): string | undefined
    /** The label of the zone where a card goes afterwards, if that is not the discard pile. */
    away?(fields: Record<string, string>): string | null
  }
  /** How many prizes others take for a card that is beaten. */
  prizes?(text: string): number
  words: Words
}
export interface Words {
  setup: { poor: string; noPrizes: string; notBasic: string; wrong: string; many: string; none: string }
  /** For a card that has taken all it can. */
  beaten: { text(damage: number): string; out: string; stays: string; gone(name: string): string; stayed(name: string, damage: number): string; pending(name: string): string; waits(what: string, names: string[]): string }
  /** For whoever has to choose the next one. */
  next: { title: string; text: string; hint: string; came(name: string): string; pending: string; because: string }
  /** What waits while a card that was beaten by an attack is asked about. */ turn: string
  prize: { some(n: number): string; last: string; noneLeft: string }
}

// ---- Setting up.
export interface SeatSetup extends GateState { /** How often they showed a hand they could not begin with. */ redrawn: number }
/** Saved with the table. It is gone once the game has begun. */
export interface Setup { /** Who won the coin flip, and says who begins. */ winner: number; first: number | null; seats: Record<number, SeatSetup>; /** Somebody's opening hand may hold a card that is played before the coin for who begins. */ precoin?: true; /** What the plugin noted while its gate ran, as plain JSON. */ notes?: Record<string, unknown> }
/** What the gate asks and does at the table, for one player. */
export interface SetupSubject {
  seat: number; setup: Setup; /** The number that was chosen last. */ value: number
  /** The hand holds a card one can begin with. */
  basic(): boolean
  /** What is wrong with the cards they put down, or null. */
  fault(): string | null
  /** For the text of questions. */
  name(seat: number): string
  deal(): void; redraw(): void; prizes(): void; draw(n: number): void
  /** The card in the place in front of a player, if there is one. */
  front(seat: number): Print | null
  /** The cards of a player's hand that may be played before the coin for who begins, one for each name. */
  precoin(seat?: number): { id: string; name: string; only: number }[]
  /** Discards one of them from the hand of its player as played, and says which card it was. */
  playPrecoin(id: string): void
  /** Picks one of these players by a coin flip and says in the log that they won it. */
  flipCoin(among: number[]): number
  /** Says something in the log. */
  say(text: string): void
}

// ---- Carrying out cards.
/** Saved with the table while a card is being carried out, with whatever else the game keeps there. */
export interface Carried { /** Who played it. */ seat: number; card: string; name: string; text: string; /** Goes up with every answer. */ step: number
  /** So many cards were played together as one, and the others that came with it. */ count?: number; also?: string[]
  /** The card stays where it is afterwards. */ stays?: true; /** It did not count as played for the limits of the turn. */ spared?: true; /** It was an attack, so there is no other this turn. */ attacked?: true; /** The turn goes on once it is over. */ ends?: true; /** There may be a second attack, so it does not go on yet. */ again?: true; /** Its attack or ability was announced, so everybody was shown what it is. */ told?: true
  /** The action it is carried out as, once one is begun. Told to everybody when it is over. */ action?: ActionDraft }
export interface PlayQuestion { seat: number; text: string; choices: Choice[]; /** What to choose from: only those that are `ok`, from `least` to `most`. */ cards?: { card: GameCard; ok: boolean; /** The name of the card it is on, where that makes a difference. */ on?: string }[]; least?: number; most?: number }
/** What happens to a condition when its phase recovers from it. */
export interface Recovering { /** Whether the condition goes away. */ recovers: boolean; /** Nothing more is said about the condition, as the card has left play. */ gone?: true }
/** What the table does for a card. All of it goes through what players could do as well. */
export interface PlayTable {
  /** Shows everybody an attack or ability of a card in play, for the Action Cam. Logs nothing. */
  act(c: GameCard, what: { kind: 'attack' | 'ability'; name: string; text: string; cost?: string; damage?: string }, e?: Carried): void
  /** The effect hit a card in play with `damage`. `prevented` if something said that it does nothing. Call before the damage is done. */
  struck(e: Carried, c: GameCard, damage: number, prevented?: boolean): void
  /** The attack of the effect hit nothing. */
  missed(e: Carried): void
  /** Everybody still in the game, clockwise. */
  seats(): number[]; /** Whose turn it is. */ whose(): number | null
  /** The same player takes another turn right after this one, without what lies between turns if asked. */
  anotherTurn(skipBetween?: boolean): void
  /** The next turn of a player ends right after they have drawn at its beginning. */
  endAfterDraw(seat: number): void
  /** A player draws no card at the beginning of their next turn. */
  skipDraw(seat: number): void
  /** Puts a card of a player, wherever it is, into the shared place for one card in play. What lies there is discarded. */
  ground(seat: number, id: string): void
  /** What a player did in their last turn before this one. */
  lastTurn(seat: number): unknown[]
  pile(seat: number, zone: 'deck' | 'hand' | 'discard'): GameCard[]; print(c: GameCard): Print
  /** Cards with `vitals` in play that everybody sees, and where they are. */
  mons(seat: number): { card: GameCard; slot: string | null; damage: number }[]; /** How many places on the bench there are without what cards say. */ benchMax(seat: number): number; /** Free places on the bench, with what cards say. */ room(seat: number): number; stadium(): boolean
  /** It is somebody's first turn. */ early(): boolean; /** It came into play or evolved this turn. */ fresh(c: GameCard): boolean; /** A stage was taken off it this turn. */ shrunk(c: GameCard): boolean; /** The names it evolves from, in small letters. */ from(c: GameCard): string[]; /** The same for any card with this name. */ before(name: string): string[]; /** Whether some card evolves from a card with this name, in small letters. */ evolves(name: string): boolean
  /** What is attached to it; earlier stages lie under it. */ attached(c: GameCard): GameCard[]; host(c: GameCard): GameCard; /** Every card in play that everybody can read, attached ones and piles for everybody too. */ all(): GameCard[]
  /** Where this card lay before its last move into the hand, if that was this turn: the zone's label, whether it lay face up, and whether it was a draw at the turn's start. */ cameFrom(c: GameCard): { zone: string; up: boolean; start?: true } | null
  /** Whether it has a condition, by its name in `texts`. */ has(c: GameCard, which: string): boolean; /** `by` is whose attack it was. */ hurt(c: GameCard, n: number, how?: string, by?: GameCard): void
  /** What lasts for a turn on a card in play. It ends when the card leaves its place, unless it follows it. */ marks(c: GameCard): unknown[]; /** Ends those that fit. */ unmark(c: GameCard, which: (effect: unknown) => boolean): void; /** `after` so many turns from now, or null for as long as it stays in its place. With `follows` it stays on the card when it moves to another place. `'bench'` keeps it only between the Active Spot and the Bench: it ends when the card changes its stage. */ mark(c: GameCard, after: number | null, effect: unknown, follows?: boolean | /** Also when another stage is put on it or taken off. */ 'evolves' | 'bench'): void
  /** The same for no card in particular, so that it is also true for those that come later. `by` is the card that said so. */ standing(): { seat: number; by?: string; why: string; effect: unknown }[]; stand(seat: number, /** Or null for the rest of the game. */ after: number | null, effect: unknown, why: string, by?: string): void
  /** Changes what lasts, on cards and for no card in particular, or ends it with null. */ recast(change: (effect: unknown, /** The card it is on, or whose text said it. */ at: { card?: string; seat?: number }) => unknown): void
  /** How many prizes a player still has, and how many they have taken. */ prizes(seat: number): { left: number; taken: number }
  /** Whoever began is in the first turn of all. */ opening(): boolean; /** Something that can be done once in a game: whether it was, and that it is now. */ done(seat: number, what: string): boolean; mean(seat: number, what: string): void; /** The same for one turn, whoever it was. */ used(what: string): boolean; use(what: string): void
  /** Cards of theirs that were beaten in the other player's last turn, or in `by`'s last turn, and whether an attack did it. */ lost(seat: number, by?: number): { print: Print; attack: boolean }[]; /** A card in play is beaten, however much it can still take. It may stay where it is, or go where the plain rules send it. */ beat(c: GameCard, how?: { stays?: true; plain?: true }): void; /** Moves damage. */ carry(from: GameCard, to: GameCard, n: number): void
  /** Takes a card with all that is on it out of play, to the top or bottom of a deck, or another zone. */ leave(c: GameCard, to: 'deck' | 'bottom' | 'hand' | 'discard' | 'lost', /** What is on it is discarded. */ alone?: boolean, /** Put this card into the vacated spot before checking for a successor. */ replacement?: string, /** The spot the card leaves stays open until the card is done, for what it may put there. */ hold?: boolean): void
  /** A card from the deck, the hand or the discard pile takes the place of one in play, with all that is on it, and that one is there instead, by the same id. */ exchange(c: GameCard, id: string): void; /** Something may happen for this card once nothing else is carried out. */ later(c: GameCard, how: 'beaten' | 'heeded', by: GameCard, victim?: GameCard): void
  move(seat: number, ids: string[], to: 'deck' | 'bottom' | 'hand' | 'discard' | /** Out of the game, see `lost`. */ 'lost', reveal?: boolean): void
  /** The cards that lie on top of the deck, the first one on top. Tells nobody. */ sort(seat: number, ids: string[]): void; /** Shuffles all but these cards of the deck, which lie on top of it then. */ stack(seat: number, ids: string[]): void
  hand(seat: number, to: 'deck' | 'discard'): void; draw(seat: number, n: number): void; shuffle(seat: number): void; mill(seat: number, n: number): void; show(seat: number): void
  bench(seat: number, ids: string[], up?: boolean): void; /** Puts cards of a player into their Active place, face up. */ active(seat: number, ids: string[], up?: boolean): void; attach(seat: number, ids: string[], to: string): void; evolve(seat: number, id: string, on: string): void; /** Puts a card from the hand on top of one in play, which is the card from then on with all that is on it, also its conditions and turns in play. */ cover?(seat: number, id: string, on: string): void; swap(seat: number, a: GameCard, b: GameCard): void; discardStadium(): void; /** Turns face up every face-down card of that player on the Bench, and returns how many. */ faceUp(seat: number): number; /** Turns a card in play face down or face up. */ turnCard(c: GameCard, up: boolean): void; /** Cards on the table that lie face down, without what is attached to them. */ faceDown(): GameCard[]
  /** Cards of a player that lie aside, out of play and out of the hand, face down and hidden from everybody. Earlier ones come first. */ aside(seat: number): GameCard[]; /** Puts cards of that player from their hand aside, face down, out of play. Returns how many moved. */ stow(seat: number, ids: string[]): number; /** Returns cards that lie aside to the hand of their player. Returns how many moved. */ unstow(seat: number, ids: string[]): number
  heal(c: GameCard, n: number | 'all'): void; cure(c: GameCard, /** Only this one. */ which?: string, /** The card whose text caused it, when it is attached to it. */ by?: GameCard): void; /** The top stage goes to its player, and the one below is there again. Its id, or null if there was none. */ devolve(c: GameCard, to: 'hand' | 'deck' | 'discard' | 'bottom'): string | null; /** How much damage this condition does to it between turns, if not the usual. */ hurts(c: GameCard, which: string): number | undefined; /** One of the conditions named in `texts`. */ afflict(c: GameCard, which: string, /** Damage it does, if not as much as usual: between turns, or when Confused. */ n?: number, /** So many coins have to show heads before it is over, if it is over by a coin. */ coins?: number, /** It is beaten when every one of those coins is tails. */ ko?: boolean): void
  /** What happened to a card in this turn: it came from the bench to the front, or was healed. */ rose(c: GameCard): boolean; /** It came up from the Bench in the turn before the current one, by its player's last turn. */ roseLast(c: GameCard): boolean; healed(c: GameCard): boolean; /** Damage from an attack in the last turn of the other player. */ hitBefore(c: GameCard): number; /** Whether something was played this turn that a limit counts, by its name. */ played(what: string): boolean; /** The cards that were played this turn, by whoever's turn it is. */ sent(): Print[]
  /** It was put on an earlier stage this turn. */ grew(c: GameCard): boolean; /** Remembers what a player did in this turn, and tells what they did so many turns ago. Both are forgotten after a round. */ note(seat: number, what: unknown): void; noted(seat: number, ago: number): unknown[]
  /** Flips coins that everybody sees: so many, or until tails or heads. How many were heads. `as` is what a card makes them show. */
  flip(seat: number, n: number | 'until tails' | 'until heads', why: string, as?: 'heads' | 'tails'): { coins: number; heads: number }
  /** A coin that nobody sees, for a card that keeps it hidden: whether it shows heads. */
  secretCoin(): boolean
  /** Cards of a player in the zone with this label, and how they get there: some of them, or one in play with all that is on it. */
  lying(seat: number, label: string): GameCard[]; banish(c: GameCard, label: string): void
  /** Turns cards in a zone of a player face up, all of them or only those with these ids, and gives back those that were turned. */
  turnUp(seat: number, label: string, ids?: string[]): GameCard[]
  /** Everybody sees these cards of somebody's deck or hand, which stay where they are. */ expose(seat: number, zone: 'deck' | 'hand', ids: string[]): void
  /** Prizes that a player gets without having beaten a card. */ prize(seat: number, n: number): void
  /** Puts cards of a player as their Prize cards, face down or face up. Returns how many moved. */ addPrizes(seat: number, ids: string[], up?: boolean): number
  /** Puts the top cards of a player's deck face down as their Prize cards. Returns how many moved. */ topToPrizes(seat: number, n: number): number
  /** Puts so many, or all, Prize cards of a player into their hand, or the one at a chosen place. Returns how many moved. */ prizesToHand(seat: number, n: number | 'all', at?: number): number
  /** Shuffles all Prize cards of a player into their deck, or puts them on the bottom. Returns how many moved. */ prizesToDeck(seat: number, to: 'deck' | 'bottom'): number
  /** A prize that lies face down and the top card of the deck change places, and nobody sees either. Whether there were two such cards. */ tradePrize(seat: number, at?: number): boolean
  /** Shuffles the Prize cards of a player in place, without showing them. */ shufflePrizes(seat: number): void
  /** Swaps the Prize card at a place with a card of the player's, and says whether there were both. */ swapPrize(seat: number, at: number, id: string, up?: boolean): boolean
  /** Its player attached it this turn by themselves, and no text did. */ laid(c: GameCard): boolean
  /** What is printed on every card that belongs to this game, wherever it is. */
  prints(): readonly { name: string; fields: Record<string, string> }[]
  say(seat: number, text: string): void
  win(seat: number): void
  /** What the code of the game kept with the table, by a name. */ kept(key: string): unknown; /** Keeps plain data with the table, or forgets it with `undefined`. */ keep(key: string, value: unknown): void
}

const all = await ownCode<GameCode>('rules', 'code')
/** The code for a game, by the Lackey plugin that ours extends. */
export const codeOf = (extended: string | undefined): GameCode | undefined => (extended ? all.get(extended) : undefined)
