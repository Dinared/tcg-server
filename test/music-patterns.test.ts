import assert from 'node:assert/strict'
import test from 'node:test'
import { MANA, themeFor as manaTeam } from '../client/src/manaThemes.ts'
import { HANDHELD, type Mode, type Track } from '../client/src/music.ts'
import { outgoingTrack, vary } from '../client/src/musicVariation.ts'
import { themeAgainst } from '../client/src/themes.ts'
import { BAR } from '../shared/harmony.ts'
import { PILOT_SECTIONS, type Variation } from '../shared/musicVariation.ts'

const tunes = Object.keys(PILOT_SECTIONS) as Variation['tune'][]
const modes = ['idle', 'combat'] as const
const opening: Pick<Variation, 'section' | 'arrangement'> = { section: 4, arrangement: 'opening' }
const bridge: Pick<Variation, 'section' | 'arrangement'> = { section: 5, arrangement: 'bridge' }

for (const tune of tunes) {
  const mana = ['blue', 'white', 'green', 'red', 'black', 'mana-colorless'].includes(tune)
  const theme = tune.endsWith('-colorless') ? 'colorless' : tune
  const style = mana ? MANA : HANDHELD
  const mixed = mana
    ? manaTeam([theme, ...['green', 'white', 'red'].filter(color => color !== theme).slice(0, 2)], ['blue', 'black'])
    : themeAgainst([theme, ...['water', 'lightning', 'fire'].filter(type => type !== theme).slice(0, 2)], ['metal', 'grass'])

  test(`${tune} varies opening and bridge accompaniment in solo and mixed playback`, () => {
    for (const name of [theme, mixed]) {
      const track = style.find(name)!
      assert.equal(track.variationTune ?? track.tune, tune)
      for (const section of [opening, bridge]) {
        const start = section.arrangement === 'opening' ? 0 : 32
        const within = (at: number) => at >= start && at < start + 32
        const choice = { tune, ...section }
        const offbeat = vary(track, { ...choice, pattern: 'offbeat' })
        const downbeat = vary(track, { ...choice, pattern: 'downbeat' })
        assert.equal(vary(track, choice), track)
        assert.equal(vary(track, { ...choice, section: choice.section + 40, pattern: 'offbeat' }), offbeat)
        for (const mode of modes) {
          assert.notDeepEqual(offbeat[mode], track[mode])
          assert.notDeepEqual(downbeat[mode], track[mode])
          assert.notDeepEqual(offbeat[mode], downbeat[mode])
          for (const variant of [offbeat, downbeat]) {
            assert.equal(variant[mode].length, track[mode].length)
            for (const [i, tone] of variant[mode].entries()) {
              const original = track[mode][i]
              const [part, at, , pitch] = tone
              assert.deepEqual([part, at, pitch], [original[0], original[1], original[3]])
              if (!within(at) || !['bass', 'bass2', 'harm', 'harm2', 'figure', 'k', 't', 's', 'r', 'h', 'o', 'c', 'drum', 'timpani', 'shake'].includes(part)) {
                assert.equal(tone, original)
              }
            }
          }
        }
      }
    }
  })
}

function barNotes(track: Track, beat: number, mode: Mode) {
  return track.harmony![beat / BAR][mode]
}

test('handoff harmony includes the current section and releases carried over from the previous section', () => {
  const grass = HANDHELD.find(themeAgainst(['grass', 'water', 'fire'], ['grass', 'metal']))!
  const white = MANA.find(manaTeam(['white', 'green', 'red'], ['blue']))!
  const tune = 'white'
  const pattern = 'downbeat'
  const boundaries = [
    { track: grass, at: 0, choice: { tune: 'grass', ...opening, pattern, lastEnding: 'ending-fall' },
      previous: { tune: 'grass', section: 3, arrangement: 'ending-fall' } },
    { track: white, at: 32, choice: { tune, ...bridge, pattern }, previous: { tune, ...opening, pattern } },
    { track: white, at: 64, choice: { tune, section: 6, arrangement: 'sparse', pattern }, previous: { tune, ...bridge, pattern } },
  ] satisfies { track: Track; at: number; choice: Variation; previous: Variation }[]

  for (const { track, at, choice, previous } of boundaries) {
    const currentTrack = vary(track, choice)
    const previousTrack = vary(track, previous)
    const outgoing = outgoingTrack(track, choice)
    assert.equal(outgoingTrack(track, { ...choice, section: choice.section + 40 }), outgoing)
    for (const mode of modes) {
      const previousNotes = barNotes(previousTrack, at, mode).filter(note => note.at < at)
      const currentNotes = barNotes(currentTrack, at, mode).filter(note => note.at >= at)
      if (mode === 'combat') assert.notDeepEqual(previousNotes, barNotes(track, at, mode).filter(note => note.at < at))
      assert.deepEqual(barNotes(outgoing, at, mode), [...previousNotes, ...currentNotes])
    }
  }
})
