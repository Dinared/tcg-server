import assert from 'node:assert/strict'
import test from 'node:test'
import { MANA } from '../client/src/manaThemes.ts'
import { HANDHELD, renderMedley, type Track } from '../client/src/music.ts'
import { darknessTeam, dragonTeam, fairyTeam, fightingTeam, metalTeam, reviewStyles } from '../client/src/musicReviewScenarios.ts'
import { pokemonTiming } from '../plugins/pokemon/music.ts'
import { RoomMusic } from '../server/music.ts'
import { routeHandoff } from '../shared/harmony.ts'
import { MESH, MusicTiming, STEP, type MedleyFrame, type TimingStyle } from '../shared/music.ts'

const grassMix = 'grass+water+fire>grass+metal'
const whiteMix = 'white+blue+green>white+red+black'
const input = (theme: string) => ({ theme, heat: 1, fighting: false, attacks: 0, low: false })

function start(style: TimingStyle<Track>, seed: string, theme: string, beat: number, fighting = false) {
  const timing = new MusicTiming(style, seed)
  timing.follow({ ...input(theme), fighting }, true)
  while (timing.nextStep * STEP < MESH + beat) timing.step()
  return timing
}

function restore(style: TimingStyle<Track>, timing: MusicTiming<Track>) {
  const copy = new MusicTiming(style)
  copy.restore(JSON.parse(JSON.stringify(timing.save())))
  return copy
}

function comparable(frame: MedleyFrame<Track>) {
  // Optional history fields are omitted by the JSON round trip.
  const { old, now } = frame
  const score = (side: typeof now) => side && {
    ...side, variation: side.variation && { lastEnding: undefined, lastReturn: undefined, ...side.variation },
  }
  return { ...frame, old: score(old), now: score(now) }
}

const handoffs = [
  { style: reviewStyles.pokemon, seed: 'transition-review-0', from: 'dragon', to: 'water', beat: 95.125, arrangement: 'sparse',
    expected: { kind: 'pulse', resume: 124, conflicts: [54, 61, 73, 66] } },
  { style: reviewStyles.pokemon, seed: 'transition-review-0', from: 'dragon', to: 'water', beat: 126.25, arrangement: 'ending-fall',
    expected: { kind: 'pulse', resume: 124, conflicts: [42, 54, 61] } },
  { style: reviewStyles.pokemon, seed: 'transition-review-0', from: 'dragon', to: 'water', beat: 254.25, arrangement: 'ending-rise',
    expected: { kind: 'pulse', resume: 124, conflicts: [54, 61, 85, 42] } },
  // The sparse combat return still supplies the ringing notes after the ending begins.
  { style: reviewStyles.pokemon, seed: 'transition-review-0', from: dragonTeam, to: 'water', beat: 96.125, arrangement: 'ending-fall',
    fighting: true, expected: { kind: 'common', note: 67, resume: 124, conflicts: [73] } },
  // The previous ending's shaped tail carries across the loop.
  { style: reviewStyles.pokemon, seed: 'transition-review-0', from: dragonTeam, to: 'water', beat: 256.125, arrangement: 'opening',
    fighting: true, expected: { kind: 'pulse', resume: 124, conflicts: [49, 71, 35] } },
  { style: HANDHELD, seed: 'transition-review-0', from: 'fairy', to: 'water', beat: 66.125, arrangement: 'sparse',
    expected: { kind: 'common', note: 60, resume: 124, conflicts: [41, 53, 77] } },
  { style: HANDHELD, seed: 'transition-review-0', from: 'fairy', to: 'water', beat: 123.125, arrangement: 'ending-fall',
    expected: { kind: 'pulse', resume: 124, conflicts: [59, 71] } },
  { style: HANDHELD, seed: 'transition-review-0', from: 'fairy', to: 'lightning', beat: 254.125, arrangement: 'ending-rise',
    expected: { kind: 'common', note: 64, resume: 124, conflicts: [48, 55, 91, 36] } },
  // Combat uses the sparse return's ringing notes even after the ending begins.
  { style: HANDHELD, seed: 'transition-review-0', from: fairyTeam, to: 'water', beat: 96.125, arrangement: 'ending-fall',
    fighting: true, expected: { kind: 'common', note: 67, resume: 124 } },
  { style: HANDHELD, seed: 'transition-review-0', from: 'metal', to: 'water', beat: 71.125, arrangement: 'sparse',
    expected: { kind: 'pulse', resume: 124, conflicts: [59, 71] } },
  { style: HANDHELD, seed: 'transition-review-0', from: 'metal', to: 'water', beat: 126.25, arrangement: 'ending-fall',
    expected: { kind: 'pulse', resume: 124, conflicts: [35, 59, 66] } },
  { style: HANDHELD, seed: 'transition-review-0', from: 'metal', to: 'water', beat: 254.25, arrangement: 'ending-rise',
    expected: { kind: 'pulse', resume: 124, conflicts: [59, 66, 83, 35] } },
  // The sparse return still supplies the outgoing tail after the ending begins.
  { style: HANDHELD, seed: 'transition-review-0', from: metalTeam, to: 'water', beat: 96.125, arrangement: 'ending-fall',
    fighting: true, expected: { kind: 'common', note: 64, resume: 124, conflicts: [83] } },
  // The raised ending still supplies the outgoing tail after the opening begins.
  { style: HANDHELD, seed: 'transition-review-0', from: metalTeam, to: 'water', beat: 256.125, arrangement: 'opening',
    fighting: true, expected: { kind: 'common', note: 64, resume: 124, conflicts: [42] } },
  { style: HANDHELD, seed: 'transition-review-0', from: 'darkness', to: 'water', beat: 80.75, arrangement: 'sparse',
    expected: { kind: 'common', note: 60, resume: 124, conflicts: [65, 53] } },
  { style: HANDHELD, seed: 'transition-review-0', from: 'darkness', to: 'lightning', beat: 125.25, arrangement: 'ending-fall',
    expected: { kind: 'pulse', resume: 124, conflicts: [58, 65, 33, 57, 60, 69] } },
  { style: HANDHELD, seed: 'transition-review-0', from: 'darkness', to: 'lightning', beat: 254.125, arrangement: 'ending-rise',
    expected: { kind: 'common', note: 64, resume: 124, conflicts: [57, 60, 81, 33] } },
  // The previous return and new ending agree with the original route at this boundary.
  { style: HANDHELD, seed: 'transition-review-0', from: darknessTeam, to: 'lightning', beat: 96.125, arrangement: 'ending-fall',
    expected: { kind: 'pulse', resume: 124, conflicts: [57, 60, 69, 53, 41] }, matchesOriginal: true },
  { style: HANDHELD, seed: 'transition-review-1', from: 'fighting', to: 'water', beat: 75.625, arrangement: 'sparse',
    expected: { kind: 'pulse', resume: 124, conflicts: [65] } },
  { style: HANDHELD, seed: 'transition-review-1', from: 'fighting', to: 'water', beat: 127.125, arrangement: 'ending-fall',
    expected: { kind: 'pulse', resume: 124, conflicts: [61] } },
  { style: HANDHELD, seed: 'transition-review-1', from: 'fighting', to: 'water', beat: 255.125, arrangement: 'ending-rise',
    expected: { kind: 'pulse', resume: 124, conflicts: [61, 85] } },
  // The raised final note still rings one step into the next opening.
  { style: HANDHELD, seed: 'transition-review-1', from: fightingTeam, to: 'water', beat: 256.125, arrangement: 'opening',
    expected: { kind: 'pulse', resume: 124, conflicts: [61, 85, 53] } },
  { style: reviewStyles.pokemon, seed: 'transition-review-1', from: 'colorless', to: 'fire', beat: 66.25, arrangement: 'sparse',
    expected: { kind: 'pulse', resume: 124, conflicts: [55] } },
  { style: reviewStyles.pokemon, seed: 'transition-review-1', from: 'colorless', to: 'grass', beat: 124.125, arrangement: 'ending-fall',
    expected: { kind: 'common', note: 62, resume: 124, conflicts: [58] } },
  { style: reviewStyles.pokemon, seed: 'transition-review-1', from: 'colorless', to: 'fire', beat: 254.125, arrangement: 'ending-rise',
    expected: { kind: 'pulse', resume: 124, conflicts: [55, 58, 91] } },
  { style: reviewStyles.mana, seed: 'transition-review-1', from: 'colorless', to: 'green', beat: 78.5, arrangement: 'sparse',
    expected: { kind: 'common', note: 65, resume: 124 } },
  { style: reviewStyles.mana, seed: 'transition-review-1', from: 'colorless', to: 'green', beat: 96.125, arrangement: 'ending-fall',
    expected: { kind: 'pulse', resume: 124, conflicts: [42, 54, 80, 56, 68] } },
  { style: reviewStyles.mana, seed: 'transition-review-1', from: 'colorless', to: 'green', beat: 120, arrangement: 'ending-fall',
    expected: { kind: 'pulse', resume: 124, conflicts: [54, 78] } },
  { style: reviewStyles.mana, seed: 'transition-review-1', from: 'colorless', to: 'white', beat: 254.5, arrangement: 'ending-rise',
    expected: { kind: 'common', note: 61, resume: 124, conflicts: [85, 70, 58, 61, 73, 99, 97] } },
  { style: HANDHELD, seed: 'transition-review-0', from: 'psychic', to: 'grass', beat: 67.625, arrangement: 'sparse',
    expected: { kind: 'pulse', resume: 124, conflicts: [66] } },
  { style: HANDHELD, seed: 'transition-review-0', from: 'psychic', to: 'lightning', beat: 126.125, arrangement: 'ending-fall',
    expected: { kind: 'pulse', resume: 124, conflicts: [58, 70] } },
  { style: HANDHELD, seed: 'transition-review-0', from: 'psychic', to: 'lightning', beat: 254.125, arrangement: 'ending-rise',
    expected: { kind: 'pulse', resume: 124, conflicts: [58, 94] } },
  { style: MANA, seed: 'transition-review-0', from: 'black', to: 'red', beat: 74.125, arrangement: 'sparse',
    expected: { kind: 'common', note: 68, resume: 124, conflicts: [44, 56, 63] } },
  { style: MANA, seed: 'transition-review-0', from: 'black', to: 'green', beat: 96.125, arrangement: 'ending-fall',
    expected: { kind: 'pulse', resume: 124, conflicts: [59, 62] } },
  { style: MANA, seed: 'transition-review-0', from: 'black', to: 'red', beat: 124.125, arrangement: 'ending-fall',
    expected: { kind: 'pulse', resume: 124, conflicts: [63] } },
  { style: MANA, seed: 'transition-review-0', from: 'black', to: 'red', beat: 254.125, arrangement: 'ending-rise',
    expected: { kind: 'pulse', resume: 124, conflicts: [63, 75] } },
  { style: HANDHELD, seed: 'transition-review-1', from: 'lightning', to: 'water', beat: 80.5, arrangement: 'sparse',
    expected: { kind: 'pulse', resume: 124, conflicts: [59, 41, 53] } },
  { style: HANDHELD, seed: 'transition-review-1', from: 'lightning', to: 'water', beat: 122.125, arrangement: 'ending-fall',
    expected: { kind: 'common', note: 64, resume: 124, conflicts: [59, 56, 71] } },
  { style: HANDHELD, seed: 'transition-review-1', from: 'lightning', to: 'darkness', beat: 252.125, arrangement: 'ending-rise',
    expected: { kind: 'common', note: 64, resume: 124, conflicts: [52, 59, 100, 40] } },
  { style: MANA, seed: 'transition-review-0', from: 'red', to: 'blue', beat: 67.125, arrangement: 'sparse',
    expected: { kind: 'pulse', resume: 124, conflicts: [60] } },
  { style: MANA, seed: 'transition-review-0', from: 'red', to: 'blue', beat: 96.125, arrangement: 'ending-fall',
    expected: { kind: 'pulse', resume: 124, conflicts: [56, 68, 72, 60] } },
  { style: MANA, seed: 'transition-review-0', from: 'red', to: 'green', beat: 252.125, arrangement: 'ending-rise',
    expected: { kind: 'pulse', resume: 124, conflicts: [62, 74, 57, 69, 81, 38, 71, 45, 88, 59, 64, 76, 40, 56, 68] } },
  { style: HANDHELD, seed: 'transition-review-0', from: 'water', to: 'fire', beat: 69.25, arrangement: 'sparse',
    expected: { kind: 'common', note: 71, resume: 124, conflicts: [53, 43, 55] } },
  { style: HANDHELD, seed: 'transition-review-0', from: 'water', to: 'fire', beat: 123.125, arrangement: 'ending-fall',
    expected: { kind: 'pulse', resume: 124, conflicts: [55] } },
  { style: HANDHELD, seed: 'transition-review-0', from: 'water', to: 'fire', beat: 255.125, arrangement: 'ending-rise',
    expected: { kind: 'pulse', resume: 124, conflicts: [55, 79, 67] } },
  { style: MANA, seed: 'transition-review-0', from: 'green', to: 'blue', beat: 65.25, arrangement: 'sparse',
    expected: { kind: 'pulse', resume: 124, conflicts: [60, 63, 75, 87, 72, 84, 41, 65] } },
  { style: MANA, seed: 'transition-review-0', from: 'green', to: 'blue', beat: 96.125, arrangement: 'ending-fall',
    expected: { kind: 'pulse', resume: 124, conflicts: [41, 65, 60, 84, 77, 72] } },
  { style: MANA, seed: 'transition-review-0', from: 'green', to: 'blue', beat: 252.125, arrangement: 'ending-rise',
    expected: { kind: 'pulse', resume: 124, conflicts: [63, 75, 58, 70, 82, 87, 46, 89, 60, 65, 77, 41, 72] } },
  { style: HANDHELD, seed: 'alpha', from: 'grass', to: 'fire', beat: 65, arrangement: 'sparse',
    expected: { kind: 'common', note: 71, resume: 124, conflicts: [43, 55] } },
  { style: HANDHELD, seed: 'alpha', from: grassMix, to: 'fire', beat: 66, arrangement: 'sparse',
    expected: { kind: 'common', note: 71, resume: 124, conflicts: [55] } },
  { style: HANDHELD, seed: 'alpha', from: 'grass', to: 'lightning', beat: 128, arrangement: 'ending-fall',
    expected: { kind: 'pulse', resume: 124, conflicts: [57, 60] } },
  { style: HANDHELD, seed: 'match', from: grassMix, to: 'water', beat: 124.5, arrangement: 'ending-rise',
    expected: { kind: 'pulse', resume: 124, conflicts: [59, 90, 54] } },
  { style: MANA, seed: 'match', from: 'white', to: 'blue', beat: 70.25, arrangement: 'sparse',
    expected: { kind: 'stagger' } },
  { style: MANA, seed: 'match', from: whiteMix, to: 'blue', beat: 78.5, arrangement: 'sparse',
    expected: { kind: 'stagger' } },
  { style: MANA, seed: 'match', from: 'white', to: 'black', beat: 96, arrangement: 'sparse',
    expected: { kind: 'common', note: 67, resume: 124, conflicts: [61] } },
  // One step past a section boundary, the previous section still has ringing notes.
  { style: MANA, seed: 'match', from: 'white', to: 'red', beat: 96.125, arrangement: 'ending-fall',
    expected: { kind: 'common', note: 71, resume: 124, conflicts: [61, 64] } },
  { style: MANA, seed: 'match', from: 'white', to: 'red', beat: 128.125, arrangement: 'opening',
    expected: { kind: 'pulse', resume: 124, conflicts: [61, 64, 52, 54] } },
  { style: MANA, seed: 'match', from: 'white', to: 'blue', beat: 126.25, arrangement: 'ending-fall',
    expected: { kind: 'stagger' } },
  { style: MANA, seed: 'match', from: whiteMix, to: 'colorless', beat: 118.5, arrangement: 'ending-fall',
    expected: { kind: 'common', note: 61, resume: 124, conflicts: [57, 64, 67, 45, 76, 52] } },
]

for (const { style, seed, from, to, beat, arrangement, expected, matchesOriginal, fighting = false } of handoffs) {
  test(`${from} carries its ${arrangement} notes into the ${to} handoff at beat ${beat}`, () => {
    const timing = start(style, seed, from, beat, fighting)
    assert.equal(timing.medley.now!.variation?.arrangement, arrangement)
    timing.follow({ ...input(to), fighting })
    const restored = restore(style, timing)

    const first = timing.step(), replay = restored.step()
    assert.deepEqual(comparable(replay), comparable(first))
    const old = first.old!, incoming = first.now!
    assert.equal(old.beat, beat % old.track.len)
    assert.equal(incoming.theme, to)
    assert.equal(incoming.variation, undefined)
    assert.deepEqual(first.route, expected)
    const original = routeHandoff(old.track, incoming.track, old.beat, incoming.beat, old.mix)
    if (matchesOriginal) assert.deepEqual(first.route, original)
    else assert.notDeepEqual(first.route, original)

    const midHandoff = restore(style, timing)
    while (timing.medley.busy) {
      const frame = timing.step()
      assert.deepEqual(comparable(midHandoff.step()), comparable(frame))
      assert.deepEqual(frame.route, expected)
      assert.equal(frame.now?.variation, undefined)
    }
    const opening = timing.step()
    assert.deepEqual(comparable(midHandoff.step()), comparable(opening))
    assert.equal(opening.now?.beat, 0)
    assert.equal(opening.route, undefined)
  })
}

test('the combat tail of mixed Grass clears a clash at the sparse return barline', () => {
  const timing = start(HANDHELD, 'alpha', grassMix, 72)
  timing.follow({ ...input(grassMix), attacks: 1 })
  while (timing.medley.now!.beat < 84) timing.step()
  assert.equal(timing.medley.now?.variation?.arrangement, 'sparse')
  const mix = timing.medley.now!.mix
  assert.equal(mix, 1)

  timing.follow({ ...input('water'), attacks: 1 })
  const frame = timing.step()
  const old = frame.old!, incoming = frame.now!
  assert.equal(old.beat, 84)
  assert.equal(incoming.theme, 'water')
  assert.deepEqual(routeHandoff(old.track, incoming.track, old.beat, incoming.beat, mix),
    { kind: 'common', note: 64, resume: 124, conflicts: [71] })
  assert.deepEqual(frame.route, { kind: 'stagger' })
})

for (const { style, seed, solo, mixed, arrangement, fighting = false } of [
  { style: HANDHELD, seed: 'alpha', solo: 'grass', mixed: grassMix, arrangement: 'sparse' },
  { style: HANDHELD, seed: 'transition-review-1', solo: 'fighting', mixed: fightingTeam, arrangement: 'sparse', fighting: true },
  { style: HANDHELD, seed: 'transition-review-0', solo: 'darkness', mixed: darknessTeam, arrangement: 'sparse', fighting: true },
  { style: HANDHELD, seed: 'transition-review-0', solo: 'fairy', mixed: fairyTeam, arrangement: 'sparse', fighting: true },
  { style: reviewStyles.pokemon, seed: 'transition-review-0', solo: 'dragon', mixed: dragonTeam, arrangement: 'sparse', fighting: true },
  { style: HANDHELD, seed: 'transition-review-0', solo: 'metal', mixed: metalTeam, arrangement: 'sparse', fighting: true },
  { style: MANA, seed: 'match', solo: 'white', mixed: whiteMix, arrangement: 'ending-fall' },
]) {
  test(`${solo} keeps the ${arrangement} choice and beat when its lineup changes`, () => {
    const beat = arrangement === 'sparse' ? 72.5 : 124.5
    const timing = start(style, seed, solo, beat, fighting)
    const choice = timing.medley.now!.variation
    assert.equal(choice?.arrangement, arrangement)
    timing.follow({ ...input(mixed), fighting })
    const frame = timing.step()
    assert.equal(frame.now?.theme, mixed)
    assert.equal(frame.same, true)
    assert.equal(frame.route, undefined)
    for (const side of [frame.now, frame.old]) {
      assert.equal(side?.mix, fighting ? 1 : 0)
      assert.equal(side?.beat, beat)
      assert.deepEqual(side?.variation, choice)
    }
  })
}

for (const { style, from, to, part, note } of [
  { style: HANDHELD, from: 'fire', to: 'grass', part: 'lead2', note: 78 },
  { style: HANDHELD, from: 'lightning', to: 'fighting', part: 'lead2', note: 69 },
  { style: HANDHELD, from: 'lightning', to: 'darkness', part: 'lead2', note: 76 },
  { style: HANDHELD, from: 'fire', to: 'metal', part: 'lead2', note: 78 },
  { style: HANDHELD, from: 'water', to: 'fairy', part: 'lead2', note: 84 },
  { style: reviewStyles.pokemon, from: 'water', to: 'dragon', part: 'lead2', note: 73 },
  { style: MANA, from: 'red', to: 'white', part: 'lead', note: 81 },
]) {
  test(`${to} plays its original incoming pickup before its first varied section`, () => {
    const timing = start(style, 'match', from, 8)
    timing.follow(input(to))
    let frame: MedleyFrame<Track> = timing.step()
    assert.equal(frame.now?.beat, 120)
    assert.equal(frame.route?.kind, 'pulse')
    while (frame.now!.beat < 124) {
      assert.equal(frame.now?.variation, undefined)
      frame = timing.step()
    }

    const lead = renderMedley(frame).sounds.filter(sound => sound.track === frame.now?.track && sound.tone[0] === part)
    assert.equal(frame.now?.variation, undefined)
    assert.deepEqual(lead.map(({ tone }) => tone[3]), [note])

    while (timing.medley.busy) frame = timing.step()
    assert.equal(timing.step().now?.variation?.arrangement, 'opening')
  })
}

for (const [theme, seed] of [
  ['grass', 'alpha'], ['water', 'transition-review-0'], ['lightning', 'transition-review-1'],
  ['psychic', 'transition-review-0'], ['fighting', 'transition-review-1'], ['darkness', 'transition-review-0'], ['metal', 'transition-review-0'],
  ['fairy', 'transition-review-0'],
]) {
  test(`a listener rejoining during a ${theme} return predicts the same handoff as the room`, () => {
    const room = new RoomMusic(pokemonTiming, seed)
    room.start(0)
    room.update(0, input(theme), [])
    // Advance by the actual room deadlines, then schedule a change inside the return.
    let snapshot = room.snapshot(0)
    while (snapshot.position.at <= (MESH + 64) / STEP)
      snapshot = room.snapshot(snapshot.serverTime + 0.001)
    assert.equal(snapshot.position.medley.now?.form?.choice?.arrangement, 'sparse')
    room.update(snapshot.serverTime, input('fire'), [])
    const join = room.snapshot(snapshot.serverTime)
    const listener = new MusicTiming(HANDHELD)
    listener.restore(JSON.parse(JSON.stringify(join.position)))
    const change = join.events[0]
    let time = join.serverTime
    while (listener.nextStep <= change.at) time += listener.step(join.events).second * STEP
    const after = room.snapshot(time - 0.001)
    assert.equal(after.position.medley.now?.theme, 'fire')
    assert.ok(after.position.medley.route)
    assert.deepEqual(JSON.parse(JSON.stringify(listener.save())), JSON.parse(JSON.stringify(after.position)))
  })
}
