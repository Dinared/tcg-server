import { field } from '../../server/cardDb.ts'
import type { TurnTable } from '../../server/rules/formats.ts'
import { spell } from './casting.ts'

export interface Combat {
  active: number
  order: number[]
  ready?: string[]
  attackers?: string[]
  // Keep declarations even when a blocker leaves combat (509.1h).
  blocks?: Record<string, string>
  choosing?: string
  assigned?: Record<string, number>
  marked?: Record<string, number>
  details?: string[]
}
interface Subject { state: Combat; table: TurnTable; value?: number }

function creatures({ table }: Subject, seat: number) {
  return table.field(seat).flatMap((card, i) => {
    const p = table.print(card)
    if (spell(p) !== 'creature') return []
    const power = Number(field(p, 'power')), toughness = Number(field(p, 'toughness'))
    return [{ card, id: card.id, power, toughness, label: `#${i + 1} ${p.name} ${power}/${toughness}` }]
  })
}
const eligible = (s: Subject) => creatures(s, s.state.active).filter(c => !c.card.turn && s.state.ready?.includes(c.id))
const attacking = (s: Subject) => creatures(s, s.state.active).filter(c => s.state.attackers?.includes(c.id))
const defenders = (s: Subject) => creatures(s, s.state.order[1]).filter(c => !c.card.turn)

export function attackChoices(s: Subject) {
  const selected = s.state.attackers ?? []
  return [
    selected.length ? { port: 'attack', label: `Attack with ${selected.length}` } : { port: 'none', label: 'Attack with no creatures' },
    ...eligible(s).map((c, value) => ({ port: 'toggle', value, label: `${selected.includes(c.id) ? 'Remove' : 'Add'} ${c.label}` })),
  ]
}
export function toggle(s: Subject) {
  const id = eligible(s)[s.value!].id, selected = s.state.attackers ??= []
  if (selected.includes(id)) selected.splice(selected.indexOf(id), 1)
  else selected.push(id)
}
export function attack(s: Subject) {
  const group = attacking(s)
  for (const c of group) s.table.tap(c.card)
  s.state.details = group.map(c => `${c.label} attacks`)
  s.table.say(s.state.active, `attacks with ${group.map(c => c.label).join(', ')}`)
}

export function blockChoices(s: Subject) {
  const { blocks = {}, choosing } = s.state, targets = attacking(s)
  if (choosing) return [
    { port: 'remove', label: 'Leave unassigned' },
    ...targets.map((c, value) => ({ port: 'assign', value, label: `Block ${c.label}` })),
  ]
  return [
    { port: 'block', label: Object.keys(blocks).length ? 'Confirm blocks' : 'Declare no blockers' },
    ...defenders(s).map((c, value) => {
      const target = targets.find(a => a.id === blocks[c.id])
      return { port: 'choose', value, label: target ? `${c.label} blocks ${target.label}` : c.label }
    }),
  ]
}
export function blockText(s: Subject) {
  const c = defenders(s).find(d => d.id === s.state.choosing)
  return c ? `Which attacker should ${c.label} block?` : 'Choose a blocker to assign or change its block, then confirm.'
}
export function choose(s: Subject) { s.state.choosing = defenders(s)[s.value!].id }
export function assign(s: Subject) {
  const blocks = s.state.blocks ??= {}
  if (s.value === undefined) delete blocks[s.state.choosing!]
  else blocks[s.state.choosing!] = attacking(s)[s.value].id
  delete s.state.choosing
}

function groups(s: Subject) {
  const blocks = s.state.blocks ?? {}, live = creatures(s, s.state.order[1])
  return attacking(s).map(a => ({
    a, blocked: Object.values(blocks).includes(a.id), blockers: live.filter(b => blocks[b.id] === a.id),
  }))
}
export function block(s: Subject) {
  s.state.details = groups(s).map(({ a, blockers }) => blockers.length
    ? `${a.label} blocked by ${blockers.map(b => b.label).join(', ')}` : `${a.label} unblocked`)
  s.table.say(s.state.order[1], `declares blocks. ${s.state.details.join('. ')}`)
}

// Each blocker can block just one creature, so its ID uniquely identifies an allocation.
export function split(s: Subject) {
  const amounts = s.state.assigned ?? {}
  for (const { a, blockers } of groups(s)) {
    if (blockers.length < 2) continue
    const left = a.power - blockers.reduce((n, b) => n + (amounts[b.id] ?? 0), 0)
    if (left > 0) return { a, blockers, left, amounts }
  }
}
export function damageText(s: Subject) {
  const { a, left } = split(s)!
  return `Assign ${left} remaining damage from ${a.label}. Damage is dealt once all points are assigned.`
}
export function damageChoices(s: Subject) {
  const { blockers, left, amounts } = split(s)!
  return blockers.flatMap((b, value) => {
    const label = `${b.label} (${amounts[b.id] ?? 0} assigned)`
    return [{ port: 'point', value, label: `1 to ${label}` },
      ...(left > 1 ? [{ port: 'rest', value, label: `All ${left} to ${label}` }] : [])]
  })
}
export function allocate(s: Subject, all: boolean) {
  const { blockers, left } = split(s)!, id = blockers[s.value!].id
  const amounts = s.state.assigned ??= {}
  amounts[id] = (amounts[id] ?? 0) + (all ? left : 1)
}

export function deal(s: Subject) {
  const { state, table } = s, defender = state.order[1], marked = state.marked ??= {}
  let damage = 0
  const mark = (id: string, n: number) => { marked[id] = (marked[id] ?? 0) + n }
  for (const { a, blocked, blockers } of groups(s)) {
    if (!blocked) damage += a.power
    for (const b of blockers) {
      mark(b.id, blockers.length === 1 ? a.power : state.assigned?.[b.id] ?? 0)
      mark(a.id, b.power)
    }
  }
  delete state.assigned
  const life = damage ? table.adjustStat(defender, 'Life', -damage) : undefined
  if (life !== undefined) table.say(defender, `takes ${damage} combat damage and has ${life} life`)
  const dead = []
  state.details = []
  for (const seat of state.order) {
    for (const c of creatures(s, seat)) {
      const n = marked[c.id]
      if (!n) continue
      const lethal = n >= c.toughness
      table.say(seat, `— ${c.label} takes ${n} damage${lethal ? ' and dies' : ''}`)
      if (lethal) {
        dead.push(c.card)
        delete marked[c.id]
      } else state.details.push(`${table.name(seat)} · ${c.label} · ${n} damage`)
    }
  }
  if (dead.length) table.bury(dead)
  return life !== undefined && life <= 0
}
