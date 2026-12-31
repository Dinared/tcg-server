import { readFileSync } from 'node:fs'
import { validTraceEpoch, type MusicDownbeat } from '../client/src/musicTrace.ts'

type Downbeat = Pick<MusicDownbeat, 'epoch' | 'step' | 'serverDeadline' | 'fade' | 'recoveryBars'>
type Trace = { dropped: number, downbeats: Downbeat[] }

const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

function parseTrace(value: unknown, listener: number): Trace {
  if (!record(value) || value.version !== 1 || !count(value.dropped) || !Array.isArray(value.downbeats)) {
    throw new Error(`Listener ${listener} has an invalid version 1 listening trace.`)
  }

  const downbeats = value.downbeats.map((beat: unknown, index: number): Downbeat => {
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

function byStep(beats: Downbeat[]) {
  const steps = new Map<number, Downbeat[]>()
  for (const beat of beats) {
    const existing = steps.get(beat.step)
    if (existing) existing.push(beat)
    else steps.set(beat.step, [beat])
  }
  return steps
}

export function compareMusic(values: unknown[]) {
  if (values.length < 2) throw new Error('Provide at least two listening traces.')
  const traces = values.map((value, index) => parseTrace(value, index + 1))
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
      const steps = recordings.map(byStep)
      const observed = new Set(steps.flatMap(listener => [...listener.keys()]))
      // Bound shared coverage by every listener's first and last entry. A late
      // join can reduce overall coverage without creating holes within it.
      const first = Math.max(...steps.map(listener => Math.min(...listener.keys())))
      const last = Math.min(...steps.map(listener => Math.max(...listener.keys())))
      const overlap = [...observed].filter(step => step >= first && step <= last)

      const spreads: number[] = []
      for (const step of overlap) {
        const entries = steps.map(listener => listener.get(step))
        if (entries.every(entry => entry?.length === 1)) {
          const deadlines = entries.map(entry => entry![0].serverDeadline)
          spreads.push((Math.max(...deadlines) - Math.min(...deadlines)) * 1000)
        }
      }
      spreads.sort((a, b) => a - b)

      return {
        observedDownbeats: observed.size,
        overlappingDownbeats: overlap.length,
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

if (import.meta.main) {
  try {
    const paths = process.argv.slice(2)
    if (paths.length < 2) throw new Error('Usage: node tools/compareMusic.ts listener1.json listener2.json [listener3.json ...]')
    const values = paths.map((path, index): unknown => {
      try {
        return JSON.parse(readFileSync(path, 'utf8'))
      } catch {
        throw new Error(`Could not read listener ${index + 1} as JSON.`)
      }
    })
    const result = compareMusic(values)
    console.log('Scheduled downbeat deadlines projected onto the room clock using each listener’s clock estimate.')
    console.log('Clock estimation bias can hide real scheduling skew. Measure device or speaker output separately.')
    console.log('Coverage uses downbeats observed by any listener. Spread uses steps scheduled exactly once by each listener.')
    console.log('Fades count completed scheduling entries and recoveries.')
    for (const [index, clock] of result.clocks.entries()) {
      const { observedDownbeats, overlappingDownbeats, matchedDownbeats, p95Ms, maxMs } = clock
      console.log(`\nRoom clock ${index + 1}`)
      console.log(`${matchedDownbeats} matched of ${overlappingDownbeats} downbeats in the overlap, ${observedDownbeats} observed overall`)
      console.log(p95Ms === null ? 'Spread unavailable' : `Spread p95 ${p95Ms.toFixed(2)} ms, max ${maxMs!.toFixed(2)} ms`)
      for (const [index, listener] of clock.listeners.entries()) {
        const { missingDownbeats, missingInOverlap, duplicateDownbeats, fades, recoveryBars } = listener
        const bars = recoveryBars.length ? ` (${recoveryBars.map(bars => bars.toFixed(2)).join(', ')} bars to re-enter)` : ''
        console.log(`Listener ${index + 1} — ${missingDownbeats} missing (${missingInOverlap} in overlap), ${duplicateDownbeats} duplicates, fades ${fades}${bars}`)
      }
    }
    for (const [index, listener] of result.listeners.entries()) {
      if (listener.dropped || listener.unsharedDownbeats) {
        console.log(`Listener ${index + 1} — ${listener.dropped} dropped trace records, ${listener.unsharedDownbeats} downbeats on room clocks missing from at least one trace`)
      }
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
