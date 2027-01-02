import type { TurnTable } from '../../server/rules/formats.ts'
import { type Casting, creatures } from './casting.ts'
import type { DamageEvent } from './replacements.ts'
import * as teams from './teams.ts'

export type AttackTarget = { player: number } | { permanent: string }

export interface Combat extends Casting {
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
  // Creatures that had first strike or double strike when the first combat damage step began (510.4).
  firstStrikers?: string[]
  choosing?: string
  assigned?: Record<string, number>
  marked?: Record<string, number>
  details?: string[]
}
interface Subject { state: Combat; table: TurnTable; value?: number }

const activeSeats = (s: Subject) => teams.activeSeats(s.state)
const opponents = (s: Subject) => teams.opposingSeats(s.state)
const tag = (s: Subject, c: { card: { holder: number }; label: string }, multi: boolean) =>
  multi ? `${s.table.name(c.card.holder)} · ${c.label}` : c.label
const eligible = (s: Subject) => activeSeats(s).flatMap(seat => creatures(s, seat)).filter(c => !c.card.turn && s.state.ready?.includes(c.id))
const attacking = (s: Subject) => activeSeats(s).flatMap(seat => creatures(s, seat)).flatMap(c => {
  const target = s.state.attackers?.[c.id]
  return target ? [{ ...c, target }] : []
})
const attackingSeat = (s: Subject, seat: number) => attacking(s).filter(a => 'player' in a.target && a.target.player === seat)
const defendingGroup = (s: Subject, primarySeat: number) => teams.teamOf(s.state, primarySeat)
const attackingGroup = (s: Subject, primarySeat: number) => {
  const group = defendingGroup(s, primarySeat)
  return attacking(s).filter(a => 'player' in a.target && group.includes(a.target.player))
}
export const attackedDefenders = (s: Subject) => {
  if (!s.state.teams?.length) return opponents(s).filter(seat => attackingSeat(s, seat).length > 0)
  return s.state.teams.slice(1).filter(team => attackingGroup(s, team[0]).length > 0).map(team => team[0])
}
const defender = (s: Subject) => s.state.defenders![0]
const defenders = (s: Subject) => defendingGroup(s, defender(s)).flatMap(seat => creatures(s, seat)).filter(c => !c.card.turn)

export function attackText(s: Subject) {
  if (s.state.choosing) {
    const c = eligible(s).find(x => x.id === s.state.choosing)
    if (c) return `Who should ${tag(s, c, activeSeats(s).length > 1)} attack?`
  }
  return activeSeats(s).length > 1
    ? 'Choose untapped creatures your team controlled when this turn began.'
    : 'Choose untapped creatures you controlled when this turn began.'
}
export function attackChoices(s: Subject) {
  const foes = opponents(s), multiAtk = activeSeats(s).length > 1
  if (s.state.choosing) return [
    { port: 'remove', label: 'Do not attack' },
    ...foes.map(seat => ({ port: 'target', value: seat, label: `Attack ${s.table.name(seat)}` })),
  ]
  const selected = s.state.attackers ?? {}, count = Object.keys(selected).length
  return [
    count ? { port: 'attack', label: `Attack with ${count}` } : { port: 'none', label: 'Attack with no creatures' },
    ...eligible(s).map((c, value) => {
      const target = selected[c.id], name = tag(s, c, multiAtk)
      const label = foes.length === 1
        ? `${target ? 'Remove' : 'Add'} ${name}`
        : target && 'player' in target ? `${name} attacks ${s.table.name(target.player)}` : `Add ${name}`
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
  const group = attacking(s), multi = opponents(s).length > 1, multiAtk = activeSeats(s).length > 1
  for (const c of group) s.table.tap(c.card)
  s.state.declared = true
  delete s.state.choosing
  s.state.details = group.map(a => {
    const name = tag(s, a, multiAtk)
    return multi && 'player' in a.target ? `${name} attacks ${s.table.name(a.target.player)}` : `${name} attacks`
  })
  s.table.say(s.state.active!, `attacks with ${group.map(a => {
    const name = tag(s, a, multiAtk)
    return multi && 'player' in a.target ? `${name} (${s.table.name(a.target.player)})` : name
  }).join(', ')}`)
}

export function blockChoices(s: Subject) {
  const seat = defender(s), draft = s.state.draftBlocks ?? {}, targets = attackingGroup(s, seat)
  const multiDef = defendingGroup(s, seat).length > 1, multiAtk = activeSeats(s).length > 1
  if (s.state.choosing) return [
    { port: 'remove', label: 'Leave unassigned' },
    ...targets.map((c, value) => ({ port: 'assign', value, label: `Block ${tag(s, c, multiAtk)}` })),
  ]
  return [
    { port: 'block', label: Object.keys(draft).length ? 'Confirm blocks' : 'Declare no blockers' },
    ...defenders(s).map((c, value) => {
      const target = targets.find(a => a.id === draft[c.id]), name = tag(s, c, multiDef)
      return { port: 'choose', value, label: target ? `${name} blocks ${tag(s, target, multiAtk)}` : name }
    }),
  ]
}
export function blockText(s: Subject) {
  const seat = defender(s), multiDef = defendingGroup(s, seat).length > 1
  const c = defenders(s).find(d => d.id === s.state.choosing)
  if (c) return `Which attacker should ${tag(s, c, multiDef)} block?`
  const who = s.state.defenders?.length && opponents(s).length > 1
    ? ` (${defendingGroup(s, seat).map(x => s.table.name(x)).join(' & ')})` : ''
  return `Choose a blocker to assign or change its block, then confirm.${who}`
}
export function choose(s: Subject) { s.state.choosing = defenders(s)[s.value!].id }
export function assign(s: Subject) {
  const draft = s.state.draftBlocks ??= {}
  if (s.value === undefined) delete draft[s.state.choosing!]
  else draft[s.state.choosing!] = attackingGroup(s, defender(s))[s.value].id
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
  const group = defendingGroup(s, seat), multiAtk = activeSeats(s).length > 1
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
  const blocks = s.state.blocks ?? {}, live = group.flatMap(x => creatures(s, x)), multiDef = group.length > 1
  const mine = attackingGroup(s, seat).map(a => {
    const name = tag(s, a, multiAtk)
    const blockers = live.filter(b => blocks[b.id] === a.id)
    return blockers.length
      ? `${name} blocked by ${blockers.map(b => tag(s, b, multiDef)).join(', ')}` : `${name} unblocked`
  })
  s.table.say(seat, `declares blocks. ${mine.join('. ')}`)
  const waiting = (s.state.defenders ?? []).flatMap(x => defendingGroup(s, x))
  const allOpp = opponents(s).flatMap(opp => creatures(s, opp))
  s.state.details = attacking(s).map(a => {
    const name = tag(s, a, multiAtk)
    if ('player' in a.target && waiting.includes(a.target.player)) return `${name} attacks ${s.table.name(a.target.player)}`
    const blockers = allOpp.filter(b => blocks[b.id] === a.id)
    return blockers.length
      ? `${name} blocked by ${blockers.map(b => b.label).join(', ')}` : `${name} unblocked`
  })
}

function strikesNow(s: Subject, c: { id: string; keywords: string[] }, step: 'firstDamage' | 'damage'): boolean {
  if (step === 'firstDamage') return c.keywords.includes('first strike') || c.keywords.includes('double strike')
  if (s.state.firstStrikers) return c.keywords.includes('double strike') || !s.state.firstStrikers.includes(c.id)
  return true
}

/** CR 510.4: true iff at least one attacking or blocking creature has first strike or double strike. */
export function hasFirstStrikeCombat(s: Subject): boolean {
  return groups(s).some(({ a, blockers }) =>
    a.keywords.includes('first strike') || a.keywords.includes('double strike')
    || blockers.some(b => b.keywords.includes('first strike') || b.keywords.includes('double strike')),
  )
}

/** Record which combatants had first strike or double strike as the first combat damage step began (510.4). */
export function beginFirstStrike(s: Subject) {
  const ids: string[] = []
  for (const { a, blockers } of groups(s)) {
    if (a.keywords.includes('first strike') || a.keywords.includes('double strike')) ids.push(a.id)
    for (const b of blockers) {
      if (b.keywords.includes('first strike') || b.keywords.includes('double strike')) ids.push(b.id)
    }
  }
  s.state.firstStrikers = ids
}

// Each blocker can block just one creature, so its ID uniquely identifies an allocation.
export function split(s: Subject, step: 'firstDamage' | 'damage' = 'damage') {
  const amounts = s.state.assigned ?? {}
  for (const { a, blockers } of groups(s)) {
    if (blockers.length < 2 || !strikesNow(s, a, step)) continue
    const power = Math.max(0, a.power)
    const left = power - blockers.reduce((n, b) => n + (amounts[b.id] ?? 0), 0)
    if (left > 0) return { a, blockers, left, amounts }
  }
}
export function damageText(s: Subject, step: 'firstDamage' | 'damage' = 'damage') {
  const { a, left } = split(s, step)!
  return `Assign ${left} remaining damage from ${a.label}. Damage is dealt once all points are assigned.`
}
export function damageChoices(s: Subject, step: 'firstDamage' | 'damage' = 'damage') {
  const { blockers, left, amounts } = split(s, step)!
  return blockers.flatMap((b, value) => {
    const label = `${b.label} (${amounts[b.id] ?? 0} assigned)`
    return [{ port: 'point', value, label: `1 to ${label}` },
      ...(left > 1 ? [{ port: 'rest', value, label: `All ${left} to ${label}` }] : [])]
  })
}
export function allocate(s: Subject, all: boolean, step: 'firstDamage' | 'damage' = 'damage') {
  const { blockers, left } = split(s, step)!, id = blockers[s.value!].id
  const amounts = s.state.assigned ??= {}
  amounts[id] = (amounts[id] ?? 0) + (all ? left : 1)
}

/** Collects simultaneous combat damage events for CR 616 replacement processing and CR 903.10a tracking. */
export function deal(s: Subject, step: 'firstDamage' | 'damage' = 'damage'): DamageEvent[] {
  const { state, table } = s, events: DamageEvent[] = []
  const genOf = (card: { ext?: Record<string, unknown> }) => typeof card.ext?.gen === 'number' ? card.ext.gen : 0
  for (const { a, target, blocked, blockers } of groups(s)) {
    const aStrikes = strikesNow(s, a, step)
    const aPower = Math.max(0, a.power)
    const aDeathtouch = a.keywords.includes('deathtouch')
    if (aStrikes && aPower > 0 && !blocked && 'player' in target && state.order.includes(target.player)) {
      events.push({
        kind: 'damage', sourceId: a.id, sourceName: table.print(a.card).name, sourceController: a.card.holder,
        sourceDeathtouch: aDeathtouch, combat: true, target: { kind: 'player', seat: target.player }, amount: aPower, applied: [],
      })
    }
    for (const b of blockers) {
      if (aStrikes) {
        const amt = blockers.length === 1 ? aPower : (state.assigned?.[b.id] ?? 0)
        if (amt > 0) {
          events.push({
            kind: 'damage', sourceId: a.id, sourceName: table.print(a.card).name, sourceController: a.card.holder,
            sourceDeathtouch: aDeathtouch, combat: true, target: { kind: 'creature', cardId: b.id, gen: genOf(b.card) }, amount: amt, applied: [],
          })
        }
      }
      if (strikesNow(s, b, step)) {
        const bPower = Math.max(0, b.power)
        if (bPower > 0) {
          events.push({
            kind: 'damage', sourceId: b.id, sourceName: table.print(b.card).name, sourceController: b.card.holder,
            sourceDeathtouch: b.keywords.includes('deathtouch'), combat: true, target: { kind: 'creature', cardId: a.id, gen: genOf(a.card) }, amount: bPower, applied: [],
          })
        }
      }
    }
  }
  delete state.assigned
  state.details = []
  return events
}

export function clearCombat(state: Combat) {
  delete state.attackers
  delete state.declared
  delete state.defenders
  delete state.blocks
  delete state.draftBlocks
  delete state.blocked
  delete state.firstStrikers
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
  if (state.defenders) {
    if (state.teams?.length) {
      state.defenders = attackedDefenders(s)
    } else {
      state.defenders = state.defenders.filter(seat => !losers.includes(seat))
    }
  }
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
  if (state.firstStrikers) {
    state.firstStrikers = state.firstStrikers.filter(id => live.has(id))
    if (!state.firstStrikers.length) delete state.firstStrikers
  }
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
