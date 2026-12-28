import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { kindOf, vitalsOf } from '../shared/ours.ts'
import { TABLE } from '../shared/zones.ts'
import { plugins } from './course.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '60', Type: 'Fire', Text: [...(Text ? [Text] : []), '[C] Tap: 50 damage.'].join(' | '), ...more }), able = (text: string, more = {}) => mon(`Ability: Gift. ${text}`, more)
const tool = (Text: string) => ({ Stage: 'Trainer - Pokemon Tool', Text }), stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text }), BOTH = "(both yours and your opponent's)", FALLS = 'is Knocked Out by damage from an attack'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Small: mon('', { HP: '50' }), Grown: mon('', { HP: '50', Stage: 'Stage 1 - Small' }), Vest: tool('The Pokemon this card is attached to gets +30 HP.'), Fog: stadium(`Each Stage 1 Pokemon in play ${BOTH} gets -30 HP.`), Fuel: able('This Pokemon gets +20 HP for each [R] Energy attached to it.'), Host: able("Your Basic Pokemon in play, except any Host, get +20 HP. You can't apply more than 1 Gift Ability at a time."),
  Hold: able('If this Pokemon has full HP and would be Knocked Out by damage from an attack, this Pokemon is not Knocked Out, and its remaining HP becomes 10.', { HP: '40' }), Luck: able('If this Pokemon would be Knocked Out by damage from an attack, flip a coin. If heads, this Pokemon is not Knocked Out, and its remaining HP becomes 10.', { HP: '40' }),
  Greed: able(`If your opponent's Active Pokemon ${FALLS} used by this Pokemon, take 1 more Prize card.`), Shade: able(`If 1 of your Pokemon ${FALLS} from your opponent's Pokemon, that player takes 1 fewer Prize card. The effect of Gift doesn't stack.`), Pearl: mon(`Ability: Gift. If this Pokemon is in the Active Spot and is Knocked Out, flip a coin. If heads, your opponent takes 1 fewer Prize card. | When your Pokemon ex is Knocked Out, your opponent takes 2 Prize cards.`, { HP: '50' }),
  Balm: able('During Pokemon Checkup, heal 20 damage from each of your Pokemon.'), Sting: able("During Pokemon Checkup, if this Pokemon is in the Active Spot, put 1 damage counter on each of your opponent's Pokemon."), Toxin: able("Put 2 more damage counters on your opponent's Poisoned Pokemon during Pokemon Checkup."), Dream: able('During Pokemon Checkup, your opponent sings.'), 'Fire Energy': { Stage: 'Energy' },
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand)
  const prizes = () => g.data.seats[0].piles.Prizes.length, stock = () => { const { game } = g.room; for (let i = 0; i < 3; i++) game.add(0, [{ plugin: 'pokemon', name: 'Fire Energy', set: '', faces: ['x'], fields: { Stage: 'Energy' } }], 'Prizes', 'x') }; stock()
const seen = (n: string, seat = 1) => { const ours = plugins.get('pokemon')!, c = g.room.game.view(0, p => ({ url: '', name: p.name, text: '', ...kindOf(ours, p.fields) })).table.find(q => q.id === g.card(n, seat).id)!; return vitalsOf(ours, { ...c, counters: c.counters ?? {}, note: '', hover: false, still: false, on: null, back: null, index: 0, zone: TABLE, faceUp: c.up })!.health }
  return { ...g, prizes, seen, falls: () => !!g.last(g.b)?.question, pass: () => g.a.do({ do: 'turnto', by: 1 }) }
}

test('HP follow from what is in play, and everybody sees them', t => {
  const g = match(t, ['Plain'], ['Small', 'Host', 'Host'], { b: ['Vest'] }); assert.equal(g.seen('Small'), '100', 'the ability counts once'); assert.equal(g.seen('Host'), '60'); assert.equal(g.seen('Plain', 0), '60'); g.hit(); assert.equal(g.harm('Small'), 50); assert.ok(!g.falls()); assert.equal(g.seen('Small'), '50')
  const h = match(t, ['Fuel'], ['Plain'], { a: ['Fire Energy', 'Fire Energy'] }); assert.equal(h.seen('Fuel', 0), '100')
})
test('a Pokémon can fall because its HP go away', t => {
  const g = match(t, ['Plain'], ['Grown', 'Next'], {}, ['Fog']); g.card('Grown', 1).counters.white = 2; g.lay('Fog'); assert.equal(g.seen('Grown'), '0'); assert.ok(g.falls()); g.answer(g.b); assert.equal(g.prizes(), 2)
})
test('one that would fall can stay with what its text leaves it', t => {
  const g = match(t, ['Plain'], ['Hold', 'Next']); g.hit(); assert.equal(g.harm('Hold'), 30); assert.ok(!g.falls()); const h = match(t, ['Plain'], ['Hold', 'Next']); h.card('Hold', 1).counters.white = 1; h.hit(); assert.ok(h.falls(), 'only from full HP')
  for (const heads of [true, false]) { const i = match(t, ['Plain'], ['Luck', 'Next']); i.room.game.coin = () => heads; i.card('Luck', 1).counters.white = 1; i.hit(); assert.equal(i.harm('Luck'), heads ? 30 : 60); assert.equal(i.falls(), !heads) }
})
test('more or fewer Prize cards, by how the Pokémon fell', t => {
  const taken = (anns: string[], bobs: string[], how: 'attack' | 'counters', heads = true) => { const g = match(t, anns, bobs); g.room.game.coin = () => heads; if (how === 'attack') g.hit(); else g.b.do({ do: 'counter', ids: [g.card(bobs[0], 1).id], color: 'white', by: 5 }); g.answer(g.b); return 3 - g.prizes() }
  assert.equal(taken(['Plain'], ['Small', 'Next'], 'attack'), 1); assert.equal(taken(['Greed'], ['Small', 'Next'], 'attack'), 2); assert.equal(taken(['Greed'], ['Small', 'Next'], 'counters'), 1, 'it was no attack'); assert.equal(taken(['Plain', 'Greed'], ['Small', 'Next'], 'attack'), 1, 'it was the attack of another one')
  assert.equal(taken(['Plain'], ['Small', 'Shade', 'Shade'], 'attack'), 0); assert.equal(taken(['Greed'], ['Small', 'Shade', 'Shade'], 'attack'), 1, 'two of them count once'); assert.equal(taken(['Plain'], ['Small', 'Shade'], 'counters'), 1); assert.equal(taken(['Plain'], ['Pearl', 'Next'], 'attack', true), 1); assert.equal(taken(['Plain'], ['Pearl', 'Next'], 'attack', false), 2)
})
test('damage that came after the attack does not count as damage from it', t => {
  const g = match(t, ['Greed'], ['Plain', 'Next']); g.hit(); g.b.do({ do: 'counter', ids: [g.card('Plain', 1).id], color: 'white', by: 1 }); g.answer(g.b); assert.equal(g.prizes(), 2)
})
test('what happens between turns happens once, by itself', t => {
  const g = match(t, ['Sting', 'Balm', 'Balm'], ['Small', 'Next']); g.card('Sting', 0).counters.white = 5; g.card('Next', 1).counters.white = 1; g.pass(); assert.deepEqual([g.harm('Sting', 0), g.harm('Small'), g.harm('Next')], [10, 10, 20]); assert.equal(g.data.turn.n, 4); assert.ok(g.lines(g.b).some(l => /Gift of Balm/.test(l)))
  const h = match(t, ['Plain', 'Sting'], ['Small']); h.pass(); assert.equal(h.harm('Small'), 0, 'only in the Active Spot')
})
test('Poison can do more than usual, and Checkup waits for whoever falls', t => {
  const g = match(t, ['Plain', 'Toxin'], ['Small', 'Next']); g.pass(); assert.equal(g.harm('Small'), 0); const h = match(t, ['Plain', 'Toxin'], ['Small', 'Next']); h.card('Small', 1).counters.blue = 1; h.pass(); assert.equal(h.harm('Small'), 30)
  const i = match(t, ['Plain', 'Toxin'], ['Small', 'Next']); Object.assign(i.card('Small', 1).counters, { blue: 1, white: 3 }); i.pass(); assert.equal(i.data.turn.n, 3); assert.ok(i.falls()); i.answer(i.b); assert.equal(i.data.turn.n, 4); assert.equal(i.prizes(), 2); assert.equal(i.harm('Next'), 0)
})
test('the hit is remembered when the server starts again, and forgotten when the card leaves', t => {
  const g = match(t, ['Greed'], ['Small', 'Next']); g.hit(); const id = g.card('Small', 1).id, { data } = g.again().game; assert.equal(data.table.find(c => c.id === id)!.struck!.damage, 50); g.answer(g.b); assert.equal(g.data.seats[1].piles.Discard.find(c => c.id === id)!.struck, undefined)
})
test('a new game forgets who lost a card in the last one', t => {
  const g = match(t, ['Greed'], ['Small', 'Next']); g.hit(); g.answer(g.b); assert.ok(g.data.lost); g.room.game.carryOut('new-game'); assert.equal(g.data.lost, undefined)
})
