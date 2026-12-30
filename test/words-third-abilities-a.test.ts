import assert from 'node:assert/strict'
import { HAND } from '../shared/zones.ts'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const able = (name: string, text: string, label = 'Poke-Power', more: Record<string, string> = {}) => mon(`${label}: ${name}. ${text} | [C] Tap: 10 damage.`, more)
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(),
  Dimmer: able('Dimmer', "Once during your turn (before your attack), if Dimmer has no Energy attached to it, you may search your deck for a [D] or Dark Metal Energy and attach it to Dimmer. Shuffle your deck afterward. This power can't be used if Dimmer is affected by a Special Condition."),
  Tide: able('Tide', "Once during your turn (before your attack), if Tide is your Active Pokemon, you may put 2 damage counters on 1 of your opponent's Pokemon with Delta on its card. This power can't be used if Tide is affected by a Special Condition."),
  Wavelet: mon('[C] Wash: 10 damage.', { Stage: 'Basic - Delta' }),
  Plainer: mon('[C] Wash: 10 damage.'),
  'Darkness Energy': { Stage: 'Energy' }, 'Dark Metal Energy': { Stage: 'Energy' }, 'Fire Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' }, 'Psychic Energy': { Stage: 'Energy' },
  Scaler: able('Scaler', "If Scaler is your Active Pokemon and is damaged by an opponent's attack (even if Scaler is Knocked Out), choose an Energy card attached to the Attacking Pokemon and put it into your opponent's hand.", 'Poke-Body'),
  Burner: mon('[R] Burn: 10 damage.'),
  Muck: mon("Pokemon Power: Muck. If an opponent's attack does damage to Muck (even if Muck is Knocked Out), flip a coin. If heads and if it has any, choose 1 Energy card attached to the attacking Pokemon and discard it. This power can't be used if Muck is already Asleep, Confused, or Paralyzed when your opponent attacks. | [C] Tap: 10 damage."),
  Gunk: mon('[C] Gunk: 10 damage.', {}),
}

/** Ann's Active Pokemon uses a power: says yes to the "may" and returns the question. */
const useIt = (g: ReturnType<typeof duel>, name: string, yes = true) => {
  g.a.do({ do: 'ability', id: g.card(name, 0)!.id })
  const first = g.q(g.a)
  if (first?.choices.some(c => c.port === 'power')) g.a.do({ do: 'answer', step: first.step, port: 'power', value: first.choices.find(c => c.port === 'power')!.value })
  const q = g.q(g.a)
  if (q?.choices.some(c => c.port === 'yes')) g.a.do({ do: 'answer', step: q.step, port: yes ? 'yes' : 'no' })
  return g.q(g.a)
}
const pick = (g: ReturnType<typeof duel>, names: string[], seat = 0) => {
  const v = seat ? g.b : g.a, q = g.q(v); assert.ok(q?.cards, 'there are cards to choose')
  const ids: string[] = []
  for (const n of names) { const c: { id: string; ok: boolean; front: { name: string } } | undefined = q!.cards!.find(k => k.ok && k.front.name === n && !ids.includes(k.id)); assert.ok(c, `${n} can be chosen`); ids.push(c!.id) }
  v.do({ do: 'answer', step: q!.step, port: 'pick', ids })
}
const deck = (g: ReturnType<typeof duel>, names: string[], seat = 0) => g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), 'Deck', 'x')
const attached = (g: ReturnType<typeof duel>, name: string) => g.data.table.filter(c => g.data.prints[c.print].name !== name && c.holder === 0 && c.on).length

test('a power that searches for an Energy with a choice of two names attaches one only when the Pokemon has no Energy', t => {
  const g = duel(t, CARDS, ['Dimmer'], ['Plain'], { a: [] })
  deck(g, ['Darkness Energy', 'Dark Metal Energy', 'Fire Energy'])
  const q = useIt(g, 'Dimmer')
  assert.ok(q?.cards, 'the deck is searched')
  assert.deepEqual(q!.cards!.filter(c => c.ok).map(c => c.front.name).sort(), ['Dark Metal Energy', 'Darkness Energy'])
  pick(g, ['Dark Metal Energy'])
  assert.equal(attached(g, 'Dimmer'), 1)
})

test('the same power is not offered when the Pokemon already has an Energy attached', t => {
  const g = duel(t, CARDS, ['Dimmer'], ['Plain'], { a: ['Fire Energy'] })
  deck(g, ['Darkness Energy'])
  const q = useIt(g, 'Dimmer')
  assert.ok(!q?.cards, 'nothing is searched')
  assert.equal(attached(g, 'Dimmer'), 1)
})

test('a power that searches for an Energy has nothing to take when the deck has none of those', t => {
  const g = duel(t, CARDS, ['Dimmer'], ['Plain'], { a: [] })
  deck(g, ['Fire Energy'])
  const q = useIt(g, 'Dimmer')
  assert.ok(!q?.cards || q.cards.every(c => !c.ok), 'no card can be chosen')
  assert.equal(attached(g, 'Dimmer'), 0)
})

test('a power that puts counters on the opponent is limited to Pokemon with Delta on the card', t => {
  const g = duel(t, CARDS, ['Tide'], ['Plain', 'Wavelet'], {})
  useIt(g, 'Tide')
  assert.equal(g.harm('Wavelet', 1), 20)
  assert.equal(g.harm('Plain', 1), 0)
})

test('the readings of the two new wordings', () => {
  const [search] = readPokemon({ name: 'Dimmer', hp: '60', text: CARDS.Dimmer.Text })
  assert.equal(search.kind, 'ability')
  const [counters] = readPokemon({ name: 'Tide', hp: '60', text: CARDS.Tide.Text })
  assert.equal(counters.kind, 'ability')
})

const bobAttacks = (g: ReturnType<typeof duel>) => { g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' }); const q = g.q(g.b); if (q?.choices[0]?.port === 'attack') g.b.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value }) }

test('an Energy attached to the attacker goes to the opponent hand when the Active Pokemon is damaged', t => {
  const g = duel(t, CARDS, ['Scaler'], ['Burner'], { b: ['Fire Energy'] })
  g.a.do({ do: 'turnto', by: 1 })
  bobAttacks(g)
  assert.equal(g.b.hand().filter(c => c.front.name === 'Fire Energy').length, 1)
})

test('the same Pokemon on the Bench does not act when damaged', t => {
  const g = duel(t, { ...CARDS, Wall: mon('[C] Wall: 10 damage.') }, ['Wall', 'Scaler'], ['Burner'], { b: ['Fire Energy'] })
  g.a.do({ do: 'turnto', by: 1 })
  bobAttacks(g)
  assert.equal(g.b.hand().filter(c => c.front.name === 'Fire Energy').length, 0, 'the Energy stays')
  assert.equal(g.b.hand().filter(c => c.front.name === 'Fire Energy').length, 0)
})

test('a Pokemon Power that discards an Energy from the attacker when a coin is heads', t => {
  for (const [coin, left] of [[true, 0], [false, 1]] as const) {
    const g = duel(t, CARDS, ['Muck'], ['Burner'], { b: ['Fire Energy'] })
    g.room.game.coin = () => coin
    g.a.do({ do: 'turnto', by: 1 })
    bobAttacks(g)
    assert.equal(g.data.table.filter(c => g.data.prints[c.print].name === 'Fire Energy' && c.on).length, left, `heads ${coin}`)
  }
})

const give = (g: ReturnType<typeof duel>, names: string[], seat: number) => g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), HAND, 'x')
const bobHand = (g: ReturnType<typeof duel>, name: string) => g.b.hand().filter(c => c.front.name === name).length

test('a power that looks at the hand puts a chosen Basic Pokemon onto the Bench and switches it in', t => {
  const g = duel(t, { ...CARDS, Looker: able('Looker', "Once during your turn (before your attack), if Looker is your Active Pokemon, you may look at your opponent's hand. If your opponent's Bench isn't full, choose 1 Basic Pokemon from your opponent's hand, and put it onto his or her Bench. Then, switch it with the Defending Pokemon. This power can't be used if Looker is affected by a Special Condition.", 'Pokemon Power') }, ['Looker'], ['Burner'], {})
  give(g, ['Plainer', 'Burner'], 1)
  useIt(g, 'Looker')
  const q = g.q(g.a)
  assert.ok(q?.cards, 'Ann chooses among the Basic Pokemon of the opponent')
  assert.deepEqual(q!.cards!.filter(c => c.ok).map(c => c.front.name).sort(), ['Burner', 'Plainer'])
  pick(g, ['Plainer'])
  assert.equal(bobHand(g, 'Plainer'), 0)
  assert.equal(g.slot('Plainer', 1), 'active')
  assert.equal(g.slot('Burner', 1), 'bench')
})

test('a power that looks at the hand does nothing with no Basic Pokemon there', t => {
  const g = duel(t, { ...CARDS, Looker: able('Looker', "Once during your turn (before your attack), if Looker is your Active Pokemon, you may look at your opponent's hand. If your opponent's Bench isn't full, choose 1 Basic Pokemon from your opponent's hand, and put it onto his or her Bench. Then, switch it with the Defending Pokemon.", 'Pokemon Power') }, ['Looker'], ['Burner'], {})
  useIt(g, 'Looker')
  assert.equal(g.slot('Burner', 1), 'active')
})

test('the evolve-triggered look-and-switch power reads with the same steps', () => {
  const [line] = readPokemon({ name: 'Lucky', hp: '120', text: "Poke-Power: Gleam. Once during your turn, when you play Lucky from your hand to evolve 1 of your Pokemon, you may look at your opponent's hand. If your opponent's Bench isn't full, choose 1 Basic Pokemon from your opponent's hand, and put it onto his or her Bench. Then, switch it with the Defending Pokemon." })
  assert.equal(line.kind, 'ability')
  assert.equal((line as { when?: string }).when, 'evolve')
})

