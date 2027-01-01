import assert from 'node:assert/strict'
import { test } from 'node:test'
import { driven, mon } from './driven.ts'

const match = driven({
  Plain: mon(), Other: mon(), Sprite: mon(), Gem: { Stage: 'Trainer - Item', Text: 'Draw a card.' }, Charm: { Stage: 'Trainer - Pokemon Tool', Text: 'The Pokemon this card is attached to gets +10 HP.' },
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
  'Holon Aide': { Stage: 'Trainer - Supporter', Text: 'Draw a card.' }, Aide: { Stage: 'Trainer - Supporter', Text: 'Draw a card.' },
  Edge: mon("[C] Edge: 70 damage. If you have any Supporter cards in play, this attack's base damage is 20 instead of 70."),
  Proud: mon("Poke-Body: Pride. If you don't have a Supporter card in play, each of this Pokemon's attacks does 30 more damage to the Active Pokemon (before applying Weakness and Resistance). | [C] Tap: 10 damage."),
  Chime: mon('Poke-Power: Support. Once during your turn (before your attack), if you have a Supporter card with Holon in its name in play, you may search your discard pile for a basic Energy card, show it to your opponent, and put it into your hand.'),
  Loop: mon('[C] Loop: 30+ damage. Does 30 damage plus 30 more damage for each Trainer card your opponent has in play.'),
  'Old Ball': { Stage: 'Trainer - Item', Text: 'Look at your face-down Prize cards. You may reveal a Basic Pokemon you find there, put it into your hand, and put this Old Ball in its place as a face-down Prize card. (If you don\'t reveal a Basic Pokemon, put this card in the discard pile.) Then, shuffle your face-down Prize cards.' },
  Hall: { Stage: 'Trainer - Stadium', Text: "This card stays in play when you play it. Discard this card if another Stadium card comes into play. If another card with the same name is in play, you can't play this card. | Once during each player's turn, if that player's Bench isn't full, the player may flip a coin. If heads, that player searches his or her deck for a Basic Pokemon and puts it onto his or her Bench. If the player does, he or she may search his or her deck for a Pokemon Tool card and attach it to that Pokemon. If that player searched his or her deck, the player shuffles his or her deck afterward." },
  Greeter: mon('Poke-Power: Hello. Once during your turn, when you put this Pokemon from your hand onto your Bench, you may draw a card.'),
  Biter: mon("Poke-Body: Bite. After your opponent's Pokemon uses a Poke-Power, put 2 damage counters on that Pokemon."),
  Sync: mon('[C] Sync: If any Energy card attached to this Pokemon is the same type as any Energy card attached to the Defending Pokemon, discard 1 of those Energy cards from the Defending Pokemon.'),
  'Slug East Sea': mon(), 'Slug West Sea': mon(), 'Slug Cave': mon(), Caller: mon('[C] Call: Search your deck for up to 2 Slug and put them onto your Bench. Shuffle your deck afterward.'),
})

test('a Supporter played this turn is still in play for the cards that ask for it', t => {
  for (const played of [true, false]) {
    const g = match(t, ['Edge'], ['Plain'], { a: ['Fire Energy'], hand: ['Aide'], deck: ['Gem', 'Gem'] }); if (played) { g.play('Aide'); g.settle() } g.attack('Edge'); assert.equal(g.harm('Plain'), played ? 20 : 70)
    const h = match(t, ['Proud'], ['Plain'], { a: ['Fire Energy'], hand: ['Aide'], deck: ['Gem', 'Gem'] }); if (played) { h.play('Aide'); h.settle() } h.attack('Tap'); assert.equal(h.harm('Plain'), played ? 10 : 40)
  }
})

test('an Item is not in play any more, and neither is the Supporter in the next turn or for the other player', t => {
  const g = match(t, ['Edge'], ['Loop'], { a: ['Fire Energy'], b: ['Fire Energy'], hand: ['Aide', 'Gem'], deck: ['Gem', 'Gem', 'Gem'], bobsDeck: ['Gem', 'Gem'] }); g.play('Gem'); g.settle(); g.attack('Edge'); assert.equal(g.harm('Loop'), 70)
  if (g.data.turn.seat === 0) g.pass(); g.attack('Loop', 1); assert.equal(g.harm('Edge', 0), 30)
})

test('only a Supporter with the word in its name lets the power be used', t => {
  for (const [card, works] of [['Holon Aide', true], ['Aide', false]] as const) {
    const g = match(t, ['Chime'], ['Plain'], { hand: [card], deck: ['Gem', 'Gem'], discard: ['Fire Energy'] }); g.play(card); g.settle(); if (g.use('Chime')) g.settle(); assert.equal(g.pile('hand').includes('Fire Energy'), works)
  }
})

test('the Prize cards are shuffled also when nothing is taken from them', t => {
  for (const takes of [true, false]) {
    const g = match(t, ['Plain'], ['Plain'], { hand: ['Old Ball'], prizes: ['Sprite', 'Gem', 'Gem'], deck: ['Gem'] }); let mixed = 0; const { game } = g, desk = (game as unknown as { desk(o: unknown): { shuffleZone(s: number, z: string, text: string): void } }).desk.bind(game)
    ;(game as unknown as { desk(o: unknown): unknown }).desk = o => { const d = desk(o), was = d.shuffleZone; d.shuffleZone = (s, z, text) => { if (text.includes('Prize')) mixed++; was(s, z, text) }; return d }
    g.play('Old Ball'); g.settle(() => (takes ? undefined : 'no')); assert.equal(mixed, 1); assert.equal(g.pile('hand').includes('Sprite'), takes); assert.equal(g.pile('Discard').includes('Old Ball'), !takes)
  }
})

test('a Stadium attaches a Tool to the Pokemon it has just put onto the Bench', t => {
  const hall = (coins: boolean[]) => { const g = match(t, ['Plain'], ['Plain'], { hand: ['Hall'], deck: ['Sprite', 'Charm', 'Gem'], coins }); g.lay('Hall'); const id = Object.values(g.data.shared).flat()[0].id; g.a.do({ do: 'ability', id }); const q = g.q(g.a), c = q?.choices.find(c => c.port === 'power'); if (c) g.a.do({ do: 'answer', step: q!.step, port: 'power', value: c.value }); g.settle(); return g }
  const g = hall([true]); assert.deepEqual(g.on('Sprite'), ['Charm']); assert.deepEqual(g.on('Plain'), [])
  const h = hall([false]); assert.equal(h.card('Sprite'), undefined); assert.deepEqual(h.on('Plain'), []); assert.equal(h.flips(), 1)
})

test('a Poke-Power used as its Pokemon comes into play counts as used, and one that is declined does not', t => {
  for (const uses of [true, false]) {
    const g = match(t, ['Plain'], ['Biter'], { hand: ['Greeter'], deck: ['Gem', 'Gem'] }); g.bench('Greeter'); g.settle(() => (uses ? undefined : 'no'))
    assert.equal(g.pile('hand').includes('Gem'), uses); assert.equal(g.harm('Greeter', 0), uses ? 20 : 0)
  }
})

test('only Energy of the type both have is discarded', t => {
  const g = match(t, ['Sync'], ['Plain'], { a: ['Fire Energy'], b: ['Water Energy', 'Fire Energy'] }); g.attack('Sync'); g.settle(); assert.deepEqual(g.on('Plain', 1), ['Water Energy'])
  const h = match(t, ['Sync'], ['Plain'], { a: ['Fire Energy'], b: ['Water Energy'] }); h.attack('Sync'); h.settle(); assert.deepEqual(h.on('Plain', 1), ['Water Energy'])
})

test('a name without a sea means the Pokemon of both seas', t => {
  const g = match(t, ['Caller'], ['Plain'], { a: ['Fire Energy'], deck: ['Slug East Sea', 'Slug West Sea', 'Slug Cave', 'Gem'] }); g.attack('Call'); assert.deepEqual(g.q(g.a)!.cards!.filter(c => c.ok).map(c => c.front.name).sort(), ['Slug East Sea', 'Slug West Sea'])
})
