import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more }), able = (text: string) => mon(`Ability: Gift. ${text} | [C][C] Tap: 50 damage.`)
const supporter = (Text: string) => ({ Stage: 'Trainer - Supporter', Text }), FOE = "your opponent's Active Pokemon", BEFORE = '(before applying Weakness and Resistance)', NEXT = "During your opponent's next turn"
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Weak: mon(undefined, { HP: '40' }), Big: mon(undefined, { Stage: 'Basic (ex)' }), Shell: mon(`Ability: Gift. This Pokemon takes 30 less damage from attacks (after applying Weakness and Resistance). | [C] Tap: 50 damage.`), 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, Ground: { Stage: 'Trainer - Stadium', Text: 'Nothing here.' },
  Burner: mon('[C] Blaze: 40x damage. You may discard any amount of [R] Energy from your Pokemon. This attack does 40 damage for each card you discarded in this way.'), Throw: mon('[C] Throw: 30x damage. Discard any number of Basic Energy cards from your hand. This attack does 30 damage for each card you discarded in this way.'),
  Venge: mon("[C] Avenge: 20+ damage. If any of your Pokemon were Knocked Out by damage from an attack during your opponent's last turn, this attack does 70 more damage."), Web: mon(`[C] Web: 10 damage. Your opponent's Active Pokemon is now Poisoned. ${NEXT}, that Pokemon can't retreat.`), Nap: mon('[C] Nap: This Pokemon is now Asleep. Heal 30 damage from it.'),
  Pull: mon("[C] Pull: Switch in 1 of your opponent's Benched Pokemon to the Active Spot. This attack does 60 damage to the new Active Pokemon."), Greedy: mon("[C] Snatch: 50 damage. If your opponent's Pokemon is Knocked Out by damage from this attack, take 1 more Prize card."), Doom: mon("[C] Doom: If your opponent's Active Pokemon is affected by a Special Condition, it is Knocked Out."),
  Thorn: mon(`[C] Thorn: 10 damage. ${NEXT}, if this Pokemon is damaged by an attack (even if it is Knocked Out), put 6 damage counters on the Attacking Pokemon.`), Mimic: mon(`[C] Mimic: Choose 1 of ${FOE}'s attacks and use it as this attack.`), Two: mon('[C] Poke: 10 damage. | [C][C] Slam: 70 damage. This Pokemon does 20 damage to itself.'), Bind: mon(`[C] Bind: 10 damage. Choose 1 of ${FOE}'s attacks. ${NEXT}, that Pokemon can't use that attack.`),
  Sharp: mon("[C] Sharp: This attack does 50 damage to 1 of your opponent's Pokemon. This attack's damage isn't affected by Weakness or Resistance, or by any effects on those Pokemon."), Keen: mon(`Ability: Eye. Damage from attacks used by this Pokemon isn't affected by any effects on ${FOE}. | [C] Tap: 50 damage.`), Empty: mon('[C] Lone: 50 damage. If there is no Stadium in play, this attack does nothing.'),
  Cheap: able('Attacks used by this Pokemon cost [C] less for each Prize card your opponent has taken.'), Choir: mon('[C] Round: 20x damage. This attack does 20 damage for each of your Pokemon in play that has the Round attack.'), Kin: mon('[C] Call: Search your deck for up to 2 Kin and put them onto your Bench. Then, shuffle your deck.'), Peek: mon('[C] Peek: 20x damage. Your opponent reveals their hand. This attack does 20 damage for each Energy card you find there.'),
  Cheer: supporter(`During this turn, attacks used by your Pokemon do 30 more damage to ${FOE} ex ${BEFORE}.`), Deal: supporter('Shuffle your hand into your deck. Then, draw 2 cards. If your opponent has 3 or fewer Prize cards remaining, draw 4 cards instead.'), Last: supporter('You can use this card only if your opponent has exactly 2 Prize cards remaining. Draw 3 cards.'),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), stock = (seat: number, n: number, zone = 'Prizes') => g.room.game.add(seat, Array.from({ length: n }, () => ({ plugin: 'pokemon', name: 'Fire Energy', set: '', faces: ['x'], fields: { Stage: 'Energy' } })), zone, 'x'), all = (v = g.a) => { while (g.q(v)?.cards && !g.q(v)!.least) v.do({ do: 'answer', step: g.q(v)!.step, port: 'pick', ids: g.q(v)!.cards!.filter(c => c.ok).slice(0, g.q(v)!.most).map(c => c.id) }) }
  return { ...g, stock, all, play: (n: string) => g.put(g.a, n, 1.32, -0.72, true), bobHits: () => { g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' }); if (g.q(g.b)) g.answer(g.b) } }
}

test('an attack counts what was discarded for it', t => {
  const g = match(t, ['Burner', 'Next'], ['Plain'], { a: ['Fire Energy', 'Fire Energy', 'Water Energy'] }); g.hit(); g.answer(g.a); assert.equal(g.q()!.cards!.filter(c => c.ok).length, 2); g.all(); assert.equal(g.harm('Plain'), 80); assert.equal(g.data.table.filter(c => c.on).length, 1)
  const h = match(t, ['Throw'], ['Plain'], {}, ['Fire Energy', 'Water Energy', 'Fire Energy', 'Next']); h.hit(); h.all(); assert.equal(h.harm('Plain'), 90); assert.equal(h.a.hand().length, 1); const i = match(t, ['Burner'], ['Plain'], { a: ['Fire Energy'] }); i.hit(); i.answer(i.a, 1); assert.equal(i.harm('Plain'), 0)
})
test('some attacks avenge what an attack beat, and only that', t => {
  for (const how of ['attack', 'counters']) {
    const g = match(t, ['Weak', 'Venge'], ['Plain']); g.a.do({ do: 'turnto', by: 1 }); if (how === 'attack') { g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' }); g.answer(g.b) } else g.a.do({ do: 'counter', ids: [g.card('Weak').id], color: 'white', by: 4 }); g.answer(g.a); if (how !== 'attack') g.b.do({ do: 'turnto', by: 1 }); assert.equal(g.data.turn.n, 5); g.hit(); assert.equal(g.harm('Plain'), how === 'attack' ? 90 : 20)
  }
})
test('"that Pokemon", "it" and "the new Active Pokemon" are the ones spoken of', t => {
  const g = match(t, ['Web'], ['Plain', 'Next']); g.hit(); g.b.do({ do: 'allow' }); g.b.do({ do: 'retreat' }); if (g.q(g.b)) g.answer(g.b); const h = match(t, ['Web'], ['Plain', 'Next']); h.hit(); h.b.do({ do: 'retreat' }); assert.match(h.notices(h.b).at(-1)!, /can't retreat/)
  const i = match(t, ['Nap'], ['Plain']); i.card('Nap').counters.white = 5; i.hit(); assert.equal(i.harm('Nap', 0), 20); const j = match(t, ['Pull'], ['Plain', 'Next']); j.hit(); assert.deepEqual([j.harm('Plain'), j.harm('Next')], [0, 60]); assert.equal(j.slot('Next', 1), 'active')
  const k = match(t, ['Doom'], ['Plain', 'Next']); k.card('Plain', 1).counters.blue = 1; k.hit(); assert.ok(!k.card('Plain', 1)); const l = match(t, ['Doom'], ['Plain', 'Next']); l.hit(); assert.ok(l.card('Plain', 1))
})
test('one more Prize card for whoever falls to this attack', t => {
  const g = match(t, ['Greedy'], ['Weak', 'Next']); g.stock(0, 3); g.hit(); g.answer(g.b); assert.equal(g.data.seats[0].piles.Prizes.length, 1)
})
test('whoever hits it is hurt, in the next turn only', t => {
  const g = match(t, ['Thorn'], ['Plain']); g.hit(); assert.equal(g.harm('Plain'), 10); g.bobHits(); assert.equal(g.harm('Thorn', 0), 50); assert.equal(g.harm('Plain'), 70)
})
test('attacks of others can be used, or kept from being used', t => {
  const g = match(t, ['Mimic'], ['Two']); g.hit(); assert.deepEqual(g.q()!.choices.map(c => c.label), ['Poke [C] 10', 'Slam [C][C] 70']); g.a.do({ do: 'answer', step: g.q()!.step, port: 'move', value: 1 }); assert.equal(g.harm('Two'), 70); assert.equal(g.harm('Mimic', 0), 20, 'it is the one that does it')
  const h = match(t, ['Bind'], ['Two'], { b: ['Fire Energy', 'Fire Energy'] }); h.hit(); h.a.do({ do: 'answer', step: h.q()!.step, port: 'move', value: 1 }); if (h.data.turn.n === 3) h.a.do({ do: 'turnto', by: 1 }); h.b.do({ do: 'attack' }); assert.deepEqual(h.q(h.b)!.choices.map(c => c.label), ['Poke [C] 10', 'No attack'])
})
test('some damage is not changed by what the other one has', t => {
  const g = match(t, ['Sharp'], ['Shell']); g.hit(); assert.equal(g.harm('Shell'), 50); const h = match(t, ['Keen'], ['Shell']); h.hit(); assert.equal(h.harm('Shell'), 50); const i = match(t, ['Plain'], ['Shell']); i.hit(); assert.equal(i.harm('Shell'), 20)
})
test('attacks can cost less, look at the Stadium, or count those with the same attack', t => {
  const g = match(t, ['Cheap'], ['Plain'], { a: ['Fire Energy'] }); g.stock(1, 6); g.a.do({ do: 'attack' }); assert.match(g.said()!, /no attack it can use/); g.data.seats[1].piles.Prizes.pop(); g.a.do({ do: 'attack' }); assert.match(g.q()!.choices[0].label, /^Tap \[C\] 50/)
  const h = match(t, ['Empty'], ['Plain']); h.hit(); assert.equal(h.harm('Plain'), 0); const i = match(t, ['Empty'], ['Plain'], {}, ['Ground']); i.lay('Ground'); i.hit(); assert.equal(i.harm('Plain'), 50)
  const j = match(t, ['Choir', 'Choir', 'Next'], ['Plain', 'Choir']); j.hit(); assert.equal(j.harm('Plain'), 40)
})
test('a card can look for others like it, or at a hand', t => {
  const g = match(t, ['Kin'], ['Plain'], {}, ['Kin', 'Kin', 'Next']); g.a.do({ do: 'pile', ids: g.a.hand().map(c => c.id), zone: g.room.game.rules.deck, at: 'top' }); g.hit(); assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name), ['Kin', 'Kin']); g.all(); assert.equal(g.data.table.filter(c => c.holder === 0).length, 3)
  const h = match(t, ['Peek'], ['Plain']); h.stock(1, 3, HAND); h.hit(); assert.equal(h.harm('Plain'), 60)
})
test('a Supporter can say what is true for the whole turn', t => {
  for (const [bob, n] of [['Big', 80], ['Plain', 50]] as const) { const g = match(t, ['Plain'], [bob], {}, ['Cheer']); g.play('Cheer'); g.hit(); assert.equal(g.harm(bob), n) }
  const g = match(t, ['Plain'], ['Big'], {}, ['Cheer']); g.play('Cheer'); for (const v of [g.a, g.b]) v.do({ do: 'turnto', by: 1 }); g.hit(); assert.equal(g.harm('Big'), 50, 'not in a later turn'); assert.equal(g.data.standing, undefined)
})
test('a Supporter can draw more by the Prize cards, or wait for them', t => {
  for (const [left, n] of [[4, 2], [3, 4]]) { const g = match(t, ['Plain'], ['Plain'], {}, ['Deal', ...Array<string>(6).fill('Next')]); g.stock(1, left); g.play('Deal'); assert.equal(g.a.hand().length, n) }
  for (const [left, n] of [[3, 0], [2, 3]]) { const g = match(t, ['Plain'], ['Plain'], {}, ['Last', ...Array<string>(6).fill('Next')]); g.stock(1, left); g.a.do({ do: 'pile', ids: g.a.hand().filter(c => c.front.name === 'Next').map(c => c.id), zone: g.room.game.rules.deck, at: 'top' }); g.play('Last'); assert.equal(g.a.hand().length, n) }
})
test('small differences in older wordings are known', () => {
  const read = (name: string, text: string, hp?: string) => readPokemon({ name, text, hp }).map(l => JSON.stringify(l)).join()
  const rip = (own: string) => read('Wave Rip', `Discard 1 Energy card attached to 1 of your${own} Pokemon in order to choose 1 of your opponent's Pokemon and up to 2 Energy cards attached to it. Discard those Energy cards.`); assert.match(rip(''), /strip/); assert.equal(rip(' own'), rip(''))
  const give = (there: string) => read('Wavecalf', `Poke-Power: Offer. Once during your turn (before your attack), you may choose 1 of your Pokemon${there} and that Pokemon is Knocked Out. Then, search your discard pile for up to 2 basic Energy cards, attach them to Wavecalf, and remove 8 damage counters from Wavecalf. This power can't be used if Wavecalf is affected by a Special Condition.`, '90'); assert.match(give(''), /knock out/); assert.equal(give(' in play'), give(''))
  // Without "of attacks" it stops powers too.
  const shield = (which: string) => read('Tide Energy WP', `Tide Energy WP provides [C] Energy. If the Pokemon that Tide Energy WP is attached to also has a basic [W] Energy card attached to it, prevent all effects${which}, excluding damage, done to that Pokemon by your opponent's Pokemon. If the Pokemon that Tide Energy WP is attached to also has a basic [P] Energy card attached to it, that Pokemon's Retreat Cost is 0. Ignore these effects if Tide Energy WP is attached to Pokemon-ex.`)
  assert.match(shield(''), /"prevent".*no ability effects/); assert.match(shield(' of attacks'), /"prevent"/); assert.doesNotMatch(shield(' of attacks'), /no ability effects|manual/)
})
