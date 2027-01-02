import type { TurnTable } from '../../server/rules/formats.ts'
import type { Choice } from '../../server/rules/gate.ts'
import { type BoardState, deriveBoard } from './layers.ts'

export type EventTarget =
  | { kind: 'creature'; cardId: string; gen: number }
  | { kind: 'player'; seat: number }

export interface PreventionShield {
  id: string
  until: 'endOfTurn'
  target: EventTarget
  remaining: number
  label: string
}

export interface DamageEvent {
  kind: 'damage'
  sourceId?: string
  sourceName: string
  sourceController: number
  sourceDeathtouch?: boolean
  combat?: boolean
  target: EventTarget
  amount: number
  applied: string[]
}

export type DieReplacementResult =
  | { to: 'exile' }
  | { to: 'library'; at: 'top' | 'bottom' | 'shuffle' }

export interface DieEvent {
  kind: 'die'
  cardId: string
  owner: number
  controller: number
  reason: string
  applied: string[]
  replaced?: DieReplacementResult
}

export type PendingEvent = DamageEvent | DieEvent

export interface ReplacementState extends BoardState {
  order: number[]
  preventions?: PreventionShield[]
  pendingEvents?: PendingEvent[]
}

export interface ReplaceSubject {
  state: ReplacementState
  table: TurnTable
  value?: number
}

export type Bucket = 'self' | 'control' | 'copy' | 'transform' | 'other'
const BUCKET_ORDER: Bucket[] = ['self', 'control', 'copy', 'transform', 'other']

export interface ReplaceCandidate {
  id: string
  bucket: Bucket
  label: string
  apply(s: ReplaceSubject, event: PendingEvent): void
}

const sameTarget = (a: EventTarget, b: EventTarget) =>
  a.kind === 'player'
    ? b.kind === 'player' && a.seat === b.seat
    : b.kind === 'creature' && a.cardId === b.cardId && a.gen === b.gen

/** Applicable replacement and prevention candidates in the lowest non-empty CR 616.1a–e bucket. */
export function candidates(s: ReplaceSubject, event: PendingEvent): ReplaceCandidate[] {
  if (event.kind === 'damage' && event.amount <= 0) return []
  if (event.kind === 'die' && event.replaced) return []

  const board = deriveBoard(s)
  const found: ReplaceCandidate[] = []

  if (event.kind === 'damage') {
    for (const perm of board.values()) {
      perm.replacements.forEach((rep, idx) => {
        if (rep.kind !== 'damage') return
        const id = `rep:${perm.cardId}:${idx}`
        if (event.applied.includes(id)) return
        const bucket: Bucket = rep.bucket === 'self' ? 'self' : 'other'
        if (rep.op === 'double') {
          found.push({
            id, bucket, label: rep.label,
            apply(_sub, ev) {
              if (ev.kind === 'damage') ev.amount *= 2
            },
          })
        } else if (rep.op === 'add') {
          const n = rep.amount ?? 0
          found.push({
            id, bucket, label: rep.label,
            apply(_sub, ev) {
              if (ev.kind === 'damage') ev.amount += n
            },
          })
        }
      })
    }
    for (const shield of s.state.preventions ?? []) {
      if (shield.remaining <= 0 || !sameTarget(shield.target, event.target)) continue
      const id = `prev:${shield.id}`
      if (event.applied.includes(id)) continue
      found.push({
        id, bucket: 'other', label: `${shield.label} (${shield.remaining} left)`,
        apply(sub, ev) {
          if (ev.kind !== 'damage') return
          const cur = sub.state.preventions?.find(p => p.id === shield.id)
          if (!cur || cur.remaining <= 0) return
          const blocked = Math.min(cur.remaining, ev.amount)
          cur.remaining -= blocked
          ev.amount -= blocked
          if (cur.remaining <= 0 && sub.state.preventions) {
            sub.state.preventions = sub.state.preventions.filter(p => p.id !== cur.id)
            if (!sub.state.preventions.length) delete sub.state.preventions
          }
        },
      })
    }
  } else {
    for (const perm of board.values()) {
      perm.replacements.forEach((rep, idx) => {
        if (rep.kind !== 'die') return
        const isSelf = rep.bucket === 'self'
        if (isSelf && perm.cardId !== event.cardId) return
        const id = `rep:${perm.cardId}:${idx}`
        if (event.applied.includes(id)) return
        found.push({
          id, bucket: isSelf ? 'self' : 'other', label: rep.label,
          apply(_sub, ev) {
            if (ev.kind !== 'die') return
            if (rep.to === 'exile') ev.replaced = { to: 'exile' }
            else ev.replaced = { to: 'library', at: rep.at ?? 'shuffle' }
          },
        })
      })
    }
  }

  if (!found.length) return []
  for (const bucket of BUCKET_ORDER) {
    const inBucket = found.filter(c => c.bucket === bucket)
    if (inBucket.length) return inBucket
  }
  return []
}

/** CR 616.1: affected player or affected object's controller chooses between competing replacements. */
export function chooser(s: ReplaceSubject, event: PendingEvent): number {
  if (event.kind === 'damage') {
    if (event.target.kind === 'player') return event.target.seat
    const card = s.table.tableCards().find(c => c.id === (event.target as { cardId: string }).cardId)
    if (card && s.state.order.includes(card.holder)) return card.holder
    return s.state.order[0]
  }
  return s.state.order.includes(event.controller) ? event.controller : s.state.order[0]
}

export function applyCandidate(s: ReplaceSubject, event: PendingEvent, candidateId: string): boolean {
  const c = candidates(s, event).find(x => x.id === candidateId)
  if (!c) return false
  event.applied.push(c.id)
  c.apply(s, event)
  return true
}

/** Returns the first pending event needing a player choice between 2+ competing candidates. */
export function waiting(s: ReplaceSubject) {
  const events = s.state.pendingEvents
  if (!events?.length) return
  const event = events[0]
  const cands = candidates(s, event)
  if (cands.length >= 2) return { event, candidates: cands, seat: chooser(s, event) }
}

export function choiceText(s: ReplaceSubject) {
  const { event } = waiting(s)!
  if (event.kind === 'damage') {
    const tgt = event.target
    const card = tgt.kind === 'creature' ? s.table.tableCards().find(c => c.id === tgt.cardId) : undefined
    const target = tgt.kind === 'player'
      ? s.table.name(tgt.seat)
      : (card ? s.table.print(card).name : 'a creature')
    return `${event.sourceName} would deal ${event.amount} damage to ${target}. Choose which effect to apply first.`
  }
  const card = s.table.tableCards().find(c => c.id === event.cardId)
  const name = card ? s.table.print(card).name : 'a creature'
  return `${name} would die. Choose which replacement effect to apply first.`
}

export function choices(s: ReplaceSubject): Choice[] {
  return waiting(s)!.candidates.map((c, value) => ({ port: 'apply', value, label: c.label }))
}

export function applyChoice(s: ReplaceSubject) {
  const w = waiting(s)!
  const picked = w.candidates[s.value!]
  if (picked) applyCandidate(s, w.event, picked.id)
}

/** Auto-applies single-candidate steps and commits resolved events until empty or a choice is required. */
export function drain(
  s: ReplaceSubject,
  commitDamage: (s: ReplaceSubject, event: DamageEvent) => void,
  commitDie: (s: ReplaceSubject, event: DieEvent, replaced?: DieReplacementResult) => void,
) {
  const events = s.state.pendingEvents
  if (!events) return
  while (events.length) {
    const event = events[0]
    if (event.kind === 'damage' && event.amount <= 0) {
      events.shift()
      continue
    }
    if (event.kind === 'die' && event.replaced) {
      events.shift()
      commitDie(s, event, event.replaced)
      continue
    }
    const cands = candidates(s, event)
    if (cands.length === 0) {
      events.shift()
      if (event.kind === 'damage') commitDamage(s, event)
      else commitDie(s, event)
      continue
    }
    if (cands.length === 1) {
      applyCandidate(s, event, cands[0].id)
      continue
    }
    // 2+ competing candidates in the lowest bucket: suspend for player choice (CR 616.1).
    return
  }
  if (!events.length) delete s.state.pendingEvents
}
