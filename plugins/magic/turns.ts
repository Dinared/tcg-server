import * as combat from './combat.ts'
import { Gate, type Guard } from '../../server/rules/gate.ts'
import { actions, type Casting, commit, creatures, endPayment, paymentChoices, paymentText, playLand, propose, reserve, resolve, tap } from './casting.ts'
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
  blockers: [4, 'Declare blockers'],
  damage: [4, 'Combat damage'],
  endCombat: [4, 'End of combat'],
  postcombat: [5, 'Postcombat main'],
  end: [6, 'End step'],
  cleanup: [7, 'Cleanup'],
} as const

type Step = keyof typeof steps
const after: Record<Step, Step> = {
  untap: 'upkeep', upkeep: 'draw', draw: 'precombat', precombat: 'beginCombat',
  beginCombat: 'attackers', attackers: 'blockers', blockers: 'damage', damage: 'endCombat', endCombat: 'postcombat',
  postcombat: 'end', end: 'cleanup', cleanup: 'untap',
}
interface State extends Casting, combat.Combat {
  failedDraws?: number[]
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
  // Guided duels currently have no control changes. New permanents get fresh IDs.
  state.ready = table.field(state.active).map(c => c.id)
  state.landPlayed = false
  state.number++
  enter(s, 'untap')
  table.untap(state.active)
  enter(s, 'upkeep')
}

function advance(s: Subject) {
  const { state, rules, table } = s
  const next = state.current === 'attackers' && !state.attackers?.length ? 'endCombat' : after[state.current]
  if (state.current === 'endCombat') {
    delete state.attackers
    delete state.blocks
  }
  if (next === 'untap') {
    state.order.push(state.order.shift()!)
    state.active = state.order[0]
    beginTurn(s)
  } else if (next === 'draw' && rules.skipFirstDraw && state.number === 1) {
    table.say(state.active, 'skips the first draw step')
    enter(s, 'precombat')
  } else {
    enter(s, next)
    if (next === 'draw' && !table.draw(state.active)) state.failedDraws = [state.active]
  }
}

function finish({ state, table }: Subject, losers: number[]) {
  delete state.payment
  state.winner = state.order.find(n => !losers.includes(n)) ?? null
  delete state.priority
  state.passes = 0
  table.finish(losers, state.winner)
}

// Read every condition before moving any cards or eliminating any players (704.3).
function checkState(s: Subject) {
  const { state, table } = s
  for (;;) {
    const losses = state.order.flatMap(seat => {
      const reasons = []
      if (table.stat(seat, 'Life') <= 0) reasons.push('has no life remaining')
      if (state.failedDraws?.includes(seat)) reasons.push('cannot draw from an empty library')
      return reasons.length ? [{ seat, reason: reasons.join(' and ') }] : []
    })
    const field = state.order.flatMap(seat => creatures(s, seat))
    const dead = field.filter(c => c.toughness <= 0 || (state.marked?.[c.id] ?? 0) >= c.toughness)
    delete state.failedDraws
    if (!dead.length && !losses.length) {
      const marked = state.marked
      if (marked) state.details = field.flatMap(c => {
        const n = marked[c.id]
        return n ? [`${table.name(c.card.holder)} · ${c.label} · ${n} damage`] : []
      })
      return
    }
    for (const c of dead) {
      table.say(c.card.holder, `— ${c.label} dies from ${c.toughness <= 0 ? 'nonpositive toughness' : 'lethal damage'}`)
      if (state.marked) delete state.marked[c.id]
    }
    if (dead.length) table.bury(dead.map(c => c.card))
    if (losses.length) {
      for (const { seat, reason } of losses) table.say(seat, reason)
      finish(s, losses.map(l => l.seat))
      return
    }
    // A cleanup that required an action gets priority and another cleanup (514.3a).
    state.priority ??= state.active
  }
}

const cleanup = { name: 'remove marked damage (514.2)', run({ state }: Subject) {
  delete state.marked
  delete state.details
} }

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
  { id: 'declare', kind: 'ask', title: 'Declare attackers', text: () => 'Choose untapped creatures you controlled when this turn began.', choices: combat.attackChoices },
  { id: 'block', kind: 'ask', title: 'Declare blockers', text: combat.blockText, choices: combat.blockChoices },
  { id: 'split', kind: 'ask', title: 'Assign combat damage', text: combat.damageText, choices: combat.damageChoices },
  { id: 'state', kind: 'pass', title: 'Check state-based actions' },
  { id: 'result', kind: 'pass', title: 'Check duel result' },
  { id: 'discard', kind: 'ask', title: 'Cleanup', text: s => `Discard ${excess(s)} to keep seven cards.`,
    choices: () => [{ port: 'discard', label: 'Discard' }] },
  { id: 'over', kind: 'end', title: 'Game over' },
], [
  { from: 'state', port: 'on', to: 'result', then: [{ name: 'apply simultaneous losses and deaths until stable (704.3, 104.4a)', run: checkState }] },
  { from: 'result', port: 'on', to: 'over', when: [guard('the duel has ended', s => s.state.winner !== undefined)] },
  { from: 'result', port: 'on', to: 'priority', when: [live, guard('a player receives priority', s => s.state.priority !== undefined)] },
  { from: 'result', port: 'on', to: 'enter', when: [live, guard('cleanup needs no priority', s => s.state.priority === undefined)], then: [complete] },
  { from: 'enter', port: 'on', to: 'declare', when: [live, guard('attackers must be declared', s => s.state.current === 'attackers')] },
  { from: 'declare', port: 'toggle', to: 'declare', then: [{ name: 'change proposed attackers', run: combat.toggle }] },
  { from: 'declare', port: 'attack', to: 'state', then: [{ name: 'declare and tap attackers (508)', run: combat.attack }, give] },
  { from: 'enter', port: 'on', to: 'block', when: [live, guard('defender must declare blocks', s => s.state.current === 'blockers')] },
  { from: 'block', port: 'choose', to: 'block', then: [{ name: 'choose a blocker', run: combat.choose }] },
  { from: 'block', port: 'assign', to: 'block', then: [{ name: 'propose a block', run: combat.assign }] },
  { from: 'block', port: 'remove', to: 'block', then: [{ name: 'withdraw a proposed block', run: combat.assign }] },
  { from: 'block', port: 'block', to: 'state', then: [{ name: 'declare blockers (509)', run: combat.block }, give] },
  { from: 'enter', port: 'on', to: 'split', when: [live, guard('damage needs dividing', s => s.state.current === 'damage' && !!combat.split(s))] },
  { from: 'split', port: 'point', to: 'enter', then: [{ name: 'assign one point', run: s => combat.allocate(s, false) }] },
  { from: 'split', port: 'rest', to: 'enter', then: [{ name: 'assign remaining power', run: s => combat.allocate(s, true) }] },
  { from: 'enter', port: 'on', to: 'state', when: [live, guard('all damage assigned', s => s.state.current === 'damage' && !combat.split(s))],
    then: [{ name: 'deal damage simultaneously (510)', run: combat.deal }, give] },
  { from: 'declare', port: 'none', to: 'state', then: [{ name: 'skip blockers and damage after this window (508.8)', run: s => s.table.say(s.state.active, 'declares no attackers') }, give] },
  { from: 'enter', port: 'on', to: 'discard', when: [live, guard('cleanup requires a discard', s => s.state.current === 'cleanup' && excess(s) > 0)] },
  { from: 'discard', port: 'discard', to: 'state', then: [{ name: 'discard down to seven (514.1)', run: s => s.table.discard(s.state.active, s.ids!) }, cleanup] },
  { from: 'enter', port: 'on', to: 'state', when: [live, guard('cleanup needs no discard', s => s.state.current === 'cleanup' && !excess(s))], then: [cleanup] },
  { from: 'enter', port: 'on', to: 'state', when: [live, guard('an ordinary priority window begins', s => !['attackers', 'blockers', 'damage', 'cleanup'].includes(s.state.current))], then: [give] },
  { from: 'priority', port: 'land', to: 'state', then: [{ name: 'play a land without using the stack (305.1)', run: playLand }] },
  { from: 'priority', port: 'tap', to: 'state', then: [{ name: 'resolve a mana ability immediately (605)', run: tap }] },
  { from: 'priority', port: 'cast', to: 'pay', then: [{ name: 'propose a spell and lock its cost (601.2)', run: propose }] },
  { from: 'pay', port: 'spend', to: 'pay', then: [{ name: 'reserve a mana source', run: reserve }] },
  { from: 'pay', port: 'cancel', to: 'state', then: [{ name: 'abandon the uncommitted proposal', run: endPayment }] },
  { from: 'pay', port: 'confirm', to: 'state', then: [{ name: 'pay and cast the spell (601.2h–i)', run: commit }] },
  { from: 'priority', port: 'pass', to: 'check', then: [{ name: 'record the pass (117.3d)', run({ state }) { state.passes++ } }] },
  { from: 'check', port: 'on', to: 'state', when: [guard('another player can respond', s => s.state.passes < s.state.order.length)],
    then: [{ name: 'offer priority in turn order', run({ state }) { state.priority = state.order[(state.order.indexOf(state.priority!) + 1) % state.order.length] } }] },
  { from: 'check', port: 'on', to: 'state', when: [guard('everyone passed with a spell pending', s => s.state.passes === s.state.order.length && !!s.state.stack?.length)],
    then: [{ name: 'resolve one spell (117.4)', run: resolve }, give] },
  { from: 'check', port: 'on', to: 'enter', when: [guard('everyone passed on an empty stack (117.4)', s => s.state.passes === s.state.order.length && !s.state.stack?.length)],
    then: [{ name: 'clear priority', run({ state }) { state.passes = 0; delete state.priority } },
      { name: 'advance or repeat cleanup (514.3a)', run: s => s.state.current === 'cleanup' ? enter(s, 'cleanup') : advance(s) }] },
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
    const seat = place.id === 'block' ? state.order[1] : state.payment?.caster ?? state.priority ?? state.active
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
    table.say(seat, 'concedes')
    finish(s, [seat])
    s.state.at = 'over'
    s.state.step++
  },
}
