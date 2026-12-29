import { type Effect, Gate, type Guard } from '../../server/rules/gate.ts'
import type { SetupSubject } from '../../server/rules/code.ts'

/** Setting up a game of Pokémon: every player walks through the same gate at their own pace, and waits for the others where the rules say so. */

type S = SetupSubject
const PLACED = ['placed', 'extra', 'bench', 'ready'], me = (s: S) => s.setup.seats[s.seat]
/** One card for each hand that somebody else showed, beyond one's own: when both had none, neither gets anything. */
export const extraCards = ({ setup, seat }: Pick<S, 'setup' | 'seat'>) => Math.max(0, ...Object.entries(setup.seats).filter(([k]) => Number(k) !== seat).map(([, q]) => q.redrawn - setup.seats[seat].redrawn))

const guard = (name: string, why: string, ok: (s: S) => boolean): Guard<S> => ({ name, why: s => (ok(s) ? null : why) })
const chooses = guard('they choose who begins', 'Somebody else chooses', s => s.setup.first === null && s.setup.winner === s.seat), others = guard('they do not choose who begins', 'You choose who begins', s => chooses.why(s) !== null)
const known = guard('it is known who begins', 'Nobody has been chosen to begin', s => s.setup.first !== null)
const basic = guard('the hand has a Basic Pokémon', 'There is no Basic Pokémon in your hand', s => s.basic()), none = guard('the hand has no Basic Pokémon', 'There is a Basic Pokémon in your hand', s => !s.basic())
const right: Guard<S> = { name: 'one Basic Pokémon is Active and nothing but Basic Pokémon is on the table', why: s => s.fault() }
const all = guard('everybody has put down their Pokémon and it is known who begins', 'The others are not ready', s => s.setup.first !== null && Object.values(s.setup.seats).every(q => PLACED.includes(q.at)))
const extra = guard('they may draw extra cards', 'There are no extra cards', s => extraCards(s) > 0), noExtra = guard('they may draw no extra cards', 'There are extra cards', s => !extraCards(s))
const some = guard('they want some', 'None', s => s.value > 0), zero = guard('they want none', 'Some', s => !s.value)
const effect = (name: string, run: (s: S) => void): Effect<S> => ({ name, run })
const deal = effect('draw the first hand', s => s.deal())

export const POKEMON_SETUP = new Gate<S>('Setting up Pokémon', 'begin', [
  { id: 'begin', kind: 'pass', title: 'The coin has been flipped' },
  { id: 'first', kind: 'ask', title: 'Who begins?', text: () => 'You won the coin flip. Who takes the first turn?', choices: s => Object.keys(s.setup.seats).map(Number).sort((a, b) => Number(b === s.seat) - Number(a === s.seat)).map(value => ({ port: 'choose', value, label: value === s.seat ? 'I begin' : `${s.name(value)} begins` })) },
  { id: 'hand', kind: 'pass', title: 'Looks at the hand' },
  { id: 'again', kind: 'ask', title: 'No Basic Pokémon', text: () => 'There is no Basic Pokémon in your hand. Show it to everybody, shuffle it into your deck and draw a new one.', choices: () => [{ port: 'redraw', label: 'Show my hand and draw again' }] },
  { id: 'place', kind: 'ask', title: 'Put down your Pokémon', text: () => 'Put a Basic Pokémon face down in your Active place, and more on your Bench if you like: click a card in your hand. Your prizes are laid out for you.', choices: () => [{ port: 'done', label: 'Done' }] },
  { id: 'placed', kind: 'pass', title: 'Waits for the others' },
  { id: 'extra', kind: 'ask', title: 'Extra cards', text: s => `Others had to draw a new hand. You may draw up to ${extraCards(s)} extra ${extraCards(s) === 1 ? 'card' : 'cards'}.`, choices: s => Array.from({ length: extraCards(s) + 1 }, (_, i) => extraCards(s) - i).map(value => ({ port: 'draw', value, label: value ? `Draw ${value}` : 'None' })) },
  { id: 'bench', kind: 'ask', title: 'More for your Bench?', text: () => 'You may put more Basic Pokémon on your Bench, face down.', choices: () => [{ port: 'done', label: 'Done' }] },
  { id: 'ready', kind: 'end', title: 'Ready to play' },
], [
  { from: 'begin', port: 'on', to: 'first', when: [chooses] }, { from: 'begin', port: 'on', to: 'hand', when: [others], then: [deal] },
  { from: 'first', port: 'choose', to: 'hand', then: [effect('write down who begins', s => { s.setup.first = s.value }), deal] },
  { from: 'hand', port: 'on', to: 'place', when: [known, basic] }, { from: 'hand', port: 'on', to: 'again', when: [known, none] },
  { from: 'again', port: 'redraw', to: 'hand', then: [effect('show the hand, shuffle it into the deck and draw a new one', s => { me(s).redrawn++; s.redraw() })] },
  { from: 'place', port: 'done', to: 'placed', when: [right], then: [effect('lay out the prizes', s => s.prizes())] },
  { from: 'placed', port: 'on', to: 'extra', when: [all, extra] }, { from: 'placed', port: 'on', to: 'ready', when: [all, noExtra] },
  { from: 'extra', port: 'draw', to: 'bench', when: [some], then: [effect('draw the extra cards', s => s.draw(s.value))] }, { from: 'extra', port: 'draw', to: 'ready', when: [zero] },
  { from: 'bench', port: 'done', to: 'ready', when: [right] },
])
