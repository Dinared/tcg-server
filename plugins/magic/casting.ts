import { field } from '../../server/cardDb.ts'
import type { GameCard, Print } from '../../server/game.ts'
import type { TurnState, TurnTable } from '../../server/rules/formats.ts'
import type { Choice } from '../../server/rules/gate.ts'
import * as commander from './commander.ts'

const basics = new Map([['Plains', 'W'], ['Island', 'U'], ['Swamp', 'B'], ['Mountain', 'R'], ['Forest', 'G'], ['Wastes', 'C']])
const basicMana = (p: Print) => basics.get(p.name.replace(/^Snow-Covered /, '').replace(/ \([^()]*\)$/, ''))

/** Fixed mana costs only. Pay specific symbols first so generic costs never consume required mana. */
function cost(p: Print) {
  const raw = field(p, 'cost').trim()
  if (!/^(?:\{(?:[0-9]{1,2}|[WUBRGC])\})+$/.test(raw)) return
  const symbols = raw.match(/[0-9]+|[WUBRGC]/g)!
  const generic = symbols.reduce((n, x) => n + (Number(x) || 0), 0)
  return [...symbols.filter(x => /[WUBRGC]/.test(x)), ...Array<string>(generic).fill('*')]
}

const pregameLine = /^(?:Partner|Partner[-—][^|,]+|Friends forever|Choose a Background|Doctor's companion|.+ can be your commander\.?)$/i

/** No card text interpreter. Only single-faced, ability-free creatures (including pregame commander text) and blank spell fixtures. */
function spell(p: Print) {
  const type = field(p, 'type').trim(), text = field(p, 'text').trim()
  const lines = text ? text.split('|').map(l => l.trim()).filter(Boolean) : []
  if (p.faces.length > 1 || field(p, 'script').trim() || lines.some(l => !pregameLine.test(l))) return
  if (/^(?:(?:Legendary|Snow) )*(?:Artifact )?Creature(?:$| [-—] )/.test(type) &&
    /^\d+$/.test(field(p, 'power')) && Number.isSafeInteger(Number(field(p, 'power'))) &&
    /^-?\d+$/.test(field(p, 'toughness')) && Number.isSafeInteger(Number(field(p, 'toughness')))) return 'creature'
  if (type === 'Instant') return 'instant'
  if (type === 'Sorcery') return 'sorcery'
}

export function creatures({ table }: { table: TurnTable }, seat: number) {
  return table.field(seat).flatMap((card, i) => {
    const p = table.print(card)
    if (spell(p) !== 'creature') return []
    const power = Number(field(p, 'power')), toughness = Number(field(p, 'toughness'))
    return [{ card, id: card.id, power, toughness, label: `#${i + 1} ${p.name} ${power}/${toughness}` }]
  })
}

interface Unit { mana: string; source?: string }
/** A private draft. Until confirmation, tapping, spending and zone changes are only proposed. */
interface Payment {
  caster: number
  card: string
  cost: string[]
  paid: Unit[]
  /** Cast from the command zone, with this much commander tax included in `cost` (903.8). */
  tax?: number
}

export interface Casting extends TurnState, commander.Commanders {
  landPlayed?: boolean
  payment?: Payment
}

export interface CastSubject {
  state: Casting
  table: TurnTable
  rules: { commanderTax: number; commanderDamage: number | null }
  value?: number
}

function resources({ state, table }: CastSubject, seat: number): Unit[] {
  const units: Unit[] = (state.mana?.[seat] ?? []).map(mana => ({ mana }))
  for (const card of table.field(seat)) {
    const mana = basicMana(table.print(card))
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

// Equal sources are interchangeable in the supported subset. Keep each prompt small.
function distinct(choices: Choice[]) {
  const labels = new Set<string>()
  return choices.filter(c => {
    if (labels.has(c.label)) return false
    labels.add(c.label)
    return true
  })
}

export function actions(s: CastSubject, main: boolean): Choice[] {
  const { state, table } = s, seat = state.priority!
  const choices: Choice[] = [{ port: 'pass', label: 'Pass priority' }]
  const available = resources(s, seat)
  table.field(seat).forEach((card, value) => {
    const p = table.print(card), mana = basicMana(p)
    if (mana && !card.turn) choices.push({ port: 'tap', value, label: `Tap ${p.name} for {${mana}}` })
  })
  table.hand(seat).forEach((card, value) => {
    const p = table.print(card)
    if (basicMana(p)) {
      if (main && !state.landPlayed) choices.push({ port: 'land', value, label: `Play ${p.name}` })
      return
    }
    const kind = spell(p)
    if (!kind || (!main && kind !== 'instant')) return
    const price = cost(p)
    if (price && canPay(price, available)) choices.push({ port: 'cast', value, label: `Cast ${p.name} ${field(p, 'cost')}` })
  })
  commander.castable(s, seat).forEach((card, value) => {
    const p = table.print(card), kind = spell(p), price = cost(p), tax = commander.tax(s, seat, card)
    if (!price || !kind || (!main && kind !== 'instant')) return
    if (canPay([...price, ...Array<string>(tax).fill('*')], available)) {
      choices.push({ port: 'command', value, label: `Cast ${p.name} from the command zone ${field(p, 'cost')}${tax ? ` plus {${tax}} tax` : ''}` })
    }
  })
  return distinct(choices)
}

export function playLand({ state, table, value }: CastSubject) {
  const seat = state.priority!, card = table.hand(seat)[value!]
  table.playPermanent(card)
  state.landPlayed = true
  state.passes = 0
  table.say(seat, `plays ${table.print(card).name}`)
}

export function tap({ state, table, value }: CastSubject) {
  const seat = state.priority!, card = table.field(seat)[value!], p = table.print(card), mana = basicMana(p)!
  table.tap(card)
  const pools = state.mana ??= {}
  ;(pools[seat] ??= []).push(mana)
  state.passes = 0
  table.say(seat, `taps ${p.name} for {${mana}}`)
}

export function propose({ state, table, value }: CastSubject) {
  const caster = state.priority!, card = table.hand(caster)[value!]
  state.payment = { caster, card: card.id, cost: cost(table.print(card))!, paid: [] }
  delete state.priority
}

/** The tax is locked in with the rest of the cost (601.2f). */
export function proposeCommander(s: CastSubject) {
  const { state, table, value } = s, caster = state.priority!, card = commander.castable(s, caster)[value!]
  const tax = commander.tax(s, caster, card)
  state.payment = { caster, card: card.id, cost: [...cost(table.print(card))!, ...Array<string>(tax).fill('*')], paid: [], tax }
  delete state.priority
}

function candidate(s: CastSubject) {
  const { caster, card, tax } = s.state.payment!
  return (tax === undefined ? s.table.hand(caster) : commander.castable(s, caster)).find(c => c.id === card)
}
const proposed = (s: CastSubject) => candidate(s)!

export function paymentText(s: CastSubject) {
  const { cost, paid } = s.state.payment!, p = s.table.print(proposed(s))
  const remaining = cost.slice(paid.length).map(x => x === '*' ? '{1}' : `{${x}}`).join('')
  const selected = paid.map(u => `{${u.mana}}`).join('')
  const tax = s.state.payment!.tax ? ` plus {${s.state.payment!.tax}} commander tax` : ''
  return `${p.name} ${field(p, 'cost')}${tax}. ${selected ? `Selected ${selected}. ` : ''}${remaining ? `Still needed ${remaining}.` : 'Ready to cast.'}`
}

export function paymentChoices(s: CastSubject): Choice[] {
  const { caster, cost, paid } = s.state.payment!, need = cost[paid.length]
  const choices: Choice[] = []
  if (!need) choices.push({ port: 'confirm', label: 'Cast spell' })
  else resources(s, caster).forEach(({ source, mana }, value) => {
    if (need !== '*' && mana !== need) return
    const land = source && s.table.field(caster).find(c => c.id === source)
    choices.push({ port: 'spend', value, label: land ? `Tap ${s.table.print(land).name} for {${mana}}` : `Use {${mana}} from pool` })
  })
  choices.push({ port: 'cancel', label: 'Cancel' })
  return distinct(choices)
}

export function reserve(s: CastSubject) {
  const draft = s.state.payment!
  draft.paid.push(resources(s, draft.caster)[s.value!])
}

export function endPayment({ state }: CastSubject) {
  state.priority = state.payment!.caster
  delete state.payment
}

export function commit(s: CastSubject) {
  const { state, table } = s, { caster, paid, tax } = state.payment!, card = proposed(s)
  for (const { source, mana } of paid) {
    if (source) table.tap(table.field(caster).find(c => c.id === source)!)
    else {
      const pool = state.mana![caster]
      pool.splice(pool.indexOf(mana), 1)
    }
  }
  table.cast(card)
  state.passes = 0
  table.say(caster, `casts ${table.print(card).name} ${field(table.print(card), 'cost')}${tax === undefined ? '' : ` from the command zone${tax ? ` with {${tax}} tax` : ''}`}`)
  // A completed cast counts even if the spell is later countered (903.8).
  if (tax !== undefined) commander.recordCast(s, caster, card)
  endPayment(s)
}

export function paymentValid(s: CastSubject) {
  const { state, table } = s, draft = state.payment
  if (!draft || !candidate(s)) return false
  const units: Unit[] = (state.mana?.[draft.caster] ?? []).map(mana => ({ mana }))
  for (const card of table.field(draft.caster)) {
    const mana = basicMana(table.print(card))
    if (!card.turn && mana) units.push({ mana, source: card.id })
  }
  for (const used of draft.paid) {
    const at = units.findIndex(u => u.source === used.source && u.mana === used.mana)
    if (at < 0) return false
    units.splice(at, 1)
  }
  return true
}

export function resolve({ state, table }: CastSubject) {
  const item = state.stack!.at(-1)!
  const name = item.card ? table.print(item.card).name : item.name ?? 'ability'
  table.resolve(!!item.card && spell(table.print(item.card)) === 'creature')
  table.say(item.controller, `resolves ${name}`)
  state.passes = 0
}
