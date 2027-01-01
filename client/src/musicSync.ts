import type { MusicPong, MusicRequest, MusicSnapshot } from '../../shared/messages.ts'
import { BAR, MusicTiming, STEP, type TimingStyle, type TrackTiming } from '../../shared/music.ts'
import { MusicClock, type MusicAudioAnchor } from './musicClock.ts'
import { validTraceEpoch, type MusicTrace } from './musicTrace.ts'

/** All deadlines are seconds. Keep the next audio deadline separate from
 * server time so adjusting the clock never replays a scheduled note. */
export class MusicSync<T extends TrackTiming> {
  private clock = new MusicClock()
  private latest?: MusicSnapshot
  private timing: MusicTiming<T>
  private request: () => void
  private serverTime = 0
  private deadline?: number
  private joining = true
  private waiting = false
  private previousGame?: string
  private trace?: { capture: MusicTrace; connection: number; stream: number; recoveryStep?: number; epoch?: string }
  get recovering() { return this.joining }
  get clockReady() { return this.clock.ready }

  constructor(style: TimingStyle<T>, request: () => void, trace?: MusicTrace) {
    this.timing = new MusicTiming(style)
    this.request = request
    if (trace) this.trace = { capture: trace, connection: trace.connect(), stream: 0 }
  }

  observe(pong: MusicPong, localReceived: number) {
    // Some monotonic clocks stop during device sleep. A short round trip
    // whose midpoint is far outside the old estimate starts a fresh window.
    const { localSent, serverSent, serverReceived } = pong
    const trip = localReceived - localSent - (serverSent - serverReceived)
    const error = this.clock.toAudioTime((serverReceived + serverSent) / 2, {
      localTime: (localSent + localReceived) / 2, audioTime: 0,
    })
    if (trip >= 0 && trip <= 0.2 && error !== undefined && Math.abs(error) > 0.2) {
      this.clock = new MusicClock()
      this.recover()
    }
    this.clock.observe({ ...pong, localReceived })
  }

  receive(snapshot: MusicSnapshot) {
    const last = this.latest
    if (snapshot.version !== 1 || snapshot.position.version !== 1) return false
    if (snapshot.game === this.previousGame) return false
    if (last && last.game !== snapshot.game) this.previousGame = last.game
    if (last?.game === snapshot.game) {
      if (snapshot.serverTime < last.serverTime || snapshot.seq < last.seq || snapshot.position.at < last.position.at ||
          snapshot.seq === last.seq && snapshot.position.at === last.position.at) return false
      // The packet is self-contained. Use it immediately while requesting
      // confirmation in case a missed change was already in the audio buffer.
      if (snapshot.seq > last.seq + 1) this.request()
    }
    const trace = this.trace
    if (trace && (!last || last.game !== snapshot.game || last.traceId !== snapshot.traceId)) {
      trace.stream++
      trace.recoveryStep = undefined
      trace.epoch = validTraceEpoch(snapshot.traceId) ? snapshot.traceId : undefined
    }
    const resume = this.timing.nextStep
    this.latest = snapshot
    this.waiting = false
    if (!last || last.game !== snapshot.game || snapshot.position.at > resume || this.joining) this.recover()
    else {
      this.restore(snapshot)
      while (this.timing.nextStep < resume) this.advance()
    }
    return true
  }

  private restore(snapshot: MusicSnapshot) {
    this.timing.restore(snapshot.position)
    this.serverTime = snapshot.serverTime
  }

  recover() {
    if (this.trace) this.trace.recoveryStep = undefined
    this.deadline = undefined
    this.joining = true
    if (this.latest) this.restore(this.latest)
  }

  get activeTracks(): readonly T[] {
    const { now, outgoing } = this.timing.medley
    return [...(now ? [now.track] : []), ...(outgoing ? [outgoing] : [])]
  }

  private advance() {
    const frame = this.timing.step(this.latest!.events)
    this.serverTime += STEP * frame.second
    return frame
  }

  /** Return one frame inside the lookahead window. Missed steps still
   * advance the score and its memory, but never reach the instruments. */
  next(anchor: MusicAudioAnchor, ahead: number, ready: (track: T) => boolean) {
    if (!this.latest) return null
    const base = this.clock.toAudioTime(this.latest.serverTime, anchor)
    if (base === undefined) return null
    // Bound replay work after long suspension, even if no newer packet arrived.
    if (Math.abs(base - anchor.audioTime) > 15) {
      if (!this.waiting) {
        this.waiting = true
        this.recover()
        this.clock = new MusicClock()
        this.request()
      }
      return null
    }
    const target = () => base + (this.serverTime - this.latest!.serverTime)
    if (this.deadline !== undefined && (this.deadline < anchor.audioTime || Math.abs(this.deadline - target()) > 0.1)) this.recover()
    while (true) {
      const ideal = target()
      const at = this.deadline === undefined ? ideal :
        this.deadline + Math.max(-0.001, Math.min(0.001, ideal - this.deadline))
      if (at > anchor.audioTime + ahead) return null
      const frame = this.advance()
      const current = !frame.now || ready(frame.now.track)
      const outgoing = !frame.old || ready(frame.old.track)
      const loaded = current && outgoing
      const trace = this.trace
      const score = frame.now ?? frame.old
      const downbeat = (score?.beat ?? 0) % BAR === 0
      const usable = loaded && at >= anchor.audioTime + 0.01
      if (trace?.epoch && this.joining && usable) trace.recoveryStep ??= frame.at
      if (!usable || this.joining && !downbeat) {
        this.joining = true
        this.deadline = undefined
        continue
      }
      const fade = this.joining
      this.joining = false
      this.deadline = at + STEP * frame.second
      if (trace?.epoch && score && downbeat) {
        // The arranger supplies this public tune label when it resolves a track.
        const theme = score.track.tune
        const recoveryStep = trace.recoveryStep
        trace.capture.record({
          connection: trace.connection, stream: trace.stream, epoch: trace.epoch,
          step: frame.at, serverDeadline: this.latest.serverTime + (at - base), fade,
          ...(theme && { theme: theme.slice(0, 64) }),
          ...(fade && recoveryStep !== undefined && { recoveryBars: (frame.at - recoveryStep) * STEP / BAR }),
        })
      }
      if (trace && fade) trace.recoveryStep = undefined
      return { frame, at, fade, busy: this.timing.medley.busy }
    }
  }
}

/** A connection has its own monotonic clock origin, including after restart.
 * Start probes only after a server advertises support with a snapshot. */
export class MusicConnection<T extends TrackTiming> {
  readonly sync: MusicSync<T>
  private timer?: number
  private send: (request: MusicRequest) => void
  private sent = 0
  private closed = false

  constructor(style: TimingStyle<T>, send: (request: MusicRequest) => void, trace?: MusicTrace) {
    this.send = send
    this.sync = new MusicSync(style, () => {
      if (this.closed) return
      send({ do: 'musicSnapshot' })
      this.restart()
    }, trace)
  }

  private restart() {
    window.clearTimeout(this.timer)
    this.sent = 0
    this.probe()
  }

  private probe = () => {
    this.send({ do: 'musicPing', localSent: performance.now() / 1000 })
    this.timer = window.setTimeout(this.probe, ++this.sent < 4 ? 100 : 2000)
  }

  receive(message: MusicSnapshot | MusicPong, received: number) {
    if (this.closed) return
    if (message.t === 'musicPong') this.sync.observe(message, received)
    else if (this.sync.receive(message) && this.timer === undefined) this.probe()
  }

  close() { this.closed = true; window.clearTimeout(this.timer) }
}
