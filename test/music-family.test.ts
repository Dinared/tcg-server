import assert from 'node:assert/strict'
import test from 'node:test'
import { renderMedley, type Tone } from '../client/src/music.ts'
import { trackNamed } from '../client/src/themes.ts'
import { PokemonMusic, pokemonTiming } from '../plugins/pokemon/music.ts'
import { MESH, MusicTiming, STEP } from '../shared/music.ts'

const stages = ['caterpie', 'metapod', 'butterfree']
const board = (theme: string, fighting = false) => ({ theme, seat: 0, attacks: 0, heat: 0.6, fighting, low: false })
const isLead = (e: Tone) => e[0] === 'lead' || e[0] === 'lead2'
const melody = (tones: Tone[]) => tones.filter(isLead).map(([, at, beats, note]) => [at, beats, note] as const)
const lineup = (stage: string) => `${stage}+water+grass+fighting>${stage}+fire+grass+metal`

test('the family gesture stays in the lead voice in solo and mixed calm and combat', () => {
  const voices = []
  for (const stage of stages) {
    const arranged = [stage, lineup(stage)].map(theme => {
      const baseline = trackNamed(theme)!
      assert.ok(baseline)
      const original = new MusicTiming(pokemonTiming)
      original.follow(board(theme))
      assert.deepEqual(original.step().now!.track, baseline)
      const timing = new MusicTiming(pokemonTiming, 'listen')
      timing.follow(board(theme))
      const track = timing.step().now!.track
      assert.equal(track.tune, 'caterpie')
      assert.deepEqual(melody(track.idle), melody(track.combat))
      assert.deepEqual(track.harmony!.map(bar => bar.chord), baseline.harmony!.map(bar => bar.chord))
      for (const mode of ['idle', 'combat'] as const) {
        assert.deepEqual(track[mode].filter(e => e[0] === 'bass' || e[0] === 'bass2'), baseline[mode].filter(e => e[0] === 'bass' || e[0] === 'bass2'))
      }
      const notes = melody(track.idle)
      for (const start of [0, 64]) {
        const cell = notes.filter(e => e[0] >= start).slice(0, 3)
        assert.deepEqual(cell.map(([at, , note]) => [at - start, note - cell[0][2]]), [[0, 0], [0.5, 2], [1, 4]])
      }
      return track
    })
    const [solo, team] = arranged
    assert.deepEqual(solo.leadSound, team.leadSound)
    assert.deepEqual(melody(solo.idle), melody(team.idle))
    voices.push(solo)
  }
  const [caterpie, metapod, butterfree] = voices
  assert.equal(new Set(voices.map(track => JSON.stringify(track.leadSound))).size, stages.length)
  assert.deepEqual(voices.map(track => melody(track.idle)[2][1]), [0.5, 3, 1])
  assert.equal(melody(butterfree.idle)[0][2] - melody(caterpie.idle)[0][2], 12)
  assert.notDeepEqual(melody(metapod.idle), melody(trackNamed('metapod')!.idle))
})

test('lineup changes and evolution share the current beat without a second entrance in combat', () => {
  const timing = new MusicTiming(pokemonTiming, 'game')
  const observer = new PokemonMusic()
  const play = (types: string[], theme: string) => {
    timing.follow(board(theme, true))
    const cues = observer.update({ music: { seed: 'game' }, out: [], types: { 0: types } }, [{ seat: 0, id: 'player' }], pokemonTiming.tuneOf)
    for (const cue of cues) timing.cue(cue)
    return cues.map(cue => cue.kind)
  }
  assert.deepEqual(play(['caterpie'], 'caterpie'), ['reset', 'lead'])
  for (let i = 0; i < (MESH + 17.5) / STEP; i++) timing.step()
  assert.deepEqual(play(['caterpie', 'water'], lineup('caterpie')), [])
  const rebanded = timing.step()
  assert.equal(rebanded.same, true)
  assert.equal(rebanded.route, undefined)
  assert.deepEqual([rebanded.old?.beat, rebanded.now?.beat], [17.5, 17.5])
  for (let i = 1; i < MESH / STEP; i++) timing.step()
  assert.deepEqual(play(['metapod', 'water'], lineup('metapod')), ['evolve'])
  const evolved = timing.step()
  assert.equal(evolved.same, true)
  assert.equal(evolved.route, undefined)
  assert.deepEqual([evolved.old?.beat, evolved.now?.beat], [25.5, 25.5])
  assert.equal(evolved.now?.mix, 1)
  assert.notDeepEqual(evolved.old?.track.leadSound, evolved.now?.track.leadSound)
  for (let i = 0; i < 64 / STEP; i++) assert.equal(timing.step().now?.callback, undefined)
})

test('a genuine return recalls the current family voice once, including after restore', () => {
  const timing = new MusicTiming(pokemonTiming, 'game')
  const observer = new PokemonMusic()
  const lead = (types: string[], theme: string, fighting = false, seed = 'game') => {
    timing.follow(board(theme, fighting))
    for (const cue of observer.update({ music: { seed }, out: [], types: { 0: types } }, [{ seat: 0, id: 'player' }], pokemonTiming.tuneOf)) timing.cue(cue)
  }
  const play = (beats: number) => {
    for (let i = 0; i < beats / STEP; i++) assert.equal(timing.step().now?.callback, undefined)
  }
  lead(['caterpie'], 'caterpie')
  play(12)
  lead(['water'], 'water')
  play(36)
  lead(['metapod', 'water'], lineup('metapod'), true)
  play(12)
  timing.follow(board(lineup('metapod')))
  const recall = timing.step()
  assert.equal(recall.now?.callback?.kind, 'return')
  assert.equal(recall.now?.callback?.theme, 'metapod')
  assert.equal(recall.now?.callback?.offset, 0)
  assert.deepEqual(renderMedley(recall).sounds.filter(s => isLead(s.tone)).map(s => s.tone.slice(1, 4)), [[0, 0.5, 67]])

  const restored = new MusicTiming(pokemonTiming)
  restored.restore(JSON.parse(JSON.stringify(timing.save())))
  let remaining = 0
  for (let i = 0; i < 64 / STEP; i++) {
    const frame = timing.step(), reprise = restored.step()
    assert.deepEqual(reprise.now?.callback, frame.now?.callback)
    assert.deepEqual(renderMedley(reprise), renderMedley(frame))
    if (frame.now?.callback) remaining++
  }
  assert.equal(remaining, MESH / STEP - 1)

  lead(['fire'], 'fire')
  play(36)
  lead(['butterfree'], 'butterfree', true)
  play(12)
  lead(['butterfree'], 'butterfree', false, 'rematch')
  play(64)
})
