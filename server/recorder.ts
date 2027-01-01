import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const LONGEST = 100_000

/**
 * Writes down everything that happens at a table, one JSON object per line, to look at after the game. It knows hidden state,
 * so nobody should read it while the game goes on. Passwords and the keys of players are never in it, nor is the sound of voices.
 */
export class Recorder {
  private file: string; private known = new Map<string, string>(); private failed = false
  constructor(dir: string, id: string) { mkdirSync(dir, { recursive: true, mode: 0o700 }); this.file = join(dir, `${id}.jsonl`) }
  write(what: string, more: object = {}) {
    // A full disk must not end the game.
    try { appendFileSync(this.file, `${JSON.stringify({ at: new Date().toISOString(), what, ...more })}\n`, { mode: 0o600 }) } catch (e) { if (!this.failed) console.error(`${this.file} cannot be written: ${(e as Error).message}`); this.failed = true }
  }
  /** What a player sent. */
  sent(seat: number, m: Record<string, unknown>) {
    // How browsers connect their voices holds the players' addresses.
    const { password, ...rest } = m, safe = m.do === 'signal' ? { do: 'signal', to: m.to } : password ? { ...rest, password: '(hidden)' } : m, text = JSON.stringify(safe)
    this.write('sent', { seat, message: text.length > LONGEST ? { do: String(m.do).slice(0, 100), cut: text.slice(0, LONGEST) } : safe })
  }
  /** Records incremental key/value state changes for any tabletop mode. Missing keys are recorded as null. */
  entries(now: Map<string, unknown>) {
    const changes: Record<string, unknown> = {}
    for (const [k, v] of now) { const text = JSON.stringify(v); if (this.known.get(k) !== text) { this.known.set(k, text); changes[k] = v } }
    for (const k of this.known.keys()) if (!now.has(k)) { this.known.delete(k); changes[k] = null }
    if (Object.keys(changes).length) this.write('state', { changes })
  }
}
