import { randomUUID } from 'node:crypto'
import type { GameCard } from '../../server/game.ts'
import type { StackItem, TurnState, TurnTable } from '../../server/rules/formats.ts'
import type { Choice } from '../../server/rules/gate.ts'
import type { ArchenemyState } from './archenemy.ts'
import * as commander from './commander.ts'
import { type ContinuousEffect, deriveBoard } from './layers.ts'
import * as planechase from './planechase.ts'
import type { DamageEvent, DieEvent, EventTarget, PendingEvent, PreventionShield } from './replacements.ts'
import * as teams from './teams.ts'
import { basicManaOf, type Instruction, type Keyword, readCard, type TargetSpec, targetsOf } from './text.ts'

export type TargetRef = EventTarget

export interface PendingTrigger {
  id: string
  name: string
  controller: number
  source?: string
  /** True for the second group of CR 603.3b (triggers of other abilities triggering). */
  meta?: boolean
  effects?: Instruction[]
  targetsNeeded?: TargetSpec[]
  planeswalk?: true
  phenomenon?: true
  scheme?: true
}

export interface TriggerDraft {
  trigger: PendingTrigger
  targets: TargetRef[]
}

export function creatures(s: { state: Casting; table: TurnTable }, seat: number) {
  const board = deriveBoard(s)
  return s.table.field(seat).flatMap(card => {
    const p = board.get(card.id)
    if (!p || !p.isCreature) return []
    return [{ card, id: card.id, power: p.power, toughness: p.toughness, keywords: p.keywords, label: p.label }]
  })
}

interface Unit { mana: string; source?: string }
/** A private draft. Until confirmation, targets, tapping, spending and zone changes are only proposed. */
interface Payment {
  caster: number
  card?: string
  special?: 'planarDie'
  cost: string[]
  paid: Unit[]
  /** Cast from the command zone, with this much commander tax included in `cost` (903.8). */
  tax?: number
  targetsNeeded?: TargetSpec[]
  targets?: TargetRef[]
}

export interface Casting extends TurnState, commander.Commanders {
  order: number[]
  teams?: number[][]
  teamPassed?: number[]
  active: number | null
  landPlayed?: boolean
  landsPlayed?: number[]
  payment?: Payment
  failedDraws?: number[]
  effects?: ContinuousEffect[]
  preventions?: PreventionShield[]
  pendingEvents?: PendingEvent[]
  deathtouched?: string[]
  marked?: Record<string, number>
  details?: string[]
  triggers?: PendingTrigger[]
  triggerDraft?: TriggerDraft
  timestamp?: number
  planechase?: planechase.PlanechaseState
  archenemy?: ArchenemyState
}

export interface CastSubject {
  state: Casting
  table: TurnTable
  rules: { commanderTax: number; commanderDamage: number | null; sharedLife?: boolean; planarDecks?: boolean; schemeOwner?: number }
  value?: number
  actor?: number
}

const actingSeat = (s: CastSubject) => s.actor ?? s.state.priority!
const hasPlayedLand = (state: Casting, seat: number) =>
  !!state.landsPlayed?.includes(seat) || (!state.teams?.length && !!state.landPlayed)

export interface ResolveHooks {
  drain(s: CastSubject): void
  onPermanentEntered(s: CastSubject, card: GameCard): void
  onLeaveBattlefield(s: CastSubject, cardId: string): void
  onPlaneswalk?(s: CastSubject): void
}

export const nextTimestamp = (state: Casting) => state.timestamp = (state.timestamp ?? 0) + 1

function resources({ state, table }: CastSubject, seat: number): Unit[] {
  const units: Unit[] = (state.mana?.[seat] ?? []).map(mana => ({ mana }))
  for (const card of table.field(seat)) {
    const mana = basicManaOf(table.print(card))
    if (!card.turn && mana) units.push({ mana, source: card.id })
  }
  for (const used of state.payment?.paid ?? []) {
    const at = units.findIndex(u => u.source === used.source && u.mana === used.mana)
    if (at < 0) throw new Error('Reserved mana is no longer available')
    units.splice(at, 1)
  }
  return units
}

function canPay(cost: string[], units: Unit[]) {
  const available = units.map(u => u.mana)
  if (available.length < cost.length) return false
  for (const symbol of cost) {
    if (symbol === '*') continue
    const i = available.indexOf(symbol)
    if (i < 0) return false
    available.splice(i, 1)
  }
  return true
}

export function legalTargets(s: CastSubject, spec: TargetSpec): TargetRef[] {
  const out: TargetRef[] = []
  if (spec === 'creature' || spec === 'any') {
    for (const seat of s.state.order) {
      for (const c of creatures(s, seat)) {
        out.push({ kind: 'creature', cardId: c.id, gen: typeof c.card.ext?.gen === 'number' ? c.card.ext.gen : 0 })
      }
    }
  }
  if (spec === 'player' || spec === 'any') {
    for (const seat of s.state.order) out.push({ kind: 'player', seat })
  }
  return out
}

export function isTargetLegal(s: CastSubject, ref: TargetRef | undefined, spec: TargetSpec | undefined): boolean {
  if (!ref || !spec) return false
  if (ref.kind === 'player') {
    return (spec === 'player' || spec === 'any') && s.state.order.includes(ref.seat)
  }
  if (spec !== 'creature' && spec !== 'any') return false
  const perm = deriveBoard(s).get(ref.cardId)
  return !!perm && perm.isCreature && perm.gen === ref.gen
}

export function targetLabel(s: CastSubject, ref: TargetRef): string {
  if (ref.kind === 'player') return s.table.name(ref.seat)
  const perm = deriveBoard(s).get(ref.cardId)
  return perm ? `${s.table.name(perm.controller)} · ${perm.label}` : 'a creature'
}

// Equal sources are interchangeable in the supported subset. Keep each prompt small.
function distinct(choices: Choice[]) {
  const labels = new Set<string>()
  return choices.filter(c => {
    if (labels.has(c.label)) return false
    labels.add(c.label)
    return true
  })
}

const formatCost = (p: ReturnType<TurnTable['print']>) => (p.fields.Cost ?? p.fields.cost ?? '').trim()

export function actions(s: CastSubject, main: boolean): Choice[] {
  const { state, table } = s, seat = actingSeat(s)
  const choices: Choice[] = [{ port: 'pass', label: 'Pass priority' }]
  const available = resources(s, seat)
  table.field(seat).forEach((card, value) => {
    const p = table.print(card), mana = basicManaOf(p)
    if (mana && !card.turn) choices.push({ port: 'tap', value, label: `Tap ${p.name} for {${mana}}` })
  })
  table.hand(seat).forEach((card, value) => {
    const p = table.print(card), parsed = readCard(p)
    if (!parsed.ok) return
    if (parsed.category === 'land') {
      if (main && !hasPlayedLand(state, seat)) choices.push({ port: 'land', value, label: `Play ${p.name}` })
      return
    }
    if (!main && parsed.category !== 'instant') return
    if (!parsed.cost || !canPay(parsed.cost, available)) return
    if (!parsed.targetsNeeded.every(spec => legalTargets(s, spec).length > 0)) return
    choices.push({ port: 'cast', value, label: `Cast ${p.name} ${formatCost(p)}` })
  })
  commander.castable(s, seat).forEach((card, value) => {
    const p = table.print(card), parsed = readCard(p), tax = commander.tax(s, seat, card)
    if (!parsed.ok || parsed.category === 'land' || !parsed.cost) return
    if (!main && parsed.category !== 'instant') return
    if (!parsed.targetsNeeded.every(spec => legalTargets(s, spec).length > 0)) return
    if (canPay([...parsed.cost, ...Array<string>(tax).fill('*')], available)) {
      choices.push({ port: 'command', value, label: `Cast ${p.name} from the command zone ${formatCost(p)}${tax ? ` plus {${tax}} tax` : ''}` })
    }
  })
  if (planechase.canRollDie(s, seat, main)) {
    const cost = planechase.dieCost(s, seat)
    if (cost === 0 || canPay(Array<string>(cost).fill('*'), available)) {
      choices.push({ port: 'planarDie', label: `Roll the planar die ({${cost}})` })
    }
  }
  return distinct(choices)
}

export function playLand(s: CastSubject) {
  const { state, table, value } = s, seat = actingSeat(s), card = table.hand(seat)[value!]
  table.playPermanent(card)
  if (state.teams?.length) (state.landsPlayed ??= []).push(seat)
  else state.landPlayed = true
  delete state.teamPassed
  state.passes = 0
  state.priority = teams.primary(state, seat)
  table.say(seat, `plays ${table.print(card).name}`)
}

export function tap(s: CastSubject) {
  const { state, table, value } = s, seat = actingSeat(s), card = table.field(seat)[value!], p = table.print(card), mana = basicManaOf(p)!
  table.tap(card)
  const pools = state.mana ??= {}
  ;(pools[seat] ??= []).push(mana)
  delete state.teamPassed
  state.passes = 0
  state.priority = teams.primary(state, seat)
  table.say(seat, `taps ${p.name} for {${mana}}`)
}

export function propose(s: CastSubject) {
  const { state, table, value } = s, caster = actingSeat(s), card = table.hand(caster)[value!], parsed = readCard(table.print(card))
  if (!parsed.ok || !parsed.cost) throw new Error('Spell is not castable')
  state.payment = {
    caster, card: card.id, cost: parsed.cost, paid: [],
    ...(parsed.targetsNeeded.length ? { targetsNeeded: parsed.targetsNeeded, targets: [] } : {}),
  }
  delete state.priority
}

/** The tax is locked in with the rest of the cost (601.2f). */
export function proposeCommander(s: CastSubject) {
  const { state, table, value } = s, caster = actingSeat(s), card = commander.castable(s, caster)[value!]
  const parsed = readCard(table.print(card)), tax = commander.tax(s, caster, card)
  if (!parsed.ok || !parsed.cost) throw new Error('Commander is not castable')
  state.payment = {
    caster, card: card.id,
    cost: [...parsed.cost, ...Array<string>(tax).fill('*')], paid: [], tax,
    ...(parsed.targetsNeeded.length ? { targetsNeeded: parsed.targetsNeeded, targets: [] } : {}),
  }
  delete state.priority
}

export function proposePlanarDie(s: CastSubject) {
  const caster = actingSeat(s), cost = planechase.dieCost(s, caster)
  s.state.payment = { caster, special: 'planarDie', cost: Array<string>(cost).fill('*'), paid: [] }
  delete s.state.priority
}

function candidate(s: CastSubject) {
  const { caster, card, tax, special } = s.state.payment!
  if (special === 'planarDie') return undefined
  return (tax === undefined ? s.table.hand(caster) : commander.castable(s, caster)).find(c => c.id === card)
}
const proposed = (s: CastSubject) => candidate(s)!

const needsTarget = (draft: Payment) => (draft.targets?.length ?? 0) < (draft.targetsNeeded?.length ?? 0)

export function paymentText(s: CastSubject) {
  const draft = s.state.payment!
  if (draft.special === 'planarDie') {
    const remaining = draft.cost.slice(draft.paid.length).map(() => '{1}').join('')
    const selected = draft.paid.map(u => `{${u.mana}}`).join('')
    return `Roll the planar die (${draft.cost.length ? `{${draft.cost.length}}` : '{0}'}). ${selected ? `Selected ${selected}. ` : ''}${remaining ? `Still needed ${remaining}.` : 'Ready to roll.'}`
  }
  const p = s.table.print(proposed(s))
  if (needsTarget(draft)) {
    const idx = draft.targets?.length ?? 0, spec = draft.targetsNeeded![idx]
    const what = spec === 'any' ? 'any target' : spec === 'creature' ? 'a creature' : 'a player'
    return `Choose ${what} for ${p.name}.`
  }
  const { cost, paid } = draft
  const remaining = cost.slice(paid.length).map(x => x === '*' ? '{1}' : `{${x}}`).join('')
  const selected = paid.map(u => `{${u.mana}}`).join('')
  const tax = draft.tax ? ` plus {${draft.tax}} commander tax` : ''
  const chosen = draft.targets?.length ? ` Target: ${draft.targets.map(r => targetLabel(s, r)).join(', ')}.` : ''
  return `${p.name} ${formatCost(p)}${tax}.${chosen} ${selected ? `Selected ${selected}. ` : ''}${remaining ? `Still needed ${remaining}.` : 'Ready to cast.'}`
}

export function paymentChoices(s: CastSubject): Choice[] {
  const draft = s.state.payment!
  if (needsTarget(draft)) {
    const spec = draft.targetsNeeded![draft.targets?.length ?? 0]
    return [
      ...legalTargets(s, spec).map((ref, value) => ({ port: 'target', value, label: targetLabel(s, ref) })),
      { port: 'cancel', label: 'Cancel' },
    ]
  }
  const { caster, cost, paid } = draft, need = cost[paid.length]
  const choices: Choice[] = []
  if (!need) choices.push({ port: 'confirm', label: draft.special === 'planarDie' ? 'Roll planar die' : 'Cast spell' })
  else resources(s, caster).forEach(({ source, mana }, value) => {
    if (need !== '*' && mana !== need) return
    const land = source && s.table.field(caster).find(c => c.id === source)
    choices.push({ port: 'spend', value, label: land ? `Tap ${s.table.print(land).name} for {${mana}}` : `Use {${mana}} from pool` })
  })
  return [...distinct(choices), { port: 'cancel', label: 'Cancel' }]
}

export function chooseTarget(s: CastSubject) {
  const draft = s.state.payment!, idx = draft.targets?.length ?? 0
  const spec = draft.targetsNeeded![idx]
  ;(draft.targets ??= []).push(legalTargets(s, spec)[s.value!])
}

export function reserve(s: CastSubject) {
  const draft = s.state.payment!
  draft.paid.push(resources(s, draft.caster)[s.value!])
}

export function endPayment({ state }: CastSubject) {
  state.priority = teams.primary(state, state.payment!.caster)
  delete state.payment
}

export function commit(s: CastSubject) {
  const { state, table } = s, draft = state.payment!, { caster, paid, tax, special } = draft
  for (const { source, mana } of paid) {
    if (source) table.tap(table.field(caster).find(c => c.id === source)!)
    else {
      const pool = state.mana![caster]
      pool.splice(pool.indexOf(mana), 1)
    }
  }
  if (special === 'planarDie') {
    endPayment(s)
    planechase.rollDie(s, caster)
    return
  }
  const card = proposed(s)
  const p = table.print(card), parsed = readCard(p)
  const tgtText = draft.targets?.length ? ` targeting ${draft.targets.map(r => targetLabel(s, r)).join(', ')}` : ''
  table.cast(card)
  if (parsed.ok && parsed.category !== 'land') {
    const item = state.stack!.at(-1)!
    item.meta = {
      category: parsed.category,
      instructions: parsed.instructions,
      ...(draft.targets?.length ? { targets: draft.targets, targetsNeeded: draft.targetsNeeded } : {}),
      ...(parsed.keywords.includes('deathtouch') ? { sourceDeathtouch: true } : {}),
    }
  }
  delete state.teamPassed
  state.passes = 0
  table.say(caster, `casts ${p.name} ${formatCost(p)}${tax === undefined ? '' : ` from the command zone${tax ? ` with {${tax}} tax` : ''}`}${tgtText}`)
  // A completed cast counts even if the spell is later countered (903.8).
  if (tax !== undefined) commander.recordCast(s, caster, card)
  endPayment(s)
}

export function paymentValid(s: CastSubject) {
  const { state, table } = s, draft = state.payment
  if (!draft || (draft.special !== 'planarDie' && !candidate(s))) return false
  if (draft.targets && draft.targetsNeeded) {
    for (let i = 0; i < draft.targets.length; i++) {
      if (!isTargetLegal(s, draft.targets[i], draft.targetsNeeded[i])) return false
    }
  }
  if (needsTarget(draft)) {
    const spec = draft.targetsNeeded![draft.targets?.length ?? 0]
    if (!legalTargets(s, spec).length) return false
  }
  const units: Unit[] = (state.mana?.[draft.caster] ?? []).map(mana => ({ mana }))
  for (const card of table.field(draft.caster)) {
    const mana = basicManaOf(table.print(card))
    if (!card.turn && mana) units.push({ mana, source: card.id })
  }
  for (const used of draft.paid) {
    const at = units.findIndex(u => u.source === used.source && u.mana === used.mana)
    if (at < 0) return false
    units.splice(at, 1)
  }
  return true
}

export function collectTriggers(s: CastSubject, on: 'enters' | 'dies', subjectCardId: string, isCreature: boolean, board = deriveBoard(s)) {
  for (const seat of s.state.order) {
    for (const perm of board.values()) {
      if (perm.controller !== seat || !perm.triggers.length) continue
      for (const trig of perm.triggers) {
        if (trig.on !== on) continue
        const matches = trig.filter === 'self'
          ? perm.cardId === subjectCardId
          : trig.filter === 'creature'
            ? isCreature
            : trig.filter === 'another creature'
              ? isCreature && perm.cardId !== subjectCardId
              : isCreature
        if (!matches) continue
        const needed = targetsOf(trig.effects)
        ;(s.state.triggers ??= []).push({
          id: randomUUID(),
          name: `${perm.name} trigger`,
          controller: perm.controller,
          source: perm.cardId,
          effects: trig.effects,
          ...(needed.length ? { targetsNeeded: needed } : {}),
        })
      }
    }
  }
}

export function executeInstructions(
  s: CastSubject,
  item: StackItem,
  instructions: readonly Instruction[],
  targets: readonly TargetRef[],
  targetsNeeded: readonly TargetSpec[],
  hooks: ResolveHooks,
) {
  const { state, table } = s
  const sourceName = item.card ? table.print(item.card).name : (item.name ?? 'ability')
  const sourceDeathtouch = Boolean(item.meta?.sourceDeathtouch)
  let tIdx = 0
  for (const ins of instructions) {
    if (ins.do === 'damage') {
      const ref = targets[tIdx], spec = targetsNeeded[tIdx++]
      if (!isTargetLegal(s, ref, spec)) continue
      const ev: DamageEvent = {
        kind: 'damage',
        sourceId: item.source ?? item.card?.id,
        sourceName,
        sourceController: item.controller,
        sourceDeathtouch,
        target: ref,
        amount: ins.amount,
        applied: [],
      }
      ;(state.pendingEvents ??= []).push(ev)
    } else if (ins.do === 'modify') {
      const ref = targets[tIdx], spec = targetsNeeded[tIdx++]
      if (!isTargetLegal(s, ref, spec) || ref.kind !== 'creature') continue
      const effs = (state.effects ??= [])
      if (ins.loseAll || ins.grant?.length) {
        effs.push({
          id: randomUUID(), timestamp: nextTimestamp(state), until: 'endOfTurn',
          targetCardId: ref.cardId, targetGen: ref.gen, layer: 6,
          ...(ins.loseAll ? { loseAll: true } : {}),
          ...(ins.grant?.length ? { grant: ins.grant } : {}),
        })
      }
      if (ins.setBase) {
        effs.push({
          id: randomUUID(), timestamp: nextTimestamp(state), until: 'endOfTurn',
          targetCardId: ref.cardId, targetGen: ref.gen, layer: 7, sublayer: 'b',
          power: ins.setBase[0], toughness: ins.setBase[1],
        })
      }
      if (ins.power !== 0 || ins.toughness !== 0) {
        effs.push({
          id: randomUUID(), timestamp: nextTimestamp(state), until: 'endOfTurn',
          targetCardId: ref.cardId, targetGen: ref.gen, layer: 7, sublayer: 'c',
          power: ins.power, toughness: ins.toughness,
        })
      }
      if (ins.switchPT) {
        effs.push({
          id: randomUUID(), timestamp: nextTimestamp(state), until: 'endOfTurn',
          targetCardId: ref.cardId, targetGen: ref.gen, layer: 7, sublayer: 'd',
          switchPT: true,
        })
      }
    } else if (ins.do === 'destroy') {
      const ref = targets[tIdx], spec = targetsNeeded[tIdx++]
      if (!isTargetLegal(s, ref, spec) || ref.kind !== 'creature') continue
      const perm = deriveBoard(s).get(ref.cardId)
      if (!perm) continue
      if (perm.keywords.includes('indestructible')) {
        table.say(perm.controller, `— ${perm.name} is indestructible and is not destroyed`)
        continue
      }
      const ev: DieEvent = {
        kind: 'die', cardId: perm.cardId, owner: perm.owner, controller: perm.controller,
        reason: 'destroyed', applied: [],
      }
      ;(state.pendingEvents ??= []).push(ev)
    } else if (ins.do === 'bounce') {
      const ref = targets[tIdx], spec = targetsNeeded[tIdx++]
      if (!isTargetLegal(s, ref, spec) || ref.kind !== 'creature') continue
      const card = table.tableCards().find(c => c.id === ref.cardId)
      if (!card) continue
      if (commander.isCommander(s, card)) {
        ;(state.commanders!.pending ??= []).push({ commander: commander.commanderId(card)!, to: 'hand' })
      } else {
        table.toHand(card)
        hooks.onLeaveBattlefield(s, ref.cardId)
        table.say(card.owner, `returns ${table.print(card).name} to their hand`)
      }
    } else if (ins.do === 'poison') {
      const ref = targets[tIdx], spec = targetsNeeded[tIdx++]
      if (!isTargetLegal(s, ref, spec) || ref.kind !== 'player') continue
      const total = teams.adjustPoison(s, ref.seat, ins.amount)
      table.say(ref.seat, `gets ${ins.amount} poison counter${ins.amount === 1 ? '' : 's'} (total ${total})`)
    } else if (ins.do === 'gainLife' || ins.do === 'loseLife') {
      if (ins.who === 'eachOpponent') {
        const delta = ins.do === 'gainLife' ? ins.amount : -ins.amount
        for (const opp of teams.opponentsOf(state, item.controller)) {
          const life = teams.adjustLife(s, opp, delta)
          table.say(opp, `${delta >= 0 ? 'gains' : 'loses'} ${Math.abs(delta)} life and has ${life} life`)
        }
        continue
      }
      let seat: number
      if (ins.who === 'you') seat = item.controller
      else {
        const ref = targets[tIdx], spec = targetsNeeded[tIdx++]
        if (!isTargetLegal(s, ref, spec) || ref.kind !== 'player') continue
        seat = ref.seat
      }
      const delta = ins.do === 'gainLife' ? ins.amount : -ins.amount
      const life = teams.adjustLife(s, seat, delta)
      table.say(seat, `${delta >= 0 ? 'gains' : 'loses'} ${Math.abs(delta)} life and has ${life} life`)
    } else if (ins.do === 'draw') {
      if (ins.who === 'eachPlayer') {
        for (const seat of state.order) {
          for (let i = 0; i < ins.amount; i++) {
            if (!table.draw(seat)) (state.failedDraws ??= []).push(seat)
          }
        }
      } else {
        for (let i = 0; i < ins.amount; i++) {
          if (!table.draw(item.controller)) (state.failedDraws ??= []).push(item.controller)
        }
      }
    } else if (ins.do === 'prevent') {
      const ref = targets[tIdx], spec = targetsNeeded[tIdx++]
      if (!isTargetLegal(s, ref, spec)) continue
      ;(state.preventions ??= []).push({
        id: randomUUID(), until: 'endOfTurn', target: ref, remaining: ins.amount, label: `Prevent ${ins.amount} (${sourceName})`,
      })
    }
  }
  hooks.drain(s)
}

export function resolve(s: CastSubject, hooks: ResolveHooks) {
  const { state, table } = s
  const item = state.stack!.at(-1)!
  const name = item.card ? table.print(item.card).name : item.name ?? 'ability'
  const meta = item.meta as {
    category?: string
    instructions?: Instruction[]
    targets?: TargetRef[]
    targetsNeeded?: TargetSpec[]
  } | undefined

  const parsed = item.card ? readCard(table.print(item.card)) : undefined
  const category = meta?.category ?? (parsed?.ok ? parsed.category : undefined)
  const isPermanent = !!item.card && (category === 'creature' || category === 'enchantment')

  if (isPermanent) {
    const before = new Set(table.tableCards().map(c => c.id))
    table.resolve(true)
    const entered = table.tableCards().find(c => !before.has(c.id))
    if (entered) {
      entered.ext = { ...entered.ext, ts: nextTimestamp(state) }
      hooks.onPermanentEntered(s, entered)
    }
    table.say(item.controller, `resolves ${name}`)
    state.passes = 0
    return
  }

  const instructions = meta?.instructions ?? (parsed?.ok ? parsed.instructions : [])
  const targets = meta?.targets ?? []
  const targetsNeeded = meta?.targetsNeeded ?? []

  if (targets.length && targets.every((ref, i) => !isTargetLegal(s, ref, targetsNeeded[i]))) {
    table.resolve(false)
    table.say(item.controller, `${name} does not resolve because its target is illegal`)
    state.passes = 0
    return
  }

  // Snapshot before removing spell from stack so instructions still see item metadata.
  table.resolve(false)
  table.say(item.controller, `resolves ${name}`)
  if (item.meta?.planeswalk) {
    hooks.onPlaneswalk?.(s)
  } else if (instructions.length) {
    executeInstructions(s, item, instructions, targets, targetsNeeded, hooks)
  }
  state.passes = 0
}
