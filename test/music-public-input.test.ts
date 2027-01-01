import assert from 'node:assert/strict'
import test from 'node:test'
import { NEUTRAL, themeAgainst, trackNamed } from '../client/src/themes.ts'
import { PokemonMusicInput, pokemonTiming } from '../plugins/pokemon/music.ts'
import type { Print } from '../server/game.ts'
import { seats } from '../shared/layout.ts'
import type { TableInfo } from '../shared/messages.ts'
import { FULL, MusicTiming, STEP, type TrackTiming } from '../shared/music.ts'
import { kindOf } from '../shared/ours.ts'
import { HAND } from '../shared/zones.ts'
import { plugins } from './course.ts'
import { driven, mon } from './driven.ts'

const ours = plugins.get('pokemon')!, places = seats(2), phases = ['Play', 'Attack']
const players = [{ id: 'a', seat: 0 }, { id: 'b', seat: 1 }]

test('Pokémon music input resumes the remembered arrangement and cue sequence', () => {
  const observer = new PokemonMusicInput()
  const info: TableInfo = { turn: { n: 1, phase: 0, seat: 0 }, music: { seed: 'match' }, attacks: 0, types: { 0: ['fire'], 1: ['water'] }, globals: [], arrows: [], hidden: [], out: [] }
  const update = (observer: PokemonMusicInput, by = players) => observer.update(info, by, ours, phases, [], places)
  const opening = update(observer)
  assert.deepEqual(opening.cues.map(c => c.kind), ['reset', 'lead', 'lead'])
  const restored = new PokemonMusicInput(JSON.parse(JSON.stringify(observer.save())))

  info.types = { 0: [], 1: [] }; info.turn.phase = 1; info.attacks = 1
  const attack = update(restored)
  assert.deepEqual(attack, update(observer))
  assert.deepEqual(attack.input, { ...opening.input, fighting: true, attacks: 1 })
  assert.deepEqual(attack.cues.map(c => c.seq), [4, 5])

  info.types[0] = ['grass']; info.turn.phase = 0
  const entry = update(restored)
  assert.equal(entry.input.theme, themeAgainst(['grass'], ['water']))
  const replacement = update(restored, [players[0], { ...players[1], id: 'other' }])
  assert.equal(replacement.input.theme, 'grass')
  assert.deepEqual(replacement.cues.map(c => c.kind), ['replace'])

  info.music = { seed: 'next' }; info.types = { 0: [] }
  const rematch = update(restored)
  assert.equal(rematch.input.theme, NEUTRAL)
  assert.deepEqual(rematch.cues.map(c => [c.seq, c.kind]), [[1, 'reset']])
})

test('shared Pokémon music does not consult hands, face-down cards, or a seat’s hidden field', t => {
  const { game, data, card } = driven({ Lead: mon(), Foe: mon('', { Type: 'Water' }), Secret: mon('', { Type: 'Grass' }), 'Fire Energy': { Stage: 'Energy', Type: 'Fire' } })(t, ['Lead'], ['Foe'], { a: ['Fire Energy'], b: ['Fire Energy'], hand: ['Secret'] })
  data.music = { seed: 'match' }
  const read = () => {
    const fronts: string[] = []
    const visible = (p: Print) => { fronts.push(p.name); return { name: p.name, text: '', url: '', ...kindOf(ours, p.fields) } }
    const info = game.info(), cards = game.publicMusicCards(visible)
    return { fronts, ...new PokemonMusicInput().update(info, players, ours, game.rules.phases, cards, places) }
  }
  const shown = read()
  assert.equal(shown.input.heat, 2 / FULL)
  assert.ok(!shown.fronts.includes('Secret'))

  data.seats[1].hidden = true
  card('Lead').counters.white = 14
  const hidden = read()
  assert.equal(hidden.input.heat, 1 / FULL)
  assert.equal(hidden.input.low, true)
  assert.equal(hidden.input.theme, 'fire')
  assert.deepEqual(hidden.fronts.sort(), ['Fire Energy', 'Lead'])

  const hand = data.seats[0].piles[HAND].pop()!
  const { x, z } = card('Lead')
  data.table.push({ ...hand, zone: 'table', up: false, x, z })
  data.prints[hand.print].fields.Type = 'Lightning'
  data.prints[card('Foe', 1).print].fields.Type = 'Darkness'
  assert.deepEqual(read(), hidden)
})

test('headless Pokémon timing supplies the rendered tempo, form and harmony', () => {
  for (const id of ['neutral', 'fire', 'fire+water>fire+grass', 'metapod', 'unknown']) {
    const track = trackNamed(id)
    const metadata = (t: TrackTiming | null) => t && { len: t.len, tune: t.tune, bpm: t.bpm, calm: t.calm?.bpm, harmony: t.harmony }
    assert.deepEqual(metadata(pokemonTiming.find(id)), metadata(track))
  }
})


test('headless Pokémon handoffs use the browser’s routes through mixed themes', () => {
  const rendered = { ...pokemonTiming, find: trackNamed }
  const arrangements = ['fire+water>fire+grass', 'metapod', 'neutral', 'water']
  const routes = new Set<string>()
  for (const [index, outgoing] of arrangements.entries()) {
    const incoming = arrangements[(index + 1) % arrangements.length]
    const room = new MusicTiming(pokemonTiming, 'match'), browser = new MusicTiming(rendered, 'match')
    for (const timing of [room, browser]) {
      timing.follow({ theme: outgoing, attacks: 0, fighting: false, heat: 0, low: false })
      for (let i = 0; i < (12 + index) / STEP; i++) timing.step()
      timing.follow({ theme: incoming, attacks: 0, fighting: false, heat: 0, low: false })
    }
    const route = room.step().route
    assert.ok(route)
    assert.deepEqual(route, browser.step().route)
    routes.add(route.kind)
  }
  assert.ok([...routes].some(route => route !== 'pulse'))
})
