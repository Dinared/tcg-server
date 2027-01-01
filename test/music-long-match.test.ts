import assert from 'node:assert/strict'
import test from 'node:test'
import type { Tone } from '../client/src/music.ts'
import { vary } from '../client/src/musicVariation.ts'
import { PokemonMusicInput, pokemonTiming } from '../plugins/pokemon/music.ts'
import { seats } from '../shared/layout.ts'
import type { TableInfo } from '../shared/messages.ts'
import { MusicTiming, STEP, type MedleyFrame, type TrackTiming } from '../shared/music.ts'
import type { Variation } from '../shared/musicVariation.ts'
import { kindOf } from '../shared/ours.ts'
import { HAND } from '../shared/zones.ts'
import { plugins } from './course.ts'
import { driven, mon } from './driven.ts'

const MATCH_SECONDS = 20 * 60
const SEED = 'long-match'
const players = [{ id: 'ann', seat: 0 }, { id: 'bob', seat: 1 }]
const places = seats(2), ours = plugins.get('pokemon')!, phases = ['Play', 'Attack']
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value))

function withoutUndefinedVariation<T extends TrackTiming>(frame: MedleyFrame<T>) {
  const normalize = (side: typeof frame.now) => side?.variation ? { ...side, variation: copy(side.variation) } : side
  return { ...frame, old: normalize(frame.old), now: normalize(frame.now) }
}

function tableInfo(lead: string, seat: number | null = 0): TableInfo {
  return {
    turn: { n: 1, phase: 0, seat }, music: { seed: SEED }, attacks: 0,
    types: { 0: [lead], 1: ['lightning'] }, globals: [], arrows: [], hidden: [], out: [],
  }
}

function score() {
  const timing = new MusicTiming(pokemonTiming, SEED)
  let observer = new PokemonMusicInput()
  return {
    timing,
    publish(info: TableInfo) {
      return { at: timing.nextStep, ...observer.update(info, players, ours, phases, [], places) }
    },
    save() { return { score: timing.save(), input: observer.save() } },
    restore(saved: ReturnType<typeof this.save>) {
      timing.restore(saved.score)
      observer = new PokemonMusicInput(saved.input)
    },
  }
}

const melody = (tones: Tone[]) => tones.filter(([part]) => ['lead', 'lead2', 'leadB'].includes(part))

test('a static Pokémon board develops its accompaniment through twenty minutes while keeping its opening melody', () => {
  const match = score(), event = match.publish(tableInfo('fire'))
  const patterns: Variation['pattern'][] = []
  let previous: Variation | undefined
  let restored: ReturnType<typeof score> | undefined
  let seconds = 0
  while (seconds < MATCH_SECONDS) {
    if (seconds >= MATCH_SECONDS / 2 && !restored) {
      restored = score()
      restored.restore(copy(match.save()))
    }
    const frame = match.timing.step([event])
    if (restored) assert.deepEqual(withoutUndefinedVariation(restored.timing.step()), withoutUndefinedVariation(frame))
    seconds += frame.second * STEP
    const current = frame.now, choice = current?.variation
    if (!current || !choice || choice === previous) continue
    previous = choice
    const { track } = current
    const arranged = vary(track, choice)
    assert.equal(track.tune, 'fire')
    assert.equal(arranged.len, 128)
    assert.equal(frame.now?.callback, undefined)
    if (choice.arrangement === 'opening') {
      if (!patterns.length) assert.equal(choice.pattern, undefined)
      else assert.notEqual(choice.pattern, patterns.at(-1))
      patterns.push(choice.pattern)
    } else {
      assert.equal(choice.pattern, patterns.at(-1))
    }
    if (choice.arrangement !== 'opening' && choice.arrangement !== 'bridge') {
      assert.equal(arranged, vary(track, { ...choice, pattern: undefined }))
      continue
    }
    for (const mode of ['idle', 'combat'] as const) {
      assert.deepEqual(melody(arranged[mode]), melody(track[mode]))
      if (choice.pattern === undefined) {
        assert.equal(arranged, track)
      } else {
        const first: number = current.beat, last: number = first + track.len / 4
        const inside = ([, at]: Tone): boolean => at >= first && at < last
        assert.notDeepEqual(arranged[mode].filter(inside), track[mode].filter(inside))
        assert.deepEqual(arranged[mode].filter(tone => !inside(tone)), track[mode].filter(tone => !inside(tone)))
        assert.equal(vary(track, { ...choice }), arranged)
      }
    }
  }
  assert.ok(patterns.length >= 12)
  assert.deepEqual(new Set(patterns), new Set([undefined, 'offbeat', 'downbeat']))
  assert.ok(restored)
  assert.deepEqual(copy(restored.save()), copy(match.save()))
})

test('twenty minutes of frequent Pokémon lead changes restore handoffs, callbacks and the winner’s opening', () => {
  const match = score(), info = tableInfo('fire')
  const leads = ['fire', 'water', 'grass', 'fire', 'psychic', 'metal', 'darkness', 'fire']
  const heard = new Set<string>(), callbacks: string[] = []
  let currentCallback: string | undefined
  let handoffs = 0, turns = 0, nextTurn = 0, endAttack = Infinity, winnerAnnounced = false
  let seconds = 0
  let restored: ReturnType<typeof score> | undefined
  while (seconds < MATCH_SECONDS) {
    let publish = false
    if (seconds >= 1190 && !winnerAnnounced) {
      info.music!.winner = 0
      winnerAnnounced = publish = true
    } else if (seconds >= nextTurn && !winnerAnnounced) {
      info.types![0] = [leads[turns % leads.length]]
      info.turn.n = ++turns
      info.turn.phase = 1
      info.attacks++
      nextTurn += 24
      endAttack = seconds + 4
      publish = true
    } else if (seconds >= endAttack && !winnerAnnounced) {
      info.turn.phase = 0
      endAttack = Infinity
      publish = true
    }

    const events = publish ? [match.publish(info)] : []
    const frame = match.timing.step(events)
    if (restored) {
      const sameEvents = publish ? [restored.publish(info)] : []
      assert.deepEqual(sameEvents, events)
      assert.deepEqual(withoutUndefinedVariation(restored.timing.step(sameEvents)), withoutUndefinedVariation(frame))
    }
    if (frame.old && frame.progress === 0) handoffs++
    if (frame.now?.track.tune && frame.progress === 1) heard.add(frame.now.track.tune)
    if (frame.now?.callback?.kind !== currentCallback) {
      currentCallback = frame.now?.callback?.kind
      if (currentCallback) callbacks.push(currentCallback)
    }
    if (currentCallback === 'winner') assert.equal(frame.now?.track.tune, 'fire')
    if (seconds >= MATCH_SECONDS / 2 && !restored && frame.old) {
      restored = score()
      restored.restore(copy(match.save()))
    }
    seconds += frame.second * STEP
  }
  assert.ok(turns >= 45)
  assert.ok(handoffs >= 40)
  assert.deepEqual(heard, new Set([...leads, 'neutral']))
  assert.ok(callbacks.filter(kind => kind === 'return').length >= 5)
  assert.equal(callbacks.filter(kind => kind === 'winner').length, 1)
  assert.ok(restored)
  assert.deepEqual(copy(restored.save()), copy(match.save()))
  const memory = match.save().score.adaptive!.memory
  assert.equal(memory.seats.length, 2)
  for (const seat of memory.seats) assert.ok(seat.departures.length <= 4)
})

test('different public histories of the same Pokémon board change only the earned return callback', () => {
  const returning = score(), firstVisit = score()
  let starts = 0
  for (let step = 0; step < 96 / STEP; step++) {
    const beat = step * STEP
    const shared = beat === 8 ? tableInfo('water', null) : beat === 48 ? tableInfo('fire') : null
    const a = shared ?? (beat === 0 ? tableInfo('fire', null) : null)
    const b = shared ?? (beat === 0 ? tableInfo('water', null) : null)
    const eventA = a && returning.publish(a), eventB = b && firstVisit.publish(b)
    if (eventA && eventB) assert.deepEqual(eventA.input, eventB.input)
    const frameA = returning.timing.step(eventA ? [eventA] : [])
    const frameB = firstVisit.timing.step(eventB ? [eventB] : [])
    const callback = frameA.now?.callback
    if (callback) {
      assert.equal(callback.kind, 'return')
      assert.equal(callback.tune, 'fire')
      assert.equal(callback.seat, 0)
      delete frameA.now!.callback
    }
    assert.equal(frameB.now?.callback, undefined)
    assert.deepEqual(frameA, frameB)
    if (callback?.offset === 0) starts++
  }
  assert.equal(starts, 1)
})

test('changing private hands leaves the Pokémon public score and saved memory identical', t => {
  const { game, data } = driven({
    Lead: mon(), Foe: mon('', { Type: 'Water' }), Secret: mon('', { Type: 'Grass' }), Other: mon('', { Type: 'Psychic' }),
  })(t, ['Lead'], ['Foe'], { hand: ['Secret', 'Other'] })
  data.music = { seed: SEED }
  const observers = [new PokemonMusicInput(), new PokemonMusicInput()]
  const timings = observers.map(() => new MusicTiming(pokemonTiming, SEED))
  const sample = (index: number) => {
    const timing = timings[index], cards = game.publicMusicCards(p => ({ name: p.name, text: '', url: '', ...kindOf(ours, p.fields) }))
    return { at: timing.nextStep, ...observers[index].update(game.info(), players, ours, game.rules.phases, cards, places) }
  }
  const hand = data.seats[0].piles[HAND]
  assert.equal(hand.length, 2)
  for (let step = 0; step < 160 / STEP; step++) {
    const a = step % (16 / STEP) === 0 ? [sample(0)] : []
    if (a.length) {
      hand.reverse()
      const fields = data.prints[hand[0].print].fields
      fields.Type = fields.Type === 'Metal' ? 'Fighting' : 'Metal'
    }
    const b = a.length ? [sample(1)] : []
    assert.deepEqual(b, a)
    assert.deepEqual(timings[0].step(a), timings[1].step(b))
  }
  assert.deepEqual(observers[0].save(), observers[1].save())
  assert.deepEqual(timings[0].save(), timings[1].save())
})
