import assert from 'node:assert/strict'
import test from 'node:test'
import { MANA, trackNamed as mana } from '../client/src/manaThemes.ts'
import { renderMedley, type Tone, type Track } from '../client/src/music.ts'
import { vary } from '../client/src/musicVariation.ts'
import { trackNamed as pokemon, tuneOf as pokemonTune } from '../client/src/themes.ts'
import { BAR, MusicTiming, STEP } from '../shared/music.ts'
import { PILOT_SECTIONS, variation, type Variation } from '../shared/musicVariation.ts'

const pokemonStyle = { find: pokemon, tuneOf: pokemonTune }
const pilots = [
  { tune: 'fire', style: pokemonStyle, mixed: 'fire+water+grass>fire+metal', preview: false },
  { tune: 'blue', style: MANA, mixed: 'blue+black+green>blue+red+white', preview: false },
  { tune: 'grass', style: pokemonStyle, mixed: 'grass+water+fire>grass+metal', preview: true },
  { tune: 'white', style: MANA, mixed: 'white+blue+green>white+red+black', preview: true },
] as const
const leads = (tones: Tone[]) => tones.filter(([part]) => part === 'lead' || part === 'lead2' || part === 'leadB')
const notes = (tones: Tone[]) => leads(tones).map(([, at, beats, note]) => [at, beats, note])

test('pilot choices are locked at entry and retain only the last ending and return', () => {
  assert.equal(variation('match', 'water', 2, undefined, true), undefined)
  assert.equal(variation('match', 'water', 2, undefined, true, true), undefined)
  for (const { tune, preview } of pilots) {
    let previous: Variation | undefined, restored: Variation | undefined
    for (let i = 0; i < 160; i++) {
      const active = i >= 4
      const current = variation('match', tune, i, previous, active, preview)!
      const resumed = variation('match', tune, i, restored, active, preview)
      assert.deepEqual(resumed, current)
      if (i % 4 === 3) assert.notEqual(current.lastEnding, previous?.lastEnding)
      if (i % 4 === 0) assert.equal(current.arrangement, 'opening')
      if (i % 4 === 2) assert.equal(current.arrangement, i % 8 === 6 ? 'sparse' : 'light')
      if (previous) assert.ok(PILOT_SECTIONS[tune][previous.arrangement].successors.includes(current.arrangement))
      assert.equal(variation('match', tune, i, current, !active, preview), current)
      assert.ok(JSON.stringify(current).length < 130)
      previous = current
      restored = JSON.parse(JSON.stringify(current))
    }
  }
})

test('an initial cadence has two possible choices from the match seed', () => {
  for (const { tune, preview } of pilots) {
    const endings = new Set(Array.from({ length: 24 }, (_, i) => variation(String(i), tune, 3, undefined, false, preview)!.arrangement))
    assert.deepEqual(endings, new Set(['ending-rise', 'ending-fall']))
  }
})

for (const { tune, style, mixed, preview } of pilots) {
  test(`${tune} varies the selected section in both solo and mixed arrangements`, () => {
    for (const theme of [tune, mixed]) {
      const base = style.find(theme)!
      const metadata = PILOT_SECTIONS[tune]
      let previous: Variation | undefined
      const variants = new Map<Variation['arrangement'], ReturnType<typeof vary>>()
      for (let section = 0; section < 16; section++) {
        const decision = variation('match', tune, section, previous, section >= 4, preview)!
        previous = decision
        const track = vary(base, decision)
        const { arrangement } = decision
        assert.equal(track.len, base.len)
        assert.equal(track.band, base.band)
        assert.equal(track.calm, base.calm)
        assert.deepEqual(notes(track.idle), notes(track.combat))
        if (arrangement === 'opening' || arrangement === 'bridge') assert.equal(track, base)
        else assert.notEqual(track, base)
        if (variants.has(arrangement)) assert.equal(variants.get(arrangement), track)
        variants.set(arrangement, track)
        const beats = metadata[arrangement].beats, start = section % 4 * beats
        const outside = ([, at]: Tone) => at < start || at >= start + beats
        for (const mode of ['idle', 'combat'] as const) {
          assert.deepEqual(track[mode].filter(outside), base[mode].filter(outside))
          assert.deepEqual(track[mode].map(([, at]) => at), track[mode].map(([, at]) => at).sort((a, b) => a - b))
          const inside = track[mode].filter(tone => !outside(tone))
          const original = base[mode].filter(tone => !outside(tone))
          assert.ok(inside.length)
          for (const [, at, duration, pitch] of inside) {
            assert.ok(at + duration <= start + beats)
            assert.ok(Number.isFinite(pitch))
          }
          for (const part of metadata[arrangement].parts[mode]) assert.ok(inside.some(([voice]) => voice === part), part)
          if (arrangement === 'light' || arrangement === 'sparse') {
            assert.ok(inside.length < original.length)
            assert.deepEqual(notes(inside), notes(original))
          }
          if (preview && arrangement === 'sparse') {
            const roots = inside.filter(([part]) => part === 'bass' || part === 'bass2')
            assert.deepEqual(roots.map(tone => tone[1]), Array.from({ length: 8 }, (_, bar) => start + bar * BAR))
          }
          if (arrangement.startsWith('ending')) {
            assert.notDeepEqual(notes(inside), notes(original))
            assert.deepEqual(notes(inside).map(([at, beats, note]) => [at, beats, note % 12]),
              notes(original).map(([at, beats, note]) => [at, beats, note % 12]))
          }
        }
      }
      assert.ok(variants.get('sparse')!.combat.length < variants.get('light')!.combat.length)
      assert.notDeepEqual(notes(variants.get('ending-rise')!.combat), notes(variants.get('ending-fall')!.combat))
      if (preview) {
        const harmony = base.harmony!
        for (const arrangement of ['sparse', 'ending-rise', 'ending-fall'] as const) {
          const varied = variants.get(arrangement)!.harmony!
          const start = (arrangement === 'sparse' ? 2 : 3) * metadata[arrangement].beats / BAR
          assert.deepEqual(varied.map(bar => bar.chord), harmony.map(bar => bar.chord))
          for (const mode of ['idle', 'combat'] as const) {
            assert.notDeepEqual(varied.slice(start).map(bar => bar[mode]), harmony.slice(start).map(bar => bar[mode]))
          }
        }
      }
    }
  })
}

for (const { tune, style, mixed, preview } of pilots) {
  if (!preview) continue
  test(`${tune} keeps its original arrangement without the preview option`, () => {
    for (const theme of [tune, mixed]) {
      const board = { theme, heat: 1, fighting: true, attacks: 0, low: false }
      const timing: MusicTiming<Track> = new MusicTiming(style, 'preview opt-in fixture')
      const baseline: MusicTiming<Track> = new MusicTiming(style)
      timing.follow(board, true)
      baseline.follow(board, true)

      const steps = style.find(theme)!.len / STEP
      for (let i = 0; i < steps; i++) {
        const frame = timing.step()
        const original = baseline.step()
        const { track, ...score } = frame.now!
        const { track: originalTrack, ...originalScore } = original.now!
        assert.equal(score.variation, undefined)
        assert.equal(frame.second, original.second)
        assert.deepEqual(score, originalScore)
        if (score.offset === 0) assert.deepEqual(track, originalTrack)
      }
    }
  })
}

for (const { tune, style: baseStyle, mixed, preview } of pilots) {
  const style = preview ? { ...baseStyle, previewVariations: true } : baseStyle
  for (const theme of preview ? [tune, mixed] : [mixed]) {
    for (const fast of [false, true]) {
      test(`${theme} plays twenty minutes at ${fast ? 'combat' : 'calm'} tempo with a mid-section restore`, () => {
        const timing = new MusicTiming(style, 'long board fixture')
        const board = { theme, heat: fast ? 1 : 0, fighting: false, attacks: 0, low: false }
        timing.follow(board, true)

        const arrangements = new Set<Variation['arrangement']>()
        let elapsed = 0, lastBeat: number | undefined, lastEnding: string | undefined
        let restored: typeof timing | undefined
        let entered = false
        while (elapsed < 20 * 60) {
          if (elapsed > 600 && !restored && timing.medley.now!.beat % 32 === 17) {
            restored = new MusicTiming(style)
            restored.restore(JSON.parse(JSON.stringify(timing.save())))
          }
          const frame = timing.step()
          const score = frame.now!
          const { beat, variation: choice } = score
          elapsed += frame.second * STEP

          if (lastBeat !== undefined) assert.equal(beat, (lastBeat + STEP) % score.track.len)
          lastBeat = beat
          if (choice) {
            assert.equal(choice.section % 4, score.section)
            arrangements.add(choice.arrangement)
            if (score.offset === 0 && choice.arrangement.startsWith('ending')) {
              assert.notEqual(choice.arrangement, lastEnding)
              lastEnding = choice.arrangement
            }
          }
          if (fast && !entered && choice?.section === 0 && score.offset === 16) {
            timing.follow({ ...board, fighting: true })
            entered = true
          }
          if (restored) {
            const replay = restored.step()
            assert.equal(replay.now!.beat, beat)
            assert.equal(replay.second, frame.second)
            assert.equal(replay.now!.mix, score.mix)
            assert.deepEqual(replay.now!.variation, choice)
          }

          if (choice && (score.offset === 0 || score.offset === 0.5 || score.offset === 28 || score.offset === 30)) {
            const expected = vary(score.track, choice)
            const mode = score.mix < 0.5 ? 'idle' : 'combat'
            const sounding = renderMedley(frame).sounds.filter(sound => sound.mode === mode)
            assert.deepEqual(notes(sounding.map(sound => sound.tone)),
              notes(expected[mode].filter(([, at]) => at >= beat && at < beat + STEP)))
          }
        }
        assert.ok(restored)
        assert.equal(entered, fast)
        assert.deepEqual(arrangements, new Set([
          'opening', 'bridge', 'light', 'ending-rise', 'ending-fall', ...(fast ? ['sparse'] : []),
        ]))
      })
    }
  }
}
