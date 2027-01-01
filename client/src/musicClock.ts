/** Round-trip timestamps in seconds, from each side's monotonic clock. */
export interface MusicClockSample {
  localSent: number
  serverReceived: number
  serverSent: number
  localReceived: number
}

/** Local monotonic time and AudioContext.currentTime read together, in seconds. */
export interface MusicAudioAnchor {
  localTime: number
  audioTime: number
}

/** A rolling clock estimate for converting shared scheduling times to audio times. */
export class MusicClock {
  private samples: { roundTrip: number; offset: number }[] = []
  private offset: number | undefined
  get ready() { return this.offset !== undefined }

  observe({ localSent, serverReceived, serverSent, localReceived }: MusicClockSample): void {
    if (![localSent, serverReceived, serverSent, localReceived].every(Number.isFinite)) return
    const processing = serverSent - serverReceived
    const roundTrip = localReceived - localSent - processing
    if (processing < 0 || roundTrip < 0) return

    const offset = ((serverReceived - localSent) + (serverSent - localReceived)) / 2
    this.samples.unshift({ roundTrip, offset })
    // Age out old samples so the estimate follows slow differences in clock rate.
    if (this.samples.length > 12) this.samples.pop()
    const fastest = this.samples.toSorted((a, b) => a.roundTrip - b.roundTrip).slice(0, 3)
    this.offset = fastest.reduce((sum, sample) => sum + sample.offset, 0) / fastest.length
  }

  toAudioTime(serverTime: number, anchor: MusicAudioAnchor): number | undefined {
    if (this.offset === undefined) return undefined
    return anchor.audioTime + (serverTime - this.offset - anchor.localTime)
  }
}
