import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mend } from '../plugins/magic/card.ts'
import { corrections, type Printed, write } from '../plugins/pokemon/check.ts'
import { untar } from '../plugins/pokemon/news.ts'
import { withNews } from '../server/news.ts'
import type { PluginData } from '../server/plugins.ts'

const card = (Text: string, more: Record<string, string> = {}, face = 'AAA_001') => ({ name: 'Wavecalf (AAA)', faces: [face], fields: { HP: '60', Type: 'Water', 'Retreat Cost': '1', Text, ...more } })
const site = (damage: string, text: string, more: Partial<Printed> = {}): Printed => ({ name: 'Wavecalf', hp: '60', types: ['Water'], retreat: 1, attacks: [{ name: 'Splash', cost: ['Water'], damage, text }], abilities: [], other: [], ...more })
const HEADS = 'Flip a coin. If heads, Wavecalf does 30 damage to itself.', TAILS = 'Flip a coin. If tails, Wavecalf does 30 damage to itself.'

test('two sites that agree are right, and one that differs from the plugin and the other is not', () => {
  assert.deepEqual(corrections(card(`[W] Splash: 60 damage. ${HEADS}`), [site('60', TAILS), site('60', TAILS)]), { Text: `[W] Splash: 60 damage. ${TAILS}` })
  assert.deepEqual(corrections(card(`[W] Splash: 60 damage. ${TAILS}`), [site('60', HEADS), site('60', TAILS)]), {}); assert.deepEqual(corrections(card('[W] Splash: 60 damage.'), []), {})
})
test('a site alone mends words, but neither numbers nor sides of a coin', () => {
  assert.deepEqual(corrections(card(`[W] Splash: 60 damage. ${HEADS}`), [site('70', TAILS, { hp: '90', retreat: 3 })]), {})
  assert.deepEqual(corrections(card('[W] Splash: 20 damage. Put a card from you hand on top of your deck.'), [site('20', 'Put a card from your hand on top of your deck.')]), { Text: '[W] Splash: 20 damage. Put a card from your hand on top of your deck.' })
})
test('damage that a site leaves out, or its sign, is no reason to lose it', () => {
  const text = 'Flip 3 coins. This attack does 10 damage times the number of heads.'
  assert.deepEqual(corrections(card(`[W] Splash: 10x damage. ${text}`), [site('10', text), site('', text)]), {})
  assert.deepEqual(corrections(card(`[W] Splash: ${text}`), [site('10×', text), site('10', text)]), { Text: `[W] Splash: 10x damage. ${text}` })
})
test('how something is written makes no difference', () => {
  assert.equal(write('Attach a {W} or Fire Energy to a Pokémon with δ. It costs Colorless less.'), 'Attach a [W] or [R] Energy to a Pokemon with Delta. It costs [C] less.')
  assert.deepEqual(corrections(card('[W] Splash: 20 damage. Discard a [W] Energy from this Pokemon.', { Weakness: 'Grass/Lightning x2' }), Array.from({ length: 2 }, () => site('20', 'Discard a Water Energy from this Pokémon.', { weaknesses: [['Lightning', '×2'], ['Grass', '×2']] }))), {})
})
test('numbers on the card need two sites, and one of two types is not forgotten', () => {
  const two = (more: Partial<Printed>) => Array.from({ length: 2 }, () => site('20', '', more)), c = card('[W] Splash: 20 damage.', { Resistance: 'Fire/Fighting -30' })
  assert.deepEqual(corrections(c, two({ hp: '70', retreat: 2, resistances: [['Fire', '-30']] })), { HP: '70', 'Retreat Cost': '2' })
  assert.deepEqual(corrections(card('[W] Splash: 20 damage.', { HP: '100' }, 'HSP_001'), two({ hp: '80' })), {}, 'the picture of this card says 100')
})
test('another card with the same name has no say', () => assert.deepEqual(corrections(card('[C] Hidden: Draw a card for each Supporter in play.'), Array.from({ length: 2 }, () => site('50', 'Your opponent is now Asleep and cannot retreat next turn.', { hp: '90' }))), {}))
test('an attack at the end of another line, or a garbled one, becomes a line of its own', () => {
  const both = Array.from({ length: 2 }, () => site('20', 'Draw a card.', { abilities: [{ name: 'Jump', text: 'Once during your turn, you may draw a card.' }] })), good = { Text: 'Ability: Jump. Once during your turn, you may draw a card. | [W] Splash: 20 damage. Draw a card.' }
  assert.deepEqual(corrections(card('Ability: Jump. Once during your turn, you may draw a card. [W] Splash: 20 damage. Draw a card.'), both), good)
  assert.deepEqual(corrections(card('Ability: Jump. Once during your turn, you may draw a card. | {W] Splash: 20 damage. Draw a card.'), both), good)
})
test('an attack that is already there is not added again', () => {
  const jump = 'Once during your turn, you may draw a card.', both = Array.from({ length: 2 }, () => site('20', 'Draw a card.', { abilities: [{ name: 'Jump', text: jump }] }))
  for (const cost of ['[W]', '[W][+] ']) assert.ok(!corrections(card(`${cost}Splash: 20 damage. Draw a card.`), both).Text?.includes(' | '), cost)
  assert.deepEqual(corrections(card(`Ability: Jump. ${jump} | [W] Spl`), both), { Text: `Ability: Jump. ${jump} | [W] Splash: 20 damage. Draw a card.` }, 'a line cut short is replaced')
})
test('mended cards keep their name and set, and an empty field goes away', () => {
  const own = { cards: [{ name: 'A (X)', set: 'X', faces: ['X_1.png'], fields: { HP: '50', Resistance: 'Fire -30' } }], formats: [], packs: [] } as unknown as PluginData
  assert.deepEqual(withNews(own, { stamp: '', checked: 0, from: '', cards: [], packs: [], fixes: { x_1: { HP: '60', Resistance: '' } } }).cards, [{ name: 'A (X)', set: 'X', faces: ['X_1.png'], fields: { HP: '60' } }]); assert.equal(own.cards[0].fields.HP, '50')
})
test('Magic cards get new wordings, not another order or another way to name themselves', () => {
  const f = (Text: string, Type = 'Creature - Elf') => ({ fields: { Text, Type } })
  assert.deepEqual(mend(f('Flying | This creature attacks. // Back'), f('This attacks. | Flying')), {}); assert.deepEqual(mend(f('You draw a card and you lose 1 life. // Back'), f('You draw a card and lose 1 life.')), { Text: 'You draw a card and lose 1 life. // Back' })
  assert.deepEqual(mend(f('Flying', 'Token Creature - Elf'), f('Flying', 'Creature - Elf Druid')), {})
})
test('files come out of an archive', () => {
  const file = (name: string, text: string) => { const b = Buffer.alloc(512 + Math.ceil(text.length / 512) * 512); b.write(name, 0); b.write(text.length.toString(8).padStart(11, '0'), 124); b.write('0', 156); b.write(text, 512); return b }
  assert.deepEqual([...untar(Buffer.concat([file('a/x.txt', 'no'), file('a/y.json', 'z'.repeat(600)), Buffer.alloc(1024)]), /\.json$/)].map(([n, d]) => [n, d.length]), [['a/y.json', 600]])
})
