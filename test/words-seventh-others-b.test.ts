import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), 'Fire Energy': { Stage: 'Energy' },
  'Zeno Pal': mon('[C] Flipper: 20x damage. Flip 2 coins. This attack does 20 damage for each heads.'),
  Sabra: { Stage: 'Trainer', Text: "Attach this card to 1 of your Pokemon with Zeno in its name. At the end of your turn, discard this card. If that Pokemon uses an attack that involves flipping coins, this card lets you re-flip those coins once. If you do, re-flip all the coins." },
  SabraTypo: { Stage: 'Trainer', Text: "Attach this card to 1 of your Pokemon with Zeno in its name. At the end of your turn, discard this card. If that Pokemon uses and attack that involves flipping coins, this card lets you re-flip those coins once. If you do, re-flip all the coins." },
  PlusBoost: { Stage: 'Trainer', Text: 'Attach Big Boost to 1 of your Pokemon. Discard this card at the end of your turn.' },
  Burrow: mon("You may play a Pokemon card that evolves from Mystic Shell on top of Burrow. (This counts as evolving Burrow.) Burrow can't be affected by Special Conditions.", { HP: '30', Type: 'Colorless' }),
  Snail: mon('[C] Tap: 30 damage.', { Stage: 'Stage 1 - Mystic Shell', HP: '80', Type: 'Colorless' }),
  Toxic: mon('[C] Venom: 10 damage. The Defending Pokemon is now Poisoned.'),
  Mystic: { Stage: 'Trainer', HP: '10', Type: 'Colorless', Text: "Play this Pokemon as if it were a Basic Pokemon. While in play, this Pokemon counts as a Pokemon (instead of a Trainer card). This Pokemon has no attacks, can't retreat, and can't be affected by Special Conditions. If this Pokemon is Knocked Out, it doesn't count as a Knocked Out Pokemon. (Discard it anyway.) At any time during your turn before your attack, you may discard this Pokemon from play. You can put Pokemon that evolve from this Pokemon on this card." },
}

test('the new attached-card and fossil wordings are read whole', () => {
  for (const n of ['Sabra', 'SabraTypo']) {
    const lines = readPokemon({ name: n, text: CARDS[n].Text }), parts = lines.flatMap(l => (l.kind === 'several' ? l.parts : [l]))
    assert.ok(lines.every(l => l.kind !== 'manual'), n)
    assert.deepEqual(parts.map(p => p.kind), ['only', 'leaves', 'reroll'], n)
  }
  const plus = readPokemon({ name: 'PlusBoost', text: CARDS.PlusBoost.Text }), p = plus.flatMap(l => (l.kind === 'several' ? l.parts : [l]))
  assert.ok(plus.every(l => l.kind !== 'manual')); assert.deepEqual(p.map(x => x.kind), ['joins', 'leaves'])

  const burrow = readPokemon({ name: 'Burrow', text: CARDS.Burrow.Text, hp: CARDS.Burrow.HP })
  assert.ok(burrow.every(l => l.kind !== 'manual')); assert.equal(burrow[0].kind, 'always')
  assert.deepEqual((burrow[0] as { effect: { rule: string; from?: string }; also: { rule: string }[] }).effect, { rule: 'evolves from hand', on: { who: 'this' }, from: 'Mystic Shell', into: { is: 'pokemon' } })
  assert.equal((burrow[0] as { also: { rule: string }[] }).also[0].rule, 'no conditions')

  const fossil = readPokemon({ name: 'Mystic', text: CARDS.Mystic.Text, hp: CARDS.Mystic.HP })
  assert.ok(fossil.every(l => l.kind !== 'manual')); assert.deepEqual(fossil.map(l => l.kind), ['always'])
})

test('an attached Trainer that allows re-flipping only goes on the named Pokemon and is discarded at the end of the turn', t => {
  const g = duel(t, CARDS, ['Zeno Pal', 'Plain'], ['Next'], { a: ['Fire Energy'] }, ['Sabra']), id = g.a.hand().find(c => c.front.name === 'Sabra')!.id
  g.a.got = []; g.a.do({ do: 'attach', ids: [id], to: g.card('Plain', 0)!.id })
  assert.match(g.notices(g.a).at(-1) ?? '', /can't be attached to Plain/)
  assert.ok(g.a.hand().some(c => c.front.name === 'Sabra'), 'it stays in hand')
  g.a.do({ do: 'attach', ids: [id], to: g.card('Zeno Pal', 0)!.id })
  assert.ok(!g.a.hand().some(c => c.front.name === 'Sabra'), 'it is attached now')
  g.a.do({ do: 'turnto', by: 1 })
  assert.ok(g.data.seats[0].piles[g.room.game.rules.discard!].some(c => g.data.prints[c.print].name === 'Sabra'), 'discarded at the end of the turn')
})

test('the attached Trainer lets the attack of its Pokemon flip all its coins again once', t => {
  const run = (coins: boolean[], again: boolean) => {
    const g = duel(t, CARDS, ['Zeno Pal'], ['Next'], { a: ['Fire Energy'] }, ['Sabra']), { game } = g.room; let n = 0
    game.coin = () => coins[Math.min(n++, coins.length - 1)]
    const id = g.a.hand().find(c => c.front.name === 'Sabra')!.id; g.a.do({ do: 'attach', ids: [id], to: g.card('Zeno Pal', 0)!.id })
    g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
    const q = g.q(g.a)!, c = q.choices.find(c => c.port === 'attack' && c.label.startsWith('Flipper'))!
    g.a.do({ do: 'answer', step: q.step, port: 'attack', value: c.value })
    const ask = g.q(g.a)!; assert.deepEqual(ask.choices.map(c => c.port), ['yes', 'no'], 'the re-flip is optional')
    const pick = ask.choices.find(c => c.port === (again ? 'yes' : 'no'))!; g.a.do({ do: 'answer', step: ask.step, port: pick.port, ...(pick.value === undefined ? {} : { value: pick.value }) })
    return { harm: g.harm('Next'), flips: n }
  }
  const yes = run([false, false, true, true], true); assert.equal(yes.harm, 40, 'the second flip decides the damage'); assert.equal(yes.flips, 4)
  const no = run([false, false, true, true], false); assert.equal(no.harm, 0, 'declining keeps the first flip'); assert.equal(no.flips, 2)
})

test('the fossil-style wording lets an evolution that names it go onto the Basic card', t => {
  const g = duel(t, CARDS, ['Burrow'], ['Next'], {}, ['Snail']), snail = g.a.hand().find(c => c.front.name === 'Snail')!.id
  g.a.got = []; g.a.do({ do: 'evolve', id: snail, on: g.card('Burrow')!.id })
  assert.ok(!g.notices(g.a).some(n => /evolves from|not from/.test(n)), 'no rule refused it: ' + g.notices(g.a).join(' | '))
  assert.equal(g.slot('Snail', 0), 'active'); assert.ok(g.data.table.some(c => c.under && g.data.prints[c.print].name === 'Burrow'), 'the earlier stage lies under it')
})

test('the fossil-style card cannot be made Poisoned by an attack', t => {
  const g = duel(t, CARDS, ['Burrow'], ['Toxic'], { b: ['Fire Energy'] })
  g.a.do({ do: 'turnto', by: 1 }); g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' })
  const q = g.q(g.b)!, c = q.choices.find(c => c.port === 'attack' && c.label.startsWith('Venom'))!
  g.b.do({ do: 'answer', step: q.step, port: 'attack', value: c.value })
  assert.equal(g.harm('Burrow', 0), 10); assert.ok(!g.card('Burrow', 0)!.counters.blue, 'it is not Poisoned')
})

test('the Trainer-as-Pokemon wording is read as one that braces the card, not as an ordinary play', () => {
  const lines = readPokemon({ name: 'Mystic', text: CARDS.Mystic.Text, hp: '10' }), only = lines[0]
  assert.equal(only.kind, 'always')
  const always = only as { effect: { rule: string }; also: { rule: string; n?: string }[] }
  assert.equal(always.effect.rule, 'no conditions'); assert.deepEqual(always.also.map(q => q.rule), ['no retreat', 'prizes']); assert.equal(always.also[1].n, 'none')
})
