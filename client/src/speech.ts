import { options } from './options.ts'
import { NEAR } from './voice.ts'

/** Pieces that may wait, so nobody can keep a table reading for minutes. */
const MOST = 12
/** Browsers stop in the middle of long texts, so they get it in pieces of about this many letters. */
const PIECE = 140
/** Firefox has its voices only a moment after it is first asked for them, so nobody is told that there are none before this many ms. */
const LATE = 5000
const pieces = (text: string) => text.match(new RegExp(`.{1,${PIECE}}(?=\\s|$)|.{1,${PIECE}}`, 'gu'))?.map(p => p.trim()).filter(Boolean) ?? []

const voices = () => !!globalThis.speechSynthesis?.getVoices().length
/** What somebody can do who hears nothing. */
export const missing = (agent: string) => 'Messages cannot be read aloud: this browser has no voice. ' + (/Linux.*Firefox/.test(agent)
  ? 'Firefox on Linux needs the packages speech-dispatcher and espeak-ng. Install them, then close Firefox completely and open it again.'
  : 'Add a voice in the settings of your system and restart the browser, or use another browser.') + ' If you do not want to hear messages, set their volume in Options to 0.'

/**
 * Reads messages aloud with the voices of the browser or system. That sound cannot be placed in the room like a real voice,
 * but it is louder the closer that player's head is, measured again for every piece.
 */
export class Speech {
  private waiting: { seat: number; text: string; lang?: string }[] = []; private now: number | null = null; private warned = false; private timer = 0; private done = () => {}
  private o: { distance: (seat: number) => number; notice: (text: string) => void }
  constructor(o: Speech['o']) {
    this.o = o; voices(); addEventListener('pagehide', () => globalThis.speechSynthesis?.cancel()) // Asking makes browsers load them.
    globalThis.speechSynthesis?.addEventListener?.('voiceschanged', () => { if (this.now === null && voices()) this.next() })
  }

  /** Seat -1 is somebody without one, who is heard everywhere. */
  say(seat: number, text: string, lang?: string) {
    if (!options.aloud) return
    const first = !this.waiting.length; for (const p of pieces(text)) if (this.waiting.length < MOST) this.waiting.push({ seat, text: p, lang })
    if (this.now !== null) return
    if (voices()) this.next(); else if (first) this.timer = window.setTimeout(() => this.none(), LATE)
  }
  /** What waits is read if the voices came after all, and forgotten if there are none. */
  private none() {
    if (voices()) return this.next()
    this.waiting = []; if (!this.warned) this.o.notice(missing(navigator.userAgent)); this.warned = true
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
  volume() { if (options.aloud) return; this.waiting = []; if (this.now === null) clearTimeout(this.timer); else { speechSynthesis.cancel(); this.done() } }
  get reading() { return this.now !== null }
  /** Moves the mask of whoever is read. */
  level(seat: number) { return this.now === seat ? 0.35 + 0.35 * Math.sin(performance.now() / 55) : 0 }
}
