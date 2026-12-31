import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import type { CardDb } from '../server/cardDb.ts'
import { readOurs } from '../server/ours.ts'
import { seats, toTable } from '../shared/layout.ts'
import type { Asked } from '../shared/messages.ts'
import type { Ours } from '../shared/ours.ts'
import { setup as setupRoom, Viewer } from './room.ts'

export const plugins = readOurs('plugins'); const SEATS = seats(10)
const { auto: _, ...setup } = plugins.get('pokemon')!.setup!
/** A table where loading a deck does not begin a new game by itself, to build a board by hand. */
export const NO_AUTO: Partial<Ours> = { setup }
/** A table for a game with our plugin. The cards are what their names say. */
export function table(t: TestContext, game: 'pokemon' | 'magic', phases: string[] = Object.keys(plugins.get(game)!.phases!), names = ['Ann', 'Bob'], more: Partial<Ours> = {}, cards: Record<string, Record<string, string>> = {}) {
  const s = setupRoom(t); s.ours.set('test', { ...plugins.get(game)!, zones: { Deck: { at: [2, 0] }, Prizes: { at: [-2, 0] } }, ...more } as Ours)
  const TEXT: Record<string, string> = { Arena: 'At the beginning of your upkeep, you lose 1 life.', Mine: "At the beginning of each player's upkeep, it deals damage.", Howl: "At the beginning of each opponent's upkeep, they lose 1 life.", Blink: 'Return it at the beginning of the next end step.' }
  const db = { find: (_: string, c: { name: string }) => ({ plugin: 'test', name: c.name, set: 'S', faces: [c.name], fields: cards[c.name] ?? { Stage: c.name.startsWith('Basic') ? 'Basic (V)' : 'Trainer', Text: TEXT[c.name] ?? '' } }), evolvedFrom: () => new Set<string>() } as unknown as CardDb
  const rooms = s.again({ db }), room = rooms.create('test'); room.game.rules.phases.splice(0, 9, ...phases)
  const all = names.map(n => new Viewer(room, n)), last = (v: Viewer) => v.got.findLast(m => m.t === 'asked')?.asked as Asked | null | undefined
  const answer = (v: Viewer, i = 0) => { const q = last(v)!.question!, c = q.choices[i]; v.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
  return {
    room, all, last, answer, again: () => { rooms.close(); return s.again({ db }).get(room.id)! },
    load: (v: Viewer, cards: Record<string, number>) => v.do({ do: 'deck', name: 'D', text: Object.entries(cards).map(([n, k]) => `${k} ${n}`).join('\n') }),
    lines: (v: Viewer) => v.take().flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => `${l.name} ${l.text}`.trim()), notices: (v: Viewer) => v.got.flatMap(m => (m.t === 'notice' ? [m.text] : [])),
    put: (v: Viewer, name: string, x: number, z: number, up = false) => { const c = v.hand().find(q => q.front.name === name) ?? v.hand().find(q => q.front.name.startsWith(name))!; assert.ok(c, name); v.do({ do: 'place', moves: [{ id: c.id, ...toTable(SEATS[v.seat!], x, z) }], up }) },
  }
}
export const ACTIVE = [0, -0.72] as const, BENCH = [-1.32, 0.58] as const
