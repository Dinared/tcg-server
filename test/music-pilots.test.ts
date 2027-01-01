import assert from 'node:assert/strict'
import test from 'node:test'
import { COLORS, MANA } from '../client/src/manaThemes.ts'
import { NEUTRAL, THEMES, trackNamed, tuneOf } from '../client/src/themes.ts'
import { renderMedley } from '../client/src/music.ts'
import {
  blackTeam, darknessTeam, dragonTeam, fairyTeam, fightingTeam, manaColorlessTeam, metalTeam, pokemonColorlessTeam, psychicTeam, reviewStyles,
} from '../client/src/musicReviewScenarios.ts'
import { vary } from '../client/src/musicVariation.ts'
import { PokemonMusic } from '../plugins/pokemon/music.ts'
import { MESH, MusicTiming, STEP } from '../shared/music.ts'

const pokemon = { find: trackNamed, tuneOf, waiting: NEUTRAL }
const board = (theme: string) => ({ theme, seat: 0, attacks: 0, heat: 0.6, fighting: false, low: false })

test('each base lead has its own arrangement in listening review', () => {
  const arrangements = new Set<string>()
  for (const [style, themes] of [[reviewStyles.pokemon, THEMES], [reviewStyles.mana, COLORS]] as const) {
    for (const theme of Object.keys(themes)) {
      const timing = new MusicTiming(style, 'match')
      timing.follow(board(theme), true)
      for (let step = 0; step < MESH / STEP; step++) timing.step()
      const choice = timing.step().now?.variation
      assert.equal(choice?.arrangement, 'opening', theme)
      assert.ok(!arrangements.has(choice.tune), choice.tune)
      arrangements.add(choice.tune)
    }
  }
})

test('only public lead changes reach the score, with new history per seat and match', () => {
  const observer = new PokemonMusic()
  const players = [{ seat: 0, id: 'first' }]
  const observe = (types: string[], seed = 'a', winner?: number) =>
    observer.update({ music: { seed, winner }, out: [], types: { 0: types } }, players, tuneOf).map(c => c.kind)
  assert.deepEqual(observe(['caterpie']), ['reset', 'lead'])
  assert.deepEqual(observe(['caterpie', 'water']), [])
  assert.deepEqual(observe(['metapod']), ['evolve'])
  players[0].id = 'second'
  assert.deepEqual(observe(['metapod']), ['replace', 'lead'])
  assert.deepEqual(observe(['fire'], 'a', 0), ['lead', 'winner'])
  assert.deepEqual(observe(['fire'], 'a', 0), [])
  assert.deepEqual(observe(['fire'], 'b'), ['reset', 'lead'])
})

test('a return survives a save, respects combat and yields to the winner’s first theme', () => {
  const timing = new MusicTiming(pokemon, 'game')
  const lead = (theme: string, seq: number, fighting = false) => {
    timing.follow({ ...board(theme), fighting })
    timing.cue({ game: 'game', seq, seat: 0, kind: 'lead', theme, tune: theme })
  }
  const play = (beats: number) => {
    for (let i = 0; i < beats / STEP; i++) assert.equal(timing.step().now?.callback, undefined)
  }
  lead('fire', 1)
  play(12)
  lead('water', 2)
  play(36)
  lead('fire', 3, true)
  play(12)
  timing.follow(board('fire'))
  const recall = timing.step()
  assert.equal(recall.now?.callback?.kind, 'return')
  const original = renderMedley(recall)
  assert.ok(original.sounds.some(s => s.tone[1] === 0))
  const restored = new MusicTiming(pokemon)
  restored.restore(JSON.parse(JSON.stringify(timing.save())))
  for (let i = 0; i < 16; i++) {
    const frame = timing.step()
    assert.deepEqual(restored.step().now?.callback, frame.now?.callback)
  }
  lead('water', 4)
  const win = { game: 'game', seq: 5, seat: 0, kind: 'winner' as const, theme: null, tune: null }
  timing.cue(win)
  for (let i = 0; i < 8 / STEP; i++) {
    const score = timing.step().now!
    assert.deepEqual([score.theme, score.beat, score.callback?.kind], ['fire', i * STEP, 'winner'])
  }
  timing.cue(win)
  assert.equal(timing.step().now?.theme, NEUTRAL)
})

test('commander return adds accompaniment without moving the lead or changing tempo', () => {
  const timing = new MusicTiming(MANA, 'lab')
  timing.follow(board('blue'))
  for (let i = 0; i < 8 / STEP; i++) timing.step()
  const control = new MusicTiming(MANA)
  control.restore(timing.save())
  timing.cue({ game: 'lab', seq: 1, seat: 0, kind: 'commander', theme: 'blue', tune: 'blue' })
  let added = 0
  for (let i = 0; i < 8 / STEP; i++) {
    const a = timing.step(), b = control.step()
    assert.equal(a.now!.beat, b.now!.beat)
    assert.equal(a.bpm, b.bpm)
    added += renderMedley(a).sounds.length - renderMedley(b).sounds.length
  }
  assert.ok(added > 0)
})

for (const [style, theme] of [
  [pokemon, 'water'], [MANA, 'green'], [pokemon, 'lightning'], [MANA, 'red'],
  [pokemon, 'fighting'], [pokemon, fightingTeam], [pokemon, 'darkness'], [pokemon, darknessTeam],
  [pokemon, 'metal'], [pokemon, metalTeam], [pokemon, 'fairy'], [pokemon, fairyTeam],
  [pokemon, 'psychic'], [pokemon, psychicTeam], [MANA, 'black'], [MANA, blackTeam],
] as const) {
  test(`${theme} finishes an original pickup when restored after approval`, () => {
    const original = new MusicTiming({ ...style, fixedArrangement: true }, 'match')
    original.follow(board(theme), true)
    original.step()
    const live = new MusicTiming(style)
    live.restore(original.save())
    for (let step = 1; step < MESH / STEP; step++) {
      const frame = live.step().now!
      assert.equal(frame.beat, original.step().now?.beat)
      assert.equal(frame.variation, undefined)
    }
    const opening = live.step().now!
    assert.equal(opening.beat, 0)
    assert.equal(opening.variation?.section, 0)
  })

  test(`${theme} joins adaptive playback when restoring a pre-approval save`, () => {
    const original = new MusicTiming({ ...style, fixedArrangement: true }, 'match')
    original.follow(board(theme), true)
    for (let step = 0; step < (MESH + 50) / STEP; step++) original.step()
    const live = new MusicTiming(style)
    live.restore(original.save())
    for (let step = 0; step <= 14 / STEP; step++) {
      const before = original.step().now!, after = live.step().now!
      assert.equal(before.variation, undefined)
      assert.equal(after.beat, before.beat)
      assert.equal(after.bpm, before.bpm)
    }
    assert.equal(live.medley.now?.variation?.section, 2)
  })
}

for (const [style, theme, key] of [
  [pokemon, 'colorless', 'pokemon-colorless'], [pokemon, pokemonColorlessTeam, 'pokemon-colorless'],
  [pokemon, 'dragon', 'dragon'], [pokemon, dragonTeam, 'dragon'],
  [MANA, 'colorless', 'mana-colorless'], [MANA, manaColorlessTeam, 'mana-colorless'],
] as const) {
  test(`${key} (${theme}) stays in listening review even when restoring a preview in play`, () => {
    const live = new MusicTiming(style, 'match')
    const review = new MusicTiming({ ...style, previewVariations: true }, 'match')
    for (const timing of [live, review]) timing.follow(board(theme), true)
    for (let step = 0; step <= (MESH + 64) / STEP; step++) {
      review.step()
      assert.equal(live.step().now?.variation, undefined)
    }
    const tune = key.endsWith('-colorless') ? 'colorless' : key
    assert.equal(style.tuneOf(theme), tune)
    assert.equal(review.medley.now?.track.tune, tune)
    assert.equal(review.medley.now?.variation?.tune, key)
    assert.equal(review.medley.now?.variation?.section, 2)
    live.restore(review.save())
    for (let step = 0; step < 64 / STEP; step++) {
      const original = live.step().now!, preview = review.step().now!
      assert.equal(original.variation, undefined)
      assert.ok(preview.variation)
      assert.equal(original.beat, preview.beat)
      assert.equal(original.bpm, preview.bpm)
    }
  })
}

test('a saved Colorless arrangement belongs to its game even when both tracks have the same name', () => {
  const handheld = new MusicTiming(reviewStyles.pokemon, 'match')
  handheld.follow(board('colorless'), true)
  for (let step = 0; step < (MESH + 70) / STEP; step++) handheld.step()
  const saved = JSON.parse(JSON.stringify(handheld.save()))
  const mana = new MusicTiming(reviewStyles.mana)
  mana.restore(saved)
  const a = handheld.step().now!, b = mana.step().now!
  assert.equal(b.beat, a.beat)
  assert.equal(a.variation?.tune, 'pokemon-colorless')
  assert.equal(b.variation?.tune, 'mana-colorless')
  assert.equal(vary(a.track, b.variation!), a.track)
  assert.equal(vary(b.track, a.variation!), b.track)
})
