import type { TurnTable } from '../../server/rules/formats.ts'

export interface TeamState {
  teams?: number[][]
  teamPassed?: number[]
  active: number | null
  order: number[]
  priority?: number
  passes: number
  winners?: number[]
}

export interface TeamRules {
  teams?: number[][]
  sharedLife?: boolean
  sharedTeamLoss?: boolean
  poisonLoss?: number
}

export const isTeamGame = (state: Pick<TeamState, 'teams'>) => !!state.teams?.length

export function activeSeats(state: Pick<TeamState, 'active' | 'teams'>): number[] {
  if (state.active === null) return []
  return state.teams?.length ? state.teams[0] : [state.active]
}

export const isActiveSeat = (state: Pick<TeamState, 'active' | 'teams'>, seat: number) => activeSeats(state).includes(seat)

export function teamOf(state: Pick<TeamState, 'teams'>, seat: number): number[] {
  return state.teams?.find(t => t.includes(seat)) ?? [seat]
}

export function teamIndexOf(state: Pick<TeamState, 'teams'>, seat: number): number {
  return state.teams ? state.teams.findIndex(t => t.includes(seat)) : -1
}

export function primary(state: Pick<TeamState, 'teams'>, seat: number): number {
  return teamOf(state, seat)[0]
}

export function sameTeam(state: Pick<TeamState, 'teams'>, a: number, b: number): boolean {
  return a === b || (!!state.teams && teamOf(state, a).includes(b))
}

export function opponentsOf(state: Pick<TeamState, 'order' | 'teams'>, seat: number): number[] {
  return state.order.filter(s => !sameTeam(state, seat, s))
}

export function opposingSeats(state: Pick<TeamState, 'active' | 'order' | 'teams'>): number[] {
  const active = activeSeats(state)
  return state.order.filter(s => !active.includes(s))
}

export function passLimit(state: Pick<TeamState, 'order' | 'teams'>): number {
  return state.teams?.length ? state.teams.length : state.order.length
}

/** Seats on the current priority team that have not yet passed priority in this window (CR 805.5). */
export function pendingPrioritySeats(state: Pick<TeamState, 'priority' | 'teams' | 'teamPassed'>): number[] {
  if (state.priority === undefined) return []
  if (!state.teams?.length) return [state.priority]
  return teamOf(state, state.priority).filter(s => !state.teamPassed?.includes(s))
}

/** Records a pass from `actor`. In team games, `state.passes` increments only once the whole team has passed (CR 805.5b). */
export function recordPass(state: TeamState, actor: number) {
  if (!state.teams?.length) {
    state.passes++
    return
  }
  const passed = (state.teamPassed ??= [])
  if (!passed.includes(actor)) passed.push(actor)
  if (pendingPrioritySeats(state).length === 0) {
    delete state.teamPassed
    state.passes++
  }
}

export function nextPriority(state: Pick<TeamState, 'priority' | 'order' | 'teams'>): number {
  if (!state.teams?.length) {
    return state.order[(state.order.indexOf(state.priority!) + 1) % state.order.length]
  }
  const ti = teamIndexOf(state, state.priority!)
  return state.teams[(ti + 1) % state.teams.length][0]
}

export function rotateTurn(state: TeamState) {
  if (!state.teams?.length) {
    if (state.active !== null) state.order.push(state.order.shift()!)
    state.active = state.order[0]
    return
  }
  if (state.active !== null) state.teams.push(state.teams.shift()!)
  state.order = state.teams.flat()
  state.active = state.teams[0]?.[0] ?? null
}

/** Adjusts life for `seat`, mirroring across teammates when the format uses a shared team life total (CR 810.4, 810.9). */
export function adjustLife(s: { state: TeamState; table: TurnTable; rules: TeamRules }, seat: number, delta: number): number {
  if (s.rules.sharedLife && s.state.teams?.length) {
    let last = 0
    for (const member of teamOf(s.state, seat)) last = s.table.adjustStat(member, 'Life', delta)
    return last
  }
  return s.table.adjustStat(seat, 'Life', delta)
}

/** Adjusts poison counters for `seat`, mirroring across teammates when the format uses shared team poison (CR 810.10). */
export function adjustPoison(s: { state: TeamState; table: TurnTable; rules: TeamRules }, seat: number, delta: number): number {
  if (!s.table.hasStat('Poison')) return 0
  if (s.rules.sharedLife && s.state.teams?.length) {
    let last = 0
    for (const member of teamOf(s.state, seat)) last = s.table.adjustStat(member, 'Poison', delta)
    return last
  }
  return s.table.adjustStat(seat, 'Poison', delta)
}

/** Expands losing seats to their whole team when the format uses shared team loss (CR 810.8a–b). */
export function expandLosers(s: { state: TeamState; rules: TeamRules }, rawLosers: number[]): number[] {
  const filtered = rawLosers.filter(seat => s.state.order.includes(seat))
  if (!filtered.length) return []
  const set = new Set(filtered)
  if (s.rules.sharedTeamLoss && s.state.teams?.length) {
    for (const seat of filtered) {
      for (const member of teamOf(s.state, seat)) {
        if (s.state.order.includes(member)) set.add(member)
      }
    }
  }
  return s.state.order.filter(seat => set.has(seat))
}

export function boardLines(s: { state: TeamState; table: TurnTable; rules: TeamRules }): string[] {
  const { state, table, rules } = s
  if (!state.teams?.length) return []
  return state.teams.map((team, i) => {
    const names = team.map(seat => table.name(seat)).join(' & ')
    if (rules.sharedLife) {
      const life = table.stat(team[0], 'Life')
      const poison = table.hasStat('Poison') ? table.stat(team[0], 'Poison') : 0
      return `Team ${i + 1}: ${names} (${life} life${poison > 0 ? `, ${poison} poison` : ''})`
    }
    return `Team ${i + 1}: ${names}`
  })
}
