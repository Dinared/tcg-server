import type { GameCard } from '../../server/game.ts'
import type { TurnTable } from '../../server/rules/formats.ts'
import { creatures } from './casting.ts'

export type AttackTarget = { player: number } | { permanent: string }

export interface Combat {
  active: number | null
  order: number[]
  ready?: string[]
  attackers?: Record<string, AttackTarget>
  // Recorded when attackers are declared so 508.8 does not skip blocks if they all leave.
  declared?: boolean
  // Surviving attacked players still to declare blockers in APNAP order (802.4).
  defenders?: number[]
  // Current defender's private uncommitted blocker assignments.
  draftBlocks?: Record<string, string>
  // Committed blocking relationships (blocker ID -> attacker ID).
  blocks?: Record<string, string>
  // Keep blocked status even when all blockers leave combat (509.1h).
  blocked?: string[]
  choosing?: string
  assigned?: Record<string, number>
  marked?: Record<string, number>
  details?: string[]
}
interface Subject { state: Combat; table: TurnTable; value?: number }

const opponents = (s: Subject) => s.state.order.filter(seat => seat !== s.state.active)
const eligible = (s: Subject) => s.state.active === null ? [] : creatures(s, s.state.active).filter(c => !c.card.turn && s.state.ready?.includes(c.id))
const attacking = (s: Subject) => s.state.active === null ? [] : creatures(s, s.state.active).flatMap(c => {
  const target = s.state.attackers?.[c.id]
  return target ? [{ ...c, target }] : []
})
const attackingSeat = (s: Subject, seat: number) => attacking(s).filter(a => 'player' in a.target && a.target.player === seat)
export const attackedDefenders = (s: Subject) => opponents(s).filter(seat => attackingSeat(s, seat).length > 0)
const defender = (s: Subject) => s.state.defenders![0]
const defenders = (s: Subject) => creatures(s, defender(s)).filter(c => !c.card.turn)

export function attackText(s: Subject) {
  if (s.state.choosing) {
    const c = eligible(s).find(x => x.id === s.state.choosing)
    if (c) return `Who should ${c.label} attack?`
  }
  return 'Choose untapped creatures you controlled when this turn began.'
}
export function attackChoices(s: Subject) {
  const foes = opponents(s)
  if (s.state.choosing) return [
    { port: 'remove', label: 'Do not attack' },
    ...foes.map(seat => ({ port: 'target', value: seat, label: `Attack ${s.table.name(seat)}` })),
  ]
  const selected = s.state.attackers ?? {}, count = Object.keys(selected).length
  return [
    count ? { port: 'attack', label: `Attack with ${count}` } : { port: 'none', label: 'Attack with no creatures' },
    ...eligible(s).map((c, value) => {
      const target = selected[c.id]
      const label = foes.length === 1
        ? `${target ? 'Remove' : 'Add'} ${c.label}`
        : target && 'player' in target ? `${c.label} attacks ${s.table.name(target.player)}` : `Add ${c.label}`
      return { port: 'toggle', value, label }
    }),
  ]
}
export function toggle(s: Subject) {
  const id = eligible(s)[s.value!].id, foes = opponents(s)
  if (foes.length === 1) {
    const selected = s.state.attackers ??= {}
    if (selected[id]) delete selected[id]
    else selected[id] = { player: foes[0] }
  } else s.state.choosing = id
}
export function target(s: Subject) {
  ;(s.state.attackers ??= {})[s.state.choosing!] = { player: s.value! }
  delete s.state.choosing
}
export function unassign(s: Subject) {
  if (s.state.attackers) delete s.state.attackers[s.state.choosing!]
  delete s.state.choosing
}
export function attack(s: Subject) {
  const group = attacking(s), multi = opponents(s).length > 1
  for (const c of group) s.table.tap(c.card)
  s.state.declared = true
  delete s.state.choosing
  s.state.details = group.map(a => multi && 'player' in a.target ? `${a.label} attacks ${s.table.name(a.target.player)}` : `${a.label} attacks`)
  s.table.say(s.state.active!, `attacks with ${group.map(a => multi && 'player' in a.target ? `${a.label} (${s.table.name(a.target.player)})` : a.label).join(', ')}`)
}

export function blockChoices(s: Subject) {
  const seat = defender(s), draft = s.state.draftBlocks ?? {}, targets = attackingSeat(s, seat)
  if (s.state.choosing) return [
    { port: 'remove', label: 'Leave unassigned' },
    ...targets.map((c, value) => ({ port: 'assign', value, label: `Block ${c.label}` })),
  ]
  return [
    { port: 'block', label: Object.keys(draft).length ? 'Confirm blocks' : 'Declare no blockers' },
    ...defenders(s).map((c, value) => {
      const target = targets.find(a => a.id === draft[c.id])
      return { port: 'choose', value, label: target ? `${c.label} blocks ${target.label}` : c.label }
    }),
  ]
}
export function blockText(s: Subject) {
  const c = defenders(s).find(d => d.id === s.state.choosing)
  if (c) return `Which attacker should ${c.label} block?`
  const who = s.state.defenders?.length && opponents(s).length > 1 ? ` (${s.table.name(defender(s))})` : ''
  return `Choose a blocker to assign or change its block, then confirm.${who}`
}
export function choose(s: Subject) { s.state.choosing = defenders(s)[s.value!].id }
export function assign(s: Subject) {
  const draft = s.state.draftBlocks ??= {}
  if (s.value === undefined) delete draft[s.state.choosing!]
  else draft[s.state.choosing!] = attackingSeat(s, defender(s))[s.value].id
  delete s.state.choosing
}

function groups(s: Subject) {
  const blocks = s.state.blocks ?? {}, blocked = s.state.blocked ?? []
  const live = opponents(s).flatMap(seat => creatures(s, seat))
  return attacking(s).map(a => ({
    a, target: a.target, blocked: blocked.includes(a.id), blockers: live.filter(b => blocks[b.id] === a.id),
  }))
}
export function block(s: Subject) {
  const seat = s.state.defenders!.shift()!
  const draft = s.state.draftBlocks ?? {}
  if (Object.keys(draft).length) {
    const blocks = s.state.blocks ??= {}
    const blocked = s.state.blocked ??= []
    for (const [blockerId, attackerId] of Object.entries(draft)) {
      blocks[blockerId] = attackerId
      if (!blocked.includes(attackerId)) blocked.push(attackerId)
    }
  }
  delete s.state.draftBlocks
  delete s.state.choosing
  const blocks = s.state.blocks ?? {}, live = creatures(s, seat)
  const mine = attackingSeat(s, seat).map(a => {
    const blockers = live.filter(b => blocks[b.id] === a.id)
    return blockers.length
      ? `${a.label} blocked by ${blockers.map(b => b.label).join(', ')}` : `${a.label} unblocked`
  })
  s.table.say(seat, `declares blocks. ${mine.join('. ')}`)
  const waiting = s.state.defenders ?? []
  const allOpp = opponents(s).flatMap(opp => creatures(s, opp))
  s.state.details = attacking(s).map(a => {
    if ('player' in a.target && waiting.includes(a.target.player)) return `${a.label} attacks ${s.table.name(a.target.player)}`
    const blockers = allOpp.filter(b => blocks[b.id] === a.id)
    return blockers.length
      ? `${a.label} blocked by ${blockers.map(b => b.label).join(', ')}` : `${a.label} unblocked`
  })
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

/** Returns the combat damage each attacker dealt to a player, for commander damage (903.10a). */
export function deal(s: Subject) {
  const { state, table } = s, marked = state.marked ??= {}
  const damage = new Map<number, number>(), hits: { card: GameCard; player: number; n: number }[] = []
  const mark = (id: string, n: number) => { marked[id] = (marked[id] ?? 0) + n }
  for (const { a, target, blocked, blockers } of groups(s)) {
    if (!blocked && 'player' in target && state.order.includes(target.player)) {
      damage.set(target.player, (damage.get(target.player) ?? 0) + a.power)
      hits.push({ card: a.card, player: target.player, n: a.power })
    }
    for (const b of blockers) {
      mark(b.id, blockers.length === 1 ? a.power : state.assigned?.[b.id] ?? 0)
      mark(a.id, b.power)
    }
  }
  delete state.assigned
  for (const seat of state.order) {
    const n = damage.get(seat) ?? 0
    if (n) {
      const life = table.adjustStat(seat, 'Life', -n)
      table.say(seat, `takes ${n} combat damage and has ${life} life`)
    }
  }
  state.details = []
  for (const seat of state.order) {
    for (const c of creatures(s, seat)) {
      const n = marked[c.id]
      if (n) table.say(seat, `— ${c.label} takes ${n} damage`)
    }
  }
  return hits
}

export function clearCombat(state: Combat) {
  delete state.attackers
  delete state.declared
  delete state.defenders
  delete state.blocks
  delete state.draftBlocks
  delete state.blocked
  delete state.choosing
  delete state.assigned
}

export function removeFromCombat(state: Combat, cardId: string) {
  if (state.attackers) delete state.attackers[cardId]
  if (state.blocked) {
    const i = state.blocked.indexOf(cardId)
    if (i >= 0) state.blocked.splice(i, 1)
  }
  for (const map of [state.blocks, state.draftBlocks]) {
    if (!map) continue
    delete map[cardId]
    for (const [blockerId, attackerId] of Object.entries(map)) {
      if (attackerId === cardId) delete map[blockerId]
    }
  }
  if (state.assigned) delete state.assigned[cardId]
  if (state.choosing === cardId) delete state.choosing
}

export function reconcileCombat(s: Subject, losers: number[], at: string) {
  const { state } = s
  if (state.defenders) state.defenders = state.defenders.filter(seat => !losers.includes(seat))
  const live = new Set(s.table.tableCards().map(c => c.id))
  if (state.attackers) {
    for (const [id, target] of Object.entries(state.attackers)) {
      if (!live.has(id) || (at === 'declare' && 'player' in target && losers.includes(target.player))) {
        delete state.attackers[id]
      }
    }
    if (!Object.keys(state.attackers).length) delete state.attackers
  }
  if (state.blocked) {
    state.blocked = state.blocked.filter(id => live.has(id) && !!state.attackers?.[id])
    if (!state.blocked.length) delete state.blocked
  }
  for (const map of [state.blocks, state.draftBlocks]) {
    if (!map) continue
    for (const [blockerId, attackerId] of Object.entries(map)) {
      if (!live.has(blockerId) || !state.attackers?.[attackerId]) delete map[blockerId]
    }
  }
  if (state.blocks && !Object.keys(state.blocks).length) delete state.blocks
  if (state.draftBlocks && !Object.keys(state.draftBlocks).length) delete state.draftBlocks
  if (state.assigned) {
    for (const id of Object.keys(state.assigned)) if (!live.has(id)) delete state.assigned[id]
    if (!Object.keys(state.assigned).length) delete state.assigned
  }
  if (state.choosing) {
    if (at === 'declare' && (opponents(s).length <= 1 || !eligible(s).some(c => c.id === state.choosing))) {
      delete state.choosing
    } else if (at === 'block' && (!state.defenders?.length || !defenders(s).some(c => c.id === state.choosing))) {
      delete state.choosing
    }
  }
}
