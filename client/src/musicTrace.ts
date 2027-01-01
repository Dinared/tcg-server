export interface MusicDownbeat {
  /** Local ordinals start at one and belong to this export only. */
  connection: number
  stream: number
  /** Random ID shared by listeners of the same room timeline and clock. */
  epoch: string
  step: number
  /** Scheduled Web Audio deadline translated back to the estimated server clock, in seconds. */
  serverDeadline: number
  fade: boolean
  theme?: string
  /** Score bars from the first ready, unexpired step to the scheduled fade. */
  recoveryBars?: number
}

export interface MusicTraceExport {
  version: 1
  dropped: number
  downbeats: MusicDownbeat[]
}

const CAPACITY = 4096

/** An in-memory ring for an opt-in listening review. */
export class MusicTrace {
  private records: MusicDownbeat[] = []
  private count = 0
  private connections = 0

  connect() { return ++this.connections }

  record(downbeat: MusicDownbeat) {
    this.records[this.count++ % CAPACITY] = downbeat
  }

  export(): MusicTraceExport {
    const dropped = Math.max(0, this.count - CAPACITY)
    const start = dropped % CAPACITY
    const downbeats = [...this.records.slice(start), ...this.records.slice(0, start)].map(record => ({ ...record }))
    return { version: 1, dropped, downbeats }
  }
}

export function validTraceEpoch(id?: string): id is string {
  return typeof id === 'string' && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(id)
}
