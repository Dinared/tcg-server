import type { TestContext } from 'node:test'
import { seats } from '../shared/layout.ts'
import { slotOf } from '../shared/ours.ts'
import { ACTIVE, BENCH, NO_AUTO, plugins, table } from './course.ts'
import type { Ours } from '../shared/ours.ts'
import type { Viewer } from './room.ts'

/** Ann's third turn. The first Pokémon of each is Active; `on` says what is attached to those of Ann and of Bob. */
export function match(t: TestContext, CARDS: Record<string, Record<string, string>>, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = [], more: Partial<Ours> = {}) {
  const g = table(t, 'pokemon', ['Draw', 'Play', 'Attack', 'Checkup'], undefined, { ...NO_AUTO, ...more }, CARDS), { room, all: [a, b], load, put } = g, { data } = room.game, name = (c: { print: number }) => data.prints[c.print].name
  const card = (n: string, seat = 0) => data.table.filter(c => name(c) === n && c.holder === seat)[0]
  const lay = (v: Viewer, names: string[], tied: string[], more: string[]) => {
    const n: Record<string, number> = {}; for (const c of [...names, ...tied, ...more]) n[c] = (n[c] ?? 0) + 1; load(v, n); v.do({ do: 'draw', n: 60 }); names.forEach((c, i) => put(v, c, i ? BENCH[0] + (i - 1) * 0.66 : ACTIVE[0], i ? BENCH[1] : ACTIVE[1], true))
    for (const c of tied) v.do({ do: 'attach', ids: [v.hand().find(h => h.front.name === c)!.id], to: data.table.find(q => q.holder === (v === a ? 0 : 1) && !q.on)!.id })
  }
  lay(a, anns, on.a ?? [], hand); lay(b, bobs, on.b ?? [], []); a.do({ do: 'turnto', by: 1 }); data.turn.n = 3; g.lines(a); g.lines(b)
  const q = (v = a) => g.last(v)?.question, harm = (n: string, seat = 1) => (card(n, seat)?.counters.white ?? 0) * 10, pick = (...want: string[]) => { const ids: string[] = []; for (const n of want) ids.push(q()!.cards!.find(c => c.ok && c.front.name === n && !ids.includes(c.id))!.id); a.do({ do: 'answer', step: q()!.step, port: 'pick', ids }) }
  return { ...g, a, b, data, card, q, pick, harm, said: () => g.notices(a).at(-1), hit: () => { a.do({ do: 'allow' }); a.do({ do: 'attack' }); if (q()) g.answer(a) }, away: () => a.do({ do: 'retreat' }), slot: (n: string, seat = 0) => slotOf({ ours: plugins.get('pokemon')!, me: seat, seat: seats(2)[seat] }, card(n, seat)), lay: (n: string) => a.do({ do: 'pile', ids: [a.hand().find(c => c.front.name === n)!.id], zone: room.game.rules.zones.find(z => z.label === 'Stadium')!.key, at: 'top' }) }
}
