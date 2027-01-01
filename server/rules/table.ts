import type { Ours, Wait } from '../../shared/ours.ts'
import { TABLE, type Zone } from '../../shared/zones.ts'
import type { GameCard } from '../game.ts'
import { type CardPlayed, limitRules, PLAY } from './limits.ts'
import { type Contract, HIGH, LOW, MEDIUM, type Rule, Rulebook } from './rulebook.ts'

/** The questions a table asks its rules, and the rules that come from our plugin for the game. */

export interface BetweenTurns {
  readonly card: Readonly<GameCard>; /** The place on the mat it lies in. */ readonly slot: string | null; /** Its player gets no more turns. */ readonly out: boolean
  /** What is added: `amount` in the numbers of the game, not in counters, and `by` is the colour of the counter that causes it. */
  add: { by: string; counter: string; amount: number }[]
}
export interface IntoPlay { readonly card: Readonly<GameCard>; /** The zone it was in. */ readonly from: string; /** The player said that it costs nothing. */ readonly free: boolean; /** How much its tax goes up. */ tax: number }

/** A card as the rules about phases see it. */
export interface CardInPlay { readonly card: Readonly<GameCard>; readonly slot: string | null; /** Empty while not everybody can read it. */ readonly text: string }
export interface PhaseBegins {
  readonly phase: string; /** Whose turn it is. */ readonly seat: number; /** The first turn of the game. */ readonly first: boolean; /** How many are still in the game. */ readonly players: number; /** Cards in the hand. */ readonly hand: number; readonly cards: readonly CardInPlay[]
  untap: boolean; draw: number; loses: boolean; between: boolean; goesOn: boolean; waits: { why: string; cards: Readonly<GameCard>[] }[]
  recovers: { why: string; coin: boolean; cards: Readonly<GameCard>[]; counter?: string }[]
}

export const PHASE: Contract = {
  name: 'A phase begins', asks: 'When the turn moves on into a phase by "Next phase" or "Next turn", but not when somebody picks one by hand: what happens by itself, and does it wait for the players?',
  decides: '`untap`, `draw`, `loses` and `between` and then `recovers` for what happens, `goesOn` if the next phase follows at once, and `waits` with reasons why it does not after all. Nothing happens and it waits when no rule says so.', stops: 'The rules after it have no say about this phase.',
}
export const BETWEEN: Contract = {
  name: 'Between turns', asks: 'Before the next turn begins, for every card on the table: what is added to it?',
  decides: '`add`, a list of counters. Nothing is added when no rule says so.', stops: 'Nothing more is added to this card.',
}
export const INTO_PLAY: Contract = {
  name: 'A card comes onto the table', asks: 'After a card came onto the table from anywhere else, whichever way it was put there: what follows?',
  decides: '`tax`, how much its tax goes up. It stays as it is when no rule says so.', stops: 'The rules after it have no say about this card.',
}

export interface TableBooks { between: Rulebook<BetweenTurns>; intoPlay: Rulebook<IntoPlay>; phase: Rulebook<PhaseBegins>; play: Rulebook<CardPlayed> }
/** The rulebooks of one table. Without a plugin of ours they are empty, and nothing happens by itself. */
export function tableBooks({ ours, zones }: { ours: Ours | null; zones: Pick<Zone, 'key' | 'label' | 'shared'>[] }): TableBooks {
  const between: Rule<BetweenTurns>[] = [], intoPlay: Rule<IntoPlay>[] = [], phase: Rule<PhaseBegins>[] = []
  for (const [color, { between: b, marker, name }] of Object.entries(ours?.counters ?? {})) if (b) {
    const what = marker ?? name ?? color, where = ours!.slots.find(s => s.key === b.in)?.label ?? b.in
    between.push({
      name: `${what[0].toUpperCase()}${what.slice(1)} adds ${b.amount} to a card in the place "${where}"`, priority: MEDIUM,
      check: s => s.slot === b.in && !!s.card.counters[color],
      execute: s => { s.add.push({ by: color, counter: b.counter, amount: b.amount }); return 'next' },
    })
  }
  if (between.length) between.push(
    { name: 'Nothing is added to cards that lie face down', priority: HIGH, check: s => !s.card.up, execute: () => 'stop' },
    { name: 'Nothing is added to cards that are attached to another one', priority: HIGH, check: s => !!s.card.on, execute: () => 'stop' },
    { name: 'Nothing is added to cards of players who are out of the game', priority: HIGH, check: s => s.out, execute: () => 'stop' },
  )
  const t = ours?.tax, taxed = t && zones.find(z => !z.shared && z.label === t.zone)
  if (t && taxed) intoPlay.push({
    name: `${t.label} goes up by ${t.by} for a card from the zone "${t.zone}", unless it was free`, priority: MEDIUM,
    check: s => s.from === taxed.key && !s.free, execute: s => { s.tax += t.by; return 'next' },
  })
  for (const [name, p] of Object.entries(ours?.phases ?? {})) {
    const at = (s: PhaseBegins) => s.phase === name, add = (what: string, priority: number, execute: (s: PhaseBegins) => void, check = at) => { phase.push({ name: `${name}: ${what}`, priority, check, execute: s => { execute(s); return 'next' } }) }
    if (p.untap) add('the cards of the player untap', MEDIUM, s => { s.untap = true })
    if (p.draw) add(`the player draws ${p.draw === 1 ? 'a card' : `${p.draw} cards`}${p.beginnerSkips ? ', but not whoever begins a game of two' : ''}`, MEDIUM, s => { s.draw += p.draw! }, s => at(s) && !(p.beginnerSkips && s.first && s.players === 2))
    if (p.losesOnEmpty) add('the player loses the game when there are no cards left to draw', MEDIUM, s => { s.loses = true })
    if (p.between) add('counters such as Poison do what they do between turns', MEDIUM, s => { s.between = true })
    for (const r of p.recovers ?? []) add(`${r.why} ends${r.coin ? ' if a coin shows heads' : ''} for ${r.cards.whose === 'own' ? 'cards of the player' : r.cards.whose === 'others' ? 'cards of the others' : 'any card'}`, MEDIUM, s => { s.recovers.push({ why: r.why, coin: !!r.coin, cards: waiting(r, s).map(c => c.card), ...(r.cards.counter ? { counter: r.cards.counter } : {}) }) }, s => at(s) && waiting(r, s).length > 0)
    if (p.goesOn) add('goes on by itself', LOW, s => { s.goesOn = true })
    for (const w of p.waits ?? []) add(`waits${w.cards ? ` for ${{ own: 'cards of the player', others: 'cards of the others', all: 'any card' }[w.cards.whose]}${w.cards.text ? ' whose text fits' : ''}` : ''}: ${w.why}`, LOW, s => { s.waits.push({ why: w.why, cards: waiting(w, s).map(c => c.card) }) }, s => at(s) && (w.hand === undefined ? waiting(w, s).length > 0 : s.hand > w.hand))
  }
  return { between: new Rulebook(BETWEEN, between), intoPlay: new Rulebook(INTO_PLAY, intoPlay), phase: new Rulebook(PHASE, phase), play: new Rulebook(PLAY, limitRules(ours)) }
}
const waiting = ({ cards: w }: Pick<Wait, 'cards'>, s: PhaseBegins) => (w ? s.cards.filter(({ card: c, slot, text }) => (w.whose === 'all' || (c.holder === s.seat) === (w.whose === 'own'))
  && (w.slot === undefined || (slot === w.slot && !c.on)) && (w.turned === undefined || c.turn === w.turned) && (w.counter === undefined || !!c.counters[w.counter]) && (w.text === undefined || new RegExp(w.text, 'i').test(text))) : [])
/** Cards come onto the table from any other place. */
export const cameIntoPlay = (card: Pick<GameCard, 'zone'>, from: string) => card.zone === TABLE && from !== TABLE
