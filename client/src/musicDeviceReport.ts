import { compareMusic } from './musicComparison.ts'

export const roles = ['Player 1', 'Player 2', 'Late spectator'] as const
const ms = (value: number | null) => value === null ? 'unavailable' : value.toFixed(2) + ' ms'

/** Only aggregate timing data and the reviewer's explicit notes leave the comparison. */
export function deviceReport(traces: unknown[], devices: string[], notes: string) {
  if (traces.length !== roles.length) throw new Error('Choose a trace for each of the three listeners.')
  const { listeners, clocks } = compareMusic(traces)
  const lines = ['Pokémon music device review', '', 'Listening observations']
  for (const [i, role] of roles.entries()) lines.push(role + ' — ' + (devices[i]?.trim() || 'browser and output unrecorded'))
  lines.push(notes.trim() || 'No listening observations recorded.', '', 'Scheduled downbeats',
    'Clock estimates can hide skew. These measurements exclude speaker latency and beats missed by everyone.',
    'A reconnect can reschedule a queued beat after the old audio is cancelled. Check duplicates against what you heard.',
    'Review p95 above 50 ms and recoveries over two bars. Missing data does not establish a pass.')
  if (new Set(traces.map(trace => JSON.stringify(trace))).size < traces.length)
    lines.push('Identical traces detected. Check that each file came from a different device.')
  if (clocks.length < 2) lines.push('Only one shared room clock. Check restart coverage.')
  for (const [i, listener] of listeners.entries()) {
    if (listener.dropped || listener.unsharedDownbeats)
      lines.push(roles[i] + ' — ' + listener.dropped + ' dropped, ' + listener.unsharedDownbeats + ' on unshared clocks.')
  }
  for (const [index, clock] of clocks.entries()) {
    const { p95Ms, maxMs, matchedDownbeats, overlappingDownbeats, overlapSeconds } = clock
    lines.push('', 'Room clock ' + (index + 1),
      overlapSeconds.toFixed(1) + ' s of overlapping deadlines, ' + matchedDownbeats + ' of ' + overlappingDownbeats + ' downbeats matched once by everyone.',
      'Spread p95 ' + ms(p95Ms) + ', maximum ' + ms(maxMs) + (p95Ms !== null && p95Ms > 50 + 1e-6 ? ' · above target' : ''))
    for (const [i, listener] of clock.listeners.entries()) {
      const bars = listener.recoveryBars
      const slow = bars.filter(value => value > 2).length
      const recovery = bars.length ? 'longest recovery ' + Math.max(...bars).toFixed(2) + ' bars' : 'recovery unavailable'
      lines.push(roles[i] + ' — ' + listener.missingInOverlap + ' missing, ' + clock.duplicateInOverlap[i] +
        ' duplicate in overlap, ' + listener.fades + ' fades, ' + recovery + (slow ? ' · ' + slow + ' over two bars' : ''))
    }
  }
  return lines.join('\n')
}
