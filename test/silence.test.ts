import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text: [...(Text ? [Text] : []), '[C] Tap: 50 damage.'].join(' | '), ...more }), able = (text: string, more = {}, name = 'Gift') => mon(`Ability: ${name}. ${text}`, more)
const stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text }), tool = (Text: string) => ({ Stage: 'Trainer - Pokemon Tool', Text }), AFTER = '(after applying Weakness and Resistance)', BOTH = "(both yours and your opponent's)"
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Shell: able(`This Pokemon takes 30 less damage from attacks ${AFTER}.`), Leafy: able(`This Pokemon takes 30 less damage from attacks ${AFTER}.`, { Type: 'Grass' }), Grand: able(`This Pokemon takes 30 less damage from attacks ${AFTER}.`, { Stage: 'Basic (ex)', RegMark: 'G' }), Scribe: able('Once during your turn, you may draw 2 cards.'),
  Hush: able("As long as this Pokemon is in the Active Spot, your opponent's Pokemon in play have no Abilities, except for Quiet.", {}, 'Quiet'), Fog: able("As long as this Pokemon is in the Active Spot, each Pokemon in play, in each player's hand, and in each player's discard pile has no Abilities (except for [G] Pokemon).", {}, 'Haze'), Snob: able("As long as this Pokemon is in the Active Spot, your opponent's Basic Pokemon in play have no Abilities, except for Pokemon with a Rule Box (Pokemon V, Pokemon-GX, etc. have Rule Boxes).", {}, 'Pride'),
  Still: stadium(`Pokemon with a Rule Box in play ${BOTH} have no Abilities. (Pokemon V, Pokemon-GX, etc. have Rule Boxes.)`), Peace: stadium(`Pokemon in play ${BOTH} have no Abilities.`), Coat: tool('The Pokemon this card is attached to gets +30 HP.'),
  Wall: able("Prevent all effects of your opponent's Pokemon's Abilities done to this Pokemon."), Dart: able("Once during your turn, you may put 2 damage counters on 1 of your opponent's Pokemon."), Rust: able("Your opponent's Pokemon in play get -30 HP."),
  Ward: mon(`Ability: Gift. This Pokemon takes 30 less damage from attacks ${AFTER}. | Ability: Guard. Prevent all effects of your opponent's Pokemon's Abilities done to this Pokemon.`),
  Fern: mon('', { Type: 'Grass', Weakness: 'Fire x2' }), Fish: mon('', { Weakness: 'Water x2' }), Chameleon: able('If this Pokemon has any [W] Energy attached, it is [W] and [R] type.'), Tint: able('Each of your Basic Pokemon in play is now a [W] Pokemon in addition to its existing types.'), Curse: able("The Weakness of each of your opponent's [G] Pokemon in play is now [W]. (Apply Weakness as x2.)", { Type: 'Water' }), 'Water Energy': { Stage: 'Energy' }, 'Fire Energy': { Stage: 'Energy' },
  Forge: mon('Poke-Body: Kiln. All Energy attached to Forge is [R] Energy instead of its usual type.', { Text: 'Poke-Body: Kiln. All Energy attached to Forge is [R] Energy instead of its usual type. | [R] Glow: 70 damage.' }),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => duel(t, CARDS, anns, bobs, on, hand)
const dealt = (t: TestContext, anns: string[], bobs: string[], on = {}, lay?: string) => { const g = match(t, anns, bobs, on, lay ? [lay] : []); if (lay) g.lay(lay); g.hit(); return g.harm(bobs[0]) }

test('a Pokémon without abilities does not work with them', t => {
  assert.equal(dealt(t, ['Plain'], ['Shell']), 20); assert.equal(dealt(t, ['Hush'], ['Shell']), 50); assert.equal(dealt(t, ['Plain', 'Hush'], ['Shell']), 20, 'only from the Active Spot')
  assert.equal(dealt(t, ['Fog'], ['Leafy']), 20, 'not for Grass ones'); assert.equal(dealt(t, ['Snob'], ['Grand']), 20, 'not for those with a Rule Box'); assert.equal(dealt(t, ['Snob'], ['Shell']), 50)
  assert.equal(dealt(t, ['Plain'], ['Grand'], {}, 'Still'), 50); assert.equal(dealt(t, ['Plain'], ['Shell'], {}, 'Still'), 20)
})
test('those that take abilities away do not lose theirs to each other, but to other cards', t => {
  const g = match(t, ['Scribe', 'Plain'], ['Hush']); g.a.do({ do: 'ability', id: g.card('Scribe').id }); assert.match(g.said()!, /^Scribe can't use Gift, because of Hush/); g.a.do({ do: 'allow' }); g.a.do({ do: 'ability', id: g.card('Scribe').id }); assert.ok(g.q(), '/allow lets it through')
  assert.equal(dealt(t, ['Fog'], ['Hush', 'Shell']), 50); assert.equal(dealt(t, ['Hush'], ['Shell'], {}, 'Peace'), 50); const h = match(t, ['Scribe'], ['Hush'], {}, ['Peace', 'Plain']); h.lay('Peace'); h.a.do({ do: 'ability', id: h.card('Scribe').id }); assert.match(h.said()!, /because of Peace/)
})
test('abilities of the opponent do nothing to some', t => {
  const g = match(t, ['Dart'], ['Plain', 'Wall']); g.a.do({ do: 'ability' }); g.answer(g.a); g.pick('Wall'); assert.equal(g.harm('Wall'), 0); assert.ok(g.lines(g.b).some(l => /Wall is not affected/.test(l))); const h = match(t, ['Rust', 'Rust'], ['Plain', 'Wall'])
  h.card('Plain', 1).counters.white = 15; h.card('Wall', 1).counters.white = 15; h.a.do({ do: 'counter', ids: [h.card('Rust').id], color: 'white', by: 1 }); assert.match(h.last(h.b)!.question!.title, /Plain/); h.answer(h.b); assert.ok(!h.last(h.b)?.question)
})
test('one that is safe from abilities keeps its own, and nobody waits for the other', t => {
  assert.equal(dealt(t, ['Hush'], ['Ward']), 20); assert.equal(dealt(t, ['Hush', 'Wall'], ['Ward', 'Wall', 'Hush']), 20); assert.equal(dealt(t, ['Hush'], ['Ward'], {}, 'Peace'), 50, 'a Stadium is no ability')
})
test('types can change, and Weakness with them', t => {
  assert.equal(dealt(t, ['Plain'], ['Fern']), 100); assert.equal(dealt(t, ['Plain'], ['Fish']), 50); assert.equal(dealt(t, ['Chameleon'], ['Fish']), 50); assert.equal(dealt(t, ['Chameleon'], ['Fish'], { a: ['Water Energy'] }), 100); assert.equal(dealt(t, ['Plain', 'Tint'], ['Fish']), 100); assert.equal(dealt(t, ['Plain', 'Tint'], ['Fern']), 100, 'it is still Fire as well')
  assert.equal(dealt(t, ['Curse'], ['Fern']), 100); assert.equal(dealt(t, ['Plain', 'Curse'], ['Fern']), 50, 'Fire is no longer its Weakness'); assert.equal(dealt(t, ['Chameleon'], ['Fish'], { a: ['Water Energy'] }, 'Peace'), 50, 'without abilities')
})
test('Energy can count as another type', t => {
  const g = match(t, ['Forge'], ['Plain'], { a: ['Water Energy'] }); g.a.do({ do: 'attack' }); assert.match(g.q()!.choices[0].label, /Glow/); g.answer(g.a); assert.equal(g.harm('Plain'), 70)
})
