import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const RULE = "Attach a Pokemon Tool to 1 of your Pokemon that doesn't already have a Pokemon Tool attached. | ", COST = ' (You still need the necessary Energy to use this attack.)', ONCE = " (You can't use more than 1 VSTAR Power in a game.)"
const tool = (Text: string) => ({ Stage: 'Trainer - Item (Pokemon Tool)', Text: RULE + Text })
const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more }), v = { Stage: 'Basic (V)' }
const CARDS: Record<string, Record<string, string>> = {
  'Ann V': mon('[C] Smash: 500 damage.', v), 'Bob V': mon(undefined, v), 'Rob V': mon(undefined, { ...v, HP: '160' }), Plain: mon('[C] Smash: 500 damage.'), Ally: mon(), 'Bob VMAX': mon(undefined, { Stage: 'VMAX - Bob V' }), 'Bob VSTAR': mon(undefined, { Stage: 'VSTAR - Bob V' }),
  Wish: tool(`The Pokemon V this card is attached to can use the VSTAR Power on this card. Small Wish. During your turn, you may search your deck for a card and put it into your hand. Then, shuffle your deck.${ONCE}`),
  Order: tool(`The Pokemon V this card is attached to can use the VSTAR Power on this card. Big Order. During your turn, you may use this Ability. During this turn, if your opponent's Active Pokemon VSTAR or Active Pokemon VMAX is Knocked Out by damage from an attack from your Basic Pokemon V, take 1 more Prize card.${ONCE}`),
  Weight: tool(`The Pokemon V this card is attached to can use the VSTAR Power on this card.${COST}. [C] Great Weight. Put damage counters on each of your opponent's Pokemon V until its remaining HP is 100.${ONCE}`),
  Scroll: tool(`The Pokemon this card is attached to can use the attack on this card.${COST}. [C][C] Long Slash 130. Discard all Energy from this Pokemon.`),
  Quiet: mon("Ability: Hush. Pokemon V in play (both yours and your opponent's) have no Abilities."),
  'Fire Energy': { Stage: 'Energy' },
}
const start = (t: TestContext, anns: string[], bobs: string[], tied: string[]) => duel(t, CARDS, anns, bobs, { a: tied })
type G = ReturnType<typeof start>
const answer = (g: G, label?: RegExp) => { const q = g.q()!, c = (label && q.choices.find(c => label.test(c.label))) ?? q.choices[0]; g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
const search = (g: G, id: string) => { g.a.do({ do: 'ability', id }); if (g.q()?.choices.length) answer(g) }
const deck = (g: G) => g.room.game.add(0, ['Ally', 'Plain'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), 'Deck', 'x')

test('a Pokemon V uses the Ability on its Tool, once in a game', t => {
  const g = start(t, ['Ann V', 'Plain'], ['Ally'], ['Wish']); deck(g); search(g, g.card('Ann V').id)
  g.pick('Ally'); assert.deepEqual(g.a.hand().map(c => c.front.name), ['Ally'])
  g.data.turn.n += 2; search(g, g.card('Ann V').id); assert.equal(g.q(), undefined, 'not again, also not in a later turn')
})

test('the Tool gives nothing to other Pokemon, and nothing when Abilities do not work', t => {
  const g = start(t, ['Plain'], ['Ally'], ['Wish']); deck(g); search(g, g.card('Plain').id); assert.equal(g.q(), undefined)
  const quiet = start(t, ['Ann V'], ['Quiet'], ['Wish']); deck(quiet); search(quiet, quiet.card('Ann V').id); assert.equal(quiet.q(), undefined)
})

test('one more Prize card for a VMAX or VSTAR that a Basic Pokemon V beats', t => {
  for (const [ours, foe, used, more] of [['Ann V', 'Bob VMAX', true, 1], ['Ann V', 'Bob VSTAR', true, 1], ['Ann V', 'Bob VMAX', false, 0], ['Ann V', 'Bob V', true, 0]] as const) {
    const g = start(t, [ours], [foe, 'Ally'], ['Fire Energy', 'Order']); if (used) search(g, g.card(ours).id)
    const zone = g.room.game.rules.zones.find(z => z.label === 'Prizes')!.key; g.room.game.add(0, Array.from({ length: 6 }, () => ({ plugin: 'pokemon', name: 'Ally', set: '', faces: ['x'], fields: CARDS.Ally })), zone, 'x')
    const left = () => (g.data.seats[0].piles[zone] ?? []).length
    g.a.do({ do: 'attack' }); if (g.q()) answer(g)
    for (let i = 0; i < 6; i++) for (const p of [g.a, g.b]) { const q = g.q(p); if (q) p.do({ do: 'answer', step: q.step, port: q.choices[0]?.port ?? 'pick', value: q.choices[0]?.value, ...(q.cards ? { ids: q.cards.filter(c => c.ok).slice(0, q.least ?? 1).map(c => c.id) } : {}) }) }
    assert.equal(6 - left(), 1 + more, `${foe}, ${used}`)
  }
})

test('an attack on the Tool brings each Pokemon V down to 100 HP on its own', t => {
  const g = start(t, ['Ann V'], ['Bob V', 'Rob V', 'Ally'], ['Fire Energy', 'Weight']); g.a.do({ do: 'attack' }); answer(g, /Weight/)
  assert.deepEqual([g.harm('Bob V'), g.harm('Rob V'), g.harm('Ally')], [100, 60, 0])
})

test('an attack whose damage stands behind its name does that damage', t => {
  const g = start(t, ['Plain'], ['Ally'], ['Fire Energy', 'Fire Energy', 'Scroll']); g.a.do({ do: 'attack' }); answer(g, /Slash/)
  assert.equal(g.harm('Ally'), 130); assert.equal(g.card('Fire Energy'), undefined)
})
