import assert from 'node:assert/strict'
import test from 'node:test'
import { energyParts, energyWords } from '../client/src/energy.ts'
import { label, TYPES } from '../plugins/pokemon/attack.ts'
import { readAttacks } from '../plugins/pokemon/text.ts'
import { Fronts } from '../server/fronts.ts'
import { readOurs } from '../server/ours.ts'
import type { Plugins } from '../server/plugins.ts'

test('every Pokémon energy has its own icon in both cost formats', () => {
  const paths = new Set<string>()
  for (const [letter, name] of Object.entries(TYPES)) {
    const [a, b] = energyParts(`[${letter}]{${letter}}`, true)
    assert.ok(typeof a !== 'string')
    assert.equal(a.name, name)
    assert.equal(a, b)
    paths.add(a.path)
  }
  assert.equal(paths.size, Object.keys(TYPES).length)
})

test('only Pokémon costs change, preserving unknown symbols and adjacent text', () => {
  const text = 'Hit {F}[G][C]: 30\nDiscard [W], [X] or {R].'
  assert.deepEqual(energyParts(text), [text])
  assert.deepEqual(energyParts(text, true).map(p => typeof p === 'string' ? p : p.name),
    ['Hit ', 'Fighting', 'Grass', 'Colorless', ': 30\nDiscard ', 'Water', ', [X] or {R].'])
})

test('card fronts opt in through the Pokémon plugin and retain the original text', () => {
  const fronts = new Fronts({ installed: new Map() } as unknown as Plugins, readOurs('plugins'))
  const card = { name: 'Test', set: '', faces: [], fields: { Text: '{G}[F] Hit' } }
  const pokemon = fronts.front({ ...card, plugin: 'pokemon' }, 0)
  assert.equal(pokemon.text, card.fields.Text)
  assert.equal(pokemon.energyIcons, true)
  assert.equal(fronts.front({ ...card, plugin: 'magic' }, 0).energyIcons, undefined)
})

test('Unown letters stay in names while nearby attack costs still render', () => {
  const names = 'Unown [I], Unown [N], Unown [D] and Unown [O]'
  const text = names + '\n[N][D] Hit'
  const [dragon, dark] = energyParts('[N][D]', true)
  assert.deepEqual(energyParts(text, true), [names + '\n', dragon, dark, ' Hit'])
  assert.deepEqual([...energyWords(text, true)], [...names.split(' ').map(word => [word]), '\n', [dragon, dark], ['Hit']])
})

test('special symbols and Unit Energy combinations each render as one icon', () => {
  const text = '[-][+]{*}{star}[LPM][GRW][FDY]'
  const parts = energyParts(text, true)
  assert.deepEqual(parts.map(p => typeof p === 'string' ? p : p.name), [
    'No energy cost', 'Extra energy bonus', 'Prism Star', 'Gold Star',
    'Unit Energy – Lightning, Psychic, Metal', 'Unit Energy – Grass, Fire, Water', 'Unit Energy – Fighting, Darkness, Fairy',
  ])
  assert.deepEqual([...energyWords(text, true)], [parts])
  assert.deepEqual(energyParts(text), [text])
  const other = '[Ice] [Rock] [Steel] [GR] [XXXXX] 30+ {unknown}'
  assert.deepEqual(energyParts(other, true), [other])
})

test('attack choices retain printed cost markers without charging for them', () => {
  const [free, bonus] = readAttacks({ name: 'Test', hp: '100', text: '[-] Pay Day: 10 damage. | [L][L][L][+] Tag Bolt GX: 200 damage.' })
  assert.deepEqual(free.cost, [])
  assert.deepEqual(bonus.cost, ['L', 'L', 'L'])
  assert.equal(label(free), 'Pay Day [-] 10')
  assert.equal(label({ ...free, cost: ['C'] }), 'Pay Day [C] 10')
  assert.equal(label(bonus), 'Tag Bolt GX [L][L][L][+] 200')
})

test('an attack can be free and have an extra energy bonus', () => {
  const [attack] = readAttacks({ name: 'Test', hp: '100', text: '[-][+] Nasty Goo Mix GX: Your opponent’s Active Pokemon is now Poisoned.' })
  assert.equal(label(attack), 'Nasty Goo Mix GX [-][+]')
  assert.equal(label({ ...attack, cost: ['C'] }), 'Nasty Goo Mix GX [C][+]')
})
