import type { GameCard } from '../../server/game.ts'
import type { DesignatedCard, TurnState, TurnTable } from '../../server/rules/formats.ts'
import type { Choice } from '../../server/rules/gate.ts'

export interface PendingReplacement {
  commander: string
  to: 'hand' | 'library'
  at?: 'top' | 'bottom' | 'shuffle'
}

/** Commanders are tracked by stable designation IDs stamped on card.ext (CR 903.3). */
export interface Commanders extends TurnState {
  order: number[]
  commanders?: {
    /** Designated commanders in setup order (CR 103.2c, 903.3). */
    list: DesignatedCard[]
    /** Completed casts from the command zone, by commander ID then casting player (CR 903.8). */
    casts: Record<string, Record<number, number>>
    /** Combat damage by commander ID, then by the player dealt it (CR 903.10a). */
    damage: Record<string, Record<number, number>>
    /** Commanders whose owner left them in graveyard/exile, keyed by commander ID to `${where}:${card.id}` (CR 903.9a). */
    stays?: Record<string, string>
    /** Pending hand/library zone-change replacements awaiting the owner's choice (CR 903.9b). */
    pending?: PendingReplacement[]
  }
}
interface Subject { state: Commanders; table: TurnTable; rules: { commanderTax: number; commanderDamage: number | null }; value?: number }

export const commanderId = (card: Pick<GameCard, 'ext'>) => typeof card.ext?.designated === 'string' ? card.ext.designated : undefined

export function designate(state: Commanders, list: DesignatedCard[] | undefined) {
  if (list?.length) state.commanders = { list, casts: {}, damage: {} }
}

export const isCommander = (s: { state: Commanders }, card: GameCard) => {
  const id = commanderId(card)
  return !!id && !!s.state.commanders?.list.some(c => c.id === id)
}

/** The additional cost for the next cast from the command zone by this player (CR 903.8). */
export const tax = (s: Subject, seat: number, card: GameCard) => {
  const id = commanderId(card)
  return id ? s.rules.commanderTax * (s.state.commanders?.casts[id]?.[seat] ?? 0) : 0
}

/** Commanders the seat may cast from the command zone. */
export function castable(s: Subject, seat: number) {
  return (s.state.commanders?.list ?? []).filter(c => c.owner === seat).flatMap(c => {
    const at = s.table.locate(c.id)
    return at?.where === 'command' ? [at.card] : []
  })
}

export function recordCast(s: Subject, seat: number, card: GameCard) {
  const id = commanderId(card)
  if (!id || !isCommander(s, card)) return
  const bySeat = s.state.commanders!.casts[id] ??= {}
  bySeat[seat] = (bySeat[seat] ?? 0) + 1
  show(s)
}

export function recordDamage(s: Subject, card: GameCard, victim: number, n: number) {
  if (!s.rules.commanderDamage || n <= 0) return
  const id = commanderId(card)
  if (!id || !isCommander(s, card)) return
  const byVictim = s.state.commanders!.damage[id] ??= {}
  byVictim[victim] = (byVictim[victim] ?? 0) + n
  show(s)
}

const label = (s: Subject, c: DesignatedCard) => `${c.name} (${s.table.name(c.owner)})`

/** Players who took the format's limit of combat damage from one commander (CR 704.6c, 903.10a). Brawl has none. */
export function damageLosses(s: Subject) {
  const limit = s.rules.commanderDamage, data = s.state.commanders
  if (!limit || !data) return []
  return s.state.order.flatMap(seat => {
    const from = data.list.find(c => (data.damage[c.id]?.[seat] ?? 0) >= limit)
    return from ? [{ seat, reason: `has taken ${limit} combat damage from ${label(s, from)}` }] : []
  })
}

/** The next owner's choice for a commander in a graveyard or exile (CR 903.9a), in turn order. */
export function waiting(s: Subject) {
  const data = s.state.commanders
  if (!data) return
  for (const seat of s.state.order) for (const c of data.list) {
    if (c.owner !== seat) continue
    const at = s.table.locate(c.id)
    if (!at || (at.where !== 'graveyard' && at.where !== 'exile')) continue
    if (data.stays?.[c.id] === `${at.where}:${at.card.id}`) continue
    return { ...c, card: at.card, where: at.where }
  }
}

/** Forget a declined choice once the commander leaves that graveyard/exile instance (CR 903.9a). */
export function forget(s: Subject) {
  const c = s.state.commanders
  if (!c?.stays) return
  for (const [id, stamp] of Object.entries(c.stays)) {
    const at = s.table.locate(id)
    if (!at || `${at.where}:${at.card.id}` !== stamp) delete c.stays[id]
  }
  if (!Object.keys(c.stays).length) delete c.stays
}

export const choiceText = (s: Subject) => {
  const c = waiting(s)!
  return `${c.name} is in your ${c.where === 'exile' ? 'exile' : 'graveyard'}. Move it to the command zone?`
}
export const choices = (): Choice[] => [{ port: 'command', label: 'Move to the command zone' }, { port: 'stay', label: 'Leave it there' }]

export function choose(s: Subject, move: boolean) {
  const c = waiting(s)!
  if (move) {
    s.table.toCommand(c.card)
    s.table.say(c.owner, `moves ${c.name} to the command zone`)
    // Moving a commander via CR 903.9a is a performed SBA (CR 514.3a).
    s.state.priority ??= s.state.order[0]
  } else {
    ;(s.state.commanders!.stays ??= {})[c.id] = `${c.where}:${c.card.id}`
    s.table.say(c.owner, `leaves ${c.name} in ${c.where === 'exile' ? 'exile' : 'the graveyard'}`)
  }
  show(s)
}

/** The next pending hand/library zone-change replacement (CR 903.9b), in turn order. */
export function replacement(s: Subject) {
  const data = s.state.commanders
  if (!data?.pending?.length) return
  for (const seat of s.state.order) {
    for (const entry of data.pending) {
      const commander = data.list.find(c => c.id === entry.commander)
      if (!commander || commander.owner !== seat) continue
      const at = s.table.locate(commander.id)
      if (at) return { entry, commander, card: at.card, where: at.where }
    }
  }
}

export const replaceText = (s: Subject) => {
  const r = replacement(s)!
  return `${r.commander.name} would be put into your ${r.entry.to}. Put it into the command zone instead?`
}

export const replaceChoices = (s: Subject): Choice[] => {
  const to = replacement(s)!.entry.to
  return [{ port: 'command', label: 'Put into the command zone instead' }, { port: 'proceed', label: `Put into your ${to}` }]
}

export function replace(s: Subject, toCommand: boolean): { cardId: string; leftBattlefield: boolean } {
  const r = replacement(s)!, pending = s.state.commanders!.pending!
  const idx = pending.indexOf(r.entry)
  if (idx >= 0) pending.splice(idx, 1)
  if (!pending.length) delete s.state.commanders!.pending
  const cardId = r.card.id, leftBattlefield = r.where === 'battlefield'
  if (toCommand) {
    s.table.toCommand(r.card)
    s.table.say(r.commander.owner, `puts ${r.commander.name} into the command zone instead of ${r.entry.to}`)
  } else if (r.entry.to === 'hand') {
    s.table.toHand(r.card)
    s.table.say(r.commander.owner, `puts ${r.commander.name} into their hand`)
  } else {
    const at = r.entry.at ?? 'bottom'
    s.table.toLibrary(r.card, at)
    s.table.say(r.commander.owner, at === 'shuffle' ? `shuffles ${r.commander.name} into their library` : `puts ${r.commander.name} on the ${at} of their library`)
  }
  forget(s)
  show(s)
  return { cardId, leftBattlefield }
}

/** Drop stale replacement entries when players leave the game or a commander disappears. */
export function prune(s: Subject, losers: number[]) {
  const c = s.state.commanders
  if (!c) return
  if (c.pending) {
    c.pending = c.pending.filter(entry => {
      const cmd = c.list.find(x => x.id === entry.commander)
      return !!cmd && !losers.includes(cmd.owner) && !!s.table.locate(cmd.id)
    })
    if (!c.pending.length) delete c.pending
  }
  forget(s)
  show(s)
}

/** Public tax and damage lines. Damage stays listed after a player leaves the game. */
export function boardLines(s: Subject): string[] {
  const c = s.state.commanders
  if (!c) return []
  return c.list.flatMap(x => {
    const lines: string[] = []
    for (const [caster, count] of Object.entries(c.casts[x.id] ?? {})) {
      if (!count) continue
      const who = Number(caster)
      lines.push(`${label(s, x)} · tax {${count * s.rules.commanderTax}}${who === x.owner ? '' : ` (${s.table.name(who)})`}`)
    }
    for (const [victim, n] of Object.entries(c.damage[x.id] ?? {})) {
      lines.push(`${label(s, x)} · ${n} commander damage to ${s.table.name(Number(victim))}`)
    }
    return lines
  })
}

export function show(s: Subject) {
  const lines = boardLines(s)
  if (lines.length) s.state.board = lines
  else delete s.state.board
}
