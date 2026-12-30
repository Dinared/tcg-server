import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const PLAIN = "(Don't apply Weakness and Resistance for Benched Pokemon.)"
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), FoeFight: mon(undefined, { Type: 'Fighting', Weakness: 'Fire x2' }), FoeFightResist: mon(undefined, { Type: 'Fighting', Weakness: 'Grass x2', Resistance: 'Fire -30' }),
  Aaa: mon(), Bbb: mon(), Clip: { Stage: 'Trainer - Pokemon Tool', Text: 'It clips on.' }, Sign: { Stage: 'Trainer - Stadium', Text: 'It stands.' },
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' }, 'Fighting Energy': { Stage: 'Energy' },

  Basher: mon("[-] Ice Throw: 20 damage. If the Defending Pokemon is [F], this attack's base damage is doubled."),
  Hustler: mon('[-] Focus: During your next turn, Hustle attack\'s base damage is 20 instead of 50. | [-] Hustle: 50 damage.'),
  ZippyMon: mon("[-] Focus: During your next turn, this Pokemon's Zippy Tap's base damage is doubled. | [-] Zippy Tap: 25 damage."),
  Store: mon("[-] Store: During your next turn, First's base damage is 60 instead of 20, and Second's base damage is 40 instead of 10. | [-] First: 20 damage. | [-] Second: 10 damage."),
  Crowd: mon('[-] Count: 10+ damage. Does 10 damage plus 10 more damage for each Trainer card your opponent has in play.'),
  Mixed: mon(`[-] Swell: Choose 1 of your opponent's Pokemon. This attack does 10 damage to that Pokemon for each Pokemon Tool and Stadium card your opponent has in play. ${PLAIN}`),
  Bash: mon("[-] Bash: 10 damage. If you have a Pokemon Tool card in play, this attack's base damage is 30 instead of 10."),
  Dome: mon("[-] Dome: 10 damage. If you have a Stadium card in play, this attack's base damage is 30 instead of 10."),
  Returner: mon('[-] Return: 20+ damage. You may return all basic [W] Energy cards attached to all of your Pokemon to your hand. If you do, this attack does 20 damage plus 10 more damage for each Energy card you returned.'),
  Mover: mon('[-] Bomb: 20x damage. Move any number of [L] Energy from your Benched Pokemon to this Pokemon. This attack does 20 damage for each Energy card you moved in this way.'),
  Attacher: mon('[-] Seed: 20+ damage. Choose as many [G] Energy cards from your hand as you like and attach them to your Pokemon in any way you like. If you do, this attack does 20 damage plus 10 more damage for each [G] Energy attached in this way.'),
  Blast: mon('[-] Blast: 20+ damage. Discard cards from the top of your deck until you have 1 card left. This attack does 20 damage plus 10 more damage for each Energy card you discarded in this way.'),
  Mine: mon('[-] Mine: 10x damage. Discard up to 3 cards from the top of your deck. If you do, this attack does 10 damage for each card you discarded in this way.'),
  Pair: mon('[-] Pair: 20+ damage. Each player discards the top card of his or her deck. This attack does 20 damage plus 20 more damage for each Energy card discarded in this way.'),
  Flame: mon('[-] Flame: 10x damage. Discard the top 2 cards of your deck. This attack does 10 damage times the number of [R] and [F] basic Energy cards discarded in this way.'),
  Vortex: mon('[-] Vortex: 10x damage. This attack does 10 damage times the number of [W] Energy cards and [L] Energy cards in your discard pile.'),
  Vex: mon('[-] Call: 30x damage. Does 30 damage times the number of Vex in your discard pile.'),
  Duo: mon('[-] Duo: 20x damage. Does 20 damage times the number of Aaa and Bbb in your discard pile.'),
  Flurry: mon('[-] Flurry: 10+ damage. Flip 2 coins. This attack does 10 damage plus 10 more damage for each heads. Put a damage counter on this Pokemon for each heads.'),
  Sap: mon('[-] Sap: Put 1 damage counter, plus 1 more damage counter for each damage counter on this Pokemon, on the Defending Pokemon.'),
}

const match = (t: TestContext, anns: string[], bobs: string[], opts: { on?: { a?: string[]; b?: string[] }; hand?: string[]; coins?: boolean[] } = {}) => {
  const { on = {}, hand = [], coins = [true] } = opts, g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room
  let flips = 0; game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const add = (names: string[], seat = 0, zone = 'Deck') => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const q = () => g.q(g.a)!
  const answer = (port = 'yes') => { const ask = q(); assert.ok(ask, 'there is a question'); const choice = ask.choices.find(x => x.port === port); assert.ok(choice, `no ${port}: ${ask.choices.map(x => `${x.port}:${x.label}`).join(' | ')}`); g.a.do({ do: 'answer', step: ask.step, port: choice.port, value: choice.value }) }
  const answerN = (n: number) => { const ask = q(); assert.ok(ask, 'there is a question'); g.a.do({ do: 'answer', step: ask.step, port: 'n', value: n }) }
  const pickIds = (ids: string[]) => { const ask = q(); assert.ok(ask?.cards, 'cards are asked for'); g.a.do({ do: 'answer', step: ask.step, port: 'pick', ids }) }
  const pickNamed = (...names: string[]) => {
    const ask = q(); assert.ok(ask?.cards, 'cards are asked for')
    const cards = ask.cards, ids: string[] = []
    for (const n of names) { const found = cards.find(c => c.ok && c.front.name === n && !ids.includes(c.id)); assert.ok(found, `no ${n}: ${cards.filter(c => c.ok).map(c => c.front.name).join(',')}`); ids.push(found.id) }
    pickIds(ids)
  }
  const use = (name: string) => {
    g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
    const ask = q(); assert.ok(ask, 'no attack list')
    const choice = ask.choices.find(x => x.port === 'attack' && x.label.startsWith(name)); assert.ok(choice, `no attack ${name}: ${ask.choices.map(x => x.label).join(' | ')}`)
    g.a.do({ do: 'answer', step: ask.step, port: 'attack', value: choice.value })
  }
  const pass = (v = g.a) => v.do({ do: 'turnto', by: 1 })
  return { ...g, game, q, answer, answerN, pickIds, pickNamed, use, pass, add, pile, harm: (name: string, seat = 1) => (g.card(name, seat)?.counters.white ?? 0) * 10 }
}

test('doubled base damage comes before Weakness and Resistance', t => {
  const a = match(t, ['Basher'], ['FoeFight']); a.use('Ice Throw'); assert.ok(!a.q()); assert.equal(a.harm('FoeFight'), 80)
  const b = match(t, ['Basher'], ['FoeFightResist']); b.use('Ice Throw'); assert.equal(b.harm('FoeFightResist'), 10)
  const c = match(t, ['Basher'], ['Plain']); c.use('Ice Throw'); assert.equal(c.harm('Plain'), 20)
})

test('base damage changes for the next turn, including lower numbers and two attacks at once', t => {
  const a = match(t, ['Hustler'], ['Plain']); a.use('Focus'); assert.ok(!a.q()); a.pass(a.b); a.use('Hustle'); assert.equal(a.harm('Plain'), 20); a.pass(a.b); a.use('Hustle'); assert.equal(a.harm('Plain'), 70)
  const b = match(t, ['ZippyMon'], ['Plain']); b.use('Focus'); b.pass(b.b); b.use('Zippy Tap'); assert.equal(b.harm('Plain'), 50)
  const c = match(t, ['Store'], ['Plain']); c.use('Store'); c.pass(c.b); c.use('First'); assert.equal(c.harm('Plain'), 60)
  const d = match(t, ['Store'], ['Plain']); d.use('Store'); d.pass(d.b); d.use('Second'); assert.equal(d.harm('Plain'), 40)
  const e = match(t, ['Store'], ['Plain']); e.use('Store'); e.pass(e.b); e.use('First'); assert.equal(e.harm('Plain'), 60); e.pass(e.b); e.use('First'); assert.equal(e.harm('Plain'), 80, 'the change lasts one turn only')
})

test('Trainer and Tool cards in play are counted on the right side, and Stadiums keep their own wording', t => {
  const a = match(t, ['Crowd'], ['Plain'], { on: { b: ['Clip'] } }); a.use('Count'); assert.equal(a.harm('Plain'), 20)
  const b = match(t, ['Crowd'], ['Plain']); b.use('Count'); assert.equal(b.harm('Plain'), 10)
  const c = match(t, ['Mixed'], ['Plain'], { on: { b: ['Clip'] } }); c.use('Swell'); assert.equal(c.harm('Plain'), 10)
  const d = match(t, ['Mixed'], ['Plain'], { on: { a: ['Clip'] } }); d.use('Swell'); if (d.q()?.cards) d.pickNamed('Plain'); assert.equal(d.harm('Plain'), 0, 'the Tool is yours, not the opponent\'s')
  const e = match(t, ['Bash'], ['Plain'], { on: { a: ['Clip'] } }); e.use('Bash'); assert.equal(e.harm('Plain'), 30)
  const f = match(t, ['Bash'], ['Plain'], { on: { b: ['Clip'] } }); f.use('Bash'); assert.equal(f.harm('Plain'), 10)
  const g = match(t, ['Dome'], ['Plain'], { hand: ['Sign'] }); g.use('Dome'); assert.equal(g.harm('Plain'), 10)
  const h = match(t, ['Dome'], ['Plain'], { hand: ['Sign'] }); h.lay('Sign'); h.use('Dome'); assert.equal(h.harm('Plain'), 30)
})

test('Energy returned counts only the cards that were moved, and no Energy adds nothing', t => {
  const g = match(t, ['Returner', 'Next'], ['Plain'], { on: { a: ['Water Energy', 'Fire Energy'] }, hand: ['Water Energy'] })
  const handCard = g.data.seats[0].piles[HAND].find(c => g.data.prints[c.print].name === 'Water Energy')!
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attach', ids: [handCard.id], to: g.card('Next', 0).id })
  g.use('Return'); if (g.q()?.choices.some(c => c.port === 'yes')) g.answer('yes')
  assert.equal(g.harm('Plain'), 40); assert.equal(g.pile(HAND).filter(n => n === 'Water Energy').length, 2); assert.ok(g.card('Fire Energy', 0), 'the other Energy stays attached')
  const h = match(t, ['Returner'], ['Plain'], { on: { a: ['Fire Energy'] } }); h.use('Return'); if (h.q()) h.answer('yes'); assert.equal(h.harm('Plain'), 20); assert.ok(h.card('Fire Energy', 0))
})

test('Energy moved or attached in this way is counted, including choosing none', t => {
  const g = match(t, ['Mover', 'Next'], ['Plain'], { hand: ['Lightning Energy', 'Lightning Energy', 'Water Energy'] })
  for (const name of ['Lightning Energy', 'Lightning Energy']) g.a.do({ do: 'allow' }), g.a.do({ do: 'attach', ids: [g.data.seats[0].piles[HAND].find(c => g.data.prints[c.print].name === name)!.id], to: g.card('Next', 0).id })
  g.use('Bomb'); g.pickNamed('Lightning Energy', 'Lightning Energy'); assert.equal(g.harm('Plain'), 40); assert.equal(g.data.table.filter(c => c.on === g.card('Mover', 0).id).length, 2, 'both moved to the attacker')
  const h = match(t, ['Mover', 'Next'], ['Plain'], { hand: ['Lightning Energy'] })
  h.a.do({ do: 'allow' }); h.a.do({ do: 'attach', ids: [h.data.seats[0].piles[HAND][0].id], to: h.card('Next', 0).id })
  h.use('Bomb'); h.pickIds([]); assert.equal(h.harm('Plain'), 0); assert.ok(h.card('Lightning Energy', 0))
  const k = match(t, ['Attacher'], ['Plain'], { hand: ['Grass Energy', 'Grass Energy', 'Fire Energy'] }); k.use('Seed'); k.pickNamed('Grass Energy', 'Grass Energy'); assert.equal(k.harm('Plain'), 40); assert.equal(k.pile(HAND).filter(n => n === 'Grass Energy').length, 0); assert.equal(k.pile(HAND).filter(n => n === 'Fire Energy').length, 1)
  const m = match(t, ['Attacher'], ['Plain'], { hand: ['Grass Energy'] }); m.use('Seed'); m.pickIds([]); assert.equal(m.harm('Plain'), 20); assert.equal(m.pile(HAND).length, 1)
})

test('top cards discarded until one is left or by choice count for damage', t => {
  const g = match(t, ['Blast'], ['Plain']); g.add(Array(5).fill('Water Energy')); g.use('Blast'); assert.equal(g.harm('Plain'), 60); assert.equal(g.pile('Deck').length, 1)
  const h = match(t, ['Blast'], ['Plain']); h.add(['Water Energy']); h.use('Blast'); assert.equal(h.harm('Plain'), 20); assert.equal(h.pile('Deck').length, 1)
  const k = match(t, ['Mine'], ['Plain']); k.add(Array(5).fill('Water Energy')); k.use('Mine'); k.answerN(2); assert.equal(k.harm('Plain'), 20); assert.equal(k.pile('Deck').length, 3)
  const m = match(t, ['Mine'], ['Plain']); m.add(Array(3).fill('Water Energy')); m.use('Mine'); m.answerN(0); assert.equal(m.harm('Plain'), 0); assert.equal(m.pile('Deck').length, 3)
  const p = match(t, ['Pair'], ['Plain']); p.add(['Water Energy']); p.add(['Water Energy'], 1); p.use('Pair'); assert.equal(p.harm('Plain'), 60); assert.deepEqual([p.pile('Deck').length, p.pile('Deck', 1).length], [0, 0])
})

test('combined Energy types and named cards in the discard pile are counted', t => {
  const g = match(t, ['Flame'], ['Plain']); g.add(['Fire Energy', 'Fighting Energy']); g.use('Flame'); assert.equal(g.harm('Plain'), 20)
  const h = match(t, ['Flame'], ['Plain']); h.add(['Fire Energy', 'Water Energy']); h.use('Flame'); assert.equal(h.harm('Plain'), 10)
  const k = match(t, ['Vortex'], ['Plain']); k.add(['Water Energy', 'Lightning Energy', 'Fire Energy'], 0, 'Discard'); k.use('Vortex'); assert.equal(k.harm('Plain'), 20)
  const m = match(t, ['Vex'], ['Plain']); m.add(['Vex', 'Vex', 'Plain'], 0, 'Discard'); m.use('Call'); assert.equal(m.harm('Plain'), 60)
  const p = match(t, ['Duo'], ['Plain']); p.add(['Aaa', 'Bbb', 'Bbb', 'Plain'], 0, 'Discard'); p.use('Duo'); assert.equal(p.harm('Plain'), 60)
})

test('counters for each heads and a counter plus more for each counter', t => {
  const g = match(t, ['Flurry'], ['Plain'], { coins: [true, true] }); g.use('Flurry'); assert.deepEqual([g.harm('Plain'), g.harm('Flurry', 0)], [30, 20])
  const h = match(t, ['Flurry'], ['Plain'], { coins: [false, false] }); h.use('Flurry'); assert.deepEqual([h.harm('Plain'), h.harm('Flurry', 0)], [10, 0])
  const k = match(t, ['Sap'], ['Plain']); k.card('Sap', 0).counters.white = 2; k.use('Sap'); assert.equal(k.harm('Plain'), 30)
  const m = match(t, ['Sap'], ['Plain']); m.use('Sap'); assert.equal(m.harm('Plain'), 10)
})
