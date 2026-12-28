import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Fronts } from '../server/fronts.ts'
import type { Print } from '../server/game.ts'
import { Keywords, readKeywords } from '../server/keywords.ts'
import type { Plugins } from '../server/plugins.ts'

const all = readKeywords('plugins', t => assert.fail(t)), magic = (text: string, type = 'Creature - Elf') => all.get('magic')!.explain(type, text), pokemon = (text: string) => all.get('pokemon')!.explain('', text)
const names = (l: string[]) => l.map(e => e.split(':')[0])

test('keywords a card has are explained, once each', () => {
  assert.deepEqual(magic('Haste'), ['Haste: This creature can attack and {T} as soon as it comes under your control.'])
  assert.deepEqual(names(magic('Flying, first strike | Whenever this creature attacks, draw a card. | Trample; vigilance | Flying')), ['Flying', 'First strike', 'Trample', 'Vigilance'])
  for (const l of [...all.values()].flatMap(k => k.explain('Creature', 'Trample, firebending 4, haste | Ward {2}'))) assert.doesNotMatch(l, /\$|undefined/)
})
test('numbers, costs and kinds of card are filled in', () => {
  const one = (text: string, type?: string) => { const l = magic(text, type); assert.equal(l.length, 1, text); return l[0] }
  assert.match(one('Ward {2}'), /^Ward: Whenever this creature .* pays \{2\}\.$/); assert.match(one('Ward-{2}, Pay 3 life.', 'Artifact'), /^Ward: Whenever this artifact .* pays \{2\} and 3 life\.$/)
  assert.match(one('Ward-Discard a card.'), /^Ward: .* discards a card\.$/); assert.match(one('Toxic 1'), /get a poison counter\.$/); assert.match(one('Toxic 3'), /get three poison counters\.$/)
  assert.match(one('Crew 3', 'Artifact - Vehicle'), /total power 3 or more/); assert.match(one('Cycling {1}{R}'), /^Cycling: \{1\}\{R\}, Discard this card/); assert.match(one('Equip Human {1}', 'Artifact - Equipment'), /^Equip: \{1\}: Attach to target Human you control/)
  assert.match(one('Suspend 4-{1}{U}'), /pay \{1\}\{U\} and exile it with four time counters/); assert.match(one('Kicker {2} and/or {W}'), /additional \{2\} and\/or \{W\}/); assert.match(one("Firebending X, where X is this creature's power."), /add X \{R\}/)
  assert.match(one('Protection from black and from red'), /anything black or red\.$/); assert.match(one('Enchant artifact', 'Enchantment - Aura'), /Target an artifact/); assert.match(one('Escape-{3}{B}, Exile four other cards from your graveyard.'), /for its escape cost/)
})
test('words that only look like keywords are not explained', () => {
  for (const text of ['Target creature gains haste until end of turn.', 'Equipped creature has flying and ward {4}.', 'Flying Men', 'Flying Men can attack.', 'Equip abilities you activate cost {1} less to activate.', 'Creatures you control have "Ward {2}"', 'Storm of Steel deals 2 damage to each of one or two targets.', 'Flash of insight, haste and glory', '']) assert.deepEqual(magic(text), [], text)
  assert.deepEqual(magic('Lifelink // Overload | {1}{B} | Sorcery - Adventure | Draw a card.').length, 1, 'the name of the other half')
})
test('the other side of a card is explained too', () => {
  assert.deepEqual(names(magic('Transform this creature. // Storm [Creature - Human Insect] Flying, ward {1} 3/2')), ['Flying', 'Ward'])
  assert.match(magic('Transform this creature. // Lamp [Artifact] Indestructible')[0], /this artifact\.$/)
  assert.deepEqual(names(magic('Destroy all creatures. // Aftermath | Draw a card.', 'Sorcery')), ['Aftermath'])
})
test('an explanation the text already has is not repeated', () => {
  assert.deepEqual(names(magic("Flying (This creature can't be blocked except by creatures with flying or reach.) | Ward {2} (Whenever this creature becomes the target…) | Reach")), ['Reach'])
})
test('Special Conditions are explained where a Pokémon card mentions them', () => {
  assert.deepEqual(names(pokemon("[D] Bite: 20 damage. Your opponent's Active Pokemon is now Burned, Confused, and Poisoned.")), ['Burned', 'Confused', 'Poisoned'])
  assert.deepEqual(names(pokemon("[W] Water Pulse: Your opponent's Active Pokemon is now asleep.")), ['Asleep'])
  assert.deepEqual(names(pokemon('Ability: Scorching Feathers: The Attacking Pokemon is now Burned.')), ['Burned'])
  assert.deepEqual(pokemon('[C] Confused Punch: 20 damage. | Ability: Burned Out. Draw a card.'), [], 'names of attacks and abilities')
})
test('players get the explanations beside the text, which stays as it is', () => {
  const fronts = new Fronts({ installed: new Map() } as unknown as Plugins, undefined, new Map([['magic', new Keywords({ words: { Reach: 'Blocks birds.' } })]]))
  const print = (Text: string, plugin = 'magic') => ({ plugin, name: 'Reach', set: 'S', faces: [], fields: { Type: 'Creature', Text } }) as Print
  const front = fronts.front(print('Reach | {T}: Draw a card.'), 0); assert.equal(front.text, 'Creature\nReach\n{T}: Draw a card.'); assert.deepEqual(front.explained, ['Reach: Blocks birds.'])
  assert.ok(!('explained' in fronts.front(print('Draw a card.'), 0))); assert.ok(!('explained' in fronts.front(print('Reach', 'other'), 0)))
})
