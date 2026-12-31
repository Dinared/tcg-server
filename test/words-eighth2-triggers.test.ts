import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const STADIUM_RULE = "This card stays in play when you play it. Discard this card if another Stadium card comes into play. If another card with the same name is in play, you can't play this card."
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Foe: mon(), FoeNext: mon(),
  Keep: stadium(`Whenever either player plays a Stadium card from their hand, discard that Stadium card after discarding this one. (The new Stadium card has no effect.) | ${STADIUM_RULE}`),
  Other: stadium(`Once during each player's turn, that player may draw a card. | ${STADIUM_RULE}`), Third: stadium(`Once during each player's turn, that player may draw a card. | ${STADIUM_RULE}`),
  Dusty: stadium(`Whenever either player switches their Poisoned Active Pokemon with 1 of their Benched Pokemon with the effect of a Trainer card, the new Active Pokemon is now affected by that Special Condition. | ${STADIUM_RULE}`),
  Swap: item('Switch your Active Pokemon with 1 of your Benched Pokemon.'), Pull: item("Switch 1 of your opponent's Benched Pokemon with their Active Pokemon."),
  Dashing: mon('[C] Dash: 10 damage. Switch this Pokemon with 1 of your Benched Pokemon.'),
}

const game = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { room } = g, { data } = room.game, key = room.game.rules.zones.find(z => z.label === 'Stadium')!.key, discard = room.game.rules.discard!
  const give = (seat: number, name: string, n = 1) => room.game.add(seat, Array.from({ length: n }, () => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), HAND, 'x')
  const shared = () => (data.shared[key] ?? []).map((c: { print: number }) => data.prints[c.print].name)
  const pile = (seat: number, zone = discard) => data.seats[seat].piles[zone].map((c: { print: number }) => data.prints[c.print].name)
  const playStadium = (v: typeof g.a, seat: number, name: string) => { const c = data.seats[seat].piles[HAND]!.find((q: { print: number }) => data.prints[q.print].name === name)!; v.do({ do: 'pile', ids: [c.id], zone: key, at: 'top', ...(shared().length ? { old: 'Discard' } : {}) }) }
  const play = (name: string, seat = 0) => g.put(seat ? g.b : g.a, name, 1.32, -0.72, true)
  const why = (v: typeof g.a, f: () => void) => { v.got = []; const before = JSON.stringify(data); f(); const w = g.notices(v)[0] ?? null; if (w) assert.equal(JSON.stringify(data), before, 'nothing changes'); return w?.split('. If a card')[0] ?? null }
  return { ...g, data, discard, key, give, shared, pile, playStadium, play, why }
}
const accept = (g: ReturnType<typeof game>, v = g.a) => { for (let i = 0; g.q(v) && i < 12; i++) { const q = g.q(v)!; if (q.cards) g.pick(...q.cards.filter(c => c.ok).slice(0, Math.max(1, q.least ?? 1)).map(c => c.front.name)); else g.answer(v) } }

test('a Stadium discards the next Stadium played from either hand, and counts it', t => {
  const g = game(t, ['Plain'], ['Plain'], {}, ['Keep']); g.give(1, 'Other'); g.give(1, 'Third')
  g.playStadium(g.a, 0, 'Keep'); assert.deepEqual(g.shared(), ['Keep'])
  g.a.do({ do: 'turnto', by: 1 })
  g.playStadium(g.b, 1, 'Other'); assert.deepEqual(g.shared(), [], 'the new Stadium was discarded with the old one'); assert.deepEqual([g.pile(0), g.pile(1)], [['Keep'], ['Other']])
  assert.match(g.why(g.b, () => g.playStadium(g.b, 1, 'Third'))!, /Stadium this turn/, 'it still counts as the Stadium of the turn')
  const h = game(t, ['Plain'], ['Plain'], {}, ['Other']); h.playStadium(h.a, 0, 'Other'); assert.deepEqual(h.shared(), ['Other'], 'nothing keeps it out when no such Stadium is in play')
})

test('a Stadium gives the new Active Pokemon a condition a Trainer switch carried from the old one', t => {
  const g = game(t, ['Plain', 'Next'], ['Foe', 'FoeNext'], {}, ['Dusty', 'Swap']); g.lay('Dusty')
  const old = g.card('Plain'); old.counters.blue = 1; old.worse = { blue: 30 }
  g.play('Swap'); accept(g)
  const fresh = g.card('Next'); assert.equal(g.slot('Next'), 'active'); assert.deepEqual([fresh.counters.blue, fresh.worse?.blue], [1, 30], 'with the stronger Poison it had'); assert.equal(old.counters.blue, undefined, 'the old one recovers as it leaves the Active Spot')
})
test('without that Stadium, a Trainer switch carries no condition, and neither does an opponent switch or a retreat', t => {
  const plain = game(t, ['Plain', 'Next'], ['Foe', 'FoeNext'], {}, ['Swap']); plain.card('Plain').counters.blue = 1; plain.play('Swap'); accept(plain); assert.equal(plain.card('Next').counters.blue, undefined)
  const foe = game(t, ['Plain', 'Next'], ['Foe', 'FoeNext'], {}, ['Dusty', 'Pull']); foe.lay('Dusty'); foe.card('Foe', 1).counters.blue = 1; foe.play('Pull'); accept(foe); assert.equal(foe.slot('FoeNext', 1), 'active'); assert.equal(foe.card('FoeNext', 1).counters.blue, undefined, 'an opponent Trainer does not do this')
  const away = game(t, ['Plain', 'Next'], ['Foe', 'FoeNext'], {}, ['Dusty']); away.lay('Dusty'); away.card('Plain').counters.blue = 1; away.a.do({ do: 'retreat' }); accept(away); assert.equal(away.slot('Next'), 'active'); assert.equal(away.card('Next').counters.blue, undefined, 'retreating does not do this')
  const dash = game(t, ['Dashing', 'Next'], ['Foe'], { a: ['Fire Energy'] }, ['Dusty']); dash.lay('Dusty'); dash.card('Dashing').counters.blue = 1; dash.a.do({ do: 'allow' }); dash.a.do({ do: 'attack' }); accept(dash); assert.equal(dash.slot('Next'), 'active'); assert.equal(dash.card('Next').counters.blue, undefined, 'an attack does not do this')
})
