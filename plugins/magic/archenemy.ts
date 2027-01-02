import { randomUUID } from 'node:crypto'
import { field } from '../../server/cardDb.ts'
import type { Print } from '../../server/game.ts'
import type { StackItem, TurnTable } from '../../server/rules/formats.ts'
import { type Instruction, magicGrammar, replaceSelf, type StaticModifier, stripReminder, targetsOf, type TargetSpec } from './text.ts'

export interface ArchenemyState {
  owner: number
  faceUp: { cardId: string; name: string; ongoing: boolean }[]
}

export interface SchemeTriggerSpec {
  on: 'setInMotion'
  effects: Instruction[]
  text: string
}

export interface ParsedSchemeCard {
  name: string
  ongoing: boolean
  triggers: SchemeTriggerSpec[]
  statics: StaticModifier[]
}

export const isScheme = (p: Print) => /^(?:Ongoing\s+)?Scheme\b/i.test(field(p, 'type').trim())
export const isOngoingScheme = (p: Print) => /^Ongoing\s+Scheme\b/i.test(field(p, 'type').trim())

/** Parses supported triggers and static abilities on a Scheme or Ongoing Scheme card. */
export function readSchemeCard(p: Print): ParsedSchemeCard {
  const name = p.name.replace(/ \([^()]*\)$/, '')
  const ongoing = isOngoingScheme(p)
  const triggers: SchemeTriggerSpec[] = []
  const statics: StaticModifier[] = []
  const rawText = stripReminder(field(p, 'text'))
  const clauses = rawText ? rawText.split('|').map(s => s.trim()).filter(Boolean) : []

  for (const original of clauses) {
    const normalized = replaceSelf(original, name)
    const m = /^when you set this scheme in motion,\s*(.+)$/i.exec(normalized)
    if (m) {
      const cleaned = m[1].trim().replace(/\.?$/, '')
      const res = magicGrammar.read('effect', cleaned)
      if (res.ok) triggers.push({ on: 'setInMotion', effects: res.value as Instruction[], text: original })
      continue
    }
    const st = magicGrammar.read('static', normalized)
    if (st.ok) statics.push(...(st.value as { statics: StaticModifier[] }).statics)
  }
  return { name, ongoing, triggers, statics }
}

interface TriggerEntry {
  id: string
  name: string
  controller: number
  source?: string
  effects?: Instruction[]
  targetsNeeded?: TargetSpec[]
  scheme?: true
}

interface ArchenemyHostState {
  active: number | null
  archenemy?: ArchenemyState
  stack?: StackItem[]
  triggers?: TriggerEntry[]
  triggerDraft?: { trigger: TriggerEntry; targets: unknown[] }
}

interface Subject {
  state: ArchenemyHostState
  table: TurnTable
  rules: { schemeOwner?: number }
}

export function init(s: Subject) {
  if (s.rules.schemeOwner === undefined) return
  s.state.archenemy = { owner: s.rules.schemeOwner, faceUp: [] }
}

/** CR 904.9, 701.32: at the start of the archenemy's precombat main phase, set the top scheme in motion. */
export function setInMotion(s: Subject) {
  const { state, table } = s, ae = state.archenemy
  if (!ae || state.active !== ae.owner) return
  const card = [...table.commandCards(ae.owner)].reverse().find(c => !c.up && isScheme(table.print(c)))
  if (!card) return
  const print = table.print(card)
  const parsed = readSchemeCard(print)
  table.setCommandFaceUp(card, true, 'top')
  ae.faceUp.push({ cardId: card.id, name: parsed.name, ongoing: parsed.ongoing })
  table.say(ae.owner, `sets ${parsed.name} in motion`)
  for (const trig of parsed.triggers) {
    const needed = targetsOf(trig.effects)
    ;(state.triggers ??= []).push({
      id: randomUUID(),
      name: `${parsed.name} (scheme)`,
      controller: ae.owner,
      source: card.id,
      effects: trig.effects,
      scheme: true,
      ...(needed.length ? { targetsNeeded: needed } : {}),
    })
  }
}

/** CR 904.10, 704.6e: non-ongoing face-up schemes return to bottom face down when no scheme trigger is waiting or on the stack. */
export function checkSchemeSBA(s: Subject): boolean {
  const { state, table } = s, ae = state.archenemy
  if (!ae || !ae.faceUp.some(entry => !entry.ongoing)) return false
  const busy = !!state.stack?.some(item => item.meta?.scheme)
    || !!state.triggers?.some(t => t.scheme)
    || !!state.triggerDraft?.trigger.scheme
  if (busy) return false
  const kept: ArchenemyState['faceUp'] = []
  for (const entry of ae.faceUp) {
    if (entry.ongoing) {
      kept.push(entry)
      continue
    }
    const card = table.commandCards(ae.owner).find(c => c.id === entry.cardId)
    if (card) {
      table.setCommandFaceUp(card, false, 'bottom')
      table.say(ae.owner, `puts ${entry.name} on the bottom of their scheme deck`)
    }
  }
  ae.faceUp = kept
  return true
}

export function activeStatics(s: { state: { archenemy?: ArchenemyState }; table: TurnTable }): { sourceController: number; statics: StaticModifier[] }[] {
  const ae = s.state.archenemy
  if (!ae) return []
  const out: { sourceController: number; statics: StaticModifier[] }[] = []
  for (const entry of ae.faceUp) {
    const card = s.table.commandCards(ae.owner).find(c => c.id === entry.cardId && c.up)
    if (!card) continue
    const parsed = readSchemeCard(s.table.print(card))
    if (parsed.statics.length) out.push({ sourceController: ae.owner, statics: parsed.statics })
  }
  return out
}

export function boardLines(s: { state: { archenemy?: ArchenemyState } }): string[] {
  const ae = s.state.archenemy
  if (!ae) return []
  return ae.faceUp.map(x => `Scheme: ${x.name}${x.ongoing ? ' (Ongoing)' : ''}`)
}
