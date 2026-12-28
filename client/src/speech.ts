import { options } from './options.ts'
import { NEAR } from './voice.ts'

/** Pieces that may wait, so nobody can keep a table reading for minutes. */
const MOST = 12
/** Browsers stop in the middle of long texts, so they get it in pieces of about this many letters. */
const PIECE = 140
const pieces = (text: string) => text.match(new RegExp(`.{1,${PIECE}}(?=\\s|$)|.{1,${PIECE}}`, 'gu'))?.map(p => p.trim()).filter(Boolean) ?? []

/**
 * Reads messages aloud with the voices of the browser or system. That sound cannot be placed in the room like a real voice,
 * but it is louder the closer that player's head is, measured again for every piece.
 */
export class Speech {
  private waiting: { seat: number; text: string; lang?: string }[] = []; private now: number | null = null; private warned = false; private timer = 0; private done = () => {}
  private o: { distance: (seat: number) => number; notice: (text: string) => void }
  constructor(o: Speech['o']) { this.o = o; globalThis.speechSynthesis?.getVoices(); addEventListener('pagehide', () => globalThis.speechSynthesis?.cancel()) } // Asking makes Chrome load them.

  /** Seat -1 is somebody without one, who is heard everywhere. */
  say(seat: number, text: string, lang?: string) {
    if (!options.aloud) return
    if (!globalThis.speechSynthesis?.getVoices().length) { if (!this.warned) this.o.notice('This browser has no voice to read messages aloud'); this.warned = true; return }
    for (const p of pieces(text)) if (this.waiting.length < MOST) this.waiting.push({ seat, text: p, lang })
    if (this.now === null) this.next()
  }
  private next() {
    clearTimeout(this.timer); const p = this.waiting.shift(); this.now = p?.seat ?? null; if (!p) return
    const u = new SpeechSynthesisUtterance(p.text), d = Math.max(NEAR, this.o.distance(p.seat)); let over = false
    const done = this.done = () => { if (!over) { over = true; this.next() } }
    // Everyone sounds a little different. Without a language the page's own would be used, which is always English.
    u.lang = p.lang ?? navigator.language; u.pitch = [1, 0.6, 1.5, 0.8, 1.25][p.seat % 5] ?? 1; u.volume = Math.min(1, options.aloud * 3 * NEAR / d)
    u.onend = u.onerror = done; speechSynthesis.speak(u)
    // Some systems never tell that they are done.
    this.timer = window.setTimeout(() => { speechSynthesis.cancel(); done() }, 5000 + p.text.length * 200)
  }
  /** The volume was changed. What is being read keeps the volume it began with, but at 0 it stops, and nothing that waits follows. */
  volume() { if (options.aloud || this.now === null) return; this.waiting = []; speechSynthesis.cancel(); this.done() }
  /** Moves the mask of whoever is read. */
  level(seat: number) { return this.now === seat ? 0.35 + 0.35 * Math.sin(performance.now() / 55) : 0 }
}
