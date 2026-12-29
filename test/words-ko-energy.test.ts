import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { BENCH } from './course.ts'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[-] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Tiny: mon(undefined, { HP: '50' }), Plain: mon(), Next: mon(), Third: mon(),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' },
  'Special Energy': { Stage: 'Energy - Special', Text: 'This card provides [C] Energy.' },
  Bop: mon('[-] Bop: 100 damage.'), Tap: mon('[-] Tap: 30 damage.'), Wet: mon('[-] Bop: 100 damage.', { Weakness: 'Water x2' }),
  Earthing: mon("Ability: Earthing. When 1 of your Pokemon is Knocked Out by damage from an attack from your opponent's Pokemon, you may move a [L] Energy from that Pokemon to this Pokemon."),
  Reuser: mon("Poke-Power: Reuse. Once during your opponent's turn, when any of your Pokemon is Knocked Out by your opponent's attacks, you may use this power. Choose a basic Energy card discarded from the Knocked Out Pokemon and attach it to this Pokemon. You can't use more than 1 Reuse Poke-Power each turn."),
  Glide: mon("Poke-Power: Glide. If this Pokemon would be Knocked Out by damage from an opponent's attack, you may move up to 2 Energy attached to this Pokemon to your Pokemon in any way you like.", { HP: '100' }),
  Burst: mon("Pokemon Power: Burst. When this Pokemon is Knocked Out by an attack, flip a coin. If heads, this power does 20 damage for each [W] Energy attached to this Pokemon to the Pokemon that Knocked Out this Pokemon. Apply Weakness and Resistance. This power doesn't work if this Pokemon is Asleep, Confused, or Paralyzed.", { Type: 'Water', HP: '60' }),
  Relay: mon("Ability: Relay. When 1 of your Basic Pokemon V is Knocked Out by damage from an attack from your opponent's Pokemon, you may move a basic Energy card from that Pokemon to another of your Pokemon.", { Stage: 'Basic (V)', HP: '60' }),
  VVictim: mon(undefined, { Stage: 'Basic (V)', HP: '60' }),
  Pebble: { Stage: 'Trainer', HP: '60', Text: "Poke-Body: Pebble. During your opponent's turn, if this Pokemon would be Knocked Out by damage from an opponent's attack, flip a coin until you get tails. For each heads, put 1 damage counter on the Attacking Pokemon." },
  Guard: mon("[-] Wait: If an attack does damage to this Pokemon during your opponent's next turn (even if this Pokemon is Knocked Out), flip a coin. If heads, this Pokemon attacks your opponent's Active Pokemon for double that amount of damage. (If this Pokemon takes 20 damage, it does 40 damage to that Pokemon.)", { HP: '30' }),
  Echo: mon("[-] Wait: If an attack damages this Pokemon during your opponent's next turn (even if this Pokemon is Knocked Out), flip a coin. If heads, this Pokemon attacks the Defending Pokemon for an equal amount of damage.", { HP: '30' }),
  Torch: mon('[-] Tap: 30 damage.', { Weakness: 'Fire x2' }),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = [], coins: boolean[] = [true]) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game; let flips = 0
  game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const gone = (n: string, seat = 0) => pile(rules.discard!, seat).includes(n)
  const answer = (v = g.a, port = 'yes') => { const q = g.q(v); assert.ok(q, 'there is a question'); v.do({ do: 'answer', step: q!.step, port }) }
  const pick = (ids: string[], v = g.a) => { const q = g.q(v); assert.ok(q?.cards, 'there are cards to pick'); v.do({ do: 'answer', step: q!.step, port: 'pick', ids }) }
  const attack = (v = g.a) => {
    v.do({ do: 'allow' }); v.do({ do: 'attack' })
    const q = g.q(v); if (q?.choices[0]?.port === 'attack') v.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value })
  }
  const rest = () => { for (let i = 0; i < 20 && (g.q(g.a) || g.q(g.b)); i++) { const v = g.q(g.a) ? g.a : g.b, q = g.q(v)!; if (q.cards) { const ids = q.cards.filter(c => c.ok).slice(0, Math.max(1, q.least ?? 1)).map(c => c.id); v.do({ do: 'answer', step: q.step, port: 'pick', ids }) } else { const c = q.choices[0]; v.do({ do: 'answer', step: q.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) }) } } }
  const toBob = () => g.a.do({ do: 'turnto', by: 1 })
  const handPile = (seat = 0) => pile(HAND, seat).toSorted()
  const attachedTo = (name: string, seat = 0) => g.data.table.filter(c => c.holder === seat && c.on && g.data.prints[c.print].name === name).map(c => g.data.prints[g.data.table.find(h => h.id === c.on)!.print].name)
  return { ...g, game, pile, gone, answer, pick, attack, rest, toBob, hand: handPile, attachedTo }
}

test('a beaten Pokemon gives one of its Lightning Energy to the Pokemon with the Ability', t => {
  const g = match(t, ['Tiny', 'Earthing'], ['Bop'], { a: ['Lightning Energy'] })
  g.toBob(); g.attack(g.b)
  assert.ok(g.q(g.a), 'the owner of the beaten Pokemon is asked')
  assert.ok(!g.q(g.b), 'the attacker is not asked')
  g.answer(g.a, 'yes')
  assert.equal(g.card('Lightning Energy')?.on, g.card('Earthing')?.id)
  g.rest()
  assert.ok(!g.card('Tiny'))
  assert.ok(g.gone('Tiny'))
  assert.equal(g.data.table.filter(c => c.holder === 0 && c.on === g.card('Earthing')!.id).map(c => g.data.prints[c.print].name).join(), 'Lightning Energy')
})

test('a Power takes only a basic Energy from the beaten Pokemon, once per name', t => {
  const g = match(t, ['Tiny', 'Reuser', 'Reuser'], ['Bop'], { a: ['Lightning Energy', 'Lightning Energy', 'Special Energy'] })
  g.toBob(); g.attack(g.b)
  assert.ok(g.q(g.a)); g.answer(g.a, 'yes')
  const q = g.q(g.a)!; assert.ok(q.cards)
  assert.deepEqual(q.cards.filter(c => c.ok).map(c => c.front.name), ['Lightning Energy', 'Lightning Energy'])
  g.pick([q.cards.find(c => c.ok)!.id], g.a)
  const after = g.q(g.a)
  assert.ok(after?.choices.every(c => c.port !== 'yes' && c.port !== 'no'), 'the second copy does not ask again')
  assert.deepEqual(g.attachedTo('Lightning Energy').toSorted(), ['Reuser', 'Tiny'])
  g.rest()
  assert.ok(g.gone('Special Energy'))
  assert.deepEqual(g.attachedTo('Lightning Energy'), ['Reuser'])
})

test('moving up to two Energy from a Pokemon that would be beaten allows any distribution', t => {
  const g = match(t, ['Glide', 'Next', 'Third'], ['Wet'], { a: ['Fire Energy', 'Fire Energy'] })
  g.toBob(); g.attack(g.b)
  assert.ok(g.q(g.a)); g.answer(g.a, 'yes')
  const choose = g.q(g.a)!; assert.equal(choose.least, 0); assert.equal(choose.most, 2)
  const energies = choose.cards!.filter(c => c.ok).map(c => c.id)
  assert.equal(energies.length, 2)
  g.pick(energies, g.a)
  for (const to of ['Next', 'Third']) {
    const q = g.q(g.a)!; assert.ok(q.cards)
    g.pick([q.cards.find(c => c.ok && c.front.name === to)!.id], g.a)
  }
  assert.equal(g.data.table.filter(c => c.holder === 0 && c.on === g.card('Next')!.id).length, 1)
  assert.equal(g.data.table.filter(c => c.holder === 0 && c.on === g.card('Third')!.id).length, 1)
  g.rest()
  assert.ok(g.gone('Glide')); assert.ok(g.gone('Fire Energy') === false)
})

test('the Ability does nothing when the attack does not Knock the Pokemon Out', t => {
  const g = match(t, ['Glide', 'Next'], ['Tap'], { a: ['Fire Energy', 'Fire Energy'] })
  g.toBob(); g.attack(g.b)
  assert.ok(!g.q(g.a) && !g.q(g.b))
  assert.equal(g.data.table.filter(c => c.holder === 0 && c.on === g.card('Glide')!.id).length, 2)
})

test("a beaten Pokemon's Power damages the attacker with Weakness and Resistance", t => {
  for (const [coins, n, asleep] of [[[true], 80, false], [[false], 0, false], [[true], 0, true]] as const) {
    const g = match(t, ['Wet', 'Next'], ['Burst', 'Next'], { b: ['Water Energy', 'Water Energy'] }, [], [...coins])
    if (asleep) g.card('Burst', 1).turn = 3
    g.attack(g.a)
    assert.equal(g.harm('Wet', 0), n, `${coins} ${asleep}`)
    if (!asleep) assert.ok(g.q(g.b), 'the owner still has to send out another Pokemon')
    g.rest()
    assert.ok(g.gone('Burst', 1))
  }
})

test('the beaten Basic Pokemon V Energy goes to another of your Pokemon', t => {
  const g = match(t, ['VVictim', 'Relay', 'Third'], ['Bop'], { a: ['Lightning Energy', 'Special Energy'] })
  g.toBob(); g.attack(g.b)
  assert.ok(g.q(g.a)); g.answer(g.a, 'yes')
  const q = g.q(g.a)!; assert.ok(q.cards)
  assert.deepEqual(q.cards.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Relay', 'Third'])
  g.pick([q.cards.find(c => c.ok && c.front.name === 'Third')!.id], g.a)
  assert.equal(g.card('Lightning Energy')?.on, g.card('Third')?.id)
  g.rest()
  assert.ok(g.gone('Special Energy'))
  const other = match(t, ['Tiny', 'Relay', 'Third'], ['Bop'], { a: ['Lightning Energy'] })
  other.toBob(); other.attack(other.b)
  assert.ok(!other.q(other.a)?.choices.some(c => c.port === 'yes'), 'not a Basic Pokemon V')
  other.rest()
  assert.ok(other.gone('Lightning Energy'))
  const itself = match(t, ['Relay', 'Third'], ['Bop'], { a: ['Lightning Energy'] })
  itself.toBob(); itself.attack(itself.b)
  assert.ok(itself.q(itself.a)); itself.answer(itself.a, 'yes')
  assert.equal(itself.card('Lightning Energy')?.on, itself.card('Third')?.id)
  itself.rest()
  assert.ok(itself.gone('Relay'))
})

test('damage counters on the attacker follow the coins when the Pokemon would be beaten', t => {
  for (const [coins, n] of [[[true, true, false], 20], [[false], 0]] as const) {
    const g = match(t, ['Bop'], ['Pebble', 'Next'], {}, [], [...coins])
    g.attack(g.a)
    assert.equal(g.harm('Bop', 0), n, coins.join())
    g.rest()
    assert.ok(g.gone('Pebble', 1))
  }
  const h = match(t, ['Tap'], ['Pebble', 'Next'])
  h.attack(h.a)
  assert.ok(!h.q(h.a) && !h.q(h.b))
  assert.equal(h.harm('Tap', 0), 0)
})

test('a Pokemon can strike back during the next turn, even when it is Knocked Out', t => {
  for (const [card, expected] of [['Guard', 120], ['Echo', 60]] as const) {
    for (const [coins, n] of [[[true], expected], [[false], 0]] as const) {
      const g = match(t, [card], ['Torch'], {}, [], [...coins])
      g.attack(g.a)
      assert.equal(g.data.turn.seat, 1)
      g.attack(g.b)
      assert.equal(g.harm('Torch', 1), n, `${card} ${coins}`)
      g.rest()
      assert.ok(g.gone(card))
    }
  }
})

test('nothing to move means the Ability is not offered', t => {
  const g = match(t, ['Tiny', 'Reuser'], ['Bop'], { a: ['Special Energy'] })
  g.toBob(); g.attack(g.b)
  assert.ok(!g.q(g.a)?.choices.some(c => c.port === 'yes'))
  g.rest(); assert.ok(g.gone('Special Energy'))
  const h = match(t, ['Glide', 'Next'], ['Wet'])
  h.toBob(); h.attack(h.b)
  assert.ok(!h.q(h.a)?.choices.some(c => c.port === 'yes'))
  h.rest(); assert.ok(h.gone('Glide'))
  const i = match(t, ['VVictim', 'Relay', 'Third'], ['Bop'], { a: ['Special Energy'] })
  i.toBob(); i.attack(i.b)
  assert.ok(!i.q(i.a)?.choices.some(c => c.port === 'yes'))
  i.rest(); assert.ok(i.gone('Special Energy'))
})
