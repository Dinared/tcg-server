import assert from 'node:assert/strict'
import test from 'node:test'
import { dress, NOW } from '../client/src/azulaSounds.ts'
import { THEMES as MANA, trackNamed as manaTrack } from '../client/src/manaThemes.ts'
import { NEUTRAL, OWN, THEMES, chordsOf, themeOf, trackNamed } from '../client/src/themes.ts'
import { BAR } from '../shared/music.ts'

test('both arrangers expose an entry and pitched envelopes for each bar of the loop', () => {
  const tracks = [
    ...[...Object.keys(THEMES), ...Object.keys(OWN), NEUTRAL].map(id => trackNamed(id)!),
    ...Object.keys(MANA).map(id => manaTrack(id)!),
  ]
  for (const track of tracks) {
    const bars = track.harmony!
    assert.equal(bars.length, track.len / BAR, track.tune)
    assert.equal(track.harmony, bars)
    for (const [i, bar] of bars.entries()) {
      assert.ok(bar.chord.length, `${track.tune} bar ${i}`)
      assert.ok(bar.chord.every(n => Number.isInteger(n) && n >= 0 && n < 12))
      for (const mode of ['idle', 'combat'] as const) {
        assert.ok(bar[mode].every(n => n.note > 23 && n.at < (i + 1) * BAR && n.end > n.at && n.release > 0))
      }
    }
  }
})

test('synth metadata uses the actual calm and combat accompaniment and wraps pad releases', () => {
  const track = trackNamed('fire+water>fire+metal')!
  const calm = trackNamed('fire+water')!, combat = trackNamed('fire+metal')!
  const first = track.harmony![0]
  const fire = themeOf('fire')!
  assert.deepEqual(first.chord, chordsOf(fire, fire.a)[0].slice(0, 3).map(n => n % 12))
  assert.deepEqual(first.idle, calm.harmony![0].idle)
  assert.deepEqual(first.combat, combat.harmony![0].combat)
  assert.ok(first.idle.some(n => n.at === -BAR && n.end === 0 && n.release === 0.7))
  assert.equal(first.safe, true)
})

test('character voicings include pickup holds and a guest contributes the fitted pitches', () => {
  const azula = manaTrack('azula')!
  const pickup = azula.combat.find(([part, at]) => part === 'lead' && at === 23.5)!
  assert.equal(azula.harmony![6].safe, false)
  assert.ok(azula.harmony![6].combat.some(n => n.note === pickup[3] - 12 && n.at === pickup[1] && n.end === pickup[1] + pickup[2]))

  const mixed = manaTrack('white>white+azula')!
  const coil = mixed.combat.find(([part]) => part === 'coil')!
  const bar = mixed.harmony![Math.floor(coil[1] / BAR)]
  assert.ok(bar.combat.some(n => n.note === coil[3] && n.at === coil[1] && n.end === coil[1] + coil[2] * 0.82 && n.release === 0.65 * 1.3))

  const dressed = dress(azula, { ...NOW, snake: 'erhu', layers: ['kit'] })
  const bow = dressed.idle.find(([part]) => part === 'bow')!
  assert.ok(dressed.harmony![Math.floor(bow[1] / BAR)].idle.some(n => n.note === bow[3] && n.at === bow[1] && n.end === bow[1] + bow[2] && n.release === 0.22 * 1.3))
  assert.ok(dressed.harmony!.every(bar => bar.combat.every(n => n.note > 23)))
})
