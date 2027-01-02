import * as archenemy from './archenemy.ts'
import * as combat from './combat.ts'
import * as commander from './commander.ts'
import { clockwise } from '../../shared/layout.ts'
import { Gate, type Guard } from '../../server/rules/gate.ts'
import {
  actions, type Casting, chooseTarget, collectTriggers, commit, creatures, endPayment,
  isTargetLegal, legalTargets, paymentChoices, paymentText, paymentValid, type PendingTrigger,
  playLand, propose, proposeCommander, proposePlanarDie, reserve, resolve, type ResolveHooks, tap, targetLabel,
} from './casting.ts'
import { deriveBoard } from './layers.ts'
import * as planechase from './planechase.ts'
import * as replacements from './replacements.ts'
import * as teams from './teams.ts'
import type { DesignatedCard, FormatConfiguration, TurnRules, TurnTable } from '../../server/rules/formats.ts'
import type { MagicConfiguration } from './formats.ts'

// The numeric phase is only a projection onto the eight buttons of the table.
const steps = {
  untap: [0, 'Untap'],
  upkeep: [1, 'Upkeep'],
  draw: [2, 'Draw'],
  precombat: [3, 'Precombat main'],
  beginCombat: [4, 'Beginning of combat'],
  attackers: [4, 'Declare attackers'],
  blockers: [4, 'Declare blockers'],
  firstDamage: [4, 'First strike combat damage'],
  damage: [4, 'Combat damage'],
  endCombat: [4, 'End of combat'],
  postcombat: [5, 'Postcombat main'],
  end: [6, 'End step'],
  cleanup: [7, 'Cleanup'],
} as const

type Step = keyof typeof steps
const after: Record<Step, Step> = {
  untap: 'upkeep', upkeep: 'draw', draw: 'precombat', precombat: 'beginCombat',
  beginCombat: 'attackers', attackers: 'blockers', blockers: 'damage', firstDamage: 'damage', damage: 'endCombat', endCombat: 'postcombat',
  postcombat: 'end', end: 'cleanup', cleanup: 'untap',
}

const isDamageStep = (c: Step) => c === 'firstDamage' || c === 'damage'
const damageStep = (c: Step): 'firstDamage' | 'damage' => c === 'firstDamage' ? 'firstDamage' : 'damage'

export type { PendingTrigger }

interface State extends Casting, combat.Combat {
  current: Step
  order: number[]
  teams?: number[][]
  teamPassed?: number[]
  active: number | null
  number: number
  /** Active control-changing effects in timestamp order (CR 613.1b, 800.4a). */
  controls?: { card: string; controller: number }[]
  /** Default controller when different from card.owner (CR 800.4a, 800.4c). */
  defaultController?: Record<string, number>
}
interface Subject {
  state: State
  table: TurnTable
  rules: MagicConfiguration
  ids?: string[]
  value?: number
  actor?: number
}
function subject(c: FormatConfiguration, table: TurnTable): Subject {
  return { state: c.turns as State, rules: c as MagicConfiguration, table }
}

function refreshBoard(s: Subject) {
  const lines = [...teams.boardLines(s), ...commander.boardLines(s), ...planechase.boardLines(s), ...archenemy.boardLines(s)]
  if (lines.length) s.state.board = lines
  else delete s.state.board
}

function pendingGroup(s: Subject): { seat: number; items: PendingTrigger[] } | null {
  const triggers = s.state.triggers
  if (!triggers?.length) return null
  for (const meta of [false, true]) {
    if (s.state.teams?.length) {
      for (const team of s.state.teams) {
        const items = triggers.filter(t => !!t.meta === meta && team.includes(t.controller))
        if (items.length) return { seat: team[0], items }
      }
    } else {
      for (const seat of s.state.order) {
        const items = triggers.filter(t => !!t.meta === meta && t.controller === seat)
        if (items.length) return { seat, items }
      }
    }
  }
  return null
}

function cleanupBattlefieldCard(s: Subject, cardId: string) {
  const { state, table } = s
  combat.removeFromCombat(state, cardId)
  if (state.ready) {
    const i = state.ready.indexOf(cardId)
    if (i >= 0) state.ready.splice(i, 1)
  }
  if (state.marked) {
    delete state.marked[cardId]
    if (!Object.keys(state.marked).length) delete state.marked
  }
  if (state.deathtouched) {
    state.deathtouched = state.deathtouched.filter(id => id !== cardId)
    if (!state.deathtouched.length) delete state.deathtouched
  }
  if (state.controls) {
    state.controls = state.controls.filter(e => e.card !== cardId)
    if (!state.controls.length) delete state.controls
  }
  if (state.defaultController) {
    delete state.defaultController[cardId]
    if (!Object.keys(state.defaultController).length) delete state.defaultController
  }
  refreshDamageDetails(s, table)
}

function refreshDamageDetails(s: Subject, table: TurnTable) {
  const { state } = s
  if (!state.marked) return
  const field = state.order.flatMap(seat => creatures(s, seat))
  state.details = field.flatMap(c => {
    const n = state.marked![c.id]
    return n ? [`${table.name(c.card.holder)} · ${c.label} · ${n} damage`] : []
  })
}

function commitDamage(s: Subject, ev: replacements.DamageEvent) {
  const { state, table } = s
  if (ev.amount <= 0) return
  if (ev.target.kind === 'player') {
    if (!state.order.includes(ev.target.seat)) return
    const life = teams.adjustLife(s, ev.target.seat, -ev.amount)
    table.say(ev.target.seat, `takes ${ev.amount}${ev.combat ? ' combat' : ''} damage and has ${life} life`)
    if (ev.combat && ev.sourceId) {
      const src = table.tableCards().find(c => c.id === ev.sourceId)
      if (src) commander.recordDamage(s, src, ev.target.seat, ev.amount)
    }
    return
  }
  const tgt = ev.target
  const card = table.tableCards().find(c => c.id === tgt.cardId)
  const gen = card && typeof card.ext?.gen === 'number' ? card.ext.gen : 0
  if (!card || gen !== tgt.gen) return
  ;(state.marked ??= {})[card.id] = (state.marked[card.id] ?? 0) + ev.amount
  if (ev.sourceDeathtouch) {
    const dt = (state.deathtouched ??= [])
    if (!dt.includes(card.id)) dt.push(card.id)
  }
  const perm = deriveBoard(s).get(card.id)
  table.say(card.holder, `— ${perm?.label ?? table.print(card).name} takes ${ev.amount} damage`)
}

function commitDie(s: Subject, ev: replacements.DieEvent, replaced?: replacements.DieReplacementResult) {
  const { state, table } = s
  const card = table.tableCards().find(c => c.id === ev.cardId)
  if (!card) return
  if (replaced?.to === 'exile') {
    table.say(card.holder, `— ${table.print(card).name} is exiled instead of dying`)
    table.exile([card])
    cleanupBattlefieldCard(s, ev.cardId)
    return
  }
  if (replaced?.to === 'library') {
    if (commander.isCommander(s, card)) {
      ;(state.commanders!.pending ??= []).push({ commander: commander.commanderId(card)!, to: 'library', at: replaced.at })
    } else {
      table.say(card.holder, `— ${table.print(card).name} is shuffled into its owner's library instead of dying`)
      table.toLibrary(card, replaced.at)
      cleanupBattlefieldCard(s, ev.cardId)
    }
    return
  }
  const board = deriveBoard(s)
  collectTriggers(s, 'dies', ev.cardId, !!board.get(ev.cardId)?.isCreature, board)
  table.say(card.holder, `— ${board.get(ev.cardId)?.label ?? table.print(card).name} dies (${ev.reason})`)
  table.bury([card])
  cleanupBattlefieldCard(s, ev.cardId)
}

function drainEvents(s: Subject) {
  replacements.drain(
    s,
    (sub, ev) => commitDamage(sub as Subject, ev),
    (sub, ev, rep) => commitDie(sub as Subject, ev, rep),
  )
}

const resolveHooks: ResolveHooks = {
  drain: sub => drainEvents(sub as Subject),
  onPermanentEntered: (sub, card) => {
    const board = deriveBoard(sub as Subject)
    collectTriggers(sub, 'enters', card.id, !!board.get(card.id)?.isCreature, board)
  },
  onLeaveBattlefield: (sub, cardId) => cleanupBattlefieldCard(sub as Subject, cardId),
  onPlaneswalk: sub => planechase.planeswalk(sub as Subject),
}

function triggerMeta(trigger: PendingTrigger, extra?: Record<string, unknown>): Record<string, unknown> | undefined {
  const meta: Record<string, unknown> = {
    ...(trigger.effects?.length ? { instructions: trigger.effects } : {}),
    ...(trigger.planeswalk ? { planeswalk: true } : {}),
    ...(trigger.phenomenon ? { phenomenon: true } : {}),
    ...(trigger.scheme ? { scheme: true } : {}),
    ...extra,
  }
  return Object.keys(meta).length ? meta : undefined
}

function beginTrigger(s: Subject, trigger: PendingTrigger) {
  const triggers = s.state.triggers!
  const idx = triggers.indexOf(trigger)
  if (idx >= 0) triggers.splice(idx, 1)
  if (!triggers.length) delete s.state.triggers

  if (trigger.targetsNeeded?.length) {
    if (!trigger.targetsNeeded.every(spec => legalTargets(s, spec).length > 0)) {
      s.table.say(trigger.controller, `${trigger.name} is removed because it has no legal target`)
      return
    }
    s.state.triggerDraft = { trigger, targets: [] }
    return
  }

  const meta = triggerMeta(trigger)
  ;(s.state.stack ??= []).push({
    id: trigger.id,
    name: trigger.name,
    controller: trigger.controller,
    owner: trigger.controller,
    ...(trigger.source ? { source: trigger.source } : {}),
    ...(meta ? { meta } : {}),
  })
  s.state.passes = 0
  s.state.priority ??= s.state.order[0]
  s.table.say(trigger.controller, `puts ${trigger.name} on the stack`)
}

function triggerTargetText(s: Subject) {
  const draft = s.state.triggerDraft!
  const spec = draft.trigger.targetsNeeded![draft.targets.length]
  const what = spec === 'any' ? 'any target' : spec === 'creature' ? 'a creature' : 'a player'
  return `Choose ${what} for ${draft.trigger.name}.`
}

function triggerTargetChoices(s: Subject) {
  const draft = s.state.triggerDraft!
  const spec = draft.trigger.targetsNeeded![draft.targets.length]
  return legalTargets(s, spec).map((ref, value) => ({ port: 'target', value, label: targetLabel(s, ref) }))
}

function chooseTriggerTarget(s: Subject) {
  const draft = s.state.triggerDraft!
  const spec = draft.trigger.targetsNeeded![draft.targets.length]
  draft.targets.push(legalTargets(s, spec)[s.value!])
  if (draft.targets.length < draft.trigger.targetsNeeded!.length) return
  ;(s.state.stack ??= []).push({
    id: draft.trigger.id,
    name: draft.trigger.name,
    controller: draft.trigger.controller,
    owner: draft.trigger.controller,
    ...(draft.trigger.source ? { source: draft.trigger.source } : {}),
    meta: triggerMeta(draft.trigger, {
      instructions: draft.trigger.effects ?? [],
      targets: draft.targets,
      targetsNeeded: draft.trigger.targetsNeeded,
    }),
  })
  s.state.passes = 0
  s.state.priority ??= s.state.order[0]
  s.table.say(draft.trigger.controller, `puts ${draft.trigger.name} on the stack targeting ${draft.targets.map(r => targetLabel(s, r)).join(', ')}`)
  delete s.state.triggerDraft
}

function enter(s: Subject, step: Step) {
  const { state, table } = s
  state.mana = {}
  state.current = step
  const [phase, label] = steps[step]
  state.label = label
  table.phase(state.active, state.number, phase, label)
  if (step === 'precombat') archenemy.setInMotion(s)
}

function beginTurn(s: Subject) {
  const { state, table } = s
  planechase.onBeginTurn(s)
  const active = teams.activeSeats(state)
  // Active player's permanents enter control history at turn start (302.6).
  state.ready = active.flatMap(seat => table.field(seat).map(c => c.id))
  state.landPlayed = false
  delete state.landsPlayed
  delete state.teamPassed
  state.number++
  enter(s, 'untap')
  for (const seat of active) table.untap(seat)
  enter(s, 'upkeep')
}

function advance(s: Subject) {
  const { state, rules, table } = s
  const next = state.current === 'attackers' && !state.declared ? 'endCombat' : after[state.current]
  if (state.current === 'endCombat') combat.clearCombat(state)
  if (next === 'untap') {
    teams.rotateTurn(state)
    beginTurn(s)
  } else if (next === 'draw' && rules.skipFirstDraw && state.number === 1) {
    if (state.active !== null) {
      const who = state.teams?.length ? 'The starting team' : undefined
      if (who) table.say(state.active, `${who.toLowerCase()} skips the first draw step`)
      else table.say(state.active, 'skips the first draw step')
    }
    enter(s, 'precombat')
  } else if (next === 'damage' && state.current === 'blockers' && combat.hasFirstStrikeCombat(s)) {
    combat.beginFirstStrike(s)
    enter(s, 'firstDamage')
  } else {
    enter(s, next)
    if (next === 'draw') {
      for (const seat of teams.activeSeats(state)) {
        if (!table.draw(seat)) (state.failedDraws ??= []).push(seat)
      }
    }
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

function finish({ state, table }: Subject, losers: number[], winners?: number[]) {
  delete state.payment
  delete state.choosing
  delete state.draftBlocks
  delete state.triggerDraft
  delete state.pendingEvents
  delete state.teamPassed
  state.winner = winners ? (winners[0] ?? null) : (state.order.find(n => !losers.includes(n)) ?? null)
  if (winners?.length) state.winners = winners
  delete state.priority
  state.passes = 0
  table.finish(losers, state.winner, winners)
}

function eliminate(s: Subject, rawLosers: number[], fromConcede: boolean) {
  const losers = teams.expandLosers(s, rawLosers)
  if (!losers.length) return
  const { state, table } = s
  const oldOrder = [...state.order]
  const oldTeams = state.teams?.map(t => [...t])
  const surviving = state.order.filter(seat => !losers.includes(seat))
  const nextTeams = oldTeams?.map(t => t.filter(seat => !losers.includes(seat))).filter(t => t.length > 0)

  if (nextTeams ? nextTeams.length <= 1 : surviving.length <= 1) {
    if (nextTeams) {
      state.teams = nextTeams
      state.order = nextTeams.flat()
      finish(s, losers, nextTeams[0] ?? [])
    } else {
      state.order = surviving
      finish(s, losers)
    }
    if (fromConcede) {
      state.at = 'over'
      state.step++
    }
    return
  }

  const prevDefender = state.at === 'block' ? state.defenders?.[0] : undefined
  const prevPriorityTeam = oldTeams && state.priority !== undefined ? oldTeams.findIndex(t => t.includes(state.priority!)) : -1
  if (nextTeams) {
    const activeTeamSurvived = state.active !== null && !!oldTeams?.[0].some(seat => !losers.includes(seat))
    state.teams = nextTeams
    state.order = nextTeams.flat()
    state.active = activeTeamSurvived ? nextTeams[0][0] : null
  } else {
    state.order = surviving
    if (state.active !== null && losers.includes(state.active)) state.active = null
  }
  for (const seat of losers) {
    table.out(seat)
    if (state.mana) delete state.mana[seat]
  }
  if (state.failedDraws) {
    state.failedDraws = state.failedDraws.filter(seat => !losers.includes(seat))
    if (!state.failedDraws.length) delete state.failedDraws
  }
  state.passes = 0
  if (state.teamPassed) {
    state.teamPassed = state.teamPassed.filter(seat => state.order.includes(seat))
    if (!state.teamPassed.length) delete state.teamPassed
  }

  // CR 901.6, 901.10b: hand off planar controller and phenomenon abilities before owned cards leave.
  planechase.onBeforeEliminate(s, losers, oldOrder, surviving)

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
  if (state.triggerDraft && losers.includes(state.triggerDraft.trigger.controller)) {
    delete state.triggerDraft
  }

  // Prune stale card metadata and combat state.
  const liveTable = new Set(table.tableCards().map(c => c.id))
  const liveStack = new Set((state.stack ?? []).flatMap(item => item.card ? [item.card.id] : []))
  if (state.ready) state.ready = state.ready.filter(id => liveTable.has(id))
  if (state.marked) {
    for (const id of Object.keys(state.marked)) if (!liveTable.has(id)) delete state.marked[id]
  }
  if (state.deathtouched) {
    state.deathtouched = state.deathtouched.filter(id => liveTable.has(id))
    if (!state.deathtouched.length) delete state.deathtouched
  }
  if (state.effects) {
    state.effects = state.effects.filter(e => liveTable.has(e.targetCardId))
    if (!state.effects.length) delete state.effects
  }
  if (state.preventions) {
    state.preventions = state.preventions.filter(p => p.target.kind === 'player' ? state.order.includes(p.target.seat) : liveTable.has(p.target.cardId))
    if (!state.preventions.length) delete state.preventions
  }
  if (state.pendingEvents) {
    state.pendingEvents = state.pendingEvents.filter(ev => ev.kind === 'die'
      ? liveTable.has(ev.cardId)
      : (ev.target.kind === 'player' ? state.order.includes(ev.target.seat) : liveTable.has(ev.target.cardId)))
    if (!state.pendingEvents.length) delete state.pendingEvents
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
  refreshDamageDetails(s, table)
  commander.prune(s, losers)
  planechase.onAfterEliminate(s, losers)
  refreshBoard(s)

  const restorePriority = () => {
    if (oldTeams && nextTeams && prevPriorityTeam >= 0) {
      const sameSurv = oldTeams[prevPriorityTeam].find(seat => surviving.includes(seat))
      if (sameSurv !== undefined) {
        state.priority = teams.primary(state, sameSurv)
        if (state.teamPassed) {
          state.teamPassed = state.teamPassed.filter(seat => teams.teamOf(state, state.priority!).includes(seat))
          if (!state.teamPassed.length || teams.pendingPrioritySeats(state).length === 0) delete state.teamPassed
        }
        return
      }
      for (let i = 1; i <= oldTeams.length; i++) {
        const cand = oldTeams[(prevPriorityTeam + i) % oldTeams.length].find(seat => surviving.includes(seat))
        if (cand !== undefined) {
          state.priority = teams.primary(state, cand)
          delete state.teamPassed
          return
        }
      }
    }
    if (state.priority !== undefined && losers.includes(state.priority)) {
      state.priority = nextAfter(oldOrder, state.priority, surviving)
    } else if (state.priority === undefined) {
      state.priority = state.order[0]
    }
  }

  if (!fromConcede) {
    restorePriority()
    return
  }

  const about = () => table.name(losers[0])
  const settleAt = (place: string) => {
    state.at = place
    gate.settle(state, s, table.trace, about)
  }
  switch (state.at) {
    case 'priority':
      restorePriority()
      settleAt('state')
      break
    case 'pay': {
      const caster = state.payment!.caster
      if (losers.includes(caster)) {
        delete state.payment
        restorePriority()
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
      } else if (!combat.split(s, damageStep(state.current))) {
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
    case 'triggerTarget':
      if (state.priority !== undefined && losers.includes(state.priority)) {
        state.priority = nextAfter(oldOrder, state.priority, surviving)
      }
      if (state.triggerDraft) {
        const needed = state.triggerDraft.trigger.targetsNeeded ?? []
        if (state.triggerDraft.targets.some((ref, i) => !isTargetLegal(s, ref, needed[i]))) delete state.triggerDraft
      }
      settleAt('triggers')
      break
    case 'eventReplace':
      if (state.priority !== undefined && losers.includes(state.priority)) {
        state.priority = nextAfter(oldOrder, state.priority, surviving)
      }
      drainEvents(s)
      settleAt('state')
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
  let phenomSteps = 0
  for (;;) {
    if (state.triggers) {
      state.triggers = state.triggers.filter(t => state.order.includes(t.controller))
      if (!state.triggers.length) delete state.triggers
    }
    if (state.pendingEvents?.length) {
      drainEvents(s)
      if (replacements.waiting(s)) {
        state.priority ??= state.order[0]
        return
      }
    }
    const damaged = commander.damageLosses(s)
    const poisonLimit = s.rules.poisonLoss ?? 10
    const losses = state.order.flatMap(seat => {
      const reasons = []
      if (table.stat(seat, 'Life') <= 0) reasons.push('has no life remaining')
      if (table.hasStat('Poison') && table.stat(seat, 'Poison') >= poisonLimit) reasons.push('has lethal poison counters')
      if (state.failedDraws?.includes(seat)) reasons.push('cannot draw from an empty library')
      for (const d of damaged) if (d.seat === seat) reasons.push(d.reason)
      return reasons.length ? [{ seat, reason: reasons.join(' and ') }] : []
    })
    const board = deriveBoard(s)
    const field = state.order.flatMap(seat => creatures(s, seat))
    // CR 704.5f (nonpositive toughness ignores indestructible), CR 704.5g–h & 702.12b (indestructible ignores lethal/deathtouch).
    const zeroToughness = field.filter(c => c.toughness <= 0)
    const destroyed = field.filter(c =>
      c.toughness > 0
      && !c.keywords.includes('indestructible')
      && ((state.marked?.[c.id] ?? 0) >= c.toughness || !!state.deathtouched?.includes(c.id)),
    )
    const dead = [...zeroToughness, ...destroyed]
    delete state.failedDraws
    delete state.deathtouched

    if (!dead.length && !losses.length) {
      if (phenomSteps < 20 && planechase.checkPhenomenonSBA(s)) {
        phenomSteps++
        state.priority ??= state.order[0]
        continue
      }
      if (archenemy.checkSchemeSBA(s)) {
        state.priority ??= state.order[0]
        continue
      }
      commander.forget(s)
      refreshBoard(s)
      refreshDamageDetails(s, table)
      return
    }

    if (dead.length) {
      const zeroIds = new Set(zeroToughness.map(c => c.id))
      const dieEvents: replacements.DieEvent[] = dead.map(c => ({
        kind: 'die',
        cardId: c.id,
        owner: c.card.owner,
        controller: c.card.holder,
        reason: zeroIds.has(c.id)
          ? 'nonpositive toughness'
          : ((state.marked?.[c.id] ?? 0) >= c.toughness ? 'lethal damage' : 'deathtouch'),
        applied: [],
      }))
      const hasChoice = dieEvents.some(ev => replacements.candidates(s, ev).length >= 2)
      if (hasChoice) {
        ;(state.pendingEvents ??= []).push(...dieEvents)
        if (losses.length) {
          for (const { seat, reason } of losses) table.say(seat, reason)
          eliminate(s, losses.map(l => l.seat), false)
          if (state.winner !== undefined) return
        }
        state.priority ??= state.order[0]
        return
      }
      const unreplaced = dieEvents.filter(ev => replacements.candidates(s, ev).length === 0)
      const replaced = dieEvents.filter(ev => replacements.candidates(s, ev).length === 1)
      // CR 603.10a: collect dies triggers for all unreplaced dying creatures before removing any of them.
      for (const ev of unreplaced) {
        collectTriggers(s, 'dies', ev.cardId, !!board.get(ev.cardId)?.isCreature, board)
        const card = table.tableCards().find(c => c.id === ev.cardId)
        if (card) table.say(card.holder, `— ${board.get(ev.cardId)?.label ?? table.print(card).name} dies from ${ev.reason}`)
      }
      const buryCards = unreplaced.flatMap(ev => {
        const card = table.tableCards().find(c => c.id === ev.cardId)
        return card ? [card] : []
      })
      if (buryCards.length) {
        table.bury(buryCards)
        for (const ev of unreplaced) cleanupBattlefieldCard(s, ev.cardId)
      }
      for (const ev of replaced) {
        const cands = replacements.candidates(s, ev)
        if (cands.length === 1) replacements.applyCandidate(s, ev, cands[0].id)
        commitDie(s, ev, ev.replaced)
      }
      if (commander.replacement(s)) {
        state.priority ??= state.order[0]
        return
      }
    }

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
  const { cardId, leftBattlefield } = commander.replace(s, toCommand)
  if (!leftBattlefield) return
  cleanupBattlefieldCard(s, cardId)
}

const cleanup = { name: 'remove marked damage and end-of-turn effects (514.2)', run({ state }: Subject) {
  delete state.marked
  delete state.deathtouched
  delete state.details
  delete state.preventions
  if (state.effects) {
    state.effects = state.effects.filter(e => e.until !== 'endOfTurn')
    if (!state.effects.length) delete state.effects
  }
} }

const discardingSeat = (s: Subject) => teams.activeSeats(s.state).find(seat => s.table.hand(seat).length > 7)
const excess = (s: Subject) => {
  const seat = discardingSeat(s)
  return seat === undefined ? 0 : Math.max(0, s.table.hand(seat).length - 7)
}
const guard = (name: string, test: (s: Subject) => boolean): Guard<Subject> => ({ name, why: s => test(s) ? null : name })
const live = guard('the game continues', s => s.state.winner === undefined)
const give = { name: 'give the active player priority (117.3a–b, 800.4j, 805.5)', run({ state }: Subject) { state.priority = state.order[0]; delete state.teamPassed } }
const complete = { name: 'advance to the next step (500–514)', run: advance }

const gate = new Gate<Subject>('Magic turns and priority (CR 117, 405, 500–514, 603.3b, 613, 616, 800, 802, 805, 810, 901, 903, 904)', 'enter', [
  { id: 'enter', kind: 'pass', title: 'Check turn-based actions' },
  { id: 'priority', kind: 'ask', title: 'Priority', text: ({ state }) => {
    const last = state.passes === teams.passLimit(state) - 1
    if (state.stack?.length) return last ? 'Pass to resolve the top spell.' : 'You have priority. The stack is shown in order of casting.'
    return last ? 'Everyone else passed. Pass to finish this step or phase.' : 'The stack is empty. You have priority.'
  }, choices: s => actions(s, teams.isActiveSeat(s.state, s.actor ?? s.state.priority!) && !s.state.stack?.length && ['precombat', 'postcombat'].includes(s.state.current)) },
  { id: 'pay', kind: 'ask', title: 'Pay for the spell', text: paymentText, choices: paymentChoices },
  { id: 'check', kind: 'pass', title: 'Count consecutive passes' },
  { id: 'declare', kind: 'ask', title: 'Declare attackers', text: combat.attackText, choices: combat.attackChoices },
  { id: 'block', kind: 'ask', title: 'Declare blockers', text: combat.blockText, choices: combat.blockChoices },
  { id: 'split', kind: 'ask', title: 'Assign combat damage', text: s => combat.damageText(s, damageStep(s.state.current)), choices: s => combat.damageChoices(s, damageStep(s.state.current)) },
  { id: 'state', kind: 'pass', title: 'Check state-based actions' },
  { id: 'result', kind: 'pass', title: 'Check game result' },
  { id: 'triggers', kind: 'pass', title: 'Put waiting triggers on the stack' },
  { id: 'trigger', kind: 'ask', title: 'Order triggered abilities', text: () => 'Choose which triggered ability to put on the stack next.',
    choices: s => pendingGroup(s)!.items.map((t, value) => ({ port: 'stack', value, label: t.name })) },
  { id: 'triggerTarget', kind: 'ask', title: 'Choose trigger target', text: triggerTargetText, choices: triggerTargetChoices },
  { id: 'eventReplace', kind: 'ask', title: 'Replacement effect', text: replacements.choiceText, choices: replacements.choices },
  { id: 'commander', kind: 'ask', title: 'Commander', text: commander.choiceText, choices: commander.choices },
  { id: 'replace', kind: 'ask', title: 'Commander replacement', text: commander.replaceText, choices: commander.replaceChoices },
  { id: 'discard', kind: 'ask', title: 'Cleanup', text: s => `Discard ${excess(s)} to keep seven cards.`,
    choices: () => [{ port: 'discard', label: 'Discard' }] },
  { id: 'over', kind: 'end', title: 'Game over' },
], [
  { from: 'state', port: 'on', to: 'eventReplace', when: [live, guard('a replacement or prevention choice is pending (616.1)', s => !!replacements.waiting(s))] },
  { from: 'state', port: 'on', to: 'replace', when: [live, guard('a commander would go to hand or library (903.9b)', s => !replacements.waiting(s) && !!commander.replacement(s))] },
  { from: 'state', port: 'on', to: 'result', when: [guard('no event or commander replacement is pending', s => !replacements.waiting(s) && !commander.replacement(s))], then: [{ name: 'apply simultaneous losses and deaths until stable (704.3, 104.4a)', run: checkState }] },
  { from: 'eventReplace', port: 'apply', to: 'state', then: [{ name: 'apply the chosen replacement effect (616.1)', run: s => { replacements.applyChoice(s); drainEvents(s) } }] },
  { from: 'replace', port: 'command', to: 'state', then: [{ name: 'put the commander into the command zone instead (903.9b)', run: s => applyReplace(s, true) }] },
  { from: 'replace', port: 'proceed', to: 'state', then: [{ name: 'put the commander into hand or library (903.9b)', run: s => applyReplace(s, false) }] },
  { from: 'result', port: 'on', to: 'over', when: [guard('the game has ended', s => s.state.winner !== undefined)] },
  { from: 'result', port: 'on', to: 'eventReplace', when: [live, guard('a death replacement choice is pending (616.1)', s => !!replacements.waiting(s))] },
  { from: 'result', port: 'on', to: 'replace', when: [live, guard('a commander would go to hand or library (903.9b)', s => !replacements.waiting(s) && !!commander.replacement(s))] },
  { from: 'result', port: 'on', to: 'commander', when: [live, guard('an owner may move a commander to the command zone (903.9a)', s => !replacements.waiting(s) && !commander.replacement(s) && !!commander.waiting(s))] },
  { from: 'commander', port: 'command', to: 'state', then: [{ name: 'move the commander to the command zone (903.9a)', run: s => commander.choose(s, true) }] },
  { from: 'commander', port: 'stay', to: 'state', then: [{ name: 'leave the commander where it is (903.9a)', run: s => commander.choose(s, false) }] },
  { from: 'result', port: 'on', to: 'triggers', when: [live, guard('no replacement or commander choice is waiting', s => !replacements.waiting(s) && !commander.replacement(s) && !commander.waiting(s)), guard('triggered abilities are waiting (603.3b)', s => !!pendingGroup(s) || !!s.state.triggerDraft)] },
  { from: 'result', port: 'on', to: 'priority', when: [live, guard('a player receives priority', s => !replacements.waiting(s) && !commander.replacement(s) && !commander.waiting(s) && !pendingGroup(s) && !s.state.triggerDraft && s.state.priority !== undefined)] },
  { from: 'result', port: 'on', to: 'enter', when: [live, guard('cleanup needs no priority', s => !replacements.waiting(s) && !commander.replacement(s) && !commander.waiting(s) && !pendingGroup(s) && !s.state.triggerDraft && s.state.priority === undefined)], then: [complete] },
  { from: 'triggers', port: 'on', to: 'triggerTarget', when: [guard('a triggered ability needs targets (603.3d)', s => !!s.state.triggerDraft)] },
  { from: 'triggers', port: 'on', to: 'triggers', when: [guard('one triggered ability is next (603.3b)', s => !s.state.triggerDraft && pendingGroup(s)?.items.length === 1)],
    then: [{ name: 'put triggered ability on the stack (603.3b)', run: s => beginTrigger(s, pendingGroup(s)!.items[0]) }] },
  { from: 'triggers', port: 'on', to: 'trigger', when: [guard('multiple triggered abilities need ordering (603.3b)', s => !s.state.triggerDraft && (pendingGroup(s)?.items.length ?? 0) > 1)] },
  { from: 'triggers', port: 'on', to: 'state', when: [guard('no triggered abilities remain', s => !s.state.triggerDraft && !pendingGroup(s))] },
  { from: 'trigger', port: 'stack', to: 'triggers', then: [{ name: 'put chosen triggered ability on the stack (603.3b)', run: s => beginTrigger(s, pendingGroup(s)!.items[s.value!]) }] },
  { from: 'triggerTarget', port: 'target', to: 'triggers', then: [{ name: 'choose target for triggered ability (603.3d)', run: chooseTriggerTarget }] },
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
  { from: 'enter', port: 'on', to: 'split', when: [live, guard('damage needs dividing', s => isDamageStep(s.state.current) && !!combat.split(s, damageStep(s.state.current)))] },
  { from: 'split', port: 'point', to: 'enter', then: [{ name: 'assign one point', run: s => combat.allocate(s, false, damageStep(s.state.current)) }] },
  { from: 'split', port: 'rest', to: 'enter', then: [{ name: 'assign remaining power', run: s => combat.allocate(s, true, damageStep(s.state.current)) }] },
  { from: 'enter', port: 'on', to: 'state', when: [live, guard('all damage assigned', s => isDamageStep(s.state.current) && !combat.split(s, damageStep(s.state.current)))],
    then: [{ name: 'deal damage simultaneously through replacements (510, 616, 903.10a)', run: s => {
      const events = combat.deal(s, damageStep(s.state.current))
      if (events.length) {
        ;(s.state.pendingEvents ??= []).push(...events)
        drainEvents(s)
      }
    } }, give] },
  { from: 'declare', port: 'none', to: 'state', then: [{ name: 'skip blockers and damage after this window (508.8)', run: s => s.table.say(s.state.active!, 'declares no attackers') }, give] },
  { from: 'enter', port: 'on', to: 'discard', when: [live, guard('cleanup requires a discard', s => s.state.current === 'cleanup' && excess(s) > 0)] },
  { from: 'discard', port: 'discard', to: 'enter', then: [{ name: 'discard down to seven (514.1)', run: s => s.table.discard(discardingSeat(s)!, s.ids!) }] },
  { from: 'enter', port: 'on', to: 'state', when: [live, guard('cleanup needs no discard', s => s.state.current === 'cleanup' && !excess(s))], then: [cleanup] },
  { from: 'enter', port: 'on', to: 'state', when: [live, guard('an ordinary priority window begins', s => !['attackers', 'blockers', 'firstDamage', 'damage', 'cleanup'].includes(s.state.current))], then: [give] },
  { from: 'priority', port: 'land', to: 'state', then: [{ name: 'play a land without using the stack (305.1)', run: playLand }] },
  { from: 'priority', port: 'tap', to: 'state', then: [{ name: 'resolve a mana ability immediately (605)', run: tap }] },
  { from: 'priority', port: 'command', to: 'pay', then: [{ name: 'propose a commander from the command zone with tax (601.2, 903.8)', run: proposeCommander }] },
  { from: 'priority', port: 'planarDie', to: 'state', when: [guard('planar die roll is free (901.9)', s => planechase.dieCost(s, s.actor ?? s.state.priority!) === 0)],
    then: [{ name: 'roll the planar die as a special action (901.9)', run: s => planechase.rollDie(s, s.actor ?? s.state.priority!) }] },
  { from: 'priority', port: 'planarDie', to: 'pay', when: [guard('planar die roll costs mana (901.9)', s => planechase.dieCost(s, s.actor ?? s.state.priority!) > 0)],
    then: [{ name: 'pay to roll the planar die (901.9)', run: proposePlanarDie }] },
  { from: 'priority', port: 'cast', to: 'pay', then: [{ name: 'propose a spell and lock its cost (601.2)', run: propose }] },
  { from: 'pay', port: 'target', to: 'pay', then: [{ name: 'choose a target for the spell (601.2c)', run: chooseTarget }] },
  { from: 'pay', port: 'spend', to: 'pay', then: [{ name: 'reserve a mana source', run: reserve }] },
  { from: 'pay', port: 'cancel', to: 'state', then: [{ name: 'abandon the uncommitted proposal', run: endPayment }] },
  { from: 'pay', port: 'confirm', to: 'state', then: [{ name: 'pay and cast the spell (601.2h–i)', run: commit }] },
  { from: 'priority', port: 'pass', to: 'check', then: [{ name: 'record the pass (117.3d, 805.5b)', run: s => teams.recordPass(s.state, s.actor ?? s.state.priority!) }] },
  { from: 'check', port: 'on', to: 'state', when: [guard('a teammate still has priority (805.5)', s => !!s.state.teamPassed?.length)] },
  { from: 'check', port: 'on', to: 'state', when: [guard('another player or team can respond', s => !s.state.teamPassed?.length && s.state.passes < teams.passLimit(s.state))],
    then: [{ name: 'offer priority in turn order', run({ state }) { state.priority = teams.nextPriority(state); delete state.teamPassed } }] },
  { from: 'check', port: 'on', to: 'state', when: [guard('everyone passed with a spell pending', s => !s.state.teamPassed?.length && s.state.passes === teams.passLimit(s.state) && !!s.state.stack?.length)],
    then: [{ name: 'resolve one spell (117.4)', run: s => resolve(s, resolveHooks) }, give] },
  { from: 'check', port: 'on', to: 'enter', when: [guard('everyone passed on an empty stack (117.4)', s => !s.state.teamPassed?.length && s.state.passes === teams.passLimit(s.state) && !s.state.stack?.length)],
    then: [{ name: 'clear priority', run({ state }) { state.passes = 0; delete state.priority; delete state.teamPassed } },
      { name: 'advance or repeat cleanup (514.3a)', run: s => s.state.current === 'cleanup' ? enter(s, 'cleanup') : advance(s) }] },
])

export const turns: TurnRules = {
  gate, manualStackSlot: 'spell', exileZone: 'Exiled',
  begin(c, table, starter, step) {
    const rules = c as MagicConfiguration
    let order: number[], active: number, stateTeams: number[][] | undefined
    if (rules.teams?.length) {
      const ti = rules.teams.findIndex(t => t.includes(starter))
      const idx = ti >= 0 ? ti : 0
      stateTeams = [...rules.teams.slice(idx), ...rules.teams.slice(0, idx)].map(t => [...t])
      order = stateTeams.flat()
      active = stateTeams[0][0]
    } else {
      const ring = clockwise(c.seats), at = ring.indexOf(starter)
      order = [...ring.slice(at), ...ring.slice(0, at)]
      active = starter
    }
    const state: State = { ...gate.begin(), step, current: 'untap', label: '', active, number: 0, passes: 0, order, ...(stateTeams ? { teams: stateTeams } : {}) }
    c.turns = state
    commander.designate(state, (c as { commanders?: DesignatedCard[] }).commanders)
    const s = subject(c, table)
    planechase.init(s)
    archenemy.init(s)
    beginTurn(s)
    gate.settle(state, s, table.trace, () => table.name(active))
    refreshBoard(s)
  },
  ask(c, table, viewer) {
    const s = subject(c, table), { state } = s, place = gate.place(state)
    if (place.kind !== 'ask') return null
    if (place.id === 'priority' && state.teams?.length) {
      const pending = teams.pendingPrioritySeats(state)
      if (viewer === null || !pending.includes(viewer)) return { card: null, waiting: pending.map(table.name), question: null }
      return { card: null, waiting: [], question: {
        step: state.step, title: state.label, text: place.text(s), choices: place.choices({ ...s, actor: viewer }),
      } }
    }
    const seat = place.id === 'block' ? state.defenders![0]
      : place.id === 'pay' ? state.payment!.caster
      : place.id === 'trigger' ? pendingGroup(s)!.seat
      : place.id === 'triggerTarget' ? state.triggerDraft!.trigger.controller
      : place.id === 'eventReplace' ? replacements.waiting(s)!.seat
      : place.id === 'commander' ? commander.waiting(s)!.owner
      : place.id === 'replace' ? commander.replacement(s)!.commander.owner
      : place.id === 'discard' ? discardingSeat(s)!
      : place.id === 'priority' ? state.priority!
      : state.active!
    if (viewer !== seat) return { card: null, waiting: [table.name(seat)], question: null }
    return { card: null, waiting: [], question: {
      step: state.step, title: place.id === 'priority' ? state.label : place.title, text: place.text(s), choices: place.choices({ ...s, actor: seat }),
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
    if (gate.take(s.state, answer.port, { ...s, ids, value: answer.value, actor: seat }, table.trace, about)) return false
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
