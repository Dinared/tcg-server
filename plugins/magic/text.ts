import { field } from '../../server/cardDb.ts'
import type { Print } from '../../server/game.ts'
import { Grammar } from '../../server/rules/grammar.ts'

export type Keyword = 'first strike' | 'double strike' | 'deathtouch' | 'indestructible'
export type TargetSpec = 'any' | 'creature' | 'player'
export type CardCategory = 'land' | 'creature' | 'enchantment' | 'instant' | 'sorcery'

export type Instruction =
  | { do: 'damage'; amount: number; target: TargetSpec }
  | { do: 'modify'; target: 'creature'; power: number; toughness: number; grant?: Keyword[]; setBase?: [number, number]; switchPT?: true; loseAll?: true; until: 'end of turn' }
  | { do: 'destroy'; target: 'creature' }
  | { do: 'bounce'; target: 'creature' }
  | { do: 'poison'; amount: number; target: 'player' }
  | { do: 'gainLife' | 'loseLife'; amount: number; who: 'you' | 'target' | 'eachOpponent' }
  | { do: 'draw'; amount: number; who: 'you' | 'eachPlayer' }
  | { do: 'prevent'; amount: number; target: TargetSpec; until: 'end of turn' }

export interface TriggerSpec {
  on: 'enters' | 'dies'
  filter: 'self' | 'creature' | 'another creature' | 'self or another creature'
  effects: Instruction[]
  text: string
}

export type StaticScope = 'all creatures' | 'own creatures' | 'other own creatures' | 'creatures with first strike' | 'goblins' | 'all lands' | 'self'

export type StaticModifier =
  | { layer: 4; scope: StaticScope; setSubtype?: string; addSubtype?: string; loseLandAbilities?: true }
  | { layer: 6; scope: StaticScope; grant?: Keyword[]; loseAll?: true }
  | { layer: 7; sublayer: 'b' | 'c' | 'd'; scope: StaticScope; power?: number; toughness?: number; switchPT?: true }

export type ReplacementSpec =
  | { kind: 'damage'; bucket?: 'self' | 'other'; op: 'double' | 'add' | 'prevent'; amount?: number; target?: 'any' | 'creature' | 'player'; label: string }
  | { kind: 'die'; bucket?: 'self' | 'other'; to: 'exile' | 'library'; at?: 'top' | 'bottom' | 'shuffle'; label: string }

export type ParsedCard =
  | {
    ok: true
    name: string
    category: CardCategory
    cost?: string[]
    basicMana?: string
    power?: number
    toughness?: number
    subtypes: string[]
    keywords: Keyword[]
    instructions: Instruction[]
    triggers: TriggerSpec[]
    statics: StaticModifier[]
    replacements: ReplacementSpec[]
    targetsNeeded: TargetSpec[]
  }
  | { ok: false; name: string; reasons: string[] }

const BASICS = new Map([['Plains', 'W'], ['Island', 'U'], ['Swamp', 'B'], ['Mountain', 'R'], ['Forest', 'G'], ['Wastes', 'C']])
const baseName = (name: string) => name.replace(/ \([^()]*\)$/, '')
export const basicManaOf = (p: Print) => BASICS.get(baseName(p.name).replace(/^Snow-Covered /, ''))

/** Fixed mana costs only (no {X}, hybrid, or Phyrexian). Specific symbols first so generic never consumes required mana. */
export function parseManaCost(raw: string): string[] | undefined {
  const trimmed = raw.trim()
  if (!/^(?:\{(?:[0-9]{1,2}|[WUBRGC])\})+$/.test(trimmed)) return
  const symbols = trimmed.match(/[0-9]+|[WUBRGC]/g)!
  const generic = symbols.reduce((n, x) => n + (Number(x) || 0), 0)
  return [...symbols.filter(x => /[WUBRGC]/.test(x)), ...Array<string>(generic).fill('*')]
}

/** Collects target requirements in instruction order. */
export function targetsOf(instructions: readonly Instruction[]): TargetSpec[] {
  const out: TargetSpec[] = []
  for (const ins of instructions) {
    if (ins.do === 'damage' || ins.do === 'prevent') out.push(ins.target)
    else if (ins.do === 'modify' || ins.do === 'destroy' || ins.do === 'bounce') out.push('creature')
    else if (ins.do === 'poison') out.push(ins.target)
    else if ((ins.do === 'gainLife' || ins.do === 'loseLife') && ins.who === 'target') out.push('player')
  }
  return out
}

const g = new Grammar()

g.sign('num', /\d+/, m => Number(m[0]))
g.sign('signed', /[+-]\d+/, m => Number(m[0]))
g.sign('subtype', /[a-z]+/, m => m[0].toLowerCase())
g.sign('variant', /[^|,]+/, m => {
  const v = m[0].trim().toLowerCase()
  return v && !v.startsWith('with ') ? v : undefined
})

const KEYWORDS: Keyword[] = ['first strike', 'double strike', 'deathtouch', 'indestructible']
for (const kw of KEYWORDS) g.add('kw', kw, () => kw)
g.add('kwlist', '{a:kw}', s => [s.a as Keyword])
g.add('kwlist', '{a:kw}, {b:kw}', s => [s.a, s.b] as Keyword[])
g.add('kwlist', '{a:kw} and {b:kw}', s => [s.a, s.b] as Keyword[])
g.add('kwlist', '{a:kw}, {b:kw}, and {c:kw}', s => [s.a, s.b, s.c] as Keyword[])
g.add('kwlist', '{a:kw}, {b:kw}, {c:kw}, and {d:kw}', s => [s.a, s.b, s.c, s.d] as Keyword[])

g.add('target', 'any target', () => 'any' as TargetSpec)
g.add('target', 'target creature', () => 'creature' as TargetSpec)
g.add('target', 'target player', () => 'player' as TargetSpec)

g.add('scope', 'all creatures', () => 'all creatures' as StaticScope)
g.add('scope', 'creatures you control', () => 'own creatures' as StaticScope)
g.add('scope', 'other creatures you control', () => 'other own creatures' as StaticScope)
g.add('scope', 'creatures with first strike', () => 'creatures with first strike' as StaticScope)
g.add('scope', 'goblins', () => 'goblins' as StaticScope)

// Pregame commander-designation lines (no in-game effect).
g.add('pregame', [
  'partner',
  'friends forever',
  'choose a background',
  "doctor's companion",
  '~ can be your commander',
  '~ can be your commander.',
], () => ({ kind: 'pregame' as const }))
g.add('pregame', ['partner-{v:variant}', 'partner—{v:variant}'], () => ({ kind: 'pregame' as const }))

// Single-shot / spell / trigger effects (without trailing period).
g.add('effect', '<~|this spell|this creature> deals {n:num} damage to {t:target}', s => [
  { do: 'damage', amount: s.n, target: s.t } satisfies Instruction,
])
g.add('effect', 'target creature gets {p:signed}/{t:signed} until end of turn', s => [
  { do: 'modify', target: 'creature', power: s.p, toughness: s.t, until: 'end of turn' } satisfies Instruction,
])
g.add('effect', 'target creature gets {p:signed}/{t:signed} and gains {k:kwlist} until end of turn', s => [
  { do: 'modify', target: 'creature', power: s.p, toughness: s.t, grant: s.k, until: 'end of turn' } satisfies Instruction,
])
g.add('effect', 'target creature gains {k:kwlist} until end of turn', s => [
  { do: 'modify', target: 'creature', power: 0, toughness: 0, grant: s.k, until: 'end of turn' } satisfies Instruction,
])
g.add('effect', 'target creature loses all abilities until end of turn', () => [
  { do: 'modify', target: 'creature', power: 0, toughness: 0, loseAll: true, until: 'end of turn' } satisfies Instruction,
])
g.add('effect', 'target creature has base power and toughness {p:num}/{t:num} until end of turn', s => [
  { do: 'modify', target: 'creature', power: 0, toughness: 0, setBase: [s.p, s.t], until: 'end of turn' } satisfies Instruction,
])
g.add('effect', "switch target creature's power and toughness until end of turn", () => [
  { do: 'modify', target: 'creature', power: 0, toughness: 0, switchPT: true, until: 'end of turn' } satisfies Instruction,
])
g.add('effect', 'destroy target creature', () => [
  { do: 'destroy', target: 'creature' } satisfies Instruction,
])
g.add('effect', "return target creature to its owner's hand", () => [
  { do: 'bounce', target: 'creature' } satisfies Instruction,
])
g.add('effect', 'you gain {n:num} life', s => [{ do: 'gainLife', amount: s.n, who: 'you' } satisfies Instruction])
g.add('effect', 'target player gains {n:num} life', s => [{ do: 'gainLife', amount: s.n, who: 'target' } satisfies Instruction])
g.add('effect', 'you lose {n:num} life', s => [{ do: 'loseLife', amount: s.n, who: 'you' } satisfies Instruction])
g.add('effect', 'target player loses {n:num} life', s => [{ do: 'loseLife', amount: s.n, who: 'target' } satisfies Instruction])
g.add('effect', 'target player loses {a:num} life and you gain {b:num} life', s => [
  { do: 'loseLife', amount: s.a, who: 'target' } satisfies Instruction,
  { do: 'gainLife', amount: s.b, who: 'you' } satisfies Instruction,
])
g.add('effect', 'target player gets {n:num} poison counter<s|>', s => [{ do: 'poison', amount: s.n, target: 'player' } satisfies Instruction])
g.add('effect', 'each opponent loses {n:num} life', s => [{ do: 'loseLife', amount: s.n, who: 'eachOpponent' } satisfies Instruction])
g.add('effect', 'draw a card', () => [{ do: 'draw', amount: 1, who: 'you' } satisfies Instruction])
g.add('effect', 'draw {n:num} card<s|>', s => [{ do: 'draw', amount: s.n, who: 'you' } satisfies Instruction])
g.add('effect', 'each player draws a card', () => [{ do: 'draw', amount: 1, who: 'eachPlayer' } satisfies Instruction])
g.add('effect', 'each player draws {n:num} card<s|>', s => [{ do: 'draw', amount: s.n, who: 'eachPlayer' } satisfies Instruction])
g.add('effect', 'prevent the next {n:num} damage that would be dealt to {t:target} this turn', s => [
  { do: 'prevent', amount: s.n, target: s.t, until: 'end of turn' } satisfies Instruction,
])

// Triggers.
g.add('trigger', 'when <~|this creature> enters, {e:effect}.', s => ({
  kind: 'trigger' as const,
  trigger: { on: 'enters', filter: 'self', effects: s.e, text: '' } satisfies TriggerSpec,
}))
g.add('trigger', 'whenever a creature enters, {e:effect}.', s => ({
  kind: 'trigger' as const,
  trigger: { on: 'enters', filter: 'creature', effects: s.e, text: '' } satisfies TriggerSpec,
}))
g.add('trigger', 'whenever another creature enters, {e:effect}.', s => ({
  kind: 'trigger' as const,
  trigger: { on: 'enters', filter: 'another creature', effects: s.e, text: '' } satisfies TriggerSpec,
}))
g.add('trigger', 'when <~|this creature> dies, {e:effect}.', s => ({
  kind: 'trigger' as const,
  trigger: { on: 'dies', filter: 'self', effects: s.e, text: '' } satisfies TriggerSpec,
}))
g.add('trigger', 'whenever a creature dies, {e:effect}.', s => ({
  kind: 'trigger' as const,
  trigger: { on: 'dies', filter: 'creature', effects: s.e, text: '' } satisfies TriggerSpec,
}))
g.add('trigger', 'whenever <~|this creature> or another creature dies, {e:effect}.', s => ({
  kind: 'trigger' as const,
  trigger: { on: 'dies', filter: 'self or another creature', effects: s.e, text: '' } satisfies TriggerSpec,
}))

// Static continuous modifiers (CR 613).
g.add('static', '{sc:scope} get {p:signed}/{t:signed}.', s => ({
  kind: 'static' as const,
  statics: [{ layer: 7, sublayer: 'c', scope: s.sc, power: s.p, toughness: s.t } satisfies StaticModifier],
}))
g.add('static', '{sc:scope} have {k:kwlist}.', s => ({
  kind: 'static' as const,
  statics: [{ layer: 6, scope: s.sc, grant: s.k } satisfies StaticModifier],
}))
g.add('static', 'all creatures lose all abilities.', () => ({
  kind: 'static' as const,
  statics: [{ layer: 6, scope: 'all creatures', loseAll: true } satisfies StaticModifier],
}))
g.add('static', 'all creatures lose all abilities and have base power and toughness {p:num}/{t:num}.', s => ({
  kind: 'static' as const,
  statics: [
    { layer: 6, scope: 'all creatures', loseAll: true } satisfies StaticModifier,
    { layer: 7, sublayer: 'b', scope: 'all creatures', power: s.p, toughness: s.t } satisfies StaticModifier,
  ],
}))
g.add('static', 'all creatures are {sub:subtype}s.', s => ({
  kind: 'static' as const,
  statics: [{ layer: 4, scope: 'all creatures', setSubtype: s.sub } satisfies StaticModifier],
}))
g.add('static', 'goblins are {sub:subtype}s.', s => ({
  kind: 'static' as const,
  statics: [{ layer: 4, scope: 'goblins', setSubtype: s.sub } satisfies StaticModifier],
}))

// Replacement effects (CR 614, 616).
g.add('replacement', 'if a source would deal damage to a permanent or player, it deals double that damage to that permanent or player instead.', () => ({
  kind: 'replacement' as const,
  replacement: { kind: 'damage', bucket: 'other', op: 'double', target: 'any', label: 'Double damage' } satisfies ReplacementSpec,
}))
g.add('replacement', 'if a source would deal damage to a permanent or player, it deals that much damage plus {n:num} instead.', s => ({
  kind: 'replacement' as const,
  replacement: { kind: 'damage', bucket: 'other', op: 'add', amount: s.n, target: 'any', label: `Damage +${s.n}` } satisfies ReplacementSpec,
}))
g.add('replacement', 'if a creature would die, exile it instead.', () => ({
  kind: 'replacement' as const,
  replacement: { kind: 'die', bucket: 'other', to: 'exile', label: 'Exile instead of dying' } satisfies ReplacementSpec,
}))
g.add('replacement', "if this creature would die, shuffle it into its owner's library instead.", () => ({
  kind: 'replacement' as const,
  replacement: { kind: 'die', bucket: 'self', to: 'library', at: 'shuffle', label: "Shuffle into owner's library instead" } satisfies ReplacementSpec,
}))
g.add('replacement', "if a creature would die, shuffle it into its owner's library instead.", () => ({
  kind: 'replacement' as const,
  replacement: { kind: 'die', bucket: 'other', to: 'library', at: 'shuffle', label: "Shuffle into owner's library instead" } satisfies ReplacementSpec,
}))

// Top-level clause entry point.
g.add('clause', '{x:pregame}', s => s.x)
g.add('clause', '{k:kwlist}', s => ({ kind: 'keywords' as const, keywords: s.k as Keyword[] }))
g.add('clause', '{e:effect}.', s => ({ kind: 'instructions' as const, instructions: s.e as Instruction[] }))
g.add('clause', '{t:trigger}', s => s.t)
g.add('clause', '{st:static}', s => s.st)
g.add('clause', '{r:replacement}', s => s.r)

export const magicGrammar = g

/** Strips balanced reminder text parentheses (CR 207.2). */
export function stripReminder(text: string): string {
  let out = text
  while (/\([^()]*\)/.test(out)) out = out.replace(/\s*\([^()]*\)/g, '')
  return out.replace(/\s+\./g, '.').trim()
}

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function replaceSelf(clause: string, name: string): string {
  const full = baseName(name)
  let out = clause.replace(new RegExp(`\\b${escapeRegExp(full)}\\b`, 'gi'), '~')
  const comma = full.indexOf(',')
  if (comma > 0) {
    const short = full.slice(0, comma).trim()
    if (short.length >= 2) out = out.replace(new RegExp(`\\b${escapeRegExp(short)}\\b`, 'gi'), '~')
  }
  return out
}

function categoryOf(p: Print): CardCategory | undefined {
  const type = field(p, 'type').trim()
  if (basicManaOf(p)) return 'land'
  if (/^(?:(?:Legendary|Snow) )*(?:Artifact )?Creature(?:$| [-—] )/.test(type)) return 'creature'
  if (/^(?:Legendary )?Enchantment$/.test(type)) return 'enchantment'
  if (type === 'Instant') return 'instant'
  if (type === 'Sorcery') return 'sorcery'
  return undefined
}

function subtypesOf(type: string): string[] {
  const parts = type.split(/ [-—] /)
  if (parts.length < 2) return []
  return parts[1].trim().split(/\s+/).map(s => s.toLowerCase()).filter(Boolean)
}

/** Reads a card's normalized fields into typed data, or refuses it with explicit reasons. */
export function readCard(p: Print): ParsedCard {
  const name = baseName(p.name)
  const reasons: string[] = []
  if (p.faces.length > 1) reasons.push('multi-faced cards are not supported')
  if (field(p, 'script').trim()) reasons.push('cards with legacy scripts are not supported')

  const category = categoryOf(p)
  if (!category) {
    reasons.push(`unsupported card type "${field(p, 'type').trim() || 'unknown'}"`)
    return { ok: false, name, reasons }
  }

  if (category === 'land') {
    if (reasons.length) return { ok: false, name, reasons }
    return {
      ok: true, name, category, basicMana: basicManaOf(p),
      subtypes: subtypesOf(field(p, 'type')),
      keywords: [], instructions: [], triggers: [], statics: [], replacements: [], targetsNeeded: [],
    }
  }

  const cost = parseManaCost(field(p, 'cost'))
  if (!cost) reasons.push(`unsupported mana cost "${field(p, 'cost').trim()}"`)

  let power: number | undefined, toughness: number | undefined
  if (category === 'creature') {
    const pw = field(p, 'power').trim(), tg = field(p, 'toughness').trim()
    if (!/^\d+$/.test(pw) || !Number.isSafeInteger(Number(pw)) || !/^-?\d+$/.test(tg) || !Number.isSafeInteger(Number(tg))) {
      reasons.push(`unsupported power/toughness "${pw}/${tg}"`)
    } else {
      power = Number(pw)
      toughness = Number(tg)
    }
  }

  const keywords: Keyword[] = []
  const instructions: Instruction[] = []
  const triggers: TriggerSpec[] = []
  const statics: StaticModifier[] = []
  const replacements: ReplacementSpec[] = []

  const rawText = stripReminder(field(p, 'text'))
  const clauses = rawText ? rawText.split('|').map(s => s.trim()).filter(Boolean) : []
  for (const original of clauses) {
    const normalized = replaceSelf(original, name)
    const reading = g.read('clause', normalized)
    if (!reading.ok) {
      reasons.push(`${reading.why} clause: "${original}"`)
      continue
    }
    const val = reading.value as
      | { kind: 'pregame' }
      | { kind: 'keywords'; keywords: Keyword[] }
      | { kind: 'instructions'; instructions: Instruction[] }
      | { kind: 'trigger'; trigger: TriggerSpec }
      | { kind: 'static'; statics: StaticModifier[] }
      | { kind: 'replacement'; replacement: ReplacementSpec }
    if (val.kind === 'keywords') {
      for (const kw of val.keywords) if (!keywords.includes(kw)) keywords.push(kw)
    } else if (val.kind === 'instructions') {
      if (category === 'creature' || category === 'enchantment') {
        reasons.push(`spell instructions are not supported on permanents: "${original}"`)
      } else {
        instructions.push(...val.instructions)
      }
    } else if (val.kind === 'trigger') {
      if (category === 'instant' || category === 'sorcery') {
        reasons.push(`triggered abilities are not supported on instants or sorceries: "${original}"`)
      } else {
        triggers.push({ ...val.trigger, text: original })
      }
    } else if (val.kind === 'static') {
      if (category === 'instant' || category === 'sorcery') {
        reasons.push(`static abilities are not supported on instants or sorceries: "${original}"`)
      } else {
        statics.push(...val.statics)
      }
    } else if (val.kind === 'replacement') {
      if (category === 'instant' || category === 'sorcery') {
        reasons.push(`replacement effects are not supported on instants or sorceries: "${original}"`)
      } else {
        replacements.push({ ...val.replacement, label: `${name}: ${val.replacement.label}` })
      }
    }
  }

  if (reasons.length) return { ok: false, name, reasons }
  return {
    ok: true, name, category, cost, power, toughness,
    subtypes: subtypesOf(field(p, 'type')),
    keywords, instructions, triggers, statics, replacements,
    targetsNeeded: targetsOf(instructions),
  }
}

export interface AuditEntry { name: string; ok: boolean; reasons: string[] }

export function auditCard(p: Print): AuditEntry {
  const parsed = readCard(p)
  return parsed.ok ? { name: parsed.name, ok: true, reasons: [] } : { name: parsed.name, ok: false, reasons: parsed.reasons }
}

/** Reports unsupported card text deduplicated by base English card name. */
export function auditDeck(cards: readonly { print: Print; zone?: string }[]) {
  const seen = new Map<string, string[]>()
  for (const { print } of cards) {
    const entry = auditCard(print)
    if (entry.ok) continue
    const prev = seen.get(entry.name)
    if (!prev) seen.set(entry.name, [...new Set(entry.reasons)])
    else for (const r of entry.reasons) if (!prev.includes(r)) prev.push(r)
  }
  const distinct = [...seen.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, reasons]) => ({ name, reasons }))
  return { supported: distinct.length === 0, distinct }
}

/** Reports unsupported card text both by deck and by distinct card across decks. */
export function auditDecks(decks: Record<string, readonly { print: Print; zone?: string }[]>) {
  const byDeck: Record<string, { name: string; reasons: string[] }[]> = {}
  const cards = new Map<string, { reasons: string[]; decks: Set<string> }>()
  for (const [deckName, list] of Object.entries(decks)) {
    const result = auditDeck(list)
    byDeck[deckName] = result.distinct
    for (const entry of result.distinct) {
      let agg = cards.get(entry.name)
      if (!agg) cards.set(entry.name, agg = { reasons: [], decks: new Set() })
      agg.decks.add(deckName)
      for (const r of entry.reasons) if (!agg.reasons.includes(r)) agg.reasons.push(r)
    }
  }
  const byCard = [...cards.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, info]) => ({ name, reasons: info.reasons, decks: [...info.decks].sort() }))
  return { supported: byCard.length === 0, byDeck, byCard }
}
