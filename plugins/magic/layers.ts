import { field } from '../../server/cardDb.ts'
import type { GameCard } from '../../server/game.ts'
import type { TurnTable } from '../../server/rules/formats.ts'
import * as archenemy from './archenemy.ts'
import * as planechase from './planechase.ts'
import { type Keyword, readCard, type ReplacementSpec, type StaticModifier, type StaticScope, type TriggerSpec } from './text.ts'

/** Serializable temporary continuous effect (CR 613). Static abilities are re-read afresh from battlefield permanents. */
export interface ContinuousEffect {
  id: string
  timestamp: number
  until: 'endOfTurn'
  targetCardId: string
  targetGen: number
  layer: 4 | 6 | 7
  sublayer?: 'b' | 'c' | 'd'
  power?: number
  toughness?: number
  grant?: Keyword[]
  loseAll?: true
  switchPT?: true
  setSubtype?: string
}

export interface LayerInput {
  cardId: string
  gen: number
  timestamp: number
  owner: number
  controller: number
  isCreature: boolean
  isLand: boolean
  subtypes: string[]
  keywords: Keyword[]
  power: number
  toughness: number
  counters?: { plus: number; minus: number }
  statics?: StaticModifier[]
  triggers?: TriggerSpec[]
  replacements?: ReplacementSpec[]
}

export interface DerivedObject {
  cardId: string
  gen: number
  owner: number
  controller: number
  isCreature: boolean
  isLand: boolean
  subtypes: string[]
  keywords: Keyword[]
  loseAll: boolean
  power: number
  toughness: number
  triggers: TriggerSpec[]
  replacements: ReplacementSpec[]
}

export interface LayerEffect {
  id: string
  timestamp: number
  layer: 4 | 6 | 7
  sublayer?: 'b' | 'c' | 'd'
  sourceId?: string
  sourceController?: number
  cda?: boolean
  scope?: StaticScope
  targetCardId?: string
  targetGen?: number
  setSubtype?: string
  addSubtype?: string
  grant?: Keyword[]
  loseAll?: true
  power?: number
  toughness?: number
  switchPT?: true
}

const cloneObj = (o: DerivedObject): DerivedObject => ({
  ...o,
  subtypes: [...o.subtypes],
  keywords: [...o.keywords],
  triggers: [...o.triggers],
  replacements: [...o.replacements],
})

function exists(eff: LayerEffect, objs: readonly DerivedObject[]): boolean {
  if (eff.sourceId !== undefined) {
    const src = objs.find(o => o.cardId === eff.sourceId)
    if (!src || src.loseAll) return false
  }
  if (eff.targetCardId !== undefined) {
    const tgt = objs.find(o => o.cardId === eff.targetCardId)
    if (!tgt || tgt.gen !== eff.targetGen) return false
  }
  return true
}

function matchesScope(eff: LayerEffect, o: DerivedObject): boolean {
  if (eff.targetCardId !== undefined) return o.cardId === eff.targetCardId && o.gen === eff.targetGen
  switch (eff.scope) {
    case 'all creatures': return o.isCreature
    case 'own creatures': return o.isCreature && o.controller === eff.sourceController
    case 'other own creatures': return o.isCreature && o.controller === eff.sourceController && o.cardId !== eff.sourceId
    case 'creatures with first strike': return o.isCreature && o.keywords.includes('first strike')
    case 'goblins': return o.isCreature && o.subtypes.includes('goblin')
    case 'all lands': return o.isLand
    case 'self': return o.cardId === eff.sourceId
    default: return false
  }
}

function applyOne(eff: LayerEffect, objs: DerivedObject[]) {
  if (!exists(eff, objs)) return
  for (const o of objs) {
    if (!matchesScope(eff, o)) continue
    if (eff.layer === 4) {
      if (eff.setSubtype) o.subtypes = [eff.setSubtype]
      if (eff.addSubtype && !o.subtypes.includes(eff.addSubtype)) o.subtypes.push(eff.addSubtype)
    } else if (eff.layer === 6) {
      if (eff.loseAll) {
        o.loseAll = true
        o.keywords = []
        o.triggers = []
        o.replacements = []
      }
      if (eff.grant) {
        for (const kw of eff.grant) if (!o.keywords.includes(kw)) o.keywords.push(kw)
      }
    } else if (eff.layer === 7) {
      if (eff.sublayer === 'b') {
        if (eff.power !== undefined) o.power = eff.power
        if (eff.toughness !== undefined) o.toughness = eff.toughness
      } else if (eff.sublayer === 'c') {
        o.power += eff.power ?? 0
        o.toughness += eff.toughness ?? 0
      } else if (eff.sublayer === 'd' && eff.switchPT) {
        const p = o.power
        o.power = o.toughness
        o.toughness = p
      }
    }
  }
}

function signature(o: DerivedObject) {
  return `${o.subtypes.join(',')}|${o.loseAll ? 1 : 0}|${o.keywords.join(',')}|${o.power}/${o.toughness}`
}

function diffSigs(before: readonly DerivedObject[], after: readonly DerivedObject[]) {
  return after.map((o, i) => {
    const b = before[i], sA = signature(o), sB = signature(b)
    return sA === sB ? '' : `${o.cardId}:${sB}->${sA}`
  }).filter(Boolean).join(';')
}

/** CR 613.8a dependency check within a single layer or sublayer. */
function dependsOn(a: LayerEffect, b: LayerEffect, base: readonly DerivedObject[]): boolean {
  if (a.id === b.id || !!a.cda !== !!b.cda) return false
  const withB = base.map(cloneObj)
  applyOne(b, withB)

  const exBefore = exists(a, base), exAfter = exists(a, withB)
  if (exBefore !== exAfter) return true
  if (!exBefore) return false

  const affBefore = base.filter(o => matchesScope(a, o)).map(o => o.cardId).join(',')
  const affAfter = withB.filter(o => matchesScope(a, o)).map(o => o.cardId).join(',')
  if (affBefore !== affAfter) return true

  const aOnly = base.map(cloneObj)
  applyOne(a, aOnly)
  const bThenA = withB.map(cloneObj)
  applyOne(a, bThenA)
  return diffSigs(base, aOnly) !== diffSigs(withB, bThenA)
}

function runBucket(objs: DerivedObject[], bucket: LayerEffect[]) {
  const remaining = [...bucket].sort((x, y) => x.timestamp - y.timestamp || x.id.localeCompare(y.id))
  while (remaining.length) {
    // Re-evaluate existence and dependencies after each application (CR 613.8c).
    let chosenIdx = remaining.findIndex(eff =>
      !remaining.some(other => other.id !== eff.id && exists(other, objs) && dependsOn(eff, other, objs)),
    )
    // Dependency loop falls back to earliest timestamp (CR 613.8b).
    if (chosenIdx < 0) chosenIdx = 0
    const [chosen] = remaining.splice(chosenIdx, 1)
    if (exists(chosen, objs)) applyOne(chosen, objs)
  }
}

/** Evaluates continuous effects in CR 613 layer/sublayer order with CR 613.8 dependency resolution. */
export function evaluateLayers(inputs: readonly LayerInput[], extraEffects: readonly LayerEffect[] = []): Map<string, DerivedObject> {
  const objs: DerivedObject[] = inputs.map(x => ({
    cardId: x.cardId,
    gen: x.gen,
    owner: x.owner,
    controller: x.controller,
    isCreature: x.isCreature,
    isLand: x.isLand,
    subtypes: [...x.subtypes],
    keywords: [...x.keywords],
    loseAll: false,
    power: x.power,
    toughness: x.toughness,
    triggers: [...(x.triggers ?? [])],
    replacements: [...(x.replacements ?? [])],
  }))

  const effects: LayerEffect[] = [...extraEffects]
  for (const x of inputs) {
    if (!x.statics?.length) continue
    x.statics.forEach((st, i) => {
      effects.push({
        id: `static:${x.cardId}:${i}`,
        timestamp: x.timestamp,
        sourceId: x.cardId,
        sourceController: x.controller,
        layer: st.layer,
        ...(st.layer === 4 ? { scope: st.scope, setSubtype: st.setSubtype, addSubtype: st.addSubtype } : {}),
        ...(st.layer === 6 ? { scope: st.scope, grant: st.grant, loseAll: st.loseAll } : {}),
        ...(st.layer === 7 ? { sublayer: st.sublayer, scope: st.scope, power: st.power, toughness: st.toughness, switchPT: st.switchPT } : {}),
      })
    })
  }

  runBucket(objs, effects.filter(e => e.layer === 4))
  runBucket(objs, effects.filter(e => e.layer === 6))
  // Layer 7b: base P/T setting.
  runBucket(objs, effects.filter(e => e.layer === 7 && e.sublayer === 'b'))
  // Layer 7c: counters (+1/+1 green, -1/-1 red) and P/T modifiers.
  for (const x of inputs) {
    const o = objs.find(d => d.cardId === x.cardId)!
    if (x.counters) o.power += x.counters.plus - x.counters.minus, o.toughness += x.counters.plus - x.counters.minus
  }
  runBucket(objs, effects.filter(e => e.layer === 7 && (e.sublayer === 'c' || e.sublayer === undefined)))
  // Layer 7d: P/T switches.
  runBucket(objs, effects.filter(e => e.layer === 7 && e.sublayer === 'd'))

  return new Map(objs.map(o => [o.cardId, o]))
}

export interface BoardState {
  effects?: ContinuousEffect[]
  planechase?: planechase.PlanechaseState
  archenemy?: archenemy.ArchenemyState
}

export interface DerivedPermanent extends DerivedObject {
  card: GameCard
  name: string
  label: string
}

/** Derives characteristics of every face-up permanent on the battlefield afresh (CR 613). */
export function deriveBoard(s: { state: BoardState; table: TurnTable }): Map<string, DerivedPermanent> {
  const cards = s.table.tableCards().filter(c => c.up && !c.on)
  const inputs: LayerInput[] = cards.map((card, i) => {
    const p = s.table.print(card)
    const parsed = readCard(p)
    const rawType = field(p, 'type').trim()
    const isCreature = parsed.ok
      ? parsed.category === 'creature'
      : /^(?:(?:Legendary|Snow) )*(?:Artifact )?Creature(?:$| [-—] )/.test(rawType)
    const isLand = parsed.ok ? parsed.category === 'land' : /\bLand\b/.test(rawType)
    const power = parsed.ok && parsed.power !== undefined ? parsed.power : (Number(field(p, 'power')) || 0)
    const toughness = parsed.ok && parsed.toughness !== undefined ? parsed.toughness : (Number(field(p, 'toughness')) || 0)
    const subtypes = parsed.ok ? parsed.subtypes : (rawType.split(/ [-—] /)[1]?.trim().split(/\s+/).map(x => x.toLowerCase()).filter(Boolean) ?? [])
    return {
      cardId: card.id,
      gen: typeof card.ext?.gen === 'number' ? card.ext.gen : 0,
      timestamp: typeof card.ext?.ts === 'number' ? card.ext.ts : i,
      owner: card.owner,
      controller: card.holder,
      isCreature,
      isLand,
      subtypes,
      keywords: parsed.ok ? parsed.keywords : [],
      power,
      toughness,
      counters: { plus: card.counters.green ?? 0, minus: card.counters.red ?? 0 },
      statics: parsed.ok ? parsed.statics : [],
      triggers: parsed.ok ? parsed.triggers : [],
      replacements: parsed.ok ? parsed.replacements : [],
    }
  })

  const extra: LayerEffect[] = (s.state.effects ?? []).map(e => ({
    id: e.id,
    timestamp: e.timestamp,
    layer: e.layer,
    sublayer: e.sublayer,
    targetCardId: e.targetCardId,
    targetGen: e.targetGen,
    power: e.power,
    toughness: e.toughness,
    grant: e.grant,
    loseAll: e.loseAll,
    switchPT: e.switchPT,
    setSubtype: e.setSubtype,
  }))

  let commandIdx = 0
  for (const group of [...planechase.activeStatics(s), ...archenemy.activeStatics(s)]) {
    for (const st of group.statics) {
      extra.push({
        id: `command:${commandIdx++}`,
        timestamp: -1,
        sourceController: group.sourceController,
        layer: st.layer,
        ...(st.layer === 4 ? { scope: st.scope, setSubtype: st.setSubtype, addSubtype: st.addSubtype } : {}),
        ...(st.layer === 6 ? { scope: st.scope, grant: st.grant, loseAll: st.loseAll } : {}),
        ...(st.layer === 7 ? { sublayer: st.sublayer, scope: st.scope, power: st.power, toughness: st.toughness, switchPT: st.switchPT } : {}),
      })
    }
  }

  const evaluated = evaluateLayers(inputs, extra)
  const out = new Map<string, DerivedPermanent>()
  cards.forEach((card, i) => {
    const obj = evaluated.get(card.id)!
    const name = s.table.print(card).name
    const seatIndex = cards.filter(c => c.holder === card.holder).indexOf(card)
    const kw = obj.keywords.length ? ` (${obj.keywords.join(', ')})` : ''
    out.set(card.id, {
      ...obj,
      card,
      name,
      label: `#${(seatIndex >= 0 ? seatIndex : i) + 1} ${name} ${obj.power}/${obj.toughness}${kw}`,
    })
  })
  return out
}
