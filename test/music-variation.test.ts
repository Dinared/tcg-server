import assert from 'node:assert/strict'
import test from 'node:test'
import { MANA } from '../client/src/manaThemes.ts'
import { HANDHELD, renderMedley, type Tone } from '../client/src/music.ts'
import {
  blackTeam, darknessTeam, dragonTeam, fairyTeam, fightingTeam, lightningTeam, manaColorlessTeam, metalTeam, pokemonColorlessTeam, psychicTeam, redTeam, reviewStyles,
} from '../client/src/musicReviewScenarios.ts'
import { vary } from '../client/src/musicVariation.ts'
import { BAR, MusicTiming, STEP } from '../shared/music.ts'
import { PILOT_SECTIONS, variation, type Variation } from '../shared/musicVariation.ts'

const pilots = ([
  { tune: 'fire', style: HANDHELD, mixed: 'fire+water+grass>fire+metal' },
  { tune: 'blue', style: MANA, mixed: 'blue+black+green>blue+red+white' },
  { tune: 'grass', style: HANDHELD, mixed: 'grass+water+fire>grass+metal' },
  { tune: 'white', style: MANA, mixed: 'white+blue+green>white+red+black' },
  { tune: 'water', style: HANDHELD, mixed: 'water+grass+lightning>water+metal' },
  { tune: 'green', style: MANA, mixed: 'green+white+blue>green+red+black' },
  { tune: 'lightning', style: HANDHELD, mixed: lightningTeam },
  { tune: 'red', style: MANA, mixed: redTeam },
  { tune: 'psychic', style: HANDHELD, mixed: psychicTeam },
  { tune: 'black', style: MANA, mixed: blackTeam },
  { tune: 'pokemon-colorless', solo: 'colorless', style: reviewStyles.pokemon, mixed: pokemonColorlessTeam },
  { tune: 'mana-colorless', solo: 'colorless', style: reviewStyles.mana, mixed: manaColorlessTeam },
  { tune: 'fighting', style: HANDHELD, mixed: fightingTeam },
  { tune: 'darkness', style: HANDHELD, mixed: darknessTeam },
  { tune: 'metal', style: HANDHELD, mixed: metalTeam },
  { tune: 'fairy', style: HANDHELD, mixed: fairyTeam },
  { tune: 'dragon', style: reviewStyles.pokemon, mixed: dragonTeam },
] as const).map(profile => ({ ...profile, solo: 'solo' in profile ? profile.solo : profile.tune }))
const leads = (tones: Tone[]) => tones.filter(([part]) => part === 'lead' || part === 'lead2' || part === 'leadB')
const notes = (tones: Tone[]) => leads(tones).map(([, at, beats, note]) => [at, beats, note])

test('pilot choices are locked at entry and retain only the last ending and return', () => {
  assert.equal(variation('match', 'unsupported-tune', 2, undefined, true), undefined)
  for (const { tune } of pilots) {
    let previous: Variation | undefined, restored: Variation | undefined
    for (let i = 0; i < 160; i++) {
      const active = i >= 4
      const current = variation('match', tune, i, previous, active)!
      const resumed = variation('match', tune, i, restored, active)
      assert.deepEqual(resumed, current)
      if (i % 4 === 3) assert.notEqual(current.lastEnding, previous?.lastEnding)
      if (i % 4 === 0) assert.equal(current.arrangement, 'opening')
      if (i % 4 === 2) assert.equal(current.arrangement, i % 8 === 6 ? 'sparse' : 'light')
      if (previous) assert.ok(PILOT_SECTIONS[tune][previous.arrangement].successors.includes(current.arrangement))
      assert.equal(variation('match', tune, i, current, !active), current)
      const { pattern, ...form } = current
      assert.ok(JSON.stringify(form).length < 130)
      assert.ok(JSON.stringify(current).length < 152)
      if (i % 4) assert.equal(pattern, previous?.pattern)
      else if (i % 12 === 0) assert.equal(pattern, undefined)
      else {
        assert.ok(pattern === 'offbeat' || pattern === 'downbeat')
        assert.notEqual(pattern, previous?.pattern)
      }
      previous = current
      restored = JSON.parse(JSON.stringify(current))
    }
  }
})

test('the seed orders both later backings independently of public activity', () => {
  for (const { tune } of pilots) {
    const first = new Set<Variation['pattern']>()
    for (let i = 0; i < 24; i++) {
      const seed = String(i)
      const choice = variation(seed, tune, 4, undefined, false)!
      first.add(choice.pattern)
      const busy = variation(seed, tune, 3, variation(seed, tune, 2, undefined, true), true)
      assert.equal(variation(seed, tune, 4, busy, true)?.pattern, choice.pattern)
      assert.notEqual(variation(seed, tune, 8, undefined, false)?.pattern, choice.pattern)
    }
    assert.deepEqual(first, new Set(['offbeat', 'downbeat']))
  }
})

test('an initial cadence has two possible choices from the match seed', () => {
  for (const { tune } of pilots) {
    const endings = new Set(Array.from({ length: 24 }, (_, i) => variation(String(i), tune, 3, undefined, false)!.arrangement))
    assert.deepEqual(endings, new Set(['ending-rise', 'ending-fall']))
  }
})

for (const { tune, solo, style, mixed } of pilots) {
  test(`${tune} varies the selected section in both solo and mixed arrangements`, () => {
    const soloTrack = style.find(solo)!
    for (const theme of [solo, mixed]) {
      const base = style.find(theme)!
      if (solo === 'colorless') {
        assert.equal(base.tune, solo)
        assert.equal(base.variationTune, tune)
      }
      const metadata = PILOT_SECTIONS[tune]
      let previous: Variation | undefined
      const variants = new Map<string, ReturnType<typeof vary>>()
      for (let section = 0; section < 16; section++) {
        const decision = variation('match', tune, section, previous, section >= 4)!
        previous = decision
        const track = vary(base, decision)
        const { arrangement } = decision
        assert.equal(track.len, base.len)
        assert.equal(track.band, base.band)
        assert.equal(track.calm, base.calm)
        assert.deepEqual(notes(track.idle), notes(track.combat))
        assert.deepEqual(notes(track.combat), notes(vary(soloTrack, decision).combat))
        const backing = arrangement === 'opening' || arrangement === 'bridge'
        if (backing && !decision.pattern) assert.equal(track, base)
        else assert.notEqual(track, base)
        const key = backing && decision.pattern ? arrangement + decision.pattern : arrangement
        if (variants.has(key)) assert.equal(variants.get(key), track)
        variants.set(key, track)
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
          if (tune === 'water' && (arrangement === 'light' || arrangement === 'sparse')) {
            const ripples = inside.filter(([part]) => part === 'harm' || part === 'harm2')
            assert.ok(ripples.length)
            for (const [, at] of ripples) {
              if (arrangement === 'light') assert.ok([0, 1.5, 3].includes((at - start) % BAR))
              else assert.ok([6, 6.5].includes((at - start) % (2 * BAR)))
            }
          }
          if (tune === 'green' && arrangement === 'light') {
            const figures = inside.filter(([part]) => part === 'figure')
            assert.ok(figures.some(([, at]) => at % 1 !== 0))
            assert.ok(figures.every(([, , duration]) => duration <= 0.3))
          }
          if (tune === 'green' && arrangement === 'sparse') {
            const answers = inside.filter(([part]) => part === 'motif')
            assert.ok(answers.length)
            assert.ok(answers.every(([, at]) => (at - start) % (2 * BAR) >= 6))
          }
          if (tune === 'lightning' && arrangement === 'light') {
            const replies = inside.filter(([part]) => part === 'harm' || part === 'harm2')
            assert.ok(replies.some(([, at]) => (at - start) % BAR === 3.5))
            assert.ok(replies.every(([, at, duration]) =>
              [1, 3, 3.5].includes((at - start) % BAR) && duration <= 0.25))
          }
          if (tune === 'lightning' && arrangement === 'sparse') {
            assert.deepEqual(inside.filter(([part]) => part === 'k').map(([, at]) => at),
              Array.from({ length: 4 }, (_, pair) => start + pair * 2 * BAR))
          }
          if (tune === 'red' && arrangement === 'light') {
            const strokes = inside.filter(([part]) => part === 'figure')
            assert.ok(strokes.length)
            assert.ok(strokes.every(([, at, duration]) =>
              [0.75, 2.5, 3.5].includes((at - start) % BAR) && duration <= 0.25))
          }
          if (tune === 'red' && arrangement === 'sparse') {
            const calls = inside.filter(([part]) => part === 'motif')
            assert.ok(calls.length)
            assert.ok(calls.every(([, at]) => (at - start) % (2 * BAR) >= 6))
          }
          if (tune === 'psychic' && (arrangement === 'light' || arrangement === 'sparse')) {
            const replies = inside.filter(([part]) => part === 'harm' || part === 'harm2')
            const light = arrangement === 'light'
            const replyBeats = light
              ? Array.from({ length: 8 }, (_, bar) => bar * BAR + (bar % 2 === 0 ? 1 : 3))
              : Array.from({ length: 4 }, (_, pair) => pair * 2 * BAR + 7)
            assert.deepEqual(replies.map(([, at]) => at - start), replyBeats)
            const selected = original.filter(([part, at]) =>
              (part === 'harm' || part === 'harm2') && replyBeats.includes(at - start))
            assert.deepEqual(replies.map(([, , , note]) => note), selected.map(([, , , note]) => note + (light ? 0 : 12)))
          }
          if (tune === 'black' && arrangement === 'light') {
            const figures = inside.filter(([part]) => part === 'figure')
            const selected = original.filter(([part, at]) => {
              const beat = (at - start) % BAR
              return part === 'figure' && (beat === 0 || beat >= 2 && beat <= 2.5)
            })
            assert.ok(selected.some(([, at]) => (at - start) % BAR >= 2))
            assert.deepEqual(figures.map(([, at, , note]) => [at, note]), selected.map(([, at, , note]) =>
              [at, note + ((at - start) % BAR === 0 ? 0 : 12)]))
          }
          if (tune === 'black' && arrangement === 'sparse') {
            assert.deepEqual(new Set(inside.map(([part]) => part)), new Set(['lead', 'pad', 'bass']))
          }
          if (tune === 'pokemon-colorless' && arrangement === 'light') {
            const isReply = ([part]: Tone) => part === 'harm' || part === 'harm2'
            const replies = inside.filter(isReply)
            const selected = original.filter(tone => {
              const beat = (tone[1] - start) % BAR
              return isReply(tone) && (beat % 1 === 0.5 || mode === 'idle' && (beat === 1 || beat === 3))
            })
            if (mode === 'combat') assert.ok(replies.length)
            assert.deepEqual(replies.map(([, at, , note]) => [at, note]), selected.map(([, at, , note]) => [at, note]))
            const bass = inside.filter(([part]) => part === 'bass' || part === 'bass2')
            assert.ok(bass.every(([, at]) => (at - start) % 2 === 0))
          }
          if (tune === 'pokemon-colorless' && arrangement === 'sparse') {
            const kicks = inside.filter(([part]) => part === 'k')
            assert.deepEqual(kicks.map(([, at]) => at - start), Array.from({ length: 4 }, (_, pair) => pair * 2 * BAR))
            assert.ok(inside.every(([part]) => ['lead', 'lead2', 'leadB', 'pad', 'bass', 'bass2', 'k'].includes(part)))
          }
          if (tune === 'mana-colorless' && arrangement === 'light') {
            const ticks = inside.filter(([part]) => part === 'figure')
            assert.ok(ticks.length)
            assert.ok(ticks.every(([, at, duration]) => (at - start) % 2 < 1 && duration <= 0.25))
          }
          if (tune === 'mana-colorless' && arrangement === 'sparse') {
            const ticks = inside.filter(([part]) => part === 'figure')
            assert.deepEqual(ticks.map(([, at]) => at - start), Array.from({ length: 4 }, (_, pair) => pair * 2 * BAR))
            const source = original.filter(([part, at]) => part === 'figure' && (at - start) % (2 * BAR) === 0)
            assert.deepEqual(ticks.map(([, , , note]) => note), source.map(([, , , note]) => note + 12))
          }
          if (tune === 'fighting' && arrangement === 'light') {
            const replies = inside.filter(([part]) => part === 'harm' || part === 'harm2')
            assert.ok(replies.length)
            assert.ok(replies.every(([, at, duration]) =>
              [0, 1, 2, 2.75].includes((at - start) % BAR) && duration <= 0.25))
            const bass = inside.filter(([part]) => part === 'bass' || part === 'bass2')
            assert.ok(bass.every(([, at, duration]) => (at - start) % 2 === 0 && duration === 0.35))
          }
          if (tune === 'fighting' && arrangement === 'sparse') {
            const kicks = inside.filter(([part]) => part === 'k')
            assert.deepEqual(kicks.map(([, at]) => at - start),
              Array.from({ length: 4 }, (_, pair) => (pair * 2 + 1) * BAR))
            assert.ok(inside.every(([part]) => ['lead', 'lead2', 'pad', 'bass', 'bass2', 'k'].includes(part)))
          }
          if (tune === 'darkness' && (arrangement === 'light' || arrangement === 'ending-rise')) {
            const first = arrangement === 'light' ? start : start + 6 * BAR
            const reply = ([part, at]: Tone) => at >= first && (part === 'harm' || part === 'harm2')
            const replies = inside.filter(reply)
            const selected = original.filter(tone => reply(tone) && [1, 7].includes((tone[1] - first) % (2 * BAR)))
            assert.equal(replies.length, arrangement === 'light' ? 8 : 2)
            assert.deepEqual(replies.map(([, at, , note]) => [at, note]), selected.map(([, at, , note]) =>
              [at, note + ((at - first) % (2 * BAR) === 7 ? 12 : 0)]))
          }
          if (tune === 'darkness' && arrangement === 'light') {
            const bass = inside.filter(([part]) => part === 'bass' || part === 'bass2')
            assert.ok(bass.length)
            assert.ok(bass.every(([, at]) => (at - start) % 2 === 0))
          }
          if (tune === 'darkness' && arrangement === 'sparse') {
            assert.deepEqual(new Set(inside.map(([part]) => part)),
              new Set(mode === 'idle' ? ['lead2', 'pad', 'bass2'] : ['lead', 'bass']))
          }
          if (tune === 'metal' && (arrangement === 'light' || arrangement === 'ending-rise')) {
            const first = arrangement === 'light' ? start : start + 6 * BAR
            const light = arrangement === 'light'
            const shapedParts = ['harm', 'harm2', 'k', 's', 'r', 'h', 't', 'o', 'c', ...(light ? ['bass', 'bass2'] : [])]
            const isPulse = ([part, at]: Tone) => at >= first && shapedParts.includes(part)
            const pulses = inside.filter(isPulse)
            const accented = original.filter(tone => isPulse(tone) && [0, 1.5, 3].includes((tone[1] - first) % BAR))
            assert.ok(pulses.length)
            assert.deepEqual(pulses.map(([part, at]) => [part, at]), accented.map(([part, at]) => [part, at]))
            if (light) {
              const bass = pulses.filter(([part]) => part === 'bass' || part === 'bass2')
              assert.ok(bass.length)
              assert.ok(bass.every(([, , duration]) => duration <= 0.22))
              assert.ok(inside.every(([part]) => part !== 'extra'))
            }
          }
          if (tune === 'metal' && arrangement === 'sparse') {
            const reply = ([part]: Tone) => part === 'harm' || part === 'harm2'
            const replies = inside.filter(reply)
            assert.deepEqual(replies.map(([, at]) => at - start), Array.from({ length: 4 }, (_, pair) => pair * 2 * BAR + 7))
            const selected = original.filter(tone => reply(tone) && (tone[1] - start) % (2 * BAR) === 7)
            assert.deepEqual(replies.map(([, , , note]) => note), selected.map(([, , , note]) => note + 12))
            assert.ok(replies.every(([, , duration]) => duration < 0.5))
            assert.ok(inside.every(([part]) => ['lead', 'lead2', 'pad', 'bass', 'bass2', 'harm', 'harm2'].includes(part)))
          }
          if (tune === 'fairy' && (arrangement === 'light' || arrangement === 'ending-rise')) {
            const first = arrangement === 'light' ? start : start + 6 * BAR
            const isChime = ([part, at]: Tone) => at >= first && (part === 'harm' || part === 'harm2')
            const chimes = inside.filter(isChime)
            const selected = original.filter(tone => isChime(tone) && [1, 3].includes((tone[1] - start) % BAR))
            assert.ok(chimes.length)
            assert.deepEqual(chimes.map(([, at, duration, note]) => [at, duration, note]), selected.map(([, at, duration, note]) =>
              [at, Math.min(duration, 0.32), note + 12]))
            if (arrangement === 'light') {
              assert.deepEqual(leads(inside).map(([, , , , loud]) => loud), leads(original).map(([, , , note, loud]) =>
                loud * (note % 12 === 11 ? 1.04 : 0.88)))
            }
          }
          if (tune === 'fairy' && arrangement === 'sparse') {
            assert.deepEqual(new Set(inside.map(([part]) => part)),
              new Set(mode === 'idle' ? ['lead2', 'pad', 'bass2'] : ['lead', 'bass']))
          }
          if (tune === 'dragon' && (arrangement === 'light' || arrangement === 'sparse' || arrangement === 'ending-rise')) {
            const first = arrangement === 'ending-rise' ? start + 6 * BAR : start
            const isReply = ([part, at]: Tone) => at >= first && (part === 'harm' || part === 'harm2')
            const replies = inside.filter(isReply)
            const pairs = arrangement === 'ending-rise' ? [24] : [0, 8, 16, 24]
            const replyBeats = pairs.flatMap(at =>
              (arrangement === 'sparse' ? [7] : [1, 3, 7]).map(beat => start + at + beat))
            assert.deepEqual(replies.map(([, at]) => at), replyBeats)
            const selected = original.filter(tone => isReply(tone) && replyBeats.includes(tone[1]))
            assert.deepEqual(replies.map(([, at, duration, note]) => [at, duration, note]),
              selected.map(([, at, duration, note]) =>
                (at - start) % (2 * BAR) === 7 ? [at, 0.52, note + 12] : [at, Math.min(duration, 0.22), note - 12]))
            if (arrangement === 'light') {
              const bass = inside.filter(([part]) => part === 'bass' || part === 'bass2')
              assert.deepEqual(bass.map(([, at]) => at - start), Array.from({ length: 16 }, (_, i) =>
                Math.floor(i / 2) * BAR + (i % 2) * 1.5))
              assert.ok(bass.every(([, , duration]) => duration <= 0.26))
              assert.ok(inside.every(([part]) => part !== 'extra'))
              const kicks = inside.filter(([part]) => part === 'k')
              assert.deepEqual(kicks.map(([, at]) => at - start), Array.from({ length: 8 }, (_, bar) => bar * BAR))
              const hats = inside.filter(([part]) => part === 'h')
              assert.ok(hats.every(([, at]) => (at - start) % (2 * BAR) === 7))
            }
            if (arrangement === 'sparse') {
              assert.deepEqual(new Set(inside.map(([part]) => part)),
                new Set(mode === 'idle' ? ['lead2', 'pad', 'bass2', 'harm2'] : ['lead', 'bass', 'harm']))
            }
          }
          if (arrangement === 'sparse') {
            const roots = inside.filter(([part]) => part === 'bass' || part === 'bass2')
            if (tune === 'fighting') assert.ok(roots.every(([, , duration]) => duration === 1.25))
            if (tune === 'darkness') assert.ok(roots.every(([, , duration]) => duration === 0.75))
            if (tune === 'metal' || tune === 'fairy' || tune === 'dragon') assert.ok(roots.every(([, , duration]) => duration === 2.75))
            const spacing = tune === 'black' || tune === 'metal' ? 2 : 1
            assert.deepEqual(roots.map(tone => tone[1]), Array.from({ length: 8 / spacing }, (_, bar) => start + bar * spacing * BAR))
          }
          if (arrangement.startsWith('ending')) {
            const actualNotes = notes(inside), originalNotes = notes(original)
            assert.notDeepEqual(actualNotes, originalNotes)
            assert.deepEqual(actualNotes.map(([at, beats, note]) => [at, beats, note % 12]),
              originalNotes.map(([at, beats, note]) => [at, beats, note % 12]))
            if (tune === 'lightning' || tune === 'red') {
              const octave = arrangement === 'ending-rise' ? 12 : -12
              assert.ok(actualNotes.every(([, , note], index) =>
                [0, octave].includes(note - originalNotes[index][2])))
            }
            if (tune === 'fighting' || tune === 'darkness') {
              const rise = arrangement === 'ending-rise'
              const shiftFrom = rise ? 30 : 29.5
              assert.deepEqual(actualNotes, originalNotes.map(([at, beats, note]) =>
                [at, beats, note + (at - start >= shiftFrom ? (rise ? 12 : -12) : 0)]))
              const finalBar = inside.filter(([, at]) => at >= start + 28)
              if (rise && tune === 'darkness') {
                const last = finalBar.filter(([, at]) => at >= start + 30)
                assert.ok(last.every(([part]) => !['k', 's', 'r', 'h', 't'].includes(part)))
              }
              if (!rise) {
                const bass = mode === 'idle' ? 'bass2' : 'bass'
                assert.deepEqual(new Set(finalBar.map(([part]) => part)),
                  new Set(mode === 'idle' ? ['lead2', 'pad', bass] : ['lead', bass]))
                assert.deepEqual(finalBar.filter(([part]) => part === bass).map(([, at, duration]) => [at - start, duration]),
                  [[7 * BAR, tune === 'darkness' ? 3.25 : 3]])
              }
            }
            if (tune === 'metal') {
              const rise = arrangement === 'ending-rise'
              const shiftFrom = (rise ? 7.5 : 7) * BAR
              assert.deepEqual(actualNotes, originalNotes.map(([at, beats, note]) =>
                [at, beats, note + (at - start >= shiftFrom ? (rise ? 12 : -12) : 0)]))
              if (!rise) {
                const finalBar = inside.filter(([, at]) => at >= start + 7 * BAR)
                const bass = mode === 'idle' ? 'bass2' : 'bass'
                assert.deepEqual(new Set(finalBar.map(([part]) => part)),
                  new Set(mode === 'idle' ? ['lead2', 'pad', bass] : ['lead', bass]))
                assert.deepEqual(finalBar.filter(([part]) => part === bass).map(([, at, duration]) => [at - start, duration]),
                  [[7 * BAR, 3.5]])
              }
            }
            if (tune === 'fairy') {
              const rise = arrangement === 'ending-rise'
              const shiftFrom = rise ? 30 : 27
              assert.deepEqual(actualNotes, originalNotes.map(([at, duration, note]) =>
                [at, duration, note + (at - start >= shiftFrom ? (rise ? 12 : -12) : 0)]))
              assert.ok(actualNotes.some(([at, , note]) => at - start === 27 && note % 12 === 11))
              if (!rise) {
                const finalBar = inside.filter(([, at]) => at >= start + 7 * BAR)
                const bass = mode === 'idle' ? 'bass2' : 'bass'
                assert.deepEqual(new Set(finalBar.map(([part]) => part)),
                  new Set(mode === 'idle' ? ['lead2', 'pad', bass] : ['lead', bass]))
                assert.deepEqual(finalBar.filter(([part]) => part === bass).map(([, at, duration]) => [at - start, duration]),
                  [[7 * BAR, 3.5]])
              }
            }
            if (tune === 'dragon') {
              const rise = arrangement === 'ending-rise'
              const finalBar = inside.filter(([, at]) => at >= start + 7 * BAR)
              assert.deepEqual(actualNotes, originalNotes.map(([at, duration, note]) =>
                [at, duration, note + (at - start >= (rise ? 30 : 29.5) ? (rise ? 12 : -12) : 0)]))
              if (rise && mode === 'combat') {
                const roll = finalBar.filter(([part]) => part === 't')
                assert.deepEqual(roll.map(([, at]) => at - start), [31.25, 31.5, 31.75])
              }
              if (!rise) {
                const bass = mode === 'idle' ? 'bass2' : 'bass'
                assert.deepEqual(new Set(finalBar.map(([part]) => part)),
                  new Set(mode === 'idle' ? ['lead2', 'pad', bass] : ['lead', bass]))
                assert.deepEqual(finalBar.filter(([part]) => part === bass).map(([, at, duration]) => [at - start, duration]),
                  [[7 * BAR, 3.5]])
              }
            }
            if (['psychic', 'black', 'pokemon-colorless', 'mana-colorless'].includes(tune)) {
              const rise = arrangement === 'ending-rise'
              const shiftFrom = rise && (tune === 'psychic' || tune === 'pokemon-colorless') ? 30 : 28
              assert.deepEqual(actualNotes, originalNotes.map(([at, beats, note]) =>
                [at, beats, note + (at - start >= shiftFrom ? (rise ? 12 : -12) : 0)]))
              if (!rise && (tune === 'black' || tune === 'mana-colorless')) {
                const finalParts = inside.filter(([, at]) => at >= start + shiftFrom).map(([part]) => part)
                assert.deepEqual(new Set(finalParts), new Set(['lead', 'pad', 'bass']))
              }
            }
          }
        }
      }
      assert.ok(variants.get('sparse')!.combat.length < variants.get('light')!.combat.length)
      assert.notDeepEqual(notes(variants.get('ending-rise')!.combat), notes(variants.get('ending-fall')!.combat))
      const harmony = base.harmony!
      for (const arrangement of ['light', 'sparse', 'ending-rise', 'ending-fall'] as const) {
        const varied = variants.get(arrangement)!.harmony!
        assert.notEqual(varied, harmony)
        assert.deepEqual(varied.map(bar => bar.chord), harmony.map(bar => bar.chord))
        if (arrangement === 'light') continue
        const start = (arrangement === 'sparse' ? 2 : 3) * metadata[arrangement].beats / BAR
        for (const mode of ['idle', 'combat'] as const) {
          assert.notDeepEqual(varied.slice(start).map(bar => bar[mode]), harmony.slice(start).map(bar => bar[mode]))
        }
      }
    }
  })
}

for (const { tune, solo, style, mixed } of pilots) {
  test(`${tune} uses the original arrangement in unseeded playback`, () => {
    for (const theme of [solo, mixed]) {
      const track = style.find(theme)!
      const timing = new MusicTiming(style)
      timing.follow({ theme, heat: 1, fighting: true, attacks: 0, low: false }, true)
      assert.equal(timing.save().adaptive, undefined)

      for (let i = 0; i < 2 * track.len / STEP; i++) {
        const score = timing.step().now!
        assert.equal(score.variation, undefined)
        if (score.offset === 0) assert.deepEqual(score.track, track)
      }
    }
  })

  for (const theme of [solo, mixed]) {
    for (const fast of [false, true]) {
      const lineup = theme === 'colorless' ? `${tune} solo` : theme
      test(`${lineup} plays twenty minutes at ${fast ? 'combat' : 'calm'} tempo with a mid-section restore`, () => {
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
            assert.equal(choice.tune, tune)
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
