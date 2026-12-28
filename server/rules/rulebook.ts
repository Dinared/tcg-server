/**
 * Rulebooks: the game asks a question, small rules with names answer it, and the answer is written on the subject of the question.
 * A new case is a new rule, so the code that asks stays as it is. Every table has its own rulebooks and its own trace, because
 * one server runs many tables. Rules never wait for anything: what a player has to decide is not decided in here.
 */

/** What a rule answers with. It only says whether the rules after it still run, never what was decided: that goes on the subject. */
export type Then = 'next' | 'stop'
export const LOW = 0, MEDIUM = 50, HIGH = 100

export interface Rule<S> {
  /** A sentence that says what the rule does. It is what the trace and the catalog show. */
  name: string
  /** Higher runs first: LOW for what happens otherwise, HIGH for what goes before most others, or `before` and `after` a rule. */
  priority: number
  /** Whether the rule is about this subject. Only looks, never changes anything. Always, if left out. */
  check?(subject: S): boolean
  execute(subject: S): Then
}
export const before = (rule: { priority: number }) => rule.priority + 1
export const after = (rule: { priority: number }) => rule.priority - 1

/** What everybody who adds a rule has to know. */
export interface Contract {
  name: string
  /** When the question is asked, and about what. */
  asks: string
  /** Which part of the subject holds the answer, and what happens when no rule says anything. */
  decides: string
  /** What it means when a rule stops the others. */
  stops: string
}

export interface TraceEvent { rule: string; phase: 'check' | 'execute'; /** Not there if it failed. */ result?: boolean | Then; error?: string }
/** One question and all that was tried to answer it. Only plain data, so it can be written down. */
export interface TraceRun { id: number; /** The run that this one happened inside of. */ parent?: number; book: string; about: string; stopped?: string; error?: string; events: TraceEvent[] }

const MOST_RUNS = 500
/** Says why something happened. It can name hidden cards, so it is for the records of the server and never for players. */
export class Trace {
  private runs: TraceRun[] = []; private open: TraceRun[] = []; private last = 0
  /** Everything since this was asked the last time, oldest first. */
  take(): TraceRun[] { return this.runs.splice(0) }
  /** For `Rulebook`: records what happens in `f`. An error is written down and goes on. */
  during(book: string, about: () => string, f: (run: TraceRun) => void) {
    // A description that fails must not end the game.
    let text = ''; try { text = about() } catch { text = '?' }
    const outer = this.open.at(-1), run: TraceRun = { id: ++this.last, ...(outer ? { parent: outer.id } : {}), book, about: text, events: [] }
    this.runs.push(run); if (this.runs.length > MOST_RUNS) this.runs.splice(0, this.runs.length - MOST_RUNS)
    this.open.push(run); try { f(run) } catch (e) { run.error = (e as Error).message; throw e } finally { this.open.pop() }
  }
}
const step = <R extends boolean | Then>(run: TraceRun, rule: string, phase: TraceEvent['phase'], f: () => R): R => {
  const event: TraceEvent = { rule, phase }; run.events.push(event)
  try { return event.result = f() as R } catch (e) { event.error = (e as Error).message; throw e }
}

export class Rulebook<S> {
  readonly contract: Contract; readonly rules: readonly Rule<S>[]
  constructor(contract: Contract, rules: Rule<S>[]) {
    const names = new Set<string>(); for (const r of rules) { if (!r.name.trim() || names.has(r.name)) throw new Error(`"${contract.name}" needs a name of its own for every rule: "${r.name}"`); names.add(r.name) }
    // Rules with the same priority stay in the order they came in.
    this.contract = contract; this.rules = rules.toSorted((a, b) => b.priority - a.priority)
  }
  /** Asks all rules. The answer is on the subject, so there is nothing to give back. */
  run(subject: S, trace: Trace, about: () => string): void {
    trace.during(this.contract.name, about, run => {
      for (const r of this.rules) {
        if (r.check && !step(run, r.name, 'check', () => r.check!(subject))) continue
        if (step(run, r.name, 'execute', () => r.execute(subject)) === 'stop') { run.stopped = r.name; return }
      }
    })
  }
}

/** The runs in lines for people, those inside others further in. */
export function readable(runs: TraceRun[]): string[] {
  const depth = new Map<number, number>()
  return runs.flatMap(r => {
    const d = r.parent === undefined ? 0 : (depth.get(r.parent) ?? -1) + 1, pad = '  '.repeat(d); depth.set(r.id, d)
    const says = (e: TraceEvent) => (e.error !== undefined ? `failed: ${e.error}` : e.phase === 'check' ? (e.result ? 'applies' : 'does not apply') : e.result === 'stop' ? 'done, and no more rules' : 'done')
    return [`${pad}${r.book} (${r.about})`, ...r.events.filter((e, i) => !(e.phase === 'check' && e.result === true && r.events[i + 1]?.rule === e.rule)).map(e => `${pad}  ${e.rule}: ${says(e)}`)]
  })
}
