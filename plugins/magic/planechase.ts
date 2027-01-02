import { randomUUID } from 'node:crypto'
import { field } from '../../server/cardDb.ts'
import type { Print } from '../../server/game.ts'
import type { StackItem, TurnTable } from '../../server/rules/formats.ts'
import * as teams from './teams.ts'
import { type Instruction, magicGrammar, replaceSelf, type StaticModifier, stripReminder, targetsOf, type TargetSpec } from './text.ts'

export interface PlanechaseState {
  controller: number
  active?: { cardId: string; owner: number; name: string; phenomenon: boolean }
  communalOwner?: number
  rollsThisTurn: Record<number, number>
}

export interface PlanarTriggerSpec {
  on: 'planeswalkTo' | 'planeswalkAway' | 'chaos' | 'encounter'
  effects: Instruction[]
  text: string
}

export interface ParsedPlanarCard {
  name: string
  kind: 'plane' | 'phenomenon'
  triggers: PlanarTriggerSpec[]
  statics: StaticModifier[]
}

export const isPlane = (p: Print) => /^Plane\b/i.test(field(p, 'type').trim())
export const isPhenomenon = (p: Print) => /^Phenomenon\b/i.test(field(p, 'type').trim())
export const isPlanarCard = (p: Print) => isPlane(p) || isPhenomenon(p)

/** Parses supported triggers and static abilities on a Plane or Phenomenon card. */
export function readPlanarCard(p: Print): ParsedPlanarCard {
  const name = p.name.replace(/ \([^()]*\)$/, '')
  const kind = isPhenomenon(p) ? 'phenomenon' : 'plane'
  const triggers: PlanarTriggerSpec[] = []
  const statics: StaticModifier[] = []
  const rawText = stripReminder(field(p, 'text'))
  const clauses = rawText ? rawText.split('|').map(s => s.trim()).filter(Boolean) : []

  for (const original of clauses) {
    const normalized = replaceSelf(original, name)
    const parseEffect = (body: string): Instruction[] | undefined => {
      const cleaned = body.trim().replace(/\.?\s+then planeswalk\.?$/i, '').replace(/\.+$/, '').trim()
      const res = magicGrammar.read('effect', cleaned)
      return res.ok ? (res.value as Instruction[]) : undefined
    }
    let m: RegExpExecArray | null
    if ((m = /^when you planeswalk to ~,\s*(.+)$/i.exec(normalized))) {
      const effects = parseEffect(m[1])
      if (effects) triggers.push({ on: 'planeswalkTo', effects, text: original })
    } else if ((m = /^when you planeswalk away from ~,\s*(.+)$/i.exec(normalized))) {
      const effects = parseEffect(m[1])
      if (effects) triggers.push({ on: 'planeswalkAway', effects, text: original })
    } else if ((m = /^whenever (?:chaos ensues|you roll \{chaos\}),\s*(.+)$/i.exec(normalized))) {
      const effects = parseEffect(m[1])
      if (effects) triggers.push({ on: 'chaos', effects, text: original })
    } else if ((m = /^when you encounter ~,\s*(.+)$/i.exec(normalized))) {
      const effects = parseEffect(m[1])
      if (effects) triggers.push({ on: 'encounter', effects, text: original })
    } else {
      const st = magicGrammar.read('static', normalized)
      if (st.ok) statics.push(...(st.value as { statics: StaticModifier[] }).statics)
    }
  }
  return { name, kind, triggers, statics }
}

interface TriggerEntry {
  id: string
  name: string
  controller: number
  source?: string
  effects?: Instruction[]
  targetsNeeded?: TargetSpec[]
  planeswalk?: true
  phenomenon?: true
}

interface PlanechaseHostState extends teams.TeamState {
  planechase?: PlanechaseState
  stack?: StackItem[]
  triggers?: TriggerEntry[]
  triggerDraft?: { trigger: TriggerEntry; targets: unknown[] }
}

interface Subject {
  state: PlanechaseHostState
  table: TurnTable
  rules: { planarDecks?: boolean }
}

const topFaceDownPlanar = (table: TurnTable, owner: number) =>
  [...table.commandCards(owner)].reverse().find(c => !c.up && isPlanarCard(table.print(c)))

function pushPlanarTriggers(s: Subject, cardId: string, cardName: string, triggers: PlanarTriggerSpec[], on: PlanarTriggerSpec['on'], controller: number, phenomenon = false) {
  for (const trig of triggers) {
    if (trig.on !== on) continue
    const needed = targetsOf(trig.effects)
    ;(s.state.triggers ??= []).push({
      id: randomUUID(),
      name: `${cardName} (${on === 'chaos' ? 'chaos' : on === 'encounter' ? 'encounter' : on})`,
      controller,
      source: cardId,
      effects: trig.effects,
      ...(needed.length ? { targetsNeeded: needed } : {}),
      ...(phenomenon ? { phenomenon: true as const } : {}),
    })
  }
}

/** Reveals the starting plane before turn 1, bottoming phenomena without triggers (CR 901.5). */
export function init(s: Subject) {
  if (!s.rules.planarDecks) return
  const { state, table } = s
  const starter = state.active ?? state.order[0]
  let communalOwner: number | undefined
  let deckOwner = starter
  if (!table.commandCards(starter).some(c => isPlanarCard(table.print(c)))) {
    const found = state.order.find(seat => table.commandCards(seat).some(c => isPlanarCard(table.print(c))))
    if (found !== undefined) {
      communalOwner = found
      deckOwner = found
    }
  }
  const pc: PlanechaseState = {
    controller: starter,
    ...(communalOwner !== undefined ? { communalOwner } : {}),
    rollsThisTurn: {},
  }
  const limit = table.commandCards(deckOwner).length
  for (let i = 0; i < limit; i++) {
    const card = topFaceDownPlanar(table, deckOwner)
    if (!card) break
    const print = table.print(card)
    if (isPhenomenon(print)) {
      table.setCommandFaceUp(card, false, 'bottom')
      continue
    }
    table.setCommandFaceUp(card, true, 'top')
    pc.active = { cardId: card.id, owner: deckOwner, name: print.name, phenomenon: false }
    table.say(starter, `reveals ${print.name} as the starting plane`)
    break
  }
  state.planechase = pc
}

export function onBeginTurn(s: Subject) {
  const pc = s.state.planechase
  if (!pc) return
  if (s.state.active !== null) pc.controller = s.state.active
  pc.rollsThisTurn = {}
}

export const dieCost = (s: { state: Pick<PlanechaseHostState, 'planechase'> }, seat: number) =>
  s.state.planechase?.rollsThisTurn[seat] ?? 0

export const canRollDie = (s: { state: Pick<PlanechaseHostState, 'planechase'> }, _seat: number, main: boolean) =>
  !!s.state.planechase?.active && main

/** Rolls the six-sided planar die as a special action (CR 901.3a, 901.8, 901.9). */
export function rollDie(s: Subject, seat: number) {
  const { state, table } = s, pc = state.planechase
  if (!pc) return
  pc.rollsThisTurn[seat] = (pc.rollsThisTurn[seat] ?? 0) + 1
  const face = table.rollDie(6)
  if (face === 1) {
    table.say(seat, 'rolls the planar die: planeswalker')
    ;(state.triggers ??= []).push({
      id: randomUUID(),
      name: 'Planeswalking ability',
      controller: seat,
      planeswalk: true,
    })
  } else if (face === 2) {
    table.say(seat, 'rolls the planar die: chaos ensues')
    if (pc.active) {
      const card = table.commandCards(pc.active.owner).find(c => c.id === pc.active!.cardId && c.up)
      if (card) {
        const parsed = readPlanarCard(table.print(card))
        pushPlanarTriggers(s, card.id, parsed.name, parsed.triggers, 'chaos', pc.controller, pc.active.phenomenon)
      }
    }
  } else {
    table.say(seat, 'rolls the planar die: blank')
  }
  delete state.teamPassed
  state.passes = 0
  state.priority = teams.primary(state, seat)
}

/** Moves face-up plane/phenomenon to bottom face down and turns the top card of the planar controller's deck face up (CR 701.31, 901.11). */
export function planeswalk(s: Subject, awayFromActive = true) {
  const { state, table } = s, pc = state.planechase
  if (!pc) return
  const prev = pc.active
  if (prev) {
    const cur = table.commandCards(prev.owner).find(c => c.id === prev.cardId)
    if (cur) {
      if (awayFromActive) {
        const parsed = readPlanarCard(table.print(cur))
        pushPlanarTriggers(s, cur.id, parsed.name, parsed.triggers, 'planeswalkAway', pc.controller, prev.phenomenon)
      }
      table.setCommandFaceUp(cur, false, 'bottom')
    }
    delete pc.active
  }
  const deckOwner = pc.communalOwner ?? pc.controller
  const next = topFaceDownPlanar(table, deckOwner)
  if (!next) return
  const print = table.print(next)
  const phenom = isPhenomenon(print)
  table.setCommandFaceUp(next, true, 'top')
  pc.active = { cardId: next.id, owner: deckOwner, name: print.name, phenomenon: phenom }
  table.say(pc.controller, `planeswalks to ${print.name}`)
  const parsed = readPlanarCard(print)
  pushPlanarTriggers(s, next.id, parsed.name, parsed.triggers, phenom ? 'encounter' : 'planeswalkTo', pc.controller, phenom)
}

/** CR 704.6f: planeswalks when a face-up phenomenon has no triggered ability waiting or on the stack. */
export function checkPhenomenonSBA(s: Subject): boolean {
  const { state, table } = s, pc = state.planechase
  if (!pc?.active?.phenomenon) return false
  const activeId = pc.active.cardId
  const busy = !!state.stack?.some(item => item.source === activeId)
    || !!state.triggers?.some(t => t.source === activeId)
    || state.triggerDraft?.trigger.source === activeId
  if (busy) return false
  const deckOwner = pc.communalOwner ?? pc.controller
  if (!topFaceDownPlanar(table, deckOwner)) return false
  planeswalk(s)
  return true
}

function nextSurviving(oldOrder: number[], from: number, surviving: number[]) {
  const idx = oldOrder.indexOf(from)
  for (let i = 1; i <= oldOrder.length; i++) {
    const cand = oldOrder[(idx + i) % oldOrder.length]
    if (surviving.includes(cand)) return cand
  }
  return surviving[0]
}

/** CR 901.6, 901.10b, 901.12b: hand off planar controller and phenomenon abilities before owned cards leave. */
export function onBeforeEliminate(s: Subject, losers: number[], oldOrder: number[], surviving: number[]) {
  const { state } = s, pc = state.planechase
  if (!pc || !surviving.length) return
  if (losers.includes(pc.controller)) {
    const next = nextSurviving(oldOrder, pc.controller, surviving)
    pc.controller = state.teams?.length ? teams.primary(state, next) : next
  }
  if (state.stack) {
    for (const item of state.stack) {
      if (item.meta?.phenomenon && losers.includes(item.controller)) item.controller = pc.controller
    }
  }
  if (state.triggers) {
    for (const t of state.triggers) {
      if (t.phenomenon && losers.includes(t.controller)) t.controller = pc.controller
    }
  }
}

/** CR 901.10, 901.10a: if the active plane's owner leaves, drop pending planeswalking abilities and flip immediately. */
export function onAfterEliminate(s: Subject, losers: number[]) {
  const { state } = s, pc = state.planechase
  if (!pc) return
  if (pc.active && losers.includes(pc.active.owner)) {
    if (state.stack) state.stack = state.stack.filter(item => !item.meta?.planeswalk)
    if (state.triggers) {
      state.triggers = state.triggers.filter(t => !t.planeswalk)
      if (!state.triggers.length) delete state.triggers
    }
    if (state.triggerDraft?.trigger.planeswalk) delete state.triggerDraft
    delete pc.active
    planeswalk(s, false)
  }
}

export function activeStatics(s: { state: { planechase?: PlanechaseState }; table: TurnTable }): { sourceController: number; statics: StaticModifier[] }[] {
  const pc = s.state.planechase
  if (!pc?.active) return []
  const card = s.table.commandCards(pc.active.owner).find(c => c.id === pc.active!.cardId && c.up)
  if (!card) return []
  const parsed = readPlanarCard(s.table.print(card))
  return parsed.statics.length ? [{ sourceController: pc.controller, statics: parsed.statics }] : []
}

export function boardLines(s: { state: { planechase?: PlanechaseState }; table: TurnTable }): string[] {
  const pc = s.state.planechase
  if (!pc) return []
  const who = s.table.name(pc.controller)
  const cost = pc.rollsThisTurn[pc.controller] ?? 0
  return [pc.active
    ? `Plane: ${pc.active.name} · planar controller: ${who} · die cost {${cost}}`
    : `Plane: none · planar controller: ${who}`]
}
