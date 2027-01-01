import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { ACTIVE, BENCH } from './course.ts'
import { match as duel } from './duel.ts'

export type Cards = Record<string, Record<string, string>>
export const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', 'Retreat Cost': '1', Text, ...more })

/** A match like the one in `duel.ts`, with what it takes to go through whole cards: piles, coins, and answers to every question. */
export const driven = (CARDS: Cards) => (t: TestContext, anns: string[], bobs: string[], o: { a?: string[]; b?: string[]; hand?: string[]; deck?: string[]; bobsDeck?: string[]; discard?: string[]; prizes?: string[]; coins?: boolean[]; era?: 'modern' | 'wotc'; prizeLoss?: Record<number, number> } = {}) => {
  const g = duel(t, CARDS, anns, bobs, { a: o.a, b: o.b }, o.hand ?? [], { ...(o.era ? { era: o.era } : {}), ...(o.prizeLoss ? { prizeLoss: o.prizeLoss } : {}) }), { game } = g.room, { data } = game, name = (c: { print: number }) => data.prints[c.print].name
  const zone = (label: string) => (label === 'hand' ? HAND : game.rules.zones.find(z => z.label === label)!.key)
  const add = (seat: number, names: string[] | undefined, key: string) => { if (names?.length) game.add(seat, names.map(n => ({ plugin: 'pokemon', name: n, set: '', faces: ['x'], fields: CARDS[n] })), key, 'x') }
  add(0, o.deck, game.rules.deck); add(1, o.bobsDeck, game.rules.deck); add(0, o.discard, game.rules.discard!); add(0, o.prizes, zone('Prizes'))
  const coins = [...o.coins ?? []]; let flips = 0; game.coin = () => { assert.ok(coins.length, 'a coin too many'); flips++; return coins.shift()! }
  const v = (seat: number) => (seat ? g.b : g.a), pile = (label: string, seat = 0) => (data.seats[seat].piles[zone(label)] ?? []).map(name)
  /** Answers every question: what `say` picks for it, by names or by port, or otherwise yes and as few cards as it takes, but one. */
  const settle = (say: (title: string, seat: number) => string[] | string | undefined = () => undefined) => {
    for (let i = 0; i < 30; i++) {
      const seat = g.q(g.a) ? 0 : g.q(g.b) ? 1 : -1; if (seat < 0) return
      const q = g.q(v(seat))!, own = say(q.text ?? '', seat), port = typeof own === 'string' ? own : undefined
      if (q.cards && !port) { const ok = q.cards.filter(c => c.ok); v(seat).do({ do: 'answer', step: q.step, port: 'pick', ids: (Array.isArray(own) ? own.map(n => { const c = ok.find(c => c.front.name === n); assert.ok(c, `${n} can be chosen`); return c }) : ok.slice(0, Math.max(1, q.least ?? 1))).map(c => c.id) }) } else { const c = q.choices.find(c => c.port === (port ?? 'yes')) ?? q.choices[0]; v(seat).do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
    }
    assert.fail('the questions do not end')
  }
  const attack = (label: string, seat = 0) => { v(seat).do({ do: 'allow' }); v(seat).do({ do: 'attack' }); const q = g.q(v(seat)), c = q?.choices.find(c => c.port === 'attack' && c.label.startsWith(label)); assert.ok(c, `${label} can be used`); v(seat).do({ do: 'answer', step: q!.step, port: c.port, value: c.value }) }
  const use = (n: string, seat = 0) => { v(seat).do({ do: 'ability', id: g.card(n, seat).id }); const q = g.q(v(seat)), c = q?.choices.find(c => c.port === 'power'); if (c) v(seat).do({ do: 'answer', step: q!.step, port: c.port, value: c.value }); return !!q }
  const play = (n: string, seat = 0) => g.put(v(seat), n, 1.32, -0.72, true), bench = (n: string, seat = 0) => g.put(v(seat), n, BENCH[0] + 1.98, BENCH[1], true)
  const pass = (seat = data.turn.seat!) => v(seat).do({ do: 'turnto', by: 1 })
  const on = (n: string, seat = 0) => data.table.filter(q => q.on === g.card(n, seat)?.id && !q.under).map(name)
  return { ...g, game, data, pile, settle, attack, use, play, bench, pass, on, flips: () => flips, ACTIVE }
}
