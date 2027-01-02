import { Gate, type Guard } from '../../server/rules/gate.ts'
import { actions, type Casting, commit, endPayment, paymentChoices, paymentText, playLand, propose, reserve, resolve, tap } from './casting.ts'
import type { FormatConfiguration, TurnRules, TurnTable } from '../../server/rules/formats.ts'
import type { configuration } from './formats.ts'

// The numeric phase is only a projection onto the eight buttons of the table.
const steps = {
  untap: [0, 'Untap'],
  upkeep: [1, 'Upkeep'],
  draw: [2, 'Draw'],
  precombat: [3, 'Precombat main'],
  beginCombat: [4, 'Beginning of combat'],
  attackers: [4, 'Declare attackers'],
  endCombat: [4, 'End of combat'],
  postcombat: [5, 'Postcombat main'],
  end: [6, 'End step'],
  cleanup: [7, 'Cleanup'],
} as const

type Step = keyof typeof steps
const after: Record<Step, Step> = {
  untap: 'upkeep', upkeep: 'draw', draw: 'precombat', precombat: 'beginCombat',
  beginCombat: 'attackers', attackers: 'endCombat', endCombat: 'postcombat',
  postcombat: 'end', end: 'cleanup', cleanup: 'untap',
}
interface State extends Casting {
  current: Step
  order: number[]
  active: number
  number: number
}
interface Subject {
  state: State
  table: TurnTable
  rules: ReturnType<typeof configuration>
  ids?: string[]
  value?: number
}
function subject(c: FormatConfiguration, table: TurnTable): Subject {
  return { state: c.turns as State, rules: c as ReturnType<typeof configuration>, table }
}

function enter({ state: s, table }: Subject, step: Step) {
  s.mana = {}
  s.current = step
  const [phase, label] = steps[step]
  s.label = label
  table.phase(s.active, s.number, phase, label)
}

function beginTurn(s: Subject) {
  const { state, table } = s
  state.landPlayed = false
  state.number++
  enter(s, 'untap')
  table.untap(state.active)
  enter(s, 'upkeep')
}

function advance(s: Subject) {
  const { state, rules, table } = s
  const next = after[state.current]
  if (next === 'untap') {
    state.order.push(state.order.shift()!)
    state.active = state.order[0]
    beginTurn(s)
  } else if (next === 'draw' && rules.skipFirstDraw && state.number === 1) {
    table.say(state.active, 'skips the first draw step')
    enter(s, 'precombat')
  } else {
    enter(s, next)
    if (next === 'draw' && !table.draw(state.active)) finish(s, state.active, 'cannot draw from an empty library')
  }
}

function finish({ state, table }: Subject, loser: number, reason: string) {
  delete state.payment
  state.winner = state.order.find(n => n !== loser)!
  delete state.priority
  state.passes = 0
  table.finish(loser, state.winner, reason)
}

const excess = (s: Subject) => Math.max(0, s.table.hand(s.state.active).length - 7)
const guard = (name: string, test: (s: Subject) => boolean): Guard<Subject> => ({ name, why: s => test(s) ? null : name })
const live = guard('the duel continues', s => s.state.winner === undefined)
const give = { name: 'give the active player priority (117.3a–b)', run({ state }: Subject) { state.priority = state.active } }
const complete = { name: 'advance to the next step (500–514)', run: advance }

const gate = new Gate<Subject>('Duel turns and priority (CR 117, 405, 500–514)', 'enter', [
  { id: 'enter', kind: 'pass', title: 'Check turn-based actions' },
  { id: 'priority', kind: 'ask', title: 'Priority', text: ({ state }) => {
    if (state.stack?.length) return state.passes ? 'Pass to resolve the top spell.' : 'You have priority. The stack is shown in order of casting.'
    return state.passes ? 'The other player passed. Pass to finish this step or phase.' : 'The stack is empty. You have priority.'
  }, choices: s => actions(s, s.state.priority === s.state.active && !s.state.stack?.length && ['precombat', 'postcombat'].includes(s.state.current)) },
  { id: 'pay', kind: 'ask', title: 'Pay for the spell', text: paymentText, choices: paymentChoices },
  { id: 'check', kind: 'pass', title: 'Count consecutive passes' },
  { id: 'declare', kind: 'ask', title: 'Declare attackers', text: () => 'Combat with attackers requires manual play.',
    choices: () => [{ port: 'none', label: 'Attack with no creatures' }] },
  { id: 'discard', kind: 'ask', title: 'Cleanup', text: s => `Discard ${excess(s)} to keep seven cards.`,
    choices: () => [{ port: 'discard', label: 'Discard' }] },
  { id: 'over', kind: 'end', title: 'Game over' },
], [
  { from: 'enter', port: 'on', to: 'over', when: [guard('a player has lost', s => s.state.winner !== undefined)] },
  { from: 'enter', port: 'on', to: 'declare', when: [live, guard('attackers must be declared', s => s.state.current === 'attackers')] },
  { from: 'declare', port: 'none', to: 'priority', then: [{ name: 'skip blockers and damage after this window (508.8)', run: s => s.table.say(s.state.active, 'declares no attackers') }, give] },
  { from: 'enter', port: 'on', to: 'discard', when: [live, guard('cleanup requires a discard', s => s.state.current === 'cleanup' && excess(s) > 0)] },
  { from: 'discard', port: 'discard', to: 'enter', then: [{ name: 'discard down to seven (514.1)', run: s => s.table.discard(s.state.active, s.ids!) }, complete] },
  { from: 'enter', port: 'on', to: 'enter', when: [live, guard('cleanup is complete', s => s.state.current === 'cleanup' && !excess(s))], then: [complete] },
  { from: 'enter', port: 'on', to: 'priority', when: [live, guard('an ordinary priority window begins', s => !['attackers', 'cleanup'].includes(s.state.current))], then: [give] },
  { from: 'priority', port: 'land', to: 'priority', then: [{ name: 'play a land without using the stack (305.1)', run: playLand }] },
  { from: 'priority', port: 'tap', to: 'priority', then: [{ name: 'resolve a mana ability immediately (605)', run: tap }] },
  { from: 'priority', port: 'cast', to: 'pay', then: [{ name: 'propose a spell and lock its cost (601.2)', run: propose }] },
  { from: 'pay', port: 'spend', to: 'pay', then: [{ name: 'reserve a mana source', run: reserve }] },
  { from: 'pay', port: 'cancel', to: 'priority', then: [{ name: 'abandon the uncommitted proposal', run: endPayment }] },
  { from: 'pay', port: 'confirm', to: 'priority', then: [{ name: 'pay and cast the spell (601.2h–i)', run: commit }] },
  { from: 'priority', port: 'pass', to: 'check', then: [{ name: 'record the pass (117.3d)', run({ state }) { state.passes++ } }] },
  { from: 'check', port: 'on', to: 'priority', when: [guard('another player can respond', s => s.state.passes < s.state.order.length)],
    then: [{ name: 'offer priority in turn order', run({ state }) { state.priority = state.order[(state.order.indexOf(state.priority!) + 1) % state.order.length] } }] },
  { from: 'check', port: 'on', to: 'priority', when: [guard('everyone passed with a spell pending', s => s.state.passes === s.state.order.length && !!s.state.stack?.length)],
    then: [{ name: 'resolve one spell (117.4)', run: resolve }, give] },
  { from: 'check', port: 'on', to: 'enter', when: [guard('everyone passed on an empty stack (117.4)', s => s.state.passes === s.state.order.length && !s.state.stack?.length)],
    then: [{ name: 'clear priority', run({ state }) { state.passes = 0; delete state.priority } }, complete] },
])

export const turns: TurnRules = {
  gate, manualStackSlot: 'spell',
  begin(c, table, starter, step) {
    const state: State = { ...gate.begin(), step, current: 'untap', label: '', active: starter, number: 0, passes: 0,
      order: [starter, ...c.seats.filter(n => n !== starter)] }
    c.turns = state
    const s = subject(c, table)
    beginTurn(s)
    gate.settle(state, s, table.trace, () => table.name(starter))
  },
  ask(c, table, viewer) {
    const s = subject(c, table), { state } = s, place = gate.place(state)
    if (place.kind !== 'ask') return null
    const seat = state.payment?.caster ?? state.priority ?? state.active
    if (viewer !== seat) return { card: null, waiting: [table.name(seat)], question: null }
    return { card: null, waiting: [], question: {
      step: state.step, title: place.id === 'priority' ? state.label : place.title, text: place.text(s), choices: place.choices(s),
      ...(place.id === 'discard' && { cards: table.hand(seat).map(card => ({ card, ok: true })), least: excess(s), most: excess(s), ordered: true }),
    } }
  },
  answer(c, table, seat, answer) {
    const s = subject(c, table), q = this.ask(c, table, seat)?.question
    if (!q || answer.step !== q.step || !q.choices.some(choice => choice.port === answer.port && choice.value === answer.value)) return false
    const ids = answer.ids
    if (q.cards) {
      if (!ids || ids.length !== q.least || new Set(ids).size !== ids.length || ids.some(id => !q.cards!.some(x => x.card.id === id))) return false
    } else if (ids) return false
    const about = () => table.name(seat)
    if (gate.take(s.state, answer.port, { ...s, ids, value: answer.value }, table.trace, about)) return false
    gate.settle(s.state, s, table.trace, about)
    return true
  },
  concede(c, table, seat) {
    const s = subject(c, table)
    finish(s, seat, 'concedes')
    s.state.at = 'over'
    s.state.step++
  },
}
