import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 20 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const VEIL = "Poke-Body: Veil. Treat each Basic Pokemon and Evolution card in your deck, in your discard pile, in your hand, and in play as a Pokemon that has Delta on its card."
const CIRCLE = '[C][C][C] Mark Circle: 20+ damage. Does 20 damage plus 10 more damage for each Pokemon you have in play that has Delta on its card.'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Mate: mon(), Seed: mon(),
  Sprout: mon('[C] Tap: 10 damage.', { Stage: 'Stage 1 - Plain' }),
  DeltaPal: mon('[C] Tap: 10 damage.', { Stage: 'Basic (Delta)' }),
  Veiler: mon(`${VEIL} | ${CIRCLE}`, { Stage: 'Stage 2 (Delta) - Sprout' }),
  Circler: mon(CIRCLE),
  Seeker: mon('[C] Attend: Search your deck for a Pokemon that has Delta on its card, reveal it, and put it into your hand. Shuffle your deck afterward.'),
  Recall: mon('[C] Reclaim: Search your discard pile for a Pokemon that has Delta on its card and put it into your hand.'),
  BenchCall: item('Put a Pokemon that has Delta on its card from your hand onto your Bench.'),
  Ally: mon(), 'Ally ex': mon(), Other: mon(),
  AuraOne: mon("Poke-Body: Dual Aura. If you have Ally or Ally ex in play, the attack cost of AuraOne's Prism Rush is now Lightning MetalColorless. | [C] Nudge: 10 damage. | [L][M][C][C][C] Prism Rush: 80 damage. | [L][M][C][C][C] Second Wind: 50 damage."),
  AuraFixed: mon("Poke-Body: Dual Aura. If you have Ally or Ally ex in play, the attack cost of AuraFixed's Shine is now Water. | [R][R][R] Shine: 60 damage."),
  Muzzle: mon('Ability: Hush. Ignore all Poke-Powers and Poke-Bodies other than Hush. | [C] Tap: 10 damage.'),
  GuardOne: mon("Poke-Body: Ward. As long as GuardOne has any Quux Energy cards attached to it, ignore the effect of GuardOne's Storm Burst attack. | [C][C] Storm Burst: 70 damage. Put 7 damage counters on GuardOne. | [C] Calm Wave: 10 damage. Put 1 damage counter on GuardOne."),
  GuardTwo: mon('[C][C] Storm Burst: 70 damage. Put 7 damage counters on GuardTwo.'),
  Frail: mon(`${VEIL} | [C] Tap: 10 damage.`, { HP: '10' }), Vail: mon(`${VEIL} | [C] Tap: 10 damage.`), 'Ally (DS)': mon(),
  Thrift: mon("Poke-Body: Thrift. Each of your Pokemon's attacks costs [C] less. | [C] Tap: 10 damage."), 'Holon Energy FF': { Stage: 'Energy - Special', Text: 'Holon Energy FF provides [C] Energy.' },
  'Rayquaza (DS)': mon("This Pokemon is both [L][M] type. | Poke-Body: Delta Guard. As long as Rayquaza has any Holon Energy cards attached to it, ignore the effect of Rayquaza's Lightning Storm attack. | [L] Power Blow: 10x damage. Does 10 damage times the amount of Energy attached to Rayquaza. | [L][M][C][C] Lightning Storm: 70 damage. Put 7 damage counters on Rayquaza."),
  'Quux Energy AB': { Stage: 'Energy - Special', Text: 'Quux Energy AB provides [C] Energy.' },
  'Quux Energy CD': { Stage: 'Energy - Special', Text: 'Quux Energy CD provides [C] Energy.' },
  'Quux Orb': { Stage: 'Energy - Special', Text: 'Quux Orb provides [C] Energy.' },
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' }, 'Metal Energy': { Stage: 'Energy' },
}

const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game
  const add = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const q = (seat = 0) => g.q(seat ? g.b : g.a)
  const pick = (...want: string[]) => {
    const qq = q(); assert.ok(qq?.cards, 'a card choice is asked')
    const ids: string[] = []
    for (const n of want) { const c: { id: string; ok: boolean; front: { name: string } } | undefined = qq.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} can be chosen among ${qq.cards.filter(o => o.ok).map(o => o.front.name)}`); ids.push(c.id) }
    g.a.do({ do: 'answer', step: qq.step, port: 'pick', ids })
  }
  const attack = (name: string, seat = 0) => {
    const v = seat ? g.b : g.a; v.do({ do: 'attack' })
    const qq = q(seat); assert.ok(qq, 'an attack is offered')
    const c: { port: string; value?: number; label: string } | undefined = qq.choices.find(o => o.port === 'attack' && o.label.startsWith(name)); assert.ok(c, `${name} is offered`); v.do({ do: 'answer', step: qq.step, port: 'attack', value: c.value })
  }
  const play = (name: string) => g.put(g.a, name, 1.32, -0.72, true)
  const handOf = (seat = 0) => g.data.seats[seat].piles[HAND].map(c => g.data.prints[c.print].name)
  return { ...g, add, q, pick, attack, play, handOf }
}

test('the trait wording and the counting wording are read as data', () => {
  const [ability] = readPokemon({ name: 'Veiler', text: CARDS.Veiler.Text, hp: '200' })
  assert.equal(ability.kind, 'ability')
  if (ability.kind === 'ability') assert.deepEqual(ability.always, { rule: 'traits in zones', who: 'you', places: ['deck', 'discard', 'hand', 'play'], of: [{ is: 'pokemon' }], traits: ['Delta'] })
  assert.ok(readPokemon({ name: 'Veiler', text: CARDS.Veiler.Text, hp: '200' }).every(l => l.kind !== 'manual'))
  assert.ok(readPokemon({ name: 'Seeker', text: CARDS.Seeker.Text, hp: '200' }).every(l => l.kind !== 'manual'))
  assert.ok(readPokemon({ name: 'Recall', text: CARDS.Recall.Text, hp: '200' }).every(l => l.kind !== 'manual'))
  assert.ok(readPokemon({ name: 'BenchCall', text: CARDS.BenchCall.Text }).every(l => l.kind !== 'manual'))
})

test('a search of a deck finds a card that only counts as Delta through the body, for its owner alone', t => {
  const g = match(t, ['Seeker', 'Veiler'], ['Plain'], { a: ['Fire Energy'] }); g.add(['Plain', 'DeltaPal'], 0); g.add(['Seed'], 1)
  g.attack('Attend'); assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['DeltaPal', 'Plain'])
  g.pick('Plain'); assert.ok(g.handOf(0).includes('Plain'))

  const h = match(t, ['Seeker'], ['Plain'], { a: ['Fire Energy'] }); h.add(['Plain', 'DeltaPal'], 0)
  h.attack('Attend'); assert.deepEqual(h.q()?.cards?.filter(c => c.ok).map(c => c.front.name) ?? [], ['DeltaPal'], 'only the printed one')

  const foe = match(t, ['Veiler', 'Plain'], ['Seeker'], { b: ['Fire Energy'] }); foe.add(['Plain'], 1)
  foe.data.turn.seat = 1; foe.attack('Attend', 1); assert.deepEqual(foe.q(1)?.cards?.filter(c => c.ok) ?? [], [], 'the other player gets nothing from it')
})

test('a card in the discard pile or the hand counts as Delta for its owner', t => {
  const g = match(t, ['Recall', 'Veiler'], ['Plain'], { a: ['Fire Energy'] }); g.add(['Plain', 'DeltaPal'], 0, g.room.game.rules.discard!)
  g.attack('Reclaim'); assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['DeltaPal', 'Plain'])
  g.pick('Plain'); assert.ok(g.handOf(0).includes('Plain'))

  const h = match(t, ['Veiler', 'Seed'], ['Plain'], {}, ['BenchCall', 'Plain'])
  h.play('BenchCall')
  assert.ok(h.card('Plain', 0), 'the only card that fits goes onto the Bench without a question')
  assert.equal(h.slot('Plain', 0), 'bench')
})

test('the counting attack sees every Pokemon that the body makes Delta in play, and not those that are not', t => {
  const g = match(t, ['Veiler', 'Plain', 'Seed'], ['Mate'], { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'] })
  g.attack('Mark Circle'); assert.equal(g.harm('Mate'), 50, '20 plus 10 for each of the three Pokemon in play')

  const h = match(t, ['Circler', 'DeltaPal', 'Plain'], ['Mate'], { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'] })
  h.attack('Mark Circle'); assert.equal(h.harm('Mate'), 30, 'only the printed Delta counts without the body')
})

const offered = (g: ReturnType<typeof match>) => { g.a.do({ do: 'attack' }); return (g.q()?.choices.filter(c => c.port === 'attack').map(c => c.label.replace(/ \[.*/, '')) ?? []).toSorted() }

test('the cost wording is read as an alternate fixed cost for one named attack', () => {
  for (const [name, attack, cost] of [['AuraOne', 'Prism Rush', ['L', 'M', 'C']], ['AuraFixed', 'Shine', ['W']]] as const) {
    const lines = readPokemon({ name, text: CARDS[name].Text, hp: '200' }), line = lines.find(l => l.kind === 'ability')
    assert.ok(line && lines.every(l => l.kind !== 'manual'), name); assert.equal(line?.kind, 'ability')
    if (line?.kind === 'ability') {
      assert.deepEqual(line.needs, { inPlay: 1, of: { is: 'pokemon', any: [{ is: 'pokemon', named: 'Ally' }, { is: 'pokemon', named: 'Ally ex' }] } })
      assert.deepEqual(line.always, { rule: 'alternate cost', on: { who: 'this' }, attack, cost, fixed: true })
    }
  }
})

test('the alternate cost applies only with the ally in play, replaces the printed cost, and affects only that attack', t => {
  const energy = ['Lightning Energy', 'Metal Energy', 'Lightning Energy']
  assert.deepEqual(offered(match(t, ['AuraOne', 'Ally'], ['Plain'], { a: energy })), ['Nudge', 'Prism Rush'])
  assert.deepEqual(offered(match(t, ['AuraOne', 'Ally ex'], ['Plain'], { a: energy })), ['Nudge', 'Prism Rush'])
  assert.deepEqual(offered(match(t, ['AuraOne', 'Other'], ['Plain'], { a: energy })), ['Nudge'], 'the ally is not there')
  assert.deepEqual(offered(match(t, ['AuraOne', 'Ally', 'Other'], ['Plain'], { a: energy })), ['Nudge', 'Prism Rush'])
  assert.deepEqual(offered(match(t, ['AuraFixed', 'Ally'], ['Plain'], { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'] })), [], 'the printed cost cannot be paid instead')
  assert.deepEqual(offered(match(t, ['AuraFixed'], ['Plain'], { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'] })), ['Shine'])
})

test('the alternate cost stops while the Poke-Body is silenced', t => {
  const energy = ['Lightning Energy', 'Metal Energy', 'Lightning Energy']
  assert.deepEqual(offered(match(t, ['AuraOne', 'Ally', 'Muzzle'], ['Plain'], { a: energy })), ['Nudge'])
})

const harmOf = (g: ReturnType<typeof match>, name: string, seat = 0) => (g.data.table.find(c => c.holder === seat && g.data.prints[c.print].name === name)?.counters.white ?? 0) * 10

test('the attack-effect wording is read with the named Energy cards and attack', () => {
  const lines = readPokemon({ name: 'GuardOne', text: CARDS.GuardOne.Text, hp: '200' }), line = lines.find(l => l.kind === 'ability')
  assert.ok(line && lines.every(l => l.kind !== 'manual'))
  if (line?.kind === 'ability') {
    assert.deepEqual(line.needs, { on: { who: 'this' }, stuckLike: 'Quux Energy' })
    assert.deepEqual(line.always, { rule: 'ignore attack effect', on: { who: 'this' }, attack: 'Storm Burst' })
  }
})

test('the effect of the named attack is ignored while the named Energy is attached, but its damage is done', t => {
  const withEnergy = match(t, ['GuardOne'], ['Plain'], { a: ['Quux Energy AB', 'Lightning Energy'] })
  withEnergy.attack('Storm Burst'); assert.equal(withEnergy.harm('Plain'), 70); assert.equal(harmOf(withEnergy, 'GuardOne'), 0, 'the counters are not put on it')
  const other = match(t, ['GuardOne'], ['Plain'], { a: ['Quux Energy CD', 'Lightning Energy'] })
  other.attack('Storm Burst'); assert.equal(other.harm('Plain'), 70); assert.equal(harmOf(other, 'GuardOne'), 0, 'any card whose name begins so')
  const plain = match(t, ['GuardOne'], ['Plain'], { a: ['Lightning Energy', 'Lightning Energy'] })
  plain.attack('Storm Burst'); assert.equal(plain.harm('Plain'), 70); assert.equal(harmOf(plain, 'GuardOne'), 70, 'without it the effect happens')
  const wrong = match(t, ['GuardOne'], ['Plain'], { a: ['Quux Orb', 'Lightning Energy'] })
  wrong.attack('Storm Burst'); assert.equal(wrong.harm('Plain'), 70); assert.equal(harmOf(wrong, 'GuardOne'), 70, 'a name that only begins with the first word does not count')
})

test('only the named attack of that card has its effect ignored', t => {
  const calm = match(t, ['GuardOne'], ['Plain'], { a: ['Quux Energy AB', 'Lightning Energy'] })
  calm.attack('Calm Wave'); assert.equal(calm.harm('Plain'), 10); assert.equal(harmOf(calm, 'GuardOne'), 10)
  const other = match(t, ['GuardTwo'], ['Plain'], { a: ['Quux Energy AB', 'Lightning Energy'] })
  other.attack('Storm Burst'); assert.equal(other.harm('Plain'), 70); assert.equal(harmOf(other, 'GuardTwo'), 70)
})

test('a Holon Energy card, under its own name, stops the effect of Lightning Storm on Rayquaza (DS)', t => {
  const g = match(t, ['Rayquaza (DS)'], ['Plain'], { a: ['Lightning Energy', 'Metal Energy', 'Holon Energy FF', 'Fire Energy'] })
  g.attack('Lightning Storm'); assert.equal(g.harm('Plain'), 70); assert.equal(harmOf(g, 'Rayquaza (DS)'), 0, 'no counters on it')
})

test('a Holon Energy card on a Benched Pokemon does not stop the effect of the attack on the Active one', t => {
  const g = match(t, ['GuardOne', 'Seed'], ['Plain'], { a: ['Lightning Energy', 'Lightning Energy'] }, ['Quux Energy AB'])
  const id = g.a.hand().find(c => c.front.name === 'Quux Energy AB')!.id, seed = g.data.table.find(c => c.holder === 0 && g.data.prints[c.print].name === 'Seed')!
  g.a.do({ do: 'attach', ids: [id], to: seed.id }); assert.ok(g.data.table.some(c => c.on === seed.id), 'the Energy is on the Benched Pokemon')
  g.attack('Storm Burst'); assert.equal(g.harm('Plain'), 70); assert.equal(harmOf(g, 'GuardOne'), 70, 'the counters are put on it')
})

test('a Veil on the Bench makes every Basic in play Delta, the Circler included, for the attack that counts them', t => {
  const g = match(t, ['Circler', 'Plain', 'Veiler'], ['Mate'], { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'] })
  g.attack('Mark Circle'); assert.equal(g.harm('Mate'), 50, '20 plus 10 each for the Circler, the Plain and the Veiler')
})

test('an opponent Veil does not make the cards of the other player Delta', t => {
  const g = match(t, ['Circler', 'Plain'], ['Veiler'], { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'] })
  g.attack('Mark Circle'); assert.equal(g.harm('Veiler', 1), 20, 'the Veil of Bob does not make the cards of Ann Delta')
})

test('an Evolution card in the deck counts as Delta for its owner', t => {
  const g = match(t, ['Seeker', 'Veiler'], ['Plain'], { a: ['Fire Energy'] }); g.add(['Plain', 'Sprout'], 0)
  g.attack('Attend'); assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Plain', 'Sprout'])

  const h = match(t, ['Seeker'], ['Plain'], { a: ['Fire Energy'] }); h.add(['Sprout'], 0)
  h.attack('Attend'); assert.deepEqual(h.q()?.cards?.filter(c => c.ok).map(c => c.front.name) ?? [], [], 'a Stage 1 without the body is not Delta')
})

test('the body is turned off while Hush is in play, and the cards are no longer Delta', t => {
  const g = match(t, ['Seeker', 'Veiler', 'Muzzle'], ['Plain'], { a: ['Fire Energy'] }); g.add(['Plain'], 0)
  g.attack('Attend'); assert.deepEqual(g.q()?.cards?.filter(c => c.ok).map(c => c.front.name) ?? [], [])
})

test('the body ends when its Pokemon leaves play', t => {
  const on = match(t, ['Frail', 'Seeker'], ['Mate'], { b: ['Fire Energy'] }, ['BenchCall', 'Plain'])
  on.play('BenchCall'); assert.equal(on.slot('Plain', 0), 'bench', 'while Frail is in play the card is Delta')

  const off = match(t, ['Frail', 'Seeker'], ['Mate'], { b: ['Fire Energy'] }, ['BenchCall', 'Plain'])
  off.data.turn.seat = 1; off.attack('Tap', 1)
  off.a.do({ do: 'answer', step: off.q()!.step, port: 'out' })
  off.data.turn.seat = 0; off.play('BenchCall')
  assert.deepEqual(off.handOf(0), ['Plain'], 'Frail is gone and the Plain in hand is no longer Delta')
})

test('a named Ally (DS) turns on Psychic Force as Ally does', t => {
  const energy = ['Lightning Energy', 'Metal Energy', 'Lightning Energy']
  assert.deepEqual(offered(match(t, ['AuraOne', 'Ally (DS)'], ['Plain'], { a: energy })), ['Nudge', 'Prism Rush'])
})

test('an Ally of the opponent does not change the cost', t => {
  const energy = ['Lightning Energy', 'Metal Energy', 'Lightning Energy']
  assert.deepEqual(offered(match(t, ['AuraOne'], ['Plain', 'Ally'], { a: energy })), ['Nudge'])
})

test('without Latias the printed cost of Psychic Force is paid, and the Ally cost is not left over', t => {
  assert.deepEqual(offered(match(t, ['AuraOne', 'Other'], ['Plain'], { a: ['Lightning Energy', 'Metal Energy', 'Fire Energy', 'Fire Energy', 'Fire Energy'] })), ['Nudge', 'Prism Rush', 'Second Wind'])
  assert.deepEqual(offered(match(t, ['AuraOne', 'Other'], ['Plain'], { a: ['Lightning Energy', 'Metal Energy', 'Fire Energy'] })), ['Nudge'])
})

test('a cost reduction still applies to the replaced cost of Psychic Force', t => {
  assert.ok(offered(match(t, ['AuraOne', 'Ally', 'Thrift'], ['Plain'], { a: ['Lightning Energy', 'Metal Energy'] })).includes('Prism Rush'), 'the [C] less takes the Colorless away')
  assert.ok(!offered(match(t, ['AuraOne', 'Ally'], ['Plain'], { a: ['Lightning Energy', 'Metal Energy'] })).includes('Prism Rush'), 'without it two Energy are not enough')
})
