import { type Effect, Gate, type Guard } from '../../server/rules/gate.ts'
import type { SetupSubject } from '../../server/rules/code.ts'
import { goesFirst } from './play.ts'

/** Setting up a game of Pokémon: every player walks through the same gate at their own pace, and waits for the others where the rules say so. */

type S = SetupSubject
const PLACED = ['placed', 'extra', 'bench', 'ready'], me = (s: S) => s.setup.seats[s.seat]
type Notes = { before?: Record<number, string | null>; fixed?: true }
const notes = (s: S): Notes => ((s.setup.notes ??= {}) as Notes)
const before = (s: S): Record<number, string | null> => (notes(s).before ??= {})
const answered = (s: S) => { const b = (s.setup.notes?.before ?? {}) as Record<number, string | null>; return b }
/** One card for each hand that somebody else showed, beyond one's own: when both had none, neither gets anything. */
export const extraCards = ({ setup, seat }: Pick<S, 'setup' | 'seat'>) => Math.max(0, ...Object.entries(setup.seats).filter(([k]) => Number(k) !== seat).map(([, q]) => q.redrawn - setup.seats[seat].redrawn))

const guard = (name: string, why: string, ok: (s: S) => boolean): Guard<S> => ({ name, why: s => (ok(s) ? null : why) })
const chooses = guard('they choose who begins', 'Somebody else chooses', s => s.setup.first === null && s.setup.winner === s.seat), others = guard('they do not choose who begins', 'You choose who begins', s => chooses.why(s) !== null)
const precoin = guard('somebody may play a card before the coin', 'No card is played before the coin', s => s.setup.precoin === true)
const oldChoice = guard('they choose who begins', 'Somebody else chooses', s => !s.setup.precoin && chooses.why(s) === null), oldOther = guard('they do not choose who begins', 'You choose who begins', s => !s.setup.precoin && chooses.why(s) !== null)
const allAnswered = guard('everybody has answered about cards before the coin', 'Somebody has not answered yet', s => Object.keys(s.setup.seats).every(k => Object.hasOwn(answered(s), k)))
const known = guard('it is known who begins', 'Nobody has been chosen to begin', s => s.setup.first !== null)
const basic = guard('the hand has a Basic Pokémon', 'There is no Basic Pokémon in your hand', s => s.basic()), none = guard('the hand has no Basic Pokémon', 'There is a Basic Pokémon in your hand', s => !s.basic())
const right: Guard<S> = { name: 'one Basic Pokémon is Active and nothing but Basic Pokémon is on the table', why: s => s.fault() }
const all = guard('everybody has put down their Pokémon and it is known who begins', 'The others are not ready', s => s.setup.first !== null && Object.values(s.setup.seats).every(q => PLACED.includes(q.at)))
const extra = guard('they may draw extra cards', 'There are no extra cards', s => extraCards(s) > 0), noExtra = guard('they may draw no extra cards', 'There are extra cards', s => !extraCards(s))
const some = guard('they want some', 'None', s => s.value > 0), zero = guard('they want none', 'Some', s => !s.value)
const effect = (name: string, run: (s: S) => void): Effect<S> => ({ name, run })
const deal = effect('draw the first hand', s => s.deal())
/** Plays the card that goes first, unless both players do: then the coin is flipped as normal. */
const settleFirst = effect('write down who begins', s => {
  if (notes(s).fixed) return
  const seats = Object.keys(s.setup.seats).map(Number), played = seats.filter(q => answered(s)[q] != null)
  if (seats.length === 1) { s.setup.winner = seats[0]; s.setup.first = seats[0] }
  else if (played.length === 1) { s.setup.winner = played[0]; s.setup.first = played[0] }
  else { const winner = s.flipCoin(seats); s.setup.winner = winner; s.setup.first = null }
  notes(s).fixed = true
})
/** The Active Pokémon of one player goes first, unless both do. */
const activeFirst = effect('the Active Pokémon decides who begins', s => {
  const seats = Object.keys(s.setup.seats).map(Number), go = seats.filter(q => { const card = s.front(q); return !!card && goesFirst(card) })
  if (go.length !== 1) return
  s.setup.first = go[0]; s.say(`${s.front(go[0])!.name.replace(/ \([^()]*\)$/, '')} is an Active Pokémon that goes first`)
})

export const POKEMON_SETUP = new Gate<S>('Setting up Pokémon', 'begin', [
  { id: 'begin', kind: 'pass', title: 'The game begins' },
  { id: 'open', kind: 'pass', title: 'Looks at the opening hand' },
  { id: 'before', kind: 'ask', title: 'Before the coin flip', text: s => { const o = s.precoin(s.seat); return o.length ? `Before the coin flip for who goes first, you may play ${o[0].name} from your hand.` : 'There is no card in your hand that can be played before the coin flip for who goes first.' }, choices: s => [...s.precoin(s.seat).map((c, i) => ({ port: 'play', value: i, label: `Play ${c.name}` })), { port: 'pass', label: 'No' }] },
  { id: 'after', kind: 'pass', title: 'Waits for the others' },
  { id: 'coin', kind: 'pass', title: 'The coin is flipped' },
  { id: 'first', kind: 'ask', title: 'Who begins?', text: () => 'You won the coin flip. Who takes the first turn?', choices: s => Object.keys(s.setup.seats).map(Number).sort((a, b) => Number(b === s.seat) - Number(a === s.seat)).map(value => ({ port: 'choose', value, label: value === s.seat ? 'I begin' : `${s.name(value)} begins` })) },
  { id: 'hand', kind: 'pass', title: 'Looks at the hand' },
  { id: 'again', kind: 'ask', title: 'No Basic Pokémon', text: () => 'There is no Basic Pokémon in your hand. Show it to everybody, shuffle it into your deck and draw a new one.', choices: () => [{ port: 'redraw', label: 'Show my hand and draw again' }] },
  { id: 'place', kind: 'ask', title: 'Put down your Pokémon', text: () => 'Put a Basic Pokémon face down in your Active place, and more on your Bench if you like: click a card in your hand. Your prizes are laid out for you.', choices: () => [{ port: 'done', label: 'Done' }] },
  { id: 'placed', kind: 'pass', title: 'Waits for the others' },
  { id: 'who', kind: 'pass', title: 'Who begins' },
  { id: 'extra', kind: 'ask', title: 'Extra cards', text: s => `Others had to draw a new hand. You may draw up to ${extraCards(s)} extra ${extraCards(s) === 1 ? 'card' : 'cards'}.`, choices: s => Array.from({ length: extraCards(s) + 1 }, (_, i) => extraCards(s) - i).map(value => ({ port: 'draw', value, label: value ? `Draw ${value}` : 'None' })) },
  { id: 'bench', kind: 'ask', title: 'More for your Bench?', text: () => 'You may put more Basic Pokémon on your Bench, face down.', choices: () => [{ port: 'done', label: 'Done' }] },
  { id: 'ready', kind: 'end', title: 'Ready to play' },
], [
  { from: 'begin', port: 'on', to: 'open', when: [precoin], then: [deal] },
  { from: 'begin', port: 'on', to: 'first', when: [oldChoice] }, { from: 'begin', port: 'on', to: 'hand', when: [oldOther], then: [deal] },
  { from: 'open', port: 'on', to: 'before' },
  { from: 'before', port: 'play', to: 'after', then: [effect('play the card before the coin', s => { const o = s.precoin(s.seat)[s.value]; if (!o) return; s.playPrecoin(o.id); before(s)[s.seat] = o.name })] },
  { from: 'before', port: 'pass', to: 'after', then: [effect('does not play a card before the coin', s => { before(s)[s.seat] ??= null })] },
  { from: 'after', port: 'on', to: 'coin', when: [allAnswered], then: [settleFirst] },
  { from: 'coin', port: 'on', to: 'first', when: [chooses] }, { from: 'coin', port: 'on', to: 'hand', when: [others] },
  { from: 'first', port: 'choose', to: 'hand', then: [effect('write down who begins', s => { s.setup.first = s.value; if (!s.setup.precoin) s.deal() })] },
  { from: 'hand', port: 'on', to: 'place', when: [known, basic] }, { from: 'hand', port: 'on', to: 'again', when: [known, none] },
  { from: 'again', port: 'redraw', to: 'hand', then: [effect('show the hand, shuffle it into the deck and draw a new one', s => { me(s).redrawn++; s.redraw() })] },
  { from: 'place', port: 'done', to: 'placed', when: [right], then: [effect('lay out the prizes', s => s.prizes())] },
  { from: 'placed', port: 'on', to: 'who', when: [all], then: [activeFirst] },
  { from: 'who', port: 'on', to: 'extra', when: [extra] }, { from: 'who', port: 'on', to: 'ready', when: [noExtra] },
  { from: 'extra', port: 'draw', to: 'bench', when: [some], then: [effect('draw the extra cards', s => s.draw(s.value))] }, { from: 'extra', port: 'draw', to: 'ready', when: [zero] },
  { from: 'bench', port: 'done', to: 'ready', when: [right] },
])
