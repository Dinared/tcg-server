import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mend } from '../plugins/magic/card.ts'
import { pagesOf, pageTitle, readPage } from '../plugins/pokemon/bulbapedia.ts'
import { corrections, doubtful, type Printed, write } from '../plugins/pokemon/check.ts'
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

const NOW = "Flip a coin. If heads, the Defending Pokemon can't retreat during your next turn.", NEXT = "Flip a coin. If heads, the Defending Pokemon can't retreat during your opponent's next turn."
test('where the sites differ, the one that Bulbapedia agrees with is right', () => {
  const own = card(`[W] Splash: 20 damage. ${NOW}`), both = [site('20', NOW), site('20', NEXT)]
  assert.deepEqual(corrections(own, both), {}, 'without it the plugin decides'); assert.deepEqual(corrections(own, both, site('20', NEXT)), { Text: `[W] Splash: 20 damage. ${NEXT}` }); assert.deepEqual(corrections(own, both, site('20', NOW)), {})
  const cost = (symbol: string) => `Discard 1 ${symbol}Energy card attached to Wavecalf.`
  assert.deepEqual(corrections(card(`[W] Splash: 20 damage. ${cost('[W] ')}`), [site('20', cost('Water ')), site('20', cost(''))], site('20', cost('{W} '))), {}, 'a site that lost a symbol is not right')
})
test('the wording of Bulbapedia itself is only taken if no other one makes sense', () => {
  const typo = 'Draw a card form your deck and is.', good = 'Draw a card.', heal = 'Heal 20 damage from this Pokemon.'
  assert.deepEqual(corrections(card(`[W] Splash: 20 damage. ${heal}`), [site('20', heal), site('20', heal)], site('20', 'Heal 20 damagee from this Pokemon.')), {})
  const full = "Search your deck for a Basic Pokemon and put it onto your Bench. Shuffle your deck afterward. (You can't use this attack if your Bench is full.)", slip = full.replace('Bench is', 'Bench if')
  assert.deepEqual(corrections(card(`[W] Splash: ${slip}`), [site('', slip), site('', slip)], site('', full)), { Text: `[W] Splash: ${full}` })
  assert.deepEqual(corrections(card(`[W] Splash: 20 damage. ${typo}`), [site('20', typo), site('20', typo)], site('20', 'Draw 3 cards form your deck.')), {}, `not a number that nobody else has: ${good}`)
})
test('a comma counts if both sites have it', () => {
  const dot = 'Flip a coin. If tails. Wavecalf does 10 damage to itself.', comma = 'Flip a coin. If tails, Wavecalf does 10 damage to itself.'
  assert.deepEqual(corrections(card(`[W] Splash: 20 damage. ${dot}`), [site('20', comma), site('20', comma)]), { Text: `[W] Splash: 20 damage. ${comma}` })
})
test('before or after Weakness counts, although it stands in brackets', () => {
  const by = (w: string) => `This attack's damage is reduced by 10 (${w} applying Weakness and Resistance).`, rainbow = (w: string) => `Damage done by Wave Energy is reduced by 10 (${w} applying Weakness and Resistance).`
  assert.deepEqual(corrections(card(`[W] Splash: 20 damage. ${by('before')}`), [site('20', by('after')), site('20', by('after'))]), { Text: `[W] Splash: 20 damage. ${by('after')}` })
  const energy = { name: 'Wave Energy (AAA)', faces: ['AAA_002'], fields: { Text: rainbow('before') } }, said = (w: string): Printed => ({ name: 'Wave Energy', attacks: [], abilities: [], other: [rainbow(w)] })
  assert.deepEqual(corrections(energy, [said('after'), said('after')]), { Text: rainbow('after') }); assert.deepEqual(corrections(energy, [said('after'), said('before')]), {})
})
test("the attacks of another card are replaced if both sites agree on the card's own", () => {
  const own = card("[W][W] Moon Beam: 10 damage. Your opponent's Active Pokemon is now Asleep. | This card is a sample.", { 'Set #': '#007' })
  const right = (number: string, more: Partial<Printed> = {}): Printed => site('', '', { number, attacks: [{ name: 'Mend', cost: ['Colorless'], damage: '', text: 'Heal 30 damage from this Pokémon.' }, { name: 'Pound', cost: ['Water', 'Colorless'], damage: '20', text: '' }], ...more })
  assert.deepEqual(corrections(own, [right('7'), right('007')]), { Text: '[C] Mend: Heal 30 damage from this Pokemon. | [W][C] Pound: 20 damage. | This card is a sample.' })
  assert.deepEqual(corrections(own, [right('7')]), {}, 'one site alone may have mixed up two cards'); assert.deepEqual(corrections(own, [right('17'), right('17')]), {}, 'another number is another card')
  assert.deepEqual(corrections(own, [right('7', { hp: '90' }), right('7', { hp: '90' })]), {}, 'and so is another HP'); assert.deepEqual(corrections(own, [right('7'), right('7', { attacks: [{ name: 'Pound', cost: ['Water'], damage: '20', text: '' }] })]), {}, 'the sites differ')
})
test('only cards in doubt are looked up', () => {
  const draw = 'Shuffle your hand into your deck. Then, draw 1 card.', own = card(`[W] Splash: 20 damage. ${draw}`)
  assert.equal(doubtful(own, [site('20', draw), site('20', draw)]), false); assert.equal(doubtful(own, [site('20', draw), site('20', draw.replace('1 card', '2 cards'))]), true); assert.equal(doubtful(own, [site('20', draw)]), true); assert.equal(doubtful(own, []), false)
  assert.equal(doubtful(card('[W] Splash: 20 damage. Sing to a card.'), [site('20', 'Sing to a card.'), site('20', 'Sing to a card.')]), true, 'all agree on something that makes no sense')
})
test('pages of Bulbapedia are found by the name, the set and the number', () => {
  const title = (name: string, id: string, set: string, n: string) => pageTitle(name, { id, name: set }, n)
  assert.equal(title('Unown [P]', 'neo4', 'Neo Destiny', '58'), 'Unown P (Neo Destiny 58)'); assert.equal(title('Mew ★', 'ex15', 'Dragon Frontiers', '101'), 'Mew ☆ (EX Dragon Frontiers 101)')
  assert.equal(title('Mew GX', 'smp', 'SM Black Star Promos', 'SM035'), 'Mew-GX (SM Promo 35)'); assert.equal(title('Mew', 'swsh9tg', 'Brilliant Stars Trainer Gallery', 'TG01'), 'Mew (Brilliant Stars TG01)'); assert.equal(title('Mew', 'sv1', 'Set', '007'), 'Mew (Set 7)')
  const main = (content: string) => ({ slots: { main: { content } } }), got = pagesOf({ query: { redirects: [{ from: 'B', to: 'C' }], pages: [{ title: 'A' }, { title: 'C', revisions: [main('text')] }] } }, ['A', 'B']); assert.deepEqual([...got], [['B', 'text']])
})
test('a page of Bulbapedia is read as it is shown', () => {
  const page = (effect: string) => `{{Cardtext/Header|type=Water}}\n{{Cardtext/Poké-BODY\n|type=Water\n|name=Calm\n|effect=Pay {{e}} less.\n}}\n{{Cardtext/Attack\n|type=Water\n|cost={{e|Water}}{{e|Colorless}}\n|name=Splash\n|jname=x\n|damage=20+\n|effect=${effect}\n}}\n{{Cardtext/Footer}}`
  assert.deepEqual(readPage('Wavecalf', page("Discard a {{e|Water}} Energy from {{tt|Wavecalf {{Star}}|this Pokémon}}. ''(It is {{TCG|Special Condition|Asleep}}.)''")), { name: 'Wavecalf', attacks: [{ name: 'Splash', cost: ['Water', 'Colorless'], damage: '20+', text: 'Discard a {W} Energy from Wavecalf Star. (It is Asleep.)' }], abilities: [{ name: 'Calm', text: 'Pay {C} less.' }], other: [] })
  assert.equal(readPage('Wavecalf', page('Draw {{mystery}}.')), null, 'nothing is left out silently'); assert.equal(readPage('Wavecalf', 'No card text'), null)
})
test('a line that makes sense is not replaced by one that does not', () => {
  const good = 'Flip a coin. If heads, this attack does 20 damage plus 10 more damage.', slip = good.replace('20 damage', '20 more damage'), own = card(`[W] Splash: 20+ damage. ${good}`), both = [site('20+', slip), site('20+', slip)]
  assert.deepEqual(corrections(own, both), {}, 'both sites have the same slip'); assert.deepEqual(corrections(own, both, site('20+', good)), {}); assert.equal(doubtful(own, both), true, 'Bulbapedia is asked')
  assert.deepEqual(corrections(own, both, site('20+', slip)), { Text: `[W] Splash: 20+ damage. ${slip}` }, 'three that agree have read the card')
  const trainer = (Text: string) => ({ name: 'Wave Call (AAA)', faces: ['AAA_003'], fields: { Text } }), said = (text: string): Printed => ({ name: 'Wave Call', attacks: [], abilities: [], other: [text] })
  const find = 'Search your deck for up to 2 basic Energy cards, show them to your opponent, and put them into your hand. Shuffle your deck afterward.', lost = find.replace('basic Energy', 'Basic')
  assert.deepEqual(corrections(trainer(find), [said(lost), said(lost)]), {}); assert.equal(doubtful(trainer(find), [said(lost), said(lost)]), true); assert.equal(doubtful(trainer(find), [said(find), said(find)]), false)
})
test('Bulbapedia mends a Trainer that makes no sense, and nothing that a site agrees with', () => {
  const trainer = (Text: string) => ({ name: 'Wave Call (AAA)', faces: ['AAA_003'], fields: { Text } }), said = (...other: string[]): Printed => ({ name: 'Wave Call', attacks: [], abilities: [], other })
  const good = 'Discard a card from your hand. Draw 4 cards.', slip = good.replace('hand', 'card')
  assert.deepEqual(corrections(trainer(slip), [said(slip), said(good)]), {}); assert.deepEqual(corrections(trainer(slip), [said(slip), said(good)], said(good)), { Text: good })
  const two = 'Search your deck for up to 2 Pokemon, reveal them, and put them into your hand. Shuffle your deck afterward.', other = two.replace(', reveal them, and', ' and')
  assert.deepEqual(corrections(trainer(two), [said(other), said(two)], said(other)), {}, 'it has mistakes of its own'); assert.deepEqual(corrections(trainer(two), [said(`${two} Draw a card.`), said(two)]), {}, 'a site puts several lines into one')
})
test('the attack on a Trainer card gets its name', () => {
  const text = 'Discard all Energy from this Pokemon, and heal all damage from it.', tool = (line: string) => ({ name: 'Wave Machine (AAA)', faces: ['AAA_004'], fields: { Text: `Attach this card to a Pokemon. | ${line}` } })
  const said = (name = 'Tidal'): Printed => ({ name: 'Wave Machine', attacks: [{ name, cost: ['Grass', 'Water'], damage: '', text }], abilities: [], other: ['Attach this card to a Pokemon.'] }), good = { Text: `Attach this card to a Pokemon. | [G][W] Tidal: ${text}` }
  assert.deepEqual(corrections(tool(`[G][W] ${text}`), [said(), said()]), good); assert.deepEqual(corrections(tool(`[G][W] Tidal. ${text}`), [said(), said()]), good); assert.deepEqual(corrections(tool(good.Text.split(' | ')[1]), [said(), said()]), {})
  assert.deepEqual(corrections(tool(`[G][W] ${text}`), [said()]), {}, 'one site is not enough'); assert.deepEqual(corrections(tool(`[G][W] ${text}`), [said(), said('Ebb')]), {}); assert.deepEqual(corrections(tool(`[G][R] ${text}`), [said(), said()]), {}, 'another cost is another attack')
})
test('damage that only one site has is made up if Bulbapedia does not have it', () => {
  const text = "Choose 1 of your opponent's Benched Pokemon. This attack does 20 damage to that Pokemon.", own = card(`[W] Splash: ${text}`), both = [site('', text), site('20', text)]
  assert.deepEqual(corrections(own, both, site('', text)), {}); assert.deepEqual(corrections(own, both, site('20', text)), { Text: `[W] Splash: 20 damage. ${text}` })
})
test('a card calls itself what it is called there, and symbols may stand in one bracket', () => {
  const own = (Text: string) => ({ name: 'Wavecalf LV.X (AAA)', faces: ['AAA_005'], fields: { HP: '60', Type: 'Water', 'Retreat Cost': '1', Text } }), text = 'Heal 20 damage from Wavecalf.', full = 'Heal 20 damage form Wavecalf LV.X.'
  assert.deepEqual(corrections(own('[W] Splash: 20 damage. Heal 20 damage form Wavecalf.'), [site('20', text), site('20', text)]), { Text: `[W] Splash: 20 damage. ${text}` }); assert.deepEqual(corrections(own(`[W] Splash: 20 damage. ${full}`), [site('20', full), site('20', full)]), {})
  assert.deepEqual(corrections(card('[W] Splash: 20 damage. Attach a Wave Energy [LPM] to this Pokemon.'), Array.from({ length: 2 }, () => site('20', 'Attach a Wave Energy LightningPsychicMetal to this Pokemon.'))), {})
})
test('what a Trainer and a special Energy do is read from their pages, in every print', () => {
  const page = "{{TCGTrainerText\n|class=Tool\n|effect=Use the attack on this card. ''(You need the Energy.)''\n|ToolAttack=yes\n|attackcost={{e|Grass}}{{e|Colorless}}\n|attackname=Tidal\n|attackeffect=Heal {{TCG|Pokémon ex|each Pokémon}}.\n}}\n{{TCGTrainerText\n|print=Later prints\n|effect=Use it.\n}}\n{{Cardtext/Energy\n|type=Water\n|effect=Provides {{e|Water}}.\n}}"
  assert.deepEqual(readPage('Wave Machine', page), { name: 'Wave Machine', attacks: [{ name: 'Tidal', cost: ['Grass', 'Colorless'], damage: '', text: 'Heal each Pokémon.' }], abilities: [], other: ['Use the attack on this card. (You need the Energy.)', 'Use it.', 'Provides {W}.'] })
  assert.equal(readPage('Wave Machine', '{{TCGTrainerText\n|effect=Draw {{mystery}}.\n}}'), null)
})
