import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readOurs } from '../server/ours.ts'
import { readDeck } from '../server/decks.ts'
import type { CardDb } from '../server/cardDb.ts'
import type { Print } from '../server/game.ts'
import { code as pokemon } from '../plugins/pokemon/rules.ts'
import { NO_AUTO, plugins } from './course.ts'
import { setup, Viewer } from './room.ts'
import type { Ours } from '../shared/ours.ts'

const FIELDS: Record<string, Record<string, string>> = {
  Basic: { Stage: 'Basic', HP: '60', Type: 'Fire', Text: '[C] Tap: 10 damage.' },
  Many: { Stage: 'Basic', HP: '60', Type: 'Fire', Text: '[C] Tap: 10 damage.' },
  Fossil: { Stage: 'Trainer', Text: 'Play Fossil as if it were a Basic Pokemon.' },
  Mountain: { Type: 'Basic Land - Mountain', Text: '' },
  Forest: { Type: 'Basic Land - Forest', Text: '' },
}
const dbFor = (plugin = 'test') => ({
  find: (_plugin: string, c: { name: string }): Print | undefined => FIELDS[c.name] ? { plugin, name: c.name, set: 'S', faces: [c.name], fields: FIELDS[c.name] } : undefined,
  evolvedFrom: () => new Set<string>(),
}) as unknown as CardDb
const notices = (v: Viewer) => v.got.flatMap(m => (m.t === 'notice' ? [m.text] : []))

function scene(t: TestContext, ours: Ours | null = null) {
  const s = setup(t)
  if (ours) s.ours.set('test', ours)
  const room = s.again({ db: dbFor() }).create('test')
  return { room, s }
}
const pokemonOurs = () => ({ ...plugins.get('pokemon')!, zones: { Deck: { at: [2, 0] as [number, number] }, Prizes: { at: [-2, 0] as [number, number] } }, ...NO_AUTO }) as Ours
const magicOurs = () => ({ ...readOurs('plugins').get('magic')!, zones: { Library: { at: [1, 1] as [number, number] }, Gone: { at: [0, 0] as [number, number] } } }) as Ours

test('readDeck reports the production deck validator problems for the main deck', t => {
  const { room } = scene(t, pokemonOurs())
  const zones = room.game.rules, db = dbFor()
  const illegal = readDeck('5 Many\n1 Basic', 'test', db, zones, { deckProblems: pokemon.deckProblems })
  assert.equal(illegal.cards.length, 6)
  assert.equal(illegal.problems.length, 1)
  assert.match(illegal.problems[0], /Many: 5 cards[^]*at most 4 with that name/)
  const legal = readDeck('4 Many\n1 Basic', 'test', db, zones, { deckProblems: pokemon.deckProblems })
  assert.equal(legal.cards.length, 5)
  assert.deepEqual(legal.problems, [])
  const noBasic = readDeck('1 Fossil\n1 Mountain', 'test', db, zones, { deckProblems: pokemon.deckProblems })
  assert.equal(noBasic.problems.length, 1)
  assert.match(noBasic.problems[0], /at least one Basic Pokemon/)
  const noHook = readDeck('5 Many\n1 Basic', 'test', db, zones)
  assert.deepEqual(noHook.problems, [], 'a game without building rules has no problems')
})

test('a deck with construction problems still loads casually, and is refused only when strict', t => {
  const { room } = scene(t, pokemonOurs())
  const deckKey = room.game.rules.deck
  const a = new Viewer(room, 'Ann')
  a.do({ do: 'deck', name: 'Casual', text: '5 Many\n1 Basic' })
  assert.equal(room.game.data.seats[0].piles[deckKey].length, 6, 'a casual custom deck loads as before')

  const b = new Viewer(room, 'Bob')
  b.do({ do: 'deck', name: 'Strict', text: '5 Many\n1 Basic', strict: true })
  assert.match(notices(b).join(' '), /does not follow the deck-building rules: Many: 5 cards/, 'strict mode explains the problem')
  assert.equal(room.game.data.seats[1].piles[deckKey].length, 0, 'nothing of the refused deck is loaded')

  // Control: the same deck within the four-copy limit loads in strict mode.
  b.got = []
  b.do({ do: 'deck', name: 'Strict OK', text: '4 Many\n1 Basic', strict: true })
  assert.equal(room.game.data.seats[1].piles[deckKey].length, 5, 'a legal deck loads in strict mode')
  assert.ok(!notices(b).some(q => /does not follow/.test(q)), 'no refusal for a legal deck')
})

test('deck loading of a non-Pokemon plugin is unaffected by the validator hook', t => {
  const { room } = scene(t, magicOurs())
  const a = new Viewer(room, 'Ann')
  assert.equal(Object.hasOwn(room.game.rules.ours ?? {}, 'extends'), true)
  assert.equal(room.game.rules.ours?.extends, 'magic')
  a.do({ do: 'deck', name: 'Magic', text: '5 Mountain\n1 Forest', strict: true })
  assert.deepEqual(notices(a), [], 'a plugin without building rules neither warns nor refuses')
  assert.equal(room.game.data.seats[0].piles[room.game.rules.deck].length, 6)
})
