import assert from 'node:assert/strict'
import test from 'node:test'
import { renderMedley, type Style } from '../client/src/music.ts'
import { MANA } from '../client/src/manaThemes.ts'
import { trackNamed, tuneOf } from '../client/src/themes.ts'
import { MusicTiming, STEP, type Now } from '../shared/music.ts'

const input = (theme: string, heat = 0, fighting = false, attacks = 0, low = false): Now => ({ theme, heat, fighting, attacks, low })
function eventsFor([lead, bench, next, last]: [string, string, string, string]) {
  const changes: [number, Now][] = [
    [0, input(lead)],
    [10.25, input(bench, 0.5)],
    [12, input(bench, 0.75, true, 0, true)],
    [19, input(next, 0.75, false, 1)],
    [21, input(last, 0.25, false, 1)],
  ]
  return changes.map(([beat, input]) => ({ at: beat / STEP, input }))
}

type Position = [elapsedBeat: number, theme: string, nextBeat: number, combatMix: number, bpm: number]
interface Fixture {
  style: Pick<Style, 'find' | 'tuneOf' | 'atOnce'>
  events: ReturnType<typeof eventsFor>
  positions: Position[]
  entrances: Record<string, number>
  restore: Record<number, { pending: string | null; outgoing: string | null }>
  opening: number
}

// Captured from the original Music scheduler (9622ce2) with synthetic public inputs.
// Position is Music.place after each eighth-beat tick. Entrances are first audible ticks.
const fixtures: Record<string, Fixture> = {
  Pokémon: {
    style: { find: trackNamed, tuneOf },
    events: eventsFor(['fire', 'fire+water', 'water', 'grass']),
    positions: [
      [0, 'fire', 120.125, 0, 102.5],
      [8, 'fire', 0.125, 0, 102.5],
      [10.25, 'fire+water', 2.375, 0, 104.68404],
      [12, 'fire+water', 4.125, 0.03125, 111.8879],
      [16, 'fire+water', 8.125, 1, 146],
      [19, 'fire+water', 11.125, 1, 146],
      [21, 'fire+water', 13.125, 1, 146],
      [30.875, 'fire+water', 23, 1, 146],
      [31, 'grass', 123.125, 0, 145.48506],
      [33, 'grass', 125.125, 0, 129.71848],
      [35.875, 'grass', 0, 0, 118.6016],
      [36, 'grass', 0.125, 0, 118.42722],
      [68, 'grass', 32.125, 0, 118.42722],
      [100, 'grass', 64.125, 0, 118.42722],
    ],
    entrances: { 'fire+water:lead2': 11, 'fire+water:alarm': 12, 'grass:h': 31.5, 'grass:pad': 32, 'grass:bass2': 33.5, 'grass:lead2': 34 },
    restore: { 21: { pending: 'grass', outgoing: null }, 33: { pending: null, outgoing: 'fire+water' } },
    opening: 36,
  },
  Magic: {
    style: MANA,
    events: eventsFor(['red', 'red+blue', 'blue', 'white']),
    positions: [
      [0, 'red', 120.125, 0, 92],
      [8, 'red', 0.125, 0, 92],
      [10.25, 'red+blue', 2.375, 0, 92.76655],
      [12, 'red+blue', 4.125, 0.03125, 96.04318],
      [16, 'red+blue', 8.125, 1, 143.33333],
      [19, 'blue', 123.125, 0, 143.33333],
      [21, 'blue', 125.125, 0, 126.20681],
      [23.875, 'blue', 0, 0, 99.92462],
      [24, 'white', 120.125, 0, 98.73506],
      [27, 'white', 123.125, 0, 93.25904],
      [31.875, 'white', 0, 0, 87.40451],
      [32, 'white', 0.125, 0, 87.31027],
      [68, 'white', 36.125, 0, 87.31027],
      [100, 'white', 68.125, 0, 87.31027],
    ],
    entrances: { 'red+blue:lead': 11, 'red+blue:alarm': 12, 'blue:drum': 19.5, 'blue:pad': 20, 'blue:bass': 21.5, 'blue:lead': 24.5, 'white:lead': 28 },
    restore: { 21: { pending: 'white', outgoing: 'red+blue' }, 27: { pending: null, outgoing: 'blue' } },
    opening: 32,
  },
}

for (const [label, fixture] of Object.entries(fixtures)) {
  test(`${label} timeline matches the original player and survives JSON restore`, () => {
    const tracks = new Map(fixture.events.map(({ input }) => [input.theme!, fixture.style.find(input.theme!)!]))
    const style = { ...fixture.style, find: (theme: string) => tracks.get(theme) ?? null }
    const timing = new MusicTiming(style)
    let restored: typeof timing | undefined
    const positions: Position[] = []
    const entrances: Record<string, number> = {}
    const names = new Map([...tracks].map(([theme, track]) => [track, theme]))
    const checkpoints = new Set(fixture.positions.map(([beat]) => beat))
    const form = new Map([
      [0, [0, 'A', 0]], [32, [1, 'B', 0]], [63.875, [1, 'B', 31.875]],
      [64, [2, 'A', 0]], [96, [3, 'C', 0]], [128, [0, 'A', 0]],
    ])
    const end = fixture.opening + 128
    for (let beat = 0; beat <= end; beat += STEP) {
      const frame = timing.step(fixture.events)
      assert.equal(frame.at * STEP, beat)
      if (restored) assert.deepEqual(restored.step(fixture.events), frame, `after restore at beat ${beat}`)

      for (const { track, tone } of renderMedley(frame).sounds) {
        const part = `${names.get(track)}:${tone[0]}`
        if (Object.hasOwn(fixture.entrances, part)) entrances[part] ??= beat
      }

      if (checkpoints.has(beat)) {
        const now = frame.now!
        positions.push([beat, now.theme!, (now.beat + STEP) % now.track.len, now.mix, Number(frame.bpm.toFixed(5))])
      }

      const section = form.get(beat - fixture.opening)
      if (section) assert.deepEqual([frame.now?.section, frame.now?.phrase, frame.now?.offset], section)

      const resume = fixture.restore[beat]
      if (resume) {
        const snapshot = timing.save()
        assert.deepEqual(snapshot.pending, resume.pending ? { theme: resume.pending } : null)
        assert.equal(snapshot.medley.old?.theme ?? null, resume.outgoing)
        const json = JSON.stringify(snapshot)
        assert.doesNotMatch(json, /"(track|idle|combat|band|sounds|tone|notes)"/)
        restored = new MusicTiming(style)
        restored.restore(JSON.parse(json))
        assert.deepEqual(restored.save(), snapshot)
      }
    }
    assert.deepEqual(positions, fixture.positions)
    assert.deepEqual(entrances, fixture.entrances)
  })
}

test('only public music inputs follow the position across a restart', () => {
  const style = { find: (theme: string) => ({ tune: theme, bpm: 150, len: 128 }), tuneOf: (theme: string) => theme }
  const a = new MusicTiming(style), b = new MusicTiming(style)
  const observed = input('fire', 0.25, false, 5)
  const left = { ...observed, hand: ['a'] }, right = { ...observed, hand: ['b'] }
  a.step([{ at: 0, input: left }])
  b.step([{ at: 0, input: right }])
  assert.deepEqual(a.save(), b.save())
  assert.deepEqual(a.save().input, observed)
  const resumed = new MusicTiming(style)
  resumed.restore(JSON.parse(JSON.stringify(a.save())))
  const next = resumed.step([{ at: 1, input: observed }])
  assert.equal(next.now!.mix, 0, 'attacks before the first observation are not replayed')
})
