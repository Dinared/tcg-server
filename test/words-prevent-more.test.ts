import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import type { Viewer } from './room.ts'
import { match as duel } from './duel.ts'

const AFTER = '(after applying Weakness and Resistance)'
const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const tool = (Text: string) => ({ Stage: 'Trainer - Pokemon Tool', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Hushling: mon(),
  Hexer: mon("[C] Hex: 20 damage. Your opponent's Active Pokemon is now Asleep."),
  Duster: mon("[C] Dust: Put 2 damage counters on each of your opponent's Pokemon."),
  Guard: mon(`[C] Guard: During your opponent's next turn, any damage done to Guard by attacks is reduced by 30 ${AFTER}.`),
  Fierce: mon(`[C] Guard: During your opponent's next turn, any damage done to this Pokemon by attacks is increased by 20 ${AFTER}.`),
  // The last bracket is missing on some cards; it still means the same.
  Mutter: mon("[C] Mutter: During your opponent's next turn, the Defending Pokemon's attacks do 30 less damage (before applying Weakness and Resistance"),
  Shade: mon("Poke-Body: Shade. Prevent all effects of your opponent's attacks done to Shade. | [C] Tap: 50 damage."),
  Fence: mon("Poke-Body: Veil. Prevent all effects, excluding damage, done to Fence. | [C] Tap: 50 damage."),
  Ward: mon("Ability: Ward. As long as this Pokemon is your Active Pokemon, prevent all effects of your opponent's attacks, except damage, done to each of your Pokemon. (Existing effects are not removed.) | [C] Tap: 50 damage. | [C] Dust: Put 2 damage counters on each of your opponent's Pokemon."),
  Shield: tool("Prevent all effects of your opponent's attacks, except damage, done to the Pokemon this card is attached to. (Existing effects are not removed.)"),
  Piercer: mon("Ability: Piercing. Damage from this Pokemon's attacks isn't affected by any effects on your opponent's Active Pokemon. | [C] Tap: 50 damage."),
  Screen: mon(`Poke-Body: Screen. This Pokemon takes 30 less damage from attacks ${AFTER}. | [C] Tap: 50 damage.`),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}) => {
  const g = duel(t, CARDS, anns, bobs, on); g.room.game.coin = () => false
  const uses = (v: Viewer, name: string) => { v.do({ do: 'allow' }); v.do({ do: 'attack' }); const q = g.q(v), c = q?.choices.find(c => c.port === 'attack' && c.label.startsWith(name)); if (!c) return false; v.do({ do: 'answer', step: q!.step, port: 'attack', value: c.value }); return true }
  const pass = (v: Viewer) => v.do({ do: 'turnto', by: 1 })
  return { ...g, uses, pass }
}
const asleep = (g: ReturnType<typeof match>, name: string, seat = 1) => g.card(name, seat).turn !== 0

test('an attached card prevents only effects done to the Pokemon it is attached to', t => {
  const g = match(t, ['Hexer'], ['Plain', 'Next'], { b: ['Shield'] }); assert.ok(g.uses(g.a, 'Hex')); assert.equal(g.harm('Plain'), 20); assert.equal(asleep(g, 'Plain'), false); assert.match(g.lines(g.b).join(), /Plain is not affected/)
  const h = match(t, ['Duster'], ['Plain', 'Next'], { b: ['Shield'] }); assert.ok(h.uses(h.a, 'Dust')); assert.equal(h.harm('Plain'), 0); assert.equal(h.harm('Next'), 20, 'it does not reach the Bench')
  const k = match(t, ['Plain'], ['Hexer'], { a: ['Shield'] }); assert.ok(k.uses(k.a, 'Tap')); assert.ok(k.uses(k.b, 'Hex')); assert.equal(k.harm('Plain', 0), 20); assert.equal(asleep(k, 'Plain', 0), false)
  const n = match(t, ['Hexer'], ['Plain']); assert.ok(n.uses(n.a, 'Hex')); assert.equal(n.harm('Plain'), 20); assert.equal(asleep(n, 'Plain'), true, 'without the card the effect happens')
})

test('preventing all effects leaves damage alone, and each wording keeps to its Pokemon', t => {
  for (const [card, wording] of [['Shade', 'effects of an opponents attack'], ['Fence', 'effects except damage']] as const) {
    const g = match(t, ['Hexer'], [card]); assert.ok(g.uses(g.a, 'Hex'), wording); assert.equal(g.harm(card), 20); assert.equal(asleep(g, card), false)
    const h = match(t, ['Duster'], [card, 'Plain']); assert.ok(h.uses(h.a, 'Dust'), wording); assert.equal(h.harm(card), 0); assert.equal(h.harm('Plain'), 20, `the other one is still affected: ${wording}`)
  }
})

test('all of your Pokemon are protected only while the one with the text is Active', t => {
  const g = match(t, ['Duster'], ['Ward', 'Plain']); assert.ok(g.uses(g.a, 'Dust')); assert.deepEqual([g.harm('Ward', 1), g.harm('Plain', 1)], [0, 0])
  const h = match(t, ['Duster'], ['Plain', 'Ward']); assert.ok(h.uses(h.a, 'Dust')); assert.deepEqual([h.harm('Plain', 1), h.harm('Ward', 1)], [20, 20], 'it is on the Bench')
  const k = match(t, ['Hexer', 'Next'], ['Ward', 'Plain']); assert.ok(k.uses(k.b, 'Dust') === false, 'not Bob yet')
  assert.ok(k.uses(k.a, 'Hex')); assert.equal(k.harm('Ward', 1), 20); assert.equal(asleep(k, 'Ward', 1), false)
  assert.ok(k.uses(k.b, 'Dust')); assert.deepEqual([k.harm('Hexer', 0), k.harm('Next', 0)], [20, 20], 'the other player is not protected')
})

test('damage that ignores effects on the opposing Active Pokemon keeps to its own attacks', t => {
  const g = match(t, ['Plain'], ['Screen']); assert.ok(g.uses(g.a, 'Tap')); assert.equal(g.harm('Screen'), 20)
  const h = match(t, ['Piercer'], ['Screen']); assert.ok(h.uses(h.a, 'Tap')); assert.equal(h.harm('Screen'), 50)
  const k = match(t, ['Plain', 'Piercer'], ['Screen']); assert.ok(k.uses(k.a, 'Tap')); assert.equal(k.harm('Screen'), 20, 'the one on the Bench changes nothing')
})

test('damage changed for the next turn lasts just that turn', t => {
  const g = match(t, ['Guard'], ['Plain']); assert.ok(g.uses(g.a, 'Guard')); assert.ok(g.uses(g.b, 'Tap')); assert.equal(g.harm('Guard', 0), 20)
  g.pass(g.a); assert.ok(g.uses(g.b, 'Tap')); assert.equal(g.harm('Guard', 0), 70, 'it is over, so 50 more')
  const h = match(t, ['Fierce'], ['Plain']); assert.ok(h.uses(h.a, 'Guard')); assert.ok(h.uses(h.b, 'Tap')); assert.equal(h.harm('Fierce', 0), 70)
  h.pass(h.a); assert.ok(h.uses(h.b, 'Tap')); assert.equal(h.harm('Fierce', 0), 120, 'it is over, so 50 more')
  const k = match(t, ['Mutter'], ['Plain']); assert.ok(k.uses(k.a, 'Mutter')); assert.ok(k.uses(k.b, 'Tap')); assert.equal(k.harm('Mutter', 0), 20)
  k.pass(k.a); assert.ok(k.uses(k.b, 'Tap')); assert.equal(k.harm('Mutter', 0), 70, 'it is over, so 50 more')
})

test('no question is asked and no face-down card is named by these texts', t => {
  const g = match(t, ['Hexer'], ['Plain', 'Next'], { b: ['Shield'] }); g.room.game.add(1, [{ plugin: 'pokemon', name: 'Hushling', set: '', faces: ['x'], fields: CARDS.Hushling }], HAND, 'x'); assert.ok(g.uses(g.a, 'Hex')); assert.equal(g.q(), undefined); assert.equal(g.q(g.b), undefined)
  assert.doesNotMatch(g.lines(g.a).concat(g.lines(g.b)).join('\n'), /look at|by hand|Hushling/)
})
