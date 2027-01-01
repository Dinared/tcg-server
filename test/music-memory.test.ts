import assert from 'node:assert/strict'
import test from 'node:test'
import { tuneOf } from '../client/src/themes.ts'
import { PokemonMusic } from '../plugins/pokemon/music.ts'
import { MusicMemory, type MusicCue } from '../shared/musicMemory.ts'

function cue(memory: MusicMemory, seq: number, beat: number, kind: MusicCue['kind'], theme: string | null, seat = 0, game = 'match') {
  memory.observe({ game, seq, seat, kind, theme, tune: theme }, beat)
}

function returning(memory: MusicMemory) {
  cue(memory, 0, 0, 'lead', 'fire')
  cue(memory, 1, 8, 'lead', 'water')
  cue(memory, 2, 40, 'lead', 'fire')
}

test('public lead history distinguishes identical boards after a full section away', () => {
  const memory = new MusicMemory()
  returning(memory)
  const other = new MusicMemory()
  cue(other, 0, 0, 'lead', 'water')
  cue(other, 1, 40, 'lead', 'fire')
  assert.equal(other.poll(40, false), null)
  assert.equal(memory.poll(40, false)?.kind, 'return')

  const early = new MusicMemory()
  cue(early, 0, 0, 'lead', 'fire')
  cue(early, 1, 8, 'lead', 'water')
  cue(early, 2, 39.875, 'lead', 'fire')
  assert.equal(early.poll(40, false), null)
})

test('combat and playback delay callbacks and a departure discards a queued return', () => {
  const memory = new MusicMemory()
  returning(memory)
  assert.equal(memory.poll(40, true, 'fire'), null)
  assert.equal(memory.poll(41, false, 'water'), null)
  cue(memory, 3, 42, 'lead', 'grass')
  assert.equal(memory.poll(50, false, 'fire'), null)
})

test('restoring during a callback preserves both the section limit and event deduplication', () => {
  const memory = new MusicMemory()
  returning(memory)
  const queued = new MusicMemory()
  queued.restore(JSON.parse(JSON.stringify(memory.save())))
  const callback = memory.poll(40, false)
  assert.deepEqual(queued.poll(40, false), callback)
  assert.ok(callback)

  cue(memory, 3, 41, 'commander', 'red', 1)
  const restored = new MusicMemory()
  restored.restore(JSON.parse(JSON.stringify(memory.save())))
  cue(restored, 3, 41, 'evolve', 'grass', 1)
  assert.deepEqual(restored.save(), memory.save())
  assert.equal(restored.poll(42, false), null)
  assert.equal(restored.poll(64, false)?.kind, 'commander')
  assert.equal(restored.poll(96, false), null)
})

test('evolution develops the current motif and commander returns stay at the second entrance intensity', () => {
  const memory = new MusicMemory()
  cue(memory, 0, 5.5, 'lead', 'fire')
  cue(memory, 1, 6.25, 'evolve', 'fire')
  assert.deepEqual(memory.poll(6.25, false), { kind: 'evolve', seat: 0, theme: 'fire', tune: 'fire', intensity: 1 })
  assert.equal(memory.poll(6.375, false), null)
  cue(memory, 2, 32, 'commander', 'red', 1)
  cue(memory, 3, 64, 'commander', 'red', 1)
  assert.equal(memory.poll(64, false)?.intensity, 2)
  cue(memory, 4, 96, 'commander', 'red', 1)
  assert.equal(memory.poll(96, false)?.intensity, 2)
})

test('public Caterpie stages share one lead history and a saved return follows the current stage', () => {
  const observer = new PokemonMusic(), memory = new MusicMemory()
  const players = [{ id: 'a', seat: 0 }]
  const observe = (beat: number, types: string[], seed = 'match', hidden: number[] = []) => {
    const events = observer.update({ music: { seed }, types: { 0: types }, out: [], hidden }, players, tuneOf)
    for (const event of events) memory.observe(event, beat)
    return events.map(({ kind, theme, tune }) => [kind, theme, tune])
  }

  assert.deepEqual(observe(0, ['caterpie', 'water']), [['reset', null, null], ['lead', 'caterpie', 'caterpie']])
  assert.deepEqual(observe(10, ['caterpie', 'fire']), [])
  assert.deepEqual(observe(11.5, ['metapod', 'fire']), [['evolve', 'metapod', 'caterpie']])
  assert.equal(memory.poll(12, false, 'caterpie'), null)
  assert.deepEqual(observe(48, ['butterfree']), [['evolve', 'butterfree', 'caterpie']])
  assert.equal(memory.poll(48, false, 'caterpie'), null)

  // The hidden card cannot serve as the distinct lead required to earn a return.
  assert.deepEqual(observe(50, ['fire'], 'match', [0]), [['lead', null, null]])
  assert.deepEqual(observe(86, ['caterpie']), [['lead', 'caterpie', 'caterpie']])
  assert.equal(memory.poll(88, false, 'caterpie'), null)

  observe(90, ['water'])
  observe(124, ['metapod'])
  assert.equal(memory.poll(124, true, 'caterpie'), null)
  const saved = JSON.parse(JSON.stringify(memory.save()))
  const restored = new MusicMemory()
  restored.restore(saved)
  const revoice = observer.update({ music: { seed: 'match' }, types: { 0: ['butterfree', 'fire'] }, out: [] }, players, tuneOf)
  for (const event of revoice) {
    memory.observe(event, 125)
    restored.observe(event, 125)
  }
  const recall = { kind: 'return', seat: 0, theme: 'butterfree', tune: 'caterpie', intensity: 1 }
  for (const history of [memory, restored]) {
    assert.deepEqual(history.poll(128, false, 'caterpie'), recall)
    assert.equal(history.poll(160, false, 'caterpie'), null)
  }

  observe(161, ['water'])
  observe(196, ['caterpie'])
  observe(197, ['metapod'], 'rematch')
  assert.equal(memory.poll(200, false, 'caterpie'), null)
  assert.deepEqual(memory.save().seats[0].departures, [])
})

test('confirmed winners preempt queued returns and reprise their opening exactly once', () => {
  const memory = new MusicMemory()
  returning(memory)
  cue(memory, 3, 40, 'winner', 'grass')
  assert.deepEqual(memory.poll(40, true, 'water'), { kind: 'winner', seat: 0, theme: 'fire', tune: 'fire', intensity: 1 })
  cue(memory, 4, 42, 'winner', 'grass')
  assert.equal(memory.poll(42, false), null)
  assert.equal(memory.poll(64, false), null)
})

test('replacing a seat drops its own history and a rematch resets event numbering', () => {
  const memory = new MusicMemory()
  returning(memory)
  cue(memory, 3, 41, 'replace', null)
  assert.equal(memory.poll(41, false), null)
  cue(memory, 4, 42, 'lead', 'water')
  cue(memory, 5, 80, 'lead', 'fire')
  assert.equal(memory.poll(80, false), null)
  cue(memory, 6, 81, 'winner', 'fire')
  assert.equal(memory.poll(81, false)?.theme, 'water')

  cue(memory, 0, 0, 'reset', null, 0, 'rematch')
  cue(memory, 7, 82, 'winner', 'fire')
  cue(memory, 1, 0, 'lead', 'red', 0, 'rematch')
  cue(memory, 2, 1, 'winner', 'red', 0, 'rematch')
  assert.equal(memory.poll(1, false)?.theme, 'red')
})

test('a lead vacancy does not qualify as an intervening lead', () => {
  const memory = new MusicMemory()
  cue(memory, 0, 0, 'lead', 'fire')
  cue(memory, 1, 1, 'lead', null)
  cue(memory, 2, 40, 'lead', 'fire')
  assert.equal(memory.poll(40, false), null)

  cue(memory, 3, 41, 'lead', null)
  cue(memory, 4, 48, 'lead', 'water')
  cue(memory, 5, 73, 'lead', 'fire')
  assert.equal(memory.poll(73, false)?.kind, 'return')
})

test('callbacks wait for their seat even when another seat uses the same tune', () => {
  const memory = new MusicMemory()
  returning(memory)
  assert.equal(memory.poll(40, false, 'fire', 7, 1), null)
  assert.equal(memory.poll(41, false, 'fire', 7, null), null)
  assert.equal(memory.poll(42, false, 'fire', 7, 0)?.seat, 0)
  cue(memory, 3, 64, 'evolve', 'fire')
  assert.equal(memory.poll(64, false, 'fire', 7, 0), null)
  assert.equal(memory.poll(65, false, 'fire', 8, 0)?.kind, 'evolve')
})

test('a winner can close a section after its regular callback has played', () => {
  const memory = new MusicMemory()
  returning(memory)
  assert.equal(memory.poll(40, false)?.kind, 'return')
  cue(memory, 3, 41, 'winner', 'fire')
  assert.equal(memory.poll(41, false)?.kind, 'winner')
})

test('only the public cue fields affect saved decisions', () => {
  const histories = ['private hand A', 'private hand B'].map(hand => {
    const memory = new MusicMemory()
    const event = { game: 'match', seat: 0, seq: 0, kind: 'lead' as const, theme: 'fire', tune: 'fire', hand }
    memory.observe(event, 0)
    cue(memory, 1, 8, 'lead', 'water')
    cue(memory, 2, 40, 'lead', 'fire')
    return memory.save()
  })
  assert.deepEqual(histories[0], histories[1])
})
