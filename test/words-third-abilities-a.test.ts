import assert from 'node:assert/strict'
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
  'Darkness Energy': { Stage: 'Energy' }, 'Dark Metal Energy': { Stage: 'Energy' }, 'Fire Energy': { Stage: 'Energy' },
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
