import assert from 'node:assert/strict'
import test from 'node:test'
import { MANA, ozaiMotif } from '../client/src/manaThemes.ts'
import { renderMedley, type Track } from '../client/src/music.ts'
import { MESH, MusicTiming, STEP } from '../shared/music.ts'

const modes = ['idle', 'combat'] as const
const horn = (track: Track, mode: typeof modes[number]) => track[mode]
  .filter(([part]) => part === 'lead' || part === 'leadB')
  .map(([, at, beats, note]) => [at, beats, note])

test('Ozai keeps the same fanfare, exposed court oath and final procession in each lineup', () => {
  const solo = MANA.find('ozai')!
  const expected = [[0, 1.45, 52], [1.75, 0.22, 59], [2, 1.25, 60], [3.5, 0.42, 59], [4, 1.75, 64]]
  for (const id of ['ozai', 'ozai+white', 'ozai+azula>ozai+black']) {
    const baseline = MANA.find(id)!
    const track = ozaiMotif(baseline)
    assert.equal(track.len, 128)
    for (const mode of modes) {
      assert.deepEqual(horn(track, mode), horn(solo, 'idle'), id)
      assert.deepEqual(horn(track, mode).slice(0, 5), expected, id)
      const court = track[mode].filter(([, at]) => at >= 64 && at < 80)
      assert.equal(court.filter(([part]) => part === 'voices').length, 8, id)
      assert.ok(court.every(([part]) => !['drum', 'timpani', 'pursuit', 'lead', 'leadB'].includes(part)), id)
      assert.ok(track[mode].some(([part, at]) => part === 'drum' && at >= 96), id)
      const last = track[mode].find(([part, at]) => part === 'voices' && at === 124)!
      const before = baseline[mode].find(([part, at]) => part === 'voices' && at === 124)!
      assert.equal(last[3], before[3] + 12)
    }
    assert.deepEqual(track.harmony?.map(bar => bar.chord), baseline.harmony?.map(bar => bar.chord))
  }
  const guest = MANA.find('white+ozai')!
  assert.equal(ozaiMotif(guest), guest)
})

const board = (theme: string, fighting = false) => ({ theme, seat: 0, attacks: 0, heat: 0.5, fighting, low: false })

test('seeded Ozai playback keeps its place when combat adds a different lineup', () => {
  const timing = new MusicTiming(MANA, 'game')
  timing.follow(board('ozai'), true)
  for (let i = 0; i < (MESH + 66) / STEP; i++) timing.step()
  const beat = timing.save().medley.now?.beat
  timing.follow(board('ozai+white>ozai+black', true), true)
  const frame = timing.step().now!
  assert.equal(frame.beat, beat)
  assert.equal(frame.callback, undefined)
  assert.equal(frame.track.tune, 'ozai')
  assert.ok(frame.track.combat.every(([part, at]) => part !== 'drum' || at < 64 || at >= 80))
  const original = new MusicTiming(MANA)
  original.follow(board('ozai+white>ozai+black'), true)
  assert.equal(original.step().now?.track, MANA.find('ozai+white>ozai+black'))
})

test('a genuine Ozai return recalls the opening once across a save and clears for a rematch', () => {
  const timing = new MusicTiming(MANA, 'game')
  const cue = (theme: string, seq: number, fighting = false) => {
    timing.follow(board(theme, fighting), true)
    timing.cue({ kind: 'lead', game: 'game', seq, seat: 0, theme, tune: MANA.tuneOf(theme) })
  }
  const play = (beats: number) => {
    for (let i = 0; i < beats / STEP; i++) assert.equal(timing.step().now?.callback, undefined)
  }
  cue('ozai', 1)
  play(12)
  cue('blue', 2)
  play(36)
  cue('ozai+white>ozai+black', 3, true)
  play(12)
  timing.follow(board('ozai+white>ozai+black'))
  const frame = timing.step()
  assert.equal(frame.now?.callback?.kind, 'return')
  assert.ok(renderMedley(frame).sounds.some(({ tone }) => tone[0] === 'lead' && tone[1] === 0 && tone[3] === 52))
  const restored = new MusicTiming(MANA)
  restored.restore(JSON.parse(JSON.stringify(timing.save())))
  for (let i = 1; i < MESH / STEP; i++) {
    const a = timing.step(), b = restored.step()
    assert.deepEqual(b.now?.callback, a.now?.callback)
    assert.deepEqual(renderMedley(b).sounds, renderMedley(a).sounds)
  }
  play(8)
  timing.cue({ kind: 'reset', game: 'rematch', seq: 1, seat: 0, theme: null, tune: null })
  timing.cue({ kind: 'lead', game: 'rematch', seq: 2, seat: 0, theme: 'ozai', tune: 'ozai' })
  play(16)
})
