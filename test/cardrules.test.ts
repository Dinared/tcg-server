import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Grammar } from '../server/rules/grammar.ts'
import { doubts, type Line, missingRules, readPokemon, yours } from '../plugins/pokemon/text.ts'

const card = (text: string, name = 'Wavecalf (PGO)', hp = '120') => readPokemon({ name, text, hp }), one = (text: string, name?: string) => { const l = card(text, name); assert.equal(l.length, 1); return l[0] as any }
const trainer = (text: string) => card(text, 'Tim (SSH)', '')[0] as any, steps = (text: string, name?: string) => { const l = one(text, name); assert.notEqual(l.kind, 'manual', `${text}\n${l.why}: ${l.rest}`); return l.steps }
const byHand = (text: string, name?: string) => { const l = one(text, name); assert.equal(l.kind, 'manual', text); return l }

test('wordings have slots, choices and parts that can be missing', () => {
  const g = new Grammar(); g.sign('n', /\d+/, m => Number(m[0])); g.add('all', 'draw {n:n} card<s|>< now|>', s => s.n)
  for (const t of ['draw 3 cards', 'Draw 3 card now']) assert.deepEqual(g.read('all', t), { ok: true, value: 3 })
  assert.deepEqual(g.read('all', 'draw 3 cards twice'), { ok: false, why: 'unknown', at: 12 })
  assert.throws(() => g.add('all', 'draw <a|b', () => 1), /not closed/); assert.throws(() => g.add('all', 'draw {n}', () => 1), /Bad slot/)
})
test('a text with two meanings is not read, one with two ways to the same meaning is', () => {
  const g = new Grammar(); g.add('x', 'a<b|>', () => 1); g.add('x', 'ab', () => 1); g.add('y', 'a<b|>', () => 1); g.add('y', 'ab', () => 2)
  assert.deepEqual(g.read('x', 'ab'), { ok: true, value: 1 }); assert.equal((g.read('y', 'ab') as any).why, 'ambiguous')
})
test('mistakes in the wordings are found', () => {
  assert.deepEqual(missingRules(), [])
  const g = new Grammar(); g.add('x', '{x:x} again', s => s.x); assert.throws(() => g.read('x', 'again'), /begins with itself/)
})

test('attacks have a cost, a name, damage and what else they do', () => {
  assert.deepEqual(card('[W] Cold Ray: 20 damage. Flip a coin. If heads, your opponent\'s Active Pokemon is now Paralyzed. | [W][W][C] Surf: 110 damage.'), [
    { kind: 'attack', name: 'Cold Ray', cost: ['W'], damage: { n: 20 }, steps: [{ do: 'flip', coins: 1 }, { do: 'if', test: { coins: 'heads' }, steps: [{ do: 'condition', which: ['paralyzed'], on: { side: 'opponent', at: 'active' } }] }] },
    { kind: 'attack', name: 'Surf', cost: ['W', 'W', 'C'], damage: { n: 110 }, steps: [] }])
  assert.deepEqual(one('[-] Bite: 10 damage.').cost, [])
  assert.deepEqual(steps('[C][C][C] Big Splash: 50+ damage. This attack does 10 more damage for each [W] Energy attached to this Pokemon.'), [{ do: 'more', n: { each: 10, per: { count: 'energy', on: { who: 'this' }, type: 'W' } } }])
  assert.deepEqual(steps('[C] Fury: 20x damage. Flip 2 coins. This attack does 20 damage times the number of heads.'), [{ do: 'flip', coins: 2 }, { do: 'base', n: { each: 20, per: { count: 'heads' } } }])
})
test('older cards call themselves by their name and repeat the damage', () => {
  assert.deepEqual(steps('[W] Rage: 20+ damage. Does 20 damage plus 10 more damage for each damage counter on Wavecalf.'), [{ do: 'more', n: { each: 10, per: { count: 'counters', on: { who: 'this' } } } }])
  assert.deepEqual(steps('[W] Slam: 30 damage. Wavecalf does 10 damage to itself.'), [{ do: 'damage', n: 10, to: { who: 'this' } }])
  byHand('[W] Slam: 30 damage. Wavecalf ex does 10 damage to itself.')
})
test('conditions of an attack and damage on the Bench', () => {
  const l = one("[C] Hidden Dive: You can use this attack only if your opponent's Active Pokemon is affected by a Special Condition. This attack does 90 damage to 1 of your opponent's Benched Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)")
  assert.deepEqual([l.needs, l.steps], [{ on: { side: 'opponent', at: 'active' }, has: 'condition' }, [{ do: 'damage', n: 90, to: { side: 'opponent', at: 'bench', pick: 1 }, bench: 'plain' }]])
})
test('a sentence can end with an explanation in brackets', () => {
  assert.deepEqual(steps("[C] Duck Down: Flip a coin. If heads, prevent all damage done to Wavecalf during your opponent's next turn. (Any other effects of attacks still happen.)")[1].steps, [{ do: 'lasting', until: "opponent's next turn", effect: { rule: 'prevent', on: { who: 'this' }, what: 'damage' } }])
})
test('abilities say when they work', () => {
  assert.deepEqual(one("Ability: Painted Wings. When you play this Pokemon from your hand to evolve 1 of your Pokemon during your turn, you may make your opponent's Active Pokemon Burned, Confused, and Poisoned."),
    { kind: 'ability', label: 'Ability', name: 'Painted Wings', when: 'evolve', steps: [{ do: 'may', steps: [{ do: 'condition', which: ['burned', 'confused', 'poisoned'], on: { side: 'opponent', at: 'active' } }] }] })
  assert.deepEqual(one('Ability: Quick Growth. This Pokemon can evolve during your first turn or the turn you play it.').always, { rule: 'evolves at once', on: { who: 'this' } })
  assert.equal(one("Poke-Power: Heal. Once during your turn (before your attack), you may draw a card. This power can't be used if Wavecalf is affected by a Special Condition.").notSpecial, true)
})
test('an ability that ends the turn does so whatever the coin shows', () => {
  const l = one('Ability: Getting Big. Once during your turn (before your attack), you may flip a coin. If heads, draw a card. If you use this Ability, your turn ends.')
  assert.equal(l.endsTurn, true); assert.doesNotMatch(JSON.stringify(l.steps), /end/)
})
test('cards that were looked at go back, also when none was taken', () => {
  const look = trainer('Look at the top 7 cards of your deck. You may reveal up to 2 in any combination of [G] Pokemon and Basic [G] Energy cards you find there and put them into your hand. Shuffle the other cards back into your deck.')
  assert.deepEqual(look.steps.map((s: any) => s.do), ['look', 'may', 'rest']); assert.deepEqual(look.steps[1].steps[0].take, [{ n: 2, upTo: true, of: [{ is: 'pokemon', type: 'G' }, { is: 'energy', type: 'G', basic: true }] }])
  // Here looking at them is itself up to the player.
  const all = one('Ability: Wild Rain. Once during your turn (before your attack), you may look at the top 6 cards of your deck and attach any number of [W] Energy cards you find there to your Pokemon in any way you like. Shuffle the other cards back into your deck.')
  assert.deepEqual(all.steps[0].steps.map((s: any) => s.do), ['look', 'take', 'rest'])
})
test('trainers, stadiums and the small print', () => {
  assert.deepEqual(card('Draw 3 cards. | You may play only 1 Supporter card during your turn.', 'Tim (SSH)', ''), [{ kind: 'play', steps: [{ do: 'draw', n: 3 }] }, { kind: 'rule', rule: 'supporter' }])
  assert.deepEqual(trainer('Search your deck for a [W] Pokemon and an Item card, reveal them, and put them into your hand. Then, shuffle your deck.').steps[0].take, [{ n: 1, of: [{ is: 'pokemon', type: 'W' }] }, { n: 1, of: [{ is: 'item' }] }])
  assert.deepEqual(trainer('Choose 1 or both: - Shuffle up to 2 Pokemon from your discard pile into your deck. - Shuffle up to 2 basic Energy cards from your discard pile into your deck.').steps[0].of.length, 2)
  const stadium = trainer("Once during each player's turn, that player may search their deck for an Evolution [G] Pokemon, reveal it, and put it into their hand. Then, that player shuffles their deck.")
  assert.equal(stadium.kind, 'stadium'); assert.equal(stadium.use, 'once'); assert.equal(stadium.steps[0].steps[0].from.who, 'you')
  assert.deepEqual(card('When your Pokemon V is Knocked Out, your opponent takes 2 Prize cards.'), [{ kind: 'rule', rule: 'prizes', n: 2 }])
})
test('what a Stadium says about a player is said to that player', () => {
  assert.equal(yours("Once during each player's turn, that player may flip a coin. If heads, the player searches his or her deck for a card, shows it to his or her opponent, and puts it into his or her hand."), 'Once during your turn, you may flip a coin. If heads, search your deck for a card, show it to your opponent, and put it into your hand.')
  assert.equal(yours("Once during each player's turn, that player may have their opponent reveal their hand."), 'Once during your turn, you may have your opponent reveal their hand.'); assert.equal(yours('Each player draws a card.'), null)
  assert.equal(trainer("Once during each player's turn, that player may heal 10 damage from this Pokemon.").kind, 'manual', 'a Stadium is no Pokémon')
})
test('what is not understood to the last word stays with the players', () => {
  const l = byHand('[W] Song: 20 damage. Draw a card. Then sing a song.'); assert.deepEqual([l.why, l.rest], ['unknown', 'sing a song.'])
  for (const text of [
    '[W] Slam: 30 damage. If heads, draw a card.', // no coin was flipped
    '[W] Slam: 30 damage. If this Pokemon has any damage counters on it, this attack does 10 damage.', // the "+" is missing, or is it less?
    '[W] Slam: 30+ damage. Draw a card.', // nothing says when there is more
    '[W] Slam: 30+ damage. Does 20 damage plus 10 more damage for each damage counter on Wavecalf.', // two printed damages
    "[W] Slam: 30 damage. During your next turn, this Pokemon can't use Tail Slap.", // no such attack on this card
    '[W] Slam: 30 damage. Shuffle their hand into their deck.', // nobody they could be
  ]) assert.equal(byHand(text).why, 'odd', text)
})
test('single words and numbers that were lost are noticed', () => {
  const text = 'You may draw 3 cards.', l = trainer(text) as Line; assert.deepEqual(doubts(text, l), [])
  assert.deepEqual(doubts(text, { kind: 'play', steps: [{ do: 'draw', n: 2 }] }), ['3', 'may'])
})
