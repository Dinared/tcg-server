import type { Match } from '../../shared/replay.ts'

/** Every match in shared/matches, always in the same order. A file of its own, so that they are loaded apart from everything else. */
export const matches: Match[] = Object.entries(import.meta.glob<Match>('../../shared/matches/*.json', { eager: true, import: 'default' })).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, m]) => m)
