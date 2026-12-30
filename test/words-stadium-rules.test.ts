import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Frail: mon(undefined, { HP: '40' }), Filler: mon(), 'Fire Energy': { Stage: 'Energy' },
  'Heirloom Energy': { Stage: 'Energy - Special', Text: "As long as this card is attached to a Pokemon, it provides every type of Energy but provides only 1 Energy at a time. If the Pokemon this card is attached to is Knocked Out by damage from an attack from your opponent's Pokemon, that player takes 1 fewer Prize card. This effect of your Heirloom Energy can't be applied more than once per game." },
  Moon: mon('Ability: Dark Sky. If you have Sunny in play, prevent all effects of any Stadium done to your Pokemon in play. | [C] Tap: 50 damage.'), Sunny: mon(),
  Heights: stadium("Each Basic Pokemon in play (both yours and your opponent's) gets +30 HP."),
  Spa: stadium("Once during each player's turn, that player may heal 20 damage from 1 of their Pokemon."),
  'Old Tower': stadium("Each Basic Pokemon in play (both yours and your opponent's) gets +10 HP."), Other: stadium("Each Basic Pokemon in play (both yours and your opponent's) gets +20 HP."),
  'New Tower': stadium("You can put this card into play only if you discard a Old Tower in play, and you can put this card into play during the same turn you play Old Tower. Each Plain in play (both yours and your opponent's) gets +50 HP."),
}
function match(t: TestContext, anns: string[], bobs: string[], hand: string[] = [], on: { a?: string[]; b?: string[] } = {}) {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game
  const add = (names: string[], seat: number, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const pile = (zone: string, seat: number) => (g.data.seats[seat].piles[zone] ?? []).map(c => g.data.prints[c.print].name)
  const hp = (n: string, seat = 0) => (game as any).code.cards.limit(g.card(n, seat), (game as any).desk({ log: [], to: [] }))
  const ground = () => (g.data.shared['*Stadium'] ?? []).map(c => g.data.prints[c.print].name)
  const build = (n: string) => g.a.do({ do: 'pile', ids: [g.a.hand().find(c => c.front.name === n)!.id], zone: '*Stadium', at: 'top', ...(ground().length ? { old: rules.discard! } : {}) })
  return { ...g, game, add, pile, hp, ground, build }
}

test('a Prize card less for an Energy card, but only once in a game', t => {
  const g = match(t, ['Plain'], ['Frail', 'Frail'], [], { a: ['Fire Energy'], b: ['Heirloom Energy'] }); g.add(Array<string>(4).fill('Filler'), 0, 'Prizes')
  g.hit(); if (g.q(g.b)) g.answer(g.b); assert.equal(g.pile('Prizes', 0).length, 4)
  const h = match(t, ['Plain'], ['Frail', 'Frail'], [], { a: ['Fire Energy'], b: ['Heirloom Energy'] }); h.add(Array<string>(4).fill('Filler'), 0, 'Prizes')
  const desk = (h.game as any).desk({ log: [], to: [] }); desk.mean(1, 'prizes Heirloom Energy')
  h.hit(); if (h.q(h.b)) h.answer(h.b); assert.equal(h.pile('Prizes', 0).length, 3)
})

test('Stadiums do nothing to the Pokemon of a player who is safe from them', t => {
  const g = match(t, ['Moon', 'Sunny'], ['Plain'], ['Heights']); g.build('Heights')
  assert.equal(g.hp('Moon'), 100); assert.equal(g.hp('Sunny'), 100); assert.equal(g.hp('Plain', 1), 130)
  const h = match(t, ['Moon', 'Filler'], ['Plain'], ['Heights']); h.build('Heights'); assert.equal(h.hp('Moon'), 130, 'without the other card it does not count')
  for (const [bench, left] of [['Sunny', 3], ['Filler', 1]] as const) {
    const s = match(t, ['Moon', bench], ['Plain'], ['Spa']); s.build('Spa'); s.card('Moon').counters.white = 3
    s.a.do({ do: 'ability', id: s.data.shared['*Stadium']![0].id }); for (let i = 0; i < 4 && s.q(); i++) { const q = s.q()!; s.a.do({ do: 'answer', step: q.step, port: q.choices[0].port, ...(q.cards ? { ids: [q.cards.find(c => c.ok && c.front.name === 'Moon')!.id] } : { value: q.choices[0].value }) }) }
    assert.equal(s.card('Moon').counters.white ?? 0, left, bench)
  }
})

test('a Stadium that only takes the place of another one, also in the same turn', t => {
  const g = match(t, ['Plain'], ['Plain'], ['New Tower', 'Old Tower', 'Other']); g.build('New Tower'); assert.deepEqual(g.ground(), [], 'nothing to take the place of')
  g.build('Old Tower'); assert.deepEqual(g.ground(), ['Old Tower'])
  g.build('Other'); assert.deepEqual(g.ground(), ['Old Tower'], 'any other one is the second of this turn')
  g.build('New Tower'); assert.deepEqual(g.ground(), ['New Tower']); assert.equal(g.hp('Plain'), 150)
  g.build('Other'); assert.deepEqual(g.ground(), ['New Tower'])
})
