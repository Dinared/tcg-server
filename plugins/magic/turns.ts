import * as combat from './combat.ts'
import * as commander from './commander.ts'
import { clockwise } from '../../shared/layout.ts'
import { Gate, type Guard } from '../../server/rules/gate.ts'
import { actions, type Casting, commit, creatures, endPayment, paymentChoices, paymentText, paymentValid, playLand, propose, proposeCommander, reserve, resolve, tap } from './casting.ts'
import type { DesignatedCard, FormatConfiguration, TurnRules, TurnTable } from '../../server/rules/formats.ts'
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

export interface PendingTrigger {
  id: string
  name: string
  controller: number
  source?: string
  /** True for the second group of CR 603.3b (triggers of other abilities triggering). */
  meta?: boolean
}

interface State extends Casting, combat.Combat {
  failedDraws?: number[]
  current: Step
  order: number[]
  active: number | null
  number: number
  /** Active control-changing effects in timestamp order (CR 613.1b, 800.4a). */
  controls?: { card: string; controller: number }[]
  /** Default controller when different from card.owner (CR 800.4a, 800.4c). */
  defaultController?: Record<string, number>
  /** Triggered abilities waiting to be placed on the stack (CR 603.3b). */
  triggers?: PendingTrigger[]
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

function pendingGroup(s: Subject): { seat: number; items: PendingTrigger[] } | null {
  const triggers = s.state.triggers
  if (!triggers?.length) return null
  for (const meta of [false, true]) {
    for (const seat of s.state.order) {
      const items = triggers.filter(t => !!t.meta === meta && t.controller === seat)
      if (items.length) return { seat, items }
    }
  }
  return null
}

function placeTrigger(s: Subject, trigger: PendingTrigger) {
  const triggers = s.state.triggers!
  const idx = triggers.indexOf(trigger)
  if (idx >= 0) triggers.splice(idx, 1)
  if (!triggers.length) delete s.state.triggers
  ;(s.state.stack ??= []).push({
    id: trigger.id,
    name: trigger.name,
    controller: trigger.controller,
    owner: trigger.controller,
    ...(trigger.source ? { source: trigger.source } : {}),
  })
  s.state.passes = 0
  s.state.priority ??= s.state.order[0]
  s.table.say(trigger.controller, `puts ${trigger.name} on the stack`)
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
  // Active player's permanents enter control history at turn start (302.6).
  state.ready = state.active === null ? [] : table.field(state.active).map(c => c.id)
  state.landPlayed = false
  state.number++
  enter(s, 'untap')
  if (state.active !== null) table.untap(state.active)
  enter(s, 'upkeep')
}

function advance(s: Subject) {
  const { state, rules, table } = s
  const next = state.current === 'attackers' && !state.declared ? 'endCombat' : after[state.current]
  if (state.current === 'endCombat') combat.clearCombat(state)
  if (next === 'untap') {
    if (state.active !== null) state.order.push(state.order.shift()!)
    state.active = state.order[0]
    beginTurn(s)
  } else if (next === 'draw' && rules.skipFirstDraw && state.number === 1) {
    if (state.active !== null) table.say(state.active, 'skips the first draw step')
    enter(s, 'precombat')
  } else {
    enter(s, next)
    if (next === 'draw' && state.active !== null && !table.draw(state.active)) state.failedDraws = [state.active]
    if (next === 'blockers') state.defenders = combat.attackedDefenders(s)
  }
}

function nextAfter(oldOrder: number[], from: number, surviving: number[]) {
  const idx = oldOrder.indexOf(from)
  for (let i = 1; i <= oldOrder.length; i++) {
    const candidate = oldOrder[(idx + i) % oldOrder.length]
    if (surviving.includes(candidate)) return candidate
  }
  return surviving[0]
}

function finish({ state, table }: Subject, losers: number[]) {
  delete state.payment
  delete state.choosing
  delete state.draftBlocks
  state.winner = state.order.find(n => !losers.includes(n)) ?? null
  delete state.priority
  state.passes = 0
  table.finish(losers, state.winner)
}

function eliminate(s: Subject, rawLosers: number[], fromConcede: boolean) {
  const losers = rawLosers.filter(seat => s.state.order.includes(seat))
  if (!losers.length) return
  const { state, table } = s
  const oldOrder = [...state.order]
  const surviving = state.order.filter(seat => !losers.includes(seat))

  if (surviving.length <= 1) {
    state.order = surviving
    finish(s, losers)
    if (fromConcede) {
      state.at = 'over'
      state.step++
    }
    return
  }

  const prevDefender = state.at === 'block' ? state.defenders?.[0] : undefined
  state.order = surviving
  if (state.active !== null && losers.includes(state.active)) state.active = null
  for (const seat of losers) {
    table.out(seat)
    if (state.mana) delete state.mana[seat]
  }
  if (state.failedDraws) {
    state.failedDraws = state.failedDraws.filter(seat => !losers.includes(seat))
    if (!state.failedDraws.length) delete state.failedDraws
  }
  state.passes = 0

  // CR 800.4a step 1: objects owned by departing players leave the game.
  for (const seat of losers) table.removeOwned(seat)

  // CR 800.4a step 2: end control-changing effects giving departing players control.
  if (state.controls?.length) {
    const affected = new Set(state.controls.filter(e => losers.includes(e.controller)).map(e => e.card))
    state.controls = state.controls.filter(e => !losers.includes(e.controller))
    for (const cardId of affected) {
      const tableCard = table.tableCards().find(c => c.id === cardId)
      const stackItem = tableCard ? undefined : state.stack?.find(item => item.card?.id === cardId)
      const card = tableCard ?? stackItem?.card
      if (!card) continue
      const prior = state.controls.findLast(e => e.card === cardId)?.controller
      const restored = prior ?? state.defaultController?.[cardId] ?? card.owner
      if (state.order.includes(restored)) {
        table.setController(card, restored)
        if (stackItem) stackItem.controller = restored
        if (state.ready) {
          const i = state.ready.indexOf(cardId)
          if (i >= 0) state.ready.splice(i, 1)
        }
        combat.removeFromCombat(state, cardId)
      } else {
        // CR 800.4c: default controller also left the game, so exile the object.
        table.exile([card])
      }
    }
    if (!state.controls.length) delete state.controls
  }

  // CR 800.4a step 3: noncard stack objects controlled by departing players cease to exist.
  if (state.stack) state.stack = state.stack.filter(item => item.card || !losers.includes(item.controller))

  // CR 800.4a step 4: objects still controlled by departing players are exiled.
  const leftover = [
    ...table.tableCards().filter(c => losers.includes(c.holder)),
    ...(state.stack ?? []).flatMap(item => item.card && losers.includes(item.controller) ? [item.card] : []),
  ]
  if (leftover.length) table.exile(leftover)

  // CR 800.4d: triggered abilities controlled by departing players are not put on the stack.
  if (state.triggers) {
    state.triggers = state.triggers.filter(t => state.order.includes(t.controller))
    if (!state.triggers.length) delete state.triggers
  }

  // Prune stale card metadata and combat state.
  const liveTable = new Set(table.tableCards().map(c => c.id))
  const liveStack = new Set((state.stack ?? []).flatMap(item => item.card ? [item.card.id] : []))
  if (state.ready) state.ready = state.ready.filter(id => liveTable.has(id))
  if (state.marked) {
    for (const id of Object.keys(state.marked)) if (!liveTable.has(id)) delete state.marked[id]
  }
  if (state.controls) {
    state.controls = state.controls.filter(e => liveTable.has(e.card) || liveStack.has(e.card))
    if (!state.controls.length) delete state.controls
  }
  if (state.defaultController) {
    for (const id of Object.keys(state.defaultController)) {
      if (!liveTable.has(id) && !liveStack.has(id)) delete state.defaultController[id]
    }
    if (!Object.keys(state.defaultController).length) delete state.defaultController
  }
  combat.reconcileCombat(s, losers, state.at)
  if (state.marked) {
    const field = state.order.flatMap(seat => creatures(s, seat))
    state.details = field.flatMap(c => {
      const n = state.marked![c.id]
      return n ? [`${table.name(c.card.holder)} · ${c.label} · ${n} damage`] : []
    })
  }
  commander.prune(s, losers)

  if (!fromConcede) {
    if (state.priority !== undefined && losers.includes(state.priority)) {
      state.priority = nextAfter(oldOrder, state.priority, surviving)
    } else if (state.priority === undefined) {
      state.priority = state.order[0]
    }
    return
  }

  const about = () => table.name(losers[0])
  const settleAt = (place: string) => {
    state.at = place
    gate.settle(state, s, table.trace, about)
  }
  switch (state.at) {
    case 'priority':
      if (state.priority !== undefined && losers.includes(state.priority)) {
        state.priority = nextAfter(oldOrder, state.priority, surviving)
      }
      settleAt('state')
      break
    case 'pay': {
      const caster = state.payment!.caster
      if (losers.includes(caster)) {
        delete state.payment
        state.priority = nextAfter(oldOrder, caster, surviving)
        settleAt('state')
      } else if (!paymentValid(s)) {
        endPayment(s)
        settleAt('state')
      } else state.step++
      break
    }
    case 'declare':
      if (state.active === null) {
        delete state.attackers
        delete state.choosing
        state.priority = state.order[0]
        settleAt('state')
      } else state.step++
      break
    case 'block':
      if (state.active === null) {
        delete state.defenders
        delete state.draftBlocks
        delete state.choosing
        state.priority = state.order[0]
        settleAt('state')
      } else if (!state.defenders?.length) {
        delete state.draftBlocks
        delete state.choosing
        state.priority = state.order[0]
        settleAt('state')
      } else {
        if (prevDefender !== undefined && losers.includes(prevDefender)) {
          delete state.draftBlocks
          delete state.choosing
        }
        state.step++
      }
      break
    case 'split':
      if (state.active === null) {
        delete state.assigned
        state.priority = state.order[0]
        settleAt('state')
      } else if (!combat.split(s)) {
        settleAt('enter')
      } else state.step++
      break
    case 'discard':
      if (state.active === null || excess(s) === 0) {
        cleanup.run(s)
        delete state.priority
        settleAt('state')
      } else state.step++
      break
    case 'trigger':
      if (state.priority !== undefined && losers.includes(state.priority)) {
        state.priority = nextAfter(oldOrder, state.priority, surviving)
      }
      settleAt('triggers')
      break
    case 'commander':
    case 'replace':
      if (state.priority !== undefined && losers.includes(state.priority)) {
        state.priority = nextAfter(oldOrder, state.priority, surviving)
      }
      settleAt('state')
      break
  }
}

// Read every condition before moving any cards or eliminating any players (704.3).
function checkState(s: Subject) {
  const { state, table } = s
  for (;;) {
    if (state.triggers) {
      state.triggers = state.triggers.filter(t => state.order.includes(t.controller))
      if (!state.triggers.length) delete state.triggers
    }
    const damaged = commander.damageLosses(s)
    const losses = state.order.flatMap(seat => {
      const reasons = []
      if (table.stat(seat, 'Life') <= 0) reasons.push('has no life remaining')
      if (state.failedDraws?.includes(seat)) reasons.push('cannot draw from an empty library')
      for (const d of damaged) if (d.seat === seat) reasons.push(d.reason)
      return reasons.length ? [{ seat, reason: reasons.join(' and ') }] : []
    })
    const field = state.order.flatMap(seat => creatures(s, seat))
    const dead = field.filter(c => c.toughness <= 0 || (state.marked?.[c.id] ?? 0) >= c.toughness)
    delete state.failedDraws
    if (!dead.length && !losses.length) {
      commander.forget(s)
      commander.show(s)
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
      eliminate(s, losses.map(l => l.seat), false)
      if (state.winner !== undefined) return
    }
    // A cleanup that required an action gets priority and another cleanup (514.3a, 800.4j).
    state.priority ??= state.order[0]
  }
}

function applyReplace(s: Subject, toCommand: boolean) {
  const { state, table } = s
  const { cardId, leftBattlefield } = commander.replace(s, toCommand)
  if (!leftBattlefield) return
  combat.removeFromCombat(state, cardId)
  if (state.ready) {
    const i = state.ready.indexOf(cardId)
    if (i >= 0) state.ready.splice(i, 1)
  }
  if (state.marked) {
    delete state.marked[cardId]
    if (!Object.keys(state.marked).length) delete state.marked
    const field = state.order.flatMap(seat => creatures(s, seat))
    state.details = field.flatMap(c => {
      const n = state.marked?.[c.id]
      return n ? [`${table.name(c.card.holder)} · ${c.label} · ${n} damage`] : []
    })
    if (!state.details.length) delete state.details
  }
  if (state.controls) {
    state.controls = state.controls.filter(e => e.card !== cardId)
    if (!state.controls.length) delete state.controls
  }
  if (state.defaultController) {
    delete state.defaultController[cardId]
    if (!Object.keys(state.defaultController).length) delete state.defaultController
  }
}

const cleanup = { name: 'remove marked damage (514.2)', run({ state }: Subject) {
  delete state.marked
  delete state.details
} }

const excess = (s: Subject) => s.state.active === null ? 0 : Math.max(0, s.table.hand(s.state.active).length - 7)
const guard = (name: string, test: (s: Subject) => boolean): Guard<Subject> => ({ name, why: s => test(s) ? null : name })
const live = guard('the game continues', s => s.state.winner === undefined)
const give = { name: 'give the active player priority (117.3a–b, 800.4j)', run({ state }: Subject) { state.priority = state.order[0] } }
const complete = { name: 'advance to the next step (500–514)', run: advance }

const gate = new Gate<Subject>('Magic turns and priority (CR 117, 405, 500–514, 603.3b, 800, 802, 903)', 'enter', [
  { id: 'enter', kind: 'pass', title: 'Check turn-based actions' },
  { id: 'priority', kind: 'ask', title: 'Priority', text: ({ state }) => {
    const last = state.passes === state.order.length - 1
    if (state.stack?.length) return last ? 'Pass to resolve the top spell.' : 'You have priority. The stack is shown in order of casting.'
    return last ? 'Everyone else passed. Pass to finish this step or phase.' : 'The stack is empty. You have priority.'
  }, choices: s => actions(s, s.state.priority === s.state.active && !s.state.stack?.length && ['precombat', 'postcombat'].includes(s.state.current)) },
  { id: 'pay', kind: 'ask', title: 'Pay for the spell', text: paymentText, choices: paymentChoices },
  { id: 'check', kind: 'pass', title: 'Count consecutive passes' },
  { id: 'declare', kind: 'ask', title: 'Declare attackers', text: combat.attackText, choices: combat.attackChoices },
  { id: 'block', kind: 'ask', title: 'Declare blockers', text: combat.blockText, choices: combat.blockChoices },
  { id: 'split', kind: 'ask', title: 'Assign combat damage', text: combat.damageText, choices: combat.damageChoices },
  { id: 'state', kind: 'pass', title: 'Check state-based actions' },
  { id: 'result', kind: 'pass', title: 'Check game result' },
  { id: 'triggers', kind: 'pass', title: 'Put waiting triggers on the stack' },
  { id: 'trigger', kind: 'ask', title: 'Order triggered abilities', text: () => 'Choose which triggered ability to put on the stack next.',
    choices: s => pendingGroup(s)!.items.map((t, value) => ({ port: 'stack', value, label: t.name })) },
  { id: 'commander', kind: 'ask', title: 'Commander', text: commander.choiceText, choices: commander.choices },
  { id: 'replace', kind: 'ask', title: 'Commander replacement', text: commander.replaceText, choices: commander.replaceChoices },
  { id: 'discard', kind: 'ask', title: 'Cleanup', text: s => `Discard ${excess(s)} to keep seven cards.`,
    choices: () => [{ port: 'discard', label: 'Discard' }] },
  { id: 'over', kind: 'end', title: 'Game over' },
], [
  { from: 'state', port: 'on', to: 'replace', when: [live, guard('a commander would go to hand or library (903.9b)', s => !!commander.replacement(s))] },
  { from: 'state', port: 'on', to: 'result', when: [guard('no commander replacement is pending', s => !commander.replacement(s))], then: [{ name: 'apply simultaneous losses and deaths until stable (704.3, 104.4a)', run: checkState }] },
  { from: 'replace', port: 'command', to: 'state', then: [{ name: 'put the commander into the command zone instead (903.9b)', run: s => applyReplace(s, true) }] },
  { from: 'replace', port: 'proceed', to: 'state', then: [{ name: 'put the commander into hand or library (903.9b)', run: s => applyReplace(s, false) }] },
  { from: 'result', port: 'on', to: 'over', when: [guard('the game has ended', s => s.state.winner !== undefined)] },
  { from: 'result', port: 'on', to: 'commander', when: [live, guard('an owner may move a commander to the command zone (903.9a)', s => !!commander.waiting(s))] },
  { from: 'commander', port: 'command', to: 'state', then: [{ name: 'move the commander to the command zone (903.9a)', run: s => commander.choose(s, true) }] },
  { from: 'commander', port: 'stay', to: 'state', then: [{ name: 'leave the commander where it is (903.9a)', run: s => commander.choose(s, false) }] },
  { from: 'result', port: 'on', to: 'triggers', when: [live, guard('no commander choice is waiting', s => !commander.waiting(s)), guard('triggered abilities are waiting (603.3b)', s => !!pendingGroup(s))] },
  { from: 'result', port: 'on', to: 'priority', when: [live, guard('a player receives priority', s => !commander.waiting(s) && !pendingGroup(s) && s.state.priority !== undefined)] },
  { from: 'result', port: 'on', to: 'enter', when: [live, guard('cleanup needs no priority', s => !commander.waiting(s) && !pendingGroup(s) && s.state.priority === undefined)], then: [complete] },
  { from: 'triggers', port: 'on', to: 'triggers', when: [guard('one triggered ability is next (603.3b)', s => pendingGroup(s)?.items.length === 1)],
    then: [{ name: 'put triggered ability on the stack (603.3b)', run: s => placeTrigger(s, pendingGroup(s)!.items[0]) }] },
  { from: 'triggers', port: 'on', to: 'trigger', when: [guard('multiple triggered abilities need ordering (603.3b)', s => (pendingGroup(s)?.items.length ?? 0) > 1)] },
  { from: 'triggers', port: 'on', to: 'state', when: [guard('no triggered abilities remain', s => !pendingGroup(s))] },
  { from: 'trigger', port: 'stack', to: 'triggers', then: [{ name: 'put chosen triggered ability on the stack (603.3b)', run: s => placeTrigger(s, pendingGroup(s)!.items[s.value!]) }] },
  { from: 'enter', port: 'on', to: 'declare', when: [live, guard('attackers must be declared', s => s.state.current === 'attackers' && s.state.active !== null)] },
  { from: 'enter', port: 'on', to: 'state', when: [live, guard('no active player to declare attackers (800.4j)', s => s.state.current === 'attackers' && s.state.active === null)], then: [give] },
  { from: 'declare', port: 'toggle', to: 'declare', then: [{ name: 'change proposed attackers', run: combat.toggle }] },
  { from: 'declare', port: 'target', to: 'declare', then: [{ name: 'choose who the attacker attacks (802.3)', run: combat.target }] },
  { from: 'declare', port: 'remove', to: 'declare', then: [{ name: 'remove proposed attacker', run: combat.unassign }] },
  { from: 'declare', port: 'attack', to: 'state', then: [{ name: 'declare and tap attackers (508)', run: combat.attack }, give] },
  { from: 'enter', port: 'on', to: 'block', when: [live, guard('defender must declare blocks', s => s.state.current === 'blockers' && !!s.state.defenders?.length)] },
  { from: 'enter', port: 'on', to: 'state', when: [live, guard('no defenders remain to declare blocks', s => s.state.current === 'blockers' && !s.state.defenders?.length)], then: [give] },
  { from: 'block', port: 'choose', to: 'block', then: [{ name: 'choose a blocker', run: combat.choose }] },
  { from: 'block', port: 'assign', to: 'block', then: [{ name: 'propose a block', run: combat.assign }] },
  { from: 'block', port: 'remove', to: 'block', then: [{ name: 'withdraw a proposed block', run: combat.assign }] },
  { from: 'block', port: 'block', to: 'enter', then: [{ name: 'declare blockers (509, 802.4)', run: combat.block }] },
  { from: 'enter', port: 'on', to: 'split', when: [live, guard('damage needs dividing', s => s.state.current === 'damage' && !!combat.split(s))] },
  { from: 'split', port: 'point', to: 'enter', then: [{ name: 'assign one point', run: s => combat.allocate(s, false) }] },
  { from: 'split', port: 'rest', to: 'enter', then: [{ name: 'assign remaining power', run: s => combat.allocate(s, true) }] },
  { from: 'enter', port: 'on', to: 'state', when: [live, guard('all damage assigned', s => s.state.current === 'damage' && !combat.split(s))],
    then: [{ name: 'deal damage simultaneously and record commander damage (510, 903.10a)', run: s => {
      for (const hit of combat.deal(s)) commander.recordDamage(s, hit.card, hit.player, hit.n)
    } }, give] },
  { from: 'declare', port: 'none', to: 'state', then: [{ name: 'skip blockers and damage after this window (508.8)', run: s => s.table.say(s.state.active!, 'declares no attackers') }, give] },
  { from: 'enter', port: 'on', to: 'discard', when: [live, guard('cleanup requires a discard', s => s.state.current === 'cleanup' && excess(s) > 0)] },
  { from: 'discard', port: 'discard', to: 'state', then: [{ name: 'discard down to seven (514.1)', run: s => s.table.discard(s.state.active!, s.ids!) }, cleanup] },
  { from: 'enter', port: 'on', to: 'state', when: [live, guard('cleanup needs no discard', s => s.state.current === 'cleanup' && !excess(s))], then: [cleanup] },
  { from: 'enter', port: 'on', to: 'state', when: [live, guard('an ordinary priority window begins', s => !['attackers', 'blockers', 'damage', 'cleanup'].includes(s.state.current))], then: [give] },
  { from: 'priority', port: 'land', to: 'state', then: [{ name: 'play a land without using the stack (305.1)', run: playLand }] },
  { from: 'priority', port: 'tap', to: 'state', then: [{ name: 'resolve a mana ability immediately (605)', run: tap }] },
  { from: 'priority', port: 'command', to: 'pay', then: [{ name: 'propose a commander from the command zone with tax (601.2, 903.8)', run: proposeCommander }] },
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
  gate, manualStackSlot: 'spell', exileZone: 'Exiled',
  begin(c, table, starter, step) {
    const ring = clockwise(c.seats), at = ring.indexOf(starter)
    const order = [...ring.slice(at), ...ring.slice(0, at)]
    const state: State = { ...gate.begin(), step, current: 'untap', label: '', active: starter, number: 0, passes: 0, order }
    c.turns = state
    commander.designate(state, (c as { commanders?: DesignatedCard[] }).commanders)
    const s = subject(c, table)
    beginTurn(s)
    gate.settle(state, s, table.trace, () => table.name(starter))
  },
  ask(c, table, viewer) {
    const s = subject(c, table), { state } = s, place = gate.place(state)
    if (place.kind !== 'ask') return null
    const seat = place.id === 'block' ? state.defenders![0]
      : place.id === 'pay' ? state.payment!.caster
      : place.id === 'trigger' ? pendingGroup(s)!.seat
      : place.id === 'commander' ? commander.waiting(s)!.owner
      : place.id === 'replace' ? commander.replacement(s)!.commander.owner
      : place.id === 'priority' ? state.priority!
      : state.active!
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
    if (!s.state.order.includes(seat)) return
    table.say(seat, 'concedes')
    eliminate(s, [seat], true)
  },
}
