import type { Trace, TraceEvent } from './rulebook.ts'

/**
 * Event gates: a course of events that has to wait for players, as a map of places and the ways between them.
 * The map is fixed data that can be checked and printed. Where somebody is on it is only a few plain values, saved with the table,
 * so a question is still there after the server starts again. Guards say why a way is closed; effects do something once it is taken.
 */
export interface Guard<S> { /** Reads after "if". */ name: string; /** Why not, for the player who tried, or null if nothing speaks against it. */ why(subject: S): string | null }
export interface Effect<S> { name: string; run(subject: S): void }
export interface Choice { port: string; /** What was chosen, if one port has several choices. */ value?: number; label: string }
export type Place<S> = { id: string; title: string } & (
  /** Waits for an answer. */
  | { kind: 'ask'; text(subject: S): string; choices(subject: S): Choice[] }
  /** Goes on by itself through the port `on`, as soon as a way is open. */
  | { kind: 'pass' }
  | { kind: 'end' })
export interface Way<S> { from: string; port: string; to: string; when?: Guard<S>[]; then?: Effect<S>[] }
/** Where somebody is. `step` changes with every move, so an answer to an earlier question can be told apart. */
export interface GateState { at: string; step: number }

const MOST_MOVES = 100
export class Gate<S> {
  readonly name: string; readonly entry: string; readonly places: readonly Place<S>[]; readonly ways: readonly Way<S>[]
  constructor(name: string, entry: string, places: Place<S>[], ways: Way<S>[]) {
    this.name = name; this.entry = entry; this.places = places; this.ways = ways
    const wrong = this.faults(); if (wrong.length) throw new Error(`Gate "${name}": ${wrong.join('; ')}`)
  }
  private faults(): string[] {
    const ids = new Set(this.places.map(p => p.id)), out: string[] = [], reach = (from: string) => { const seen = new Set([from]); for (const id of seen) for (const w of this.ways) if (w.from === id) seen.add(w.to); return seen }
    if (ids.size !== this.places.length) out.push('two places have the same id'); if (!ids.has(this.entry)) out.push(`there is no "${this.entry}" to begin at`)
    for (const w of this.ways) for (const id of [w.from, w.to]) if (!ids.has(id)) out.push(`a way names "${id}", which is no place`)
    const all = reach(this.entry)
    for (const p of this.places) {
      const leads = this.ways.filter(w => w.from === p.id); if (!all.has(p.id)) out.push(`nothing leads to "${p.id}"`)
      if (p.kind === 'end' ? leads.length : !leads.length) out.push(p.kind === 'end' ? `"${p.id}" is an end, but a way leads on` : `"${p.id}" has no way out`)
      if (p.kind === 'pass' && leads.some(w => w.port !== 'on')) out.push(`"${p.id}" goes on by itself, so its ways need the port "on"`)
      if (![...reach(p.id)].some(id => this.places.find(q => q.id === id)?.kind === 'end')) out.push(`no end can be reached from "${p.id}"`)
    }
    return out
  }
  begin(): GateState { return { at: this.entry, step: 0 } }
  has(id: string) { return this.places.some(p => p.id === id) }
  place(state: GateState): Place<S> { const p = this.places.find(q => q.id === state.at); if (!p) throw new Error(`Gate "${this.name}" has no place "${state.at}"`); return p }
  /** Takes the one way that is open. Returns null once that is done, or why every way is closed. Effects run after the move. */
  take(state: GateState, port: string, subject: S, trace: Trace, about: () => string): string[] | null {
    const ways = this.ways.filter(w => w.from === state.at && w.port === port); if (!ways.length) throw new Error(`Gate "${this.name}": no way leads from "${state.at}" by "${port}"`)
    let closed: string[] | null = []
    trace.during(this.name, () => `${about()}, at "${state.at}"`, run => {
      const note = <T>(rule: string, phase: TraceEvent['phase'], f: () => T, result: (v: T) => TraceEvent['result']) => { const e: TraceEvent = { rule, phase }; run.events.push(e); try { const v = f(); e.result = result(v); return v } catch (x) { e.error = (x as Error).message; throw x } }
      const why = ways.map(w => { for (const g of w.when ?? []) { const no = note(`to "${w.to}" if ${g.name}`, 'check', () => g.why(subject), v => v === null); if (no !== null) return no } return null })
      const open = ways.filter((_, i) => why[i] === null); if (open.length > 1) throw new Error(`Gate "${this.name}": from "${state.at}" by "${port}" ${open.length} ways are open at once`)
      if (!open.length) { closed = [...new Set(why as string[])]; return }
      closed = null; state.at = open[0].to; state.step++; for (const e of open[0].then ?? []) note(e.name, 'execute', () => e.run(subject), () => 'next')
    })
    return closed
  }
  /** Goes on for as long as nobody has to be asked. Whether it moved at all. */
  settle(state: GateState, subject: S, trace: Trace, about: () => string): boolean {
    let n = 0; while (this.place(state).kind === 'pass' && this.take(state, 'on', subject, trace, about) === null) if (++n > MOST_MOVES) throw new Error(`Gate "${this.name}" goes round in circles`)
    return n > 0
  }
}
