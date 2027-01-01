import { readFileSync } from 'node:fs'
import { compareMusic } from '../client/src/musicComparison.ts'

export { compareMusic }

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
      const { observedDownbeats, overlappingDownbeats, overlapSeconds, duplicateInOverlap, matchedDownbeats, p95Ms, maxMs } = clock
      console.log(`\nRoom clock ${index + 1}`)
      console.log(`${matchedDownbeats} matched of ${overlappingDownbeats} downbeats in the overlap, ${observedDownbeats} observed overall`)
      console.log(`Shared deadline coverage ${overlapSeconds.toFixed(2)} seconds`)
      console.log(p95Ms === null ? 'Spread unavailable' : `Spread p95 ${p95Ms.toFixed(2)} ms, max ${maxMs!.toFixed(2)} ms`)
      for (const [index, listener] of clock.listeners.entries()) {
        const { missingDownbeats, missingInOverlap, duplicateDownbeats, fades, recoveryBars } = listener
        const bars = recoveryBars.length ? ` (${recoveryBars.map(bars => bars.toFixed(2)).join(', ')} bars to re-enter)` : ''
        console.log(`Listener ${index + 1} — ${missingDownbeats} missing (${missingInOverlap} in overlap), ${duplicateDownbeats} duplicates (${duplicateInOverlap[index]} in overlap), fades ${fades}${bars}`)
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
