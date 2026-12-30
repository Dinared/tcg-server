import assert from 'node:assert/strict'
import test from 'node:test'
import { energyParts, energyWords } from '../client/src/energy.ts'
import { TYPES } from '../plugins/pokemon/attack.ts'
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
