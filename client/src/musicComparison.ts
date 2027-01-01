import { validTraceEpoch, type MusicDownbeat } from './musicTrace.ts'

type Downbeat = Pick<MusicDownbeat, 'epoch' | 'step' | 'serverDeadline' | 'fade' | 'recoveryBars'>
type Trace = { dropped: number, downbeats: Downbeat[] }

const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

function parseTrace(value: unknown, listener: number): Trace {
  if (!record(value) || value.version !== 1 || !count(value.dropped) || !Array.isArray(value.downbeats)) {
    throw new Error(`Listener ${listener} has an invalid version 1 listening trace.`)
  }

  const downbeats = Array.from(value.downbeats, (beat: unknown, index): Downbeat => {
    if (!record(beat) || typeof beat.epoch !== 'string' || !validTraceEpoch(beat.epoch) ||
        !count(beat.step) || typeof beat.serverDeadline !== 'number' || !Number.isFinite(beat.serverDeadline) ||
        typeof beat.fade !== 'boolean' || (beat.recoveryBars !== undefined &&
        (!beat.fade || typeof beat.recoveryBars !== 'number' || !Number.isFinite(beat.recoveryBars) || beat.recoveryBars < 0))) {
      throw new Error(`Listener ${listener} has invalid downbeat ${index + 1}.`)
    }
    const { epoch, step, serverDeadline, fade, recoveryBars } = beat
    return { epoch, step, serverDeadline, fade, recoveryBars }
  })
  return { dropped: value.dropped, downbeats }
}

function summarizeRecording(beats: Downbeat[]) {
  let firstStep = Infinity
  let lastStep = -Infinity
  let firstDeadline = Infinity
  let lastDeadline = -Infinity
  const steps = new Map<number, Downbeat[]>()
  for (const beat of beats) {
    firstStep = Math.min(firstStep, beat.step)
    lastStep = Math.max(lastStep, beat.step)
    firstDeadline = Math.min(firstDeadline, beat.serverDeadline)
    lastDeadline = Math.max(lastDeadline, beat.serverDeadline)
    const existing = steps.get(beat.step)
    if (existing) existing.push(beat)
    else steps.set(beat.step, [beat])
  }
  return { steps, firstStep, lastStep, firstDeadline, lastDeadline }
}

export function compareMusic(values: readonly unknown[]) {
  if (!Array.isArray(values) || values.length < 2) throw new Error('Provide at least two listening traces.')
  const traces = Array.from(values, (value, index) => parseTrace(value, index + 1))
  const epochsByListener = traces.map(trace => new Set(trace.downbeats.map(beat => beat.epoch)))
  const sharedEpochs = [...epochsByListener[0]].filter(epoch => epochsByListener.every(epochs => epochs.has(epoch)))
  if (!sharedEpochs.length) throw new Error('The traces have no room clock in common.')

  return {
    listeners: traces.map(trace => ({
      dropped: trace.dropped,
      unsharedDownbeats: trace.downbeats.filter(beat => !sharedEpochs.includes(beat.epoch)).length,
    })),
    clocks: sharedEpochs.map(epoch => {
      const recordings = traces.map(trace => trace.downbeats.filter(beat => beat.epoch === epoch))
      const summaries = recordings.map(summarizeRecording)
      const steps = summaries.map(summary => summary.steps)
      const observed = new Set(steps.flatMap(listener => [...listener.keys()]))
      // Bound shared coverage by every listener's first and last entry. A late
      // join can reduce overall coverage without creating holes within it.
      const first = summaries.reduce((bound, listener) => Math.max(bound, listener.firstStep), -Infinity)
      const last = summaries.reduce((bound, listener) => Math.min(bound, listener.lastStep), Infinity)
      const overlap = [...observed].filter(step => step >= first && step <= last)
      const start = summaries.reduce((bound, listener) => Math.max(bound, listener.firstDeadline), -Infinity)
      const end = summaries.reduce((bound, listener) => Math.min(bound, listener.lastDeadline), Infinity)

      const spreads: number[] = []
      for (const step of overlap) {
        const entries = steps.map(listener => listener.get(step))
        if (entries.every(entry => entry?.length === 1)) {
          let earliest = Infinity
          let latest = -Infinity
          for (const entry of entries) {
            const deadline = entry![0].serverDeadline
            earliest = Math.min(earliest, deadline)
            latest = Math.max(latest, deadline)
          }
          spreads.push((latest - earliest) * 1000)
        }
      }
      spreads.sort((a, b) => a - b)

      return {
        observedDownbeats: observed.size,
        overlappingDownbeats: overlap.length,
        overlapSeconds: Math.max(0, end - start),
        duplicateInOverlap: steps.map(listener => overlap.reduce(
          (total, step) => total + Math.max(0, (listener.get(step)?.length ?? 0) - 1), 0,
        )),
        matchedDownbeats: spreads.length,
        p95Ms: spreads[Math.ceil(0.95 * spreads.length) - 1] ?? null,
        maxMs: spreads.at(-1) ?? null,
        listeners: recordings.map((beats, index) => {
          const listener = steps[index]
          const fades = beats.filter(beat => beat.fade)
          return {
            missingDownbeats: observed.size - listener.size,
            missingInOverlap: overlap.filter(step => !listener.has(step)).length,
            duplicateDownbeats: beats.length - listener.size,
            fades: fades.length,
            recoveryBars: fades.flatMap(beat => beat.recoveryBars === undefined ? [] : [beat.recoveryBars]),
          }
        }),
      }
    }),
  }
}
