import assert from 'node:assert/strict'
import { test } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Foe: mon(), FoeNext: mon(),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
  Striker: mon('[C] Smash: 30 damage. The Defending Pokemon is now Confused. Flip a coin. If heads, discard an Energy card attached to the Defending Pokemon.', { Type: 'Water' }),
  Other: stadium("Once during each player's turn, that player may draw a card."),
  Ring: stadium("Prevent all effects of an attack, including damage done by either player's Active Pokemon. If an Active Pokemon uses an attack, that attack ends, and discard this card."),
  Bruiser: mon('[C] Smash: 30 damage. The Defending Pokemon is now Confused.', { Type: 'Fire' }),
  Dozer: mon('[C] Lull: The Defending Pokemon is now Confused.', { Type: 'Fire' }),
  'Zog Pal': mon('[C] Tap: 30 damage.'),
  'Zog Buddy': mon('[C] Tap: 30 damage.'),
  ZogThing: { Stage: 'Trainer', Text: 'Attach ZogThing to your Active Pokemon with Zog in its name. If this Pokemon goes to your Bench, discard this card. When your opponent attacks, you may switch this Pokemon with 1 of your Benched Pokemon (Before damage or other effects of attacks).' },
}
const game = (t: Parameters<typeof duel>[0], anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { room } = g, { data } = room.game, discard = room.game.rules.discard!
  const ground = () => (data.shared['*Stadium'] ?? []).map((c: { print: number }) => data.prints[c.print].name)
  const pile = (seat: number, zone = discard) => data.seats[seat].piles[zone].map((c: { print: number }) => data.prints[c.print].name)
  return { ...g, data, discard, ground, pile }
}
const attack = (g: ReturnType<typeof game>, v = g.a, label = 'Smash') => {
  v.do({ do: 'allow' }); v.do({ do: 'attack' }); const q = g.q(v)
  if (q?.choices?.some(c => c.port === 'attack')) { const c = q.choices.find(c => c.label.startsWith(label))!; v.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
}

test('a Stadium that ends an attack discards itself when any Active Pokemon attacks, and nothing of the attack happens', t => {
  const g = game(t, ['Striker'], ['Foe'], { a: ['Water Energy'], b: ['Fire Energy'] }, ['Ring'])
  g.lay('Ring'); assert.deepEqual(g.ground(), ['Ring'])
  attack(g, g.a)
  for (let i = 0; g.q(g.a) && i < 8; i++) g.answer(g.a)
  assert.equal(g.harm('Foe'), 0, 'no damage')
  assert.equal(g.card('Foe', 1)!.turn ?? 0, 0, 'no Special Condition')
  assert.ok(g.card('Fire Energy', 1), 'the Energy was not discarded')
  assert.deepEqual(g.ground(), [], 'the Stadium was discarded')
  assert.ok(g.pile(0).includes('Ring'), 'it went to its owner\'s discard pile')

  const h = game(t, ['Striker'], ['Foe'], { a: ['Water Energy'], b: ['Fire Energy'] }, ['Ring'])
  h.lay('Ring'); h.a.do({ do: 'turnto', by: 1 }); attack(h, h.b, 'Tap')
  for (let i = 0; h.q(h.b) && i < 8; i++) h.answer(h.b)
  assert.equal(h.harm('Striker', 0), 0, 'the other player\'s attack ends as well')
  assert.deepEqual(h.ground(), [])
  assert.ok(h.pile(0).includes('Ring'), 'still the discard pile of the card\'s owner')
})

test('the Stadium stays until an Active Pokemon uses an attack', t => {
  const g = game(t, ['Striker'], ['Foe'], { a: ['Water Energy'] }, ['Ring'])
  g.lay('Ring'); assert.deepEqual(g.ground(), ['Ring'])
  g.a.do({ do: 'turnto', by: 1 }); assert.deepEqual(g.ground(), ['Ring'], 'no attack yet')
  g.b.do({ do: 'turnto', by: 1 })
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
  const q = g.q(g.a)!; const c = q.choices.find(c => c.port === 'attack')!; g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
  for (let i = 0; g.q(g.a) && i < 8; i++) g.answer(g.a)
  assert.deepEqual(g.ground(), [], 'it was discarded by the attack')
})

test('an attached Trainer goes only onto the Active Pokemon with its name in it, and is discarded when it goes to the Bench', t => {
  const g = game(t, ['Zog Pal', 'Zog Buddy'], ['Foe'], { a: ['Water Energy'] }, ['ZogThing'])
  const id = g.a.hand().find(c => c.front.name === 'ZogThing')!.id
  g.a.got = []; g.a.do({ do: 'attach', ids: [id], to: g.card('Zog Buddy', 0)!.id })
  assert.match(g.notices(g.a).at(-1) ?? '', /can't be attached to Zog Buddy/)
  assert.ok(g.a.hand().some(c => c.front.name === 'ZogThing'))
  const plain = game(t, ['Plain'], ['Foe'], {}, ['ZogThing']); const pid = plain.a.hand().find(c => c.front.name === 'ZogThing')!.id
  plain.a.got = []; plain.a.do({ do: 'attach', ids: [pid], to: plain.card('Plain')!.id })
  assert.match(plain.notices(plain.a).at(-1) ?? '', /can't be attached to Plain/)
  g.a.got = []; g.a.do({ do: 'attach', ids: [id], to: g.card('Zog Pal')!.id })
  assert.ok(!g.a.hand().some(c => c.front.name === 'ZogThing'), 'attached now')
  assert.equal(g.data.table.filter(c => c.on && g.data.prints[c.print].name === 'ZogThing').length, 1)
})

test('when the opponent attacks, the owner of the attached Trainer may switch before damage and effects', t => {
  const make = () => {
    const g = game(t, ['Zog Pal', 'Next'], ['Bruiser'], { a: ['Water Energy'], b: ['Fire Energy'] }, ['ZogThing'])
    const id = g.a.hand().find(c => c.front.name === 'ZogThing')!.id
    g.a.got = []; g.a.do({ do: 'attach', ids: [id], to: g.card('Zog Pal')!.id })
    g.a.do({ do: 'turnto', by: 1 })
    g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' })
    const aq = g.q(g.b)!; const c = aq.choices.find(c => c.port === 'attack' && c.label.startsWith('Smash'))!; g.b.do({ do: 'answer', step: aq.step, port: c.port, value: c.value })
    return g
  }
  const yes = make(); const q = yes.q(yes.a); assert.ok(q, 'the owner of the attached Trainer is asked'); assert.equal(yes.q(yes.b), null, 'not the attacker')
  assert.deepEqual(q!.choices.map(c => c.port), ['yes', 'no'])
  yes.a.do({ do: 'answer', step: q!.step, port: 'yes' })
  for (let i = 0; yes.q(yes.a) && i < 6; i++) yes.answer(yes.a)
  for (let i = 0; yes.q(yes.b) && i < 6; i++) yes.answer(yes.b)
  assert.equal(yes.slot('Next'), 'active', 'the Benched Pokemon came up')
  assert.equal(yes.slot('Zog Pal'), 'bench')
  assert.equal(yes.harm('Next', 0), 30, 'the new Active Pokemon takes the damage')
  assert.equal(yes.harm('Zog Pal', 0), 0, 'the switched one takes none')
  assert.equal(yes.card('Next')!.turn, 2, 'the new Active Pokemon is Confused')
  assert.ok(!yes.card('ZogThing', 0), 'the attached Trainer is discarded as its Pokemon goes to the Bench')

  const no = make(); const nq = no.q(no.a)!; no.a.do({ do: 'answer', step: nq.step, port: 'no' })
  for (let i = 0; no.q(no.a) && i < 6; i++) no.answer(no.a)
  assert.equal(no.slot('Zog Pal'), 'active', 'declining leaves it Active')
  assert.equal(no.harm('Zog Pal', 0), 30)
  assert.equal(no.harm('Next', 0), 0)
  assert.ok(no.card('ZogThing'), 'the Trainer stays attached')
})

test('the switch happens before another effect of the attack, even when the attack does no damage', t => {
  const g = game(t, ['Zog Pal', 'Next'], ['Dozer'], { a: ['Water Energy'], b: ['Fire Energy'] }, ['ZogThing'])
  const id = g.a.hand().find(c => c.front.name === 'ZogThing')!.id
  g.a.got = []; g.a.do({ do: 'attach', ids: [id], to: g.card('Zog Pal')!.id })
  g.a.do({ do: 'turnto', by: 1 }); g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' })
  const aq = g.q(g.b)!; const c = aq.choices.find(c => c.port === 'attack' && c.label.startsWith('Lull'))!; g.b.do({ do: 'answer', step: aq.step, port: c.port, value: c.value })
  const q = g.q(g.a)!; g.a.do({ do: 'answer', step: q.step, port: 'yes' })
  for (let i = 0; g.q(g.a) && i < 6; i++) g.answer(g.a)
  assert.equal(g.slot('Next'), 'active'); assert.equal(g.card('Next')!.turn, 2, 'the new Active Pokemon is Confused')
  assert.equal(g.card('Zog Pal', 0)!.turn ?? 0, 0, 'the old one is not')
})
