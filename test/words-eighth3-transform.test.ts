import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const energy = { Stage: 'Energy' }
const UnownPower = (name: string, attack: string, power: string) => mon(`Pokemon Power: ${name}. Whenever 1 of your Pokemon with Unown in its name uses its ${attack} attack, flip a coin until you get tails. That attack does 10 more damage for each heads. If you have more than 1 ${'this Pokemon'} in play, use only 1 [${name}] each turn. | [P] ${attack}: 10 damage.`, { Type: 'Psychic' })
const CARDS: Record<string, Record<string, string>> = {
  'Unown Zed': UnownPower('XXXXX', 'Hidden Power', 'XXXXX'),
  'Unown Kay': mon('Ability: Double. This Pokemon may attack twice a turn. (If the first attack Knocks Out your opponent\'s Active Pokemon, you may attack again after your opponent chooses a new Active Pokemon.) | [P] Hidden Power: 10 damage.', { Type: 'Psychic' }),
  'Unown Nope': mon('[P] Hidden Power: 10 damage. | [P] Other: 10 damage.', { Type: 'Psychic' }),
  Plain: mon('[P] Hidden Power: 10 damage.', { Type: 'Psychic' }),
  Other: mon('[P] Tap: 10 damage.'),
  Shifty: mon('Ability: Transform. During your turn (before your attack), you may put a Basic Pokemon from your hand on top of this Pokemon. (This does not count as playing that Pokemon or evolving.) This Pokemon is now that Pokemon. (Any cards attached to this Pokemon, damage counters, Special Conditions, turns in play, and any other effects remain on the new Pokemon.)', { HP: '70' }),
  'Filler Basic': mon('[C] Splash: 50 damage.', { HP: '120', Type: 'Water', Weakness: 'Lightning x2' }),
  'Psychic Energy': energy,
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room
  for (const seat of [0, 1]) game.add(seat, Array.from({ length: 10 }, () => ({ plugin: 'pokemon', name: 'Other', set: '', faces: ['x'], fields: CARDS.Other })), game.rules.deck, 'x')
  let flips = 0, coin: boolean[] = []
  game.coin = () => (flips++, coin.length ? coin.shift()! : false)
  const q = () => g.q()
  const strike = (name?: string) => {
    g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
    for (let i = 0; i < 8 && q(); i++) {
      const question = q()!, c = question.choices.find(c => c.port === 'attack' && (!name || c.label.startsWith(name))) ?? question.choices.find(c => c.port === 'attack') ?? question.choices[0]
      assert.ok(c, 'a choice is offered'); g.a.do({ do: 'answer', step: question.step, port: c.port, value: c.value })
    }
  }
  return { ...g, game, coin: (l: boolean[]) => { coin = [...l]; flips = 0 }, flips: () => flips, strike }
}

test('an Unown power flips until tails and adds 10 for each heads to Hidden Power, only for Unown', t => {
  const g = match(t, ['Unown Zed'], ['Plain'], { a: ['Psychic Energy'] }); g.coin([true, true, false]); g.strike(); assert.equal(g.harm('Plain'), 30, '10 plus 20 for two heads'); assert.equal(g.flips(), 3)
  const h = match(t, ['Unown Zed'], ['Plain'], { a: ['Psychic Energy'] }); h.coin([false]); h.strike(); assert.equal(h.harm('Plain'), 10, 'tails at once adds nothing')
  const i = match(t, ['Unown Nope', 'Unown Zed'], ['Plain'], { a: ['Psychic Energy'] }); i.coin([true, false]); i.strike('Other'); assert.equal(i.harm('Plain'), 10, 'another attack gets nothing'); assert.equal(i.flips(), 0, 'and no coins are flipped')
  const j = match(t, ['Plain', 'Unown Zed'], ['Other'], { a: ['Psychic Energy'] }); j.coin([true, false]); j.strike('Hidden Power'); assert.equal(j.harm('Other'), 10, 'a Pokemon without Unown in its name gets nothing'); assert.equal(j.flips(), 0)
})

test('two copies flip once and the power is used only once in a turn', t => {
  const g = match(t, ['Unown Kay', 'Unown Zed', 'Unown Zed'], ['Plain'], { a: ['Psychic Energy'] }); g.coin([true, true, false])
  g.strike(); assert.equal(g.harm('Plain'), 30, 'one copy adds, not one for each'); assert.equal(g.flips(), 3, 'only one copy flips its coins')
  g.coin([true, true, true, false]); g.strike(); assert.equal(g.harm('Plain'), 40, 'the second Hidden Power in the same turn gets no more damage'); assert.equal(g.flips(), 0, 'and flips no coins')
  const h = match(t, ['Unown Zed'], ['Plain'], { a: ['Psychic Energy'] }); h.coin([true, false]); h.strike(); assert.equal(h.harm('Plain'), 20)
  h.b.do({ do: 'turnto', by: 1 }); assert.equal(h.data.turn.seat, 0); h.coin([true, true, false]); h.strike(); assert.equal(h.harm('Plain'), 50, 'in the next turn it works again')
})

const ability = (g: ReturnType<typeof match>, id: string, pickName?: string, answerYes = true) => {
  g.a.do({ do: 'ability', id })
  for (let i = 0; i < 8 && g.q(); i++) {
    const question = g.q()!, card = question.cards?.find(c => c.ok && (!pickName || c.front.name === pickName))
    if (question.cards) { if (card) g.a.do({ do: 'answer', step: question.step, port: 'pick', ids: [card.id] }); else g.a.do({ do: 'answer', step: question.step, port: 'pick', ids: [] }); continue }
    const c = question.choices.find(c => (c.port === 'power' && answerYes) || c.port === (answerYes ? 'yes' : 'no')) ?? question.choices.find(c => c.port === 'power') ?? question.choices[0]
    g.a.do({ do: 'answer', step: question.step, port: c.port, value: c.value })
  }
}

test('a Basic from the hand covers this Pokemon, keeping what was on it and its turns in play', t => {
  const g = match(t, ['Shifty'], ['Plain'], { a: ['Fire Energy'] }, ['Filler Basic']); const before = g.card('Shifty')!
  before.counters.white = 2; before.turn = 3; before.since = 1
  ability(g, before.id, 'Filler Basic')
  const top = g.card('Filler Basic')!, olds = g.data.table.filter(c => c.print !== undefined && g.data.prints[c.print].name === 'Shifty')

  assert.ok(top, 'the Pokemon in play is the Basic now')
  assert.equal(g.slot('Filler Basic'), 'active'); assert.equal(top.counters.white, 2, 'the damage counters stay'); assert.equal(top.turn, 3, 'and the Special Condition'); assert.equal(top.since, 1, 'and the turns in play')
  assert.equal(g.data.table.filter(c => c.on === top.id && !c.under).length, 1, 'the Energy stays attached')
  assert.ok(olds.some(c => c.on === top.id && c.under), 'the old card lies under it')
  assert.equal(g.data.played?.Pokemon ?? g.data.played?.pokemon ?? 0, 0, 'it does not count as playing the card')
  assert.ok(!(g.data.sent ?? []).some(n => g.data.prints[n].name === 'Filler Basic'), 'nor is it counted among the cards played this turn')
  const m = match(t, ['Shifty'], ['Plain'], { a: ['Fire Energy'] }, ['Filler Basic', 'Other']); ability(m, m.card('Shifty')!.id, 'Other'); assert.equal(m.slot('Other'), 'active', 'one of several Basics is chosen'); assert.ok(m.card('Shifty'), 'the other stays in the hand')
  const h = match(t, ['Shifty'], ['Plain'], { a: ['Fire Energy'] }, ['Filler Basic', 'Other']); ability(h, h.card('Shifty')!.id, undefined, false); assert.equal(h.card('Shifty')!.counters.white, undefined); assert.ok(h.card('Shifty'), 'saying no changes nothing')
})

