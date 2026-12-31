import assert from 'node:assert/strict'
import test from 'node:test'
import { THEMES as manaThemes } from '../client/src/manaThemes.ts'
import { NEUTRAL, THEMES as pokemonThemes } from '../client/src/themes.ts'
import { BAR, MESH, MedleyTiming, ScoreTiming, type TrackTiming } from '../shared/music.ts'
import { transitionCsv, transitionMatrix, transitionStyles } from '../tools/musicTransitions.ts'

const baseThemes = {
  pokemon: [...Object.keys(pokemonThemes), NEUTRAL],
  mana: Object.keys(manaThemes),
}
const midi = (note: number) => Number.isInteger(note) && note >= 0 && note <= 127

for (const style of transitionStyles) {
  test(`${style} transition matrix covers ordered base pairs at every bar in calm and combat`, () => {
    const baseCoverage = new Set<string>()
    const special = new Set<string>()
    const routes = new Set<string>()
    const medley = new MedleyTiming((track: TrackTiming, beat) => new ScoreTiming(track, beat))
    for (const { scope, outgoing, incoming, old, next, beat, entry, mix, route } of transitionMatrix(style)) {
      if (scope === 'base') baseCoverage.add(`${outgoing},${incoming},${beat},${mix}`)
      else special.add(`${scope},${route.kind === 'same' ? 'same' : 'new'}`)

      assert.equal(old.harmony?.length, old.len / BAR, outgoing)
      assert.equal(next.harmony?.length, next.len / BAR, incoming)
      assert.ok(old.harmony[Math.floor(beat / BAR)].chord.length, `${outgoing} at beat ${beat}`)

      medley.reprise(old, outgoing)
      medley.now!.seek(beat)
      medley.now!.mix = mix
      medley.now!.fighting = mix === 1
      medley.cross(next, incoming, true)
      const frame = medley.advance()
      assert.equal(frame.old?.beat, beat)
      assert.equal(frame.now?.beat, entry)
      assert.equal(frame.same, route.kind === 'same')
      assert.deepEqual(frame.route, route.kind === 'same' ? undefined : route)

      routes.add(route.kind)
      if (route.kind === 'same') {
        assert.equal(old.tune, next.tune)
        assert.equal(entry, beat)
        continue
      }
      assert.notEqual(old.tune, next.tune)
      assert.equal(entry + MESH - beat % BAR, next.len)
      if (route.kind === 'common') assert.ok(midi(route.note!))
      if (route.resume !== undefined) assert.ok(route.resume === 0 || route.resume === next.len - BAR)
      for (const note of route.conflicts ?? []) assert.ok(midi(note))
    }

    // Both arrangers use four eight-bar sections. Test the whole form, including each phase of entry.
    for (const outgoing of baseThemes[style]) {
      for (const incoming of baseThemes[style]) {
        for (let beat = 0; beat < 32 * BAR; beat++) {
          for (const mix of [0, 1]) assert.ok(baseCoverage.has(`${outgoing},${incoming},${beat},${mix}`))
        }
      }
    }
    assert.deepEqual(special, new Set(['mixed,same', 'mixed,new', 'character,same', 'character,new']))
    assert.deepEqual(routes, new Set(['same', 'stagger', 'common', 'pulse']))
  })

  test(`${style} listening report includes defined routes and flagged sustained notes`, () => {
    let pulse = false, flagged = false
    for (const row of transitionCsv(style)) {
      const fields = row.split(',')
      assert.equal(fields.length, 12)
      pulse ||= fields[8] === 'pulse'
      flagged ||= fields[11] !== ''
      if (pulse && flagged) break
    }
    assert.ok(pulse)
    assert.ok(flagged)
  })
}
