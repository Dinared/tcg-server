import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BattleAction } from '../shared/battle.ts'
import { seats } from '../shared/layout.ts'
import type { ActionCue } from '../shared/messages.ts'
import type { CardView, RollResult } from '../shared/types.ts'
import { TABLE } from '../shared/zones.ts'
import { NativeActionCam, TRAVEL_MS, HOLD_MS } from '../client/src/nativeActionCam.ts'
import { NativePlayback, nativeAnimate } from '../client/src/nativeBattle.ts'
import { NativeDice } from '../client/src/nativeDice.ts'
import { applyQuat, quatLookAt, vec3Dist } from '../client/src/nativeMath.ts'
import { options, setOption } from '../client/src/options.ts'
import { createNativeRenderer } from '../client/src/nativeRenderer.ts'

// Ensure minimal globals for headless Node test execution (Node 26 defines an undefined localStorage getter).
if (!('document' in globalThis)) {
  Object.assign(globalThis, {
    document: {
      documentElement: { classList: { add: () => {}, remove: () => {}, toggle: () => false, contains: () => false } },
      body: { classList: { add: () => {}, remove: () => {}, toggle: () => false, contains: () => false } },
      hidden: false,
    },
    innerWidth: 1280,
    innerHeight: 720,
  })
}
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  configurable: true,
  writable: true,
})

function makeCard(id: string, over: Partial<CardView> = {}): CardView {
  return {
    id,
    owner: 0,
    holder: 0,
    zone: TABLE,
    index: 0,
    faceUp: true,
    x: 0,
    z: 0,
    turn: 0,
    counters: {},
    note: '',
    hover: false,
    still: false,
    on: null,
    front: { url: '/img/card-1', name: id, text: `Text for ${id}` },
    back: null,
    ...over,
  }
}

function makeAction(id: string, key = 'Tackle', over: Partial<BattleAction> = {}): BattleAction {
  const cue: ActionCue = { id: 'attacker', kind: 'attack', name: 'Attacker', title: key, text: 'Deal 20 damage.' }
  return {
    id,
    key: key as BattleAction['key'],
    seat: 0,
    cue,
    source: { at: 'card', id: 'attacker', seat: 0, x: 0, z: 0.9, turn: 0, front: { url: '/img/a', name: 'Attacker', text: '' } },
    outcomes: [
      {
        what: 'hit',
        target: { at: 'card', id: 'defender', seat: 1, x: 0, z: -0.9, turn: 0, front: { url: '/img/d', name: 'Defender', text: '' } },
        damage: 20,
      },
    ],
    ...over,
  }
}

test('quatLookAt aligns +Z with eyeDir and keeps +Y upright', () => {
  const q = quatLookAt([0, 0, 1], [0, 1, 0])
  const back = applyQuat([0, 0, 1], q)
  const up = applyQuat([0, 1, 0], q)
  assert.ok(vec3Dist(back, [0, 0, 1]) < 1e-5)
  assert.ok(vec3Dist(up, [0, 1, 0]) < 1e-5)

  const qSide = quatLookAt([1, 1, 0], [0, 1, 0])
  const zSide = applyQuat([0, 0, 1], qSide)
  const invSqrt2 = 1 / Math.SQRT2
  assert.ok(vec3Dist(zSide, [invSqrt2, invSqrt2, 0]) < 1e-5)
})

test('NativeActionCam handles travel, hold, return, dismissal, eligibility, and narrow framing', () => {
  let eligible = true
  let cardPresent = true
  const cam = new NativeActionCam({
    baseEye: () => [0, 3.6, 5.2],
    baseQuat: () => [-0.25, 0, 0, 0.968],
    fov: 56,
    near: 0.3,
    far: 130,
    eligible: () => eligible,
    pose: id => (cardPresent && id === 'c1' ? { p: [0, 0.02, 0], q: [0, 0, 0, 1], s: 1 } : null),
  })

  const cue1: ActionCue = { id: 'c1', kind: 'play', name: 'Card 1', text: 'Played' }
  assert.equal(cam.offer(cue1, 0), true)
  assert.equal(cam.phase, 'entering')
  // Duplicate same cue object is ignored.
  assert.equal(cam.offer(cue1, 50), false)

  cam.update(100, 16 / 9)
  assert.equal(cam.phase, 'entering')
  assert.equal(cam.shown, null)

  cam.update(TRAVEL_MS + 10, 16 / 9)
  assert.equal(cam.phase, 'holding')
  assert.equal(cam.shown, cue1)
  const box = cam.box(1280, 720)
  assert.ok(box && box.left >= 600 && box.right <= 1280 && box.top >= 0 && box.bottom <= 720)

  // Long pause advances straight through holding into returning and idle.
  cam.update(TRAVEL_MS + HOLD_MS + TRAVEL_MS + 50, 16 / 9)
  assert.equal(cam.phase, 'idle')
  assert.equal(cam.active, false)

  // Losing eligibility dismisses immediately.
  assert.equal(cam.offer(cue1, 10_000), true)
  eligible = false
  assert.equal(cam.update(10_100, 16 / 9), false)
  assert.equal(cam.active, false)

  // Card leaving table transitions from holding to returning.
  eligible = true
  assert.equal(cam.offer(cue1, 20_000), true)
  cam.update(20_000 + TRAVEL_MS, 16 / 9)
  assert.equal(cam.phase, 'holding')
  cardPresent = false
  cam.update(20_500, 16 / 9)
  assert.equal(cam.phase, 'returning')
  assert.equal(cam.dismiss(), true)
  assert.equal(cam.active, false)

  // Narrow viewport animated shot frames above bottom panel.
  assert.equal(cam.show({ cue: cue1, points: [[0, 0, 0], [0, 0, -1]], length: 1000 }, 30_000), true)
  cam.update(30_000 + TRAVEL_MS, 9 / 16)
  const narrowBox = cam.box(720, 1280)
  assert.ok(narrowBox && narrowBox.bottom <= 1280 * 0.8 && narrowBox.left >= 0 && narrowBox.right <= 720)
})

test('NativePlayback deduplicates by action.id, replays cleanly after stop, and honors calm/prevented/missed', () => {
  const prevCalm = options.calm
  setOption('calm', false)
  try {
    const cam = new NativeActionCam({
      baseEye: () => [0, 3.6, 5.2],
      baseQuat: () => [-0.25, 0, 0, 0.968],
      fov: 56,
      near: 0.3,
      far: 130,
      eligible: () => true,
      pose: () => ({ p: [0, 0.02, 0.9], q: [0, 0, 0, 1], s: 1 }),
    })
    const pretended = new Map<string, unknown>()
    const bursts: number[] = []
    let clears = 0

    const playback = new NativePlayback({
      camera: cam,
      cast: action => ({
        action,
        source: { p: [0, 0.02, 0.9], q: [0, 0, 0, 1], s: 1 },
        at: place => ({ p: [0, 0.02, place.at === 'card' && place.id === 'defender' ? -0.9 : 0.9], q: [0, 0, 0, 1], s: 1 }),
        calm: options.calm,
      }),
      pretend: (id, pose) => { if (pose) pretended.set(id, pose); else pretended.delete(id) },
      live: id => ({ p: [0, 0.02, id === 'defender' ? -0.9 : 0.9], q: [0, 0, 0, 1], s: 1 }),
      gone: () => false,
      onBurst: b => bursts.push(b.particles.length),
      onClearEffects: () => { clears++ },
    })

    const a1 = makeAction('act-dup')
    playback.offer([a1, a1], 0)
    playback.update(0)
    assert.equal(playback.busy, true)
    assert.ok(cam.active)

    // Mid-sequence release lets go of camera while animation continues.
    playback.release(100)
    assert.equal(cam.active, false)
    playback.update(760)
    assert.ok(bursts.length >= 1)
    assert.ok(playback.activeProps.length >= 1)

    // Stop clears queue, props, pretended cards, and seen set so replay works cleanly.
    playback.stop()
    assert.equal(playback.busy, false)
    assert.equal(playback.activeProps.length, 0)
    assert.equal(pretended.size, 0)
    assert.equal(clears, 1)

    // Replaying the same action ID after stop succeeds.
    bursts.length = 0
    playback.offer([a1], 2000)
    playback.update(2000)
    assert.equal(playback.busy, true)
    playback.stop()

    // Calm timeline: still glows only, no card motions, no particle bursts.
    const calmTl = nativeAnimate({
      action: makeAction('act-calm'),
      source: { p: [0, 0.02, 0.9], q: [0, 0, 0, 1], s: 1 },
      at: () => ({ p: [0, 0.02, -0.9], q: [0, 0, 0, 1], s: 1 }),
      calm: true,
    })
    assert.equal(calmTl.motions.length, 0)
    assert.ok(calmTl.props.every(p => p.look === 'glow'))
    assert.ok(calmTl.markers.every(m => !m.burst))

    // Prevented hit emits shield prop and sound.
    const shieldTl = nativeAnimate({
      action: makeAction('act-shield', 'Tackle', {
        outcomes: [{
          what: 'hit',
          prevented: true,
          damage: 0,
          target: { at: 'card', id: 'defender', seat: 1, x: 0, z: -0.9, turn: 0, front: { url: '/img/d', name: 'Defender', text: '' } },
        }],
      }),
      source: { p: [0, 0.02, 0.9], q: [0, 0, 0, 1], s: 1 },
      at: () => ({ p: [0, 0.02, -0.9], q: [0, 0, 0, 1], s: 1 }),
      calm: false,
    })
    assert.ok(shieldTl.props.some(p => p.look === 'shield'))
    assert.ok(shieldTl.markers.some(m => m.sound === 'shield'))

    // Missed attack emits swish without contact burst or shield.
    const missTl = nativeAnimate({
      action: makeAction('act-miss', 'Tackle', { missed: true }),
      source: { p: [0, 0.02, 0.9], q: [0, 0, 0, 1], s: 1 },
      at: () => ({ p: [0, 0.02, -0.9], q: [0, 0, 0, 1], s: 1 }),
      calm: false,
    })
    assert.ok(missTl.markers.some(m => m.sound === 'swish'))
    assert.ok(missTl.markers.every(m => !m.burst))
  } finally {
    setOption('calm', prevCalm)
  }
})

test('NativeDice interpolates throws, respects calm mode, fires onRollDone once, and fades out', () => {
  const prevCalm = options.calm
  setOption('calm', false)
  try {
    const done: string[] = []
    const dice = new NativeDice((_r, _seat, text) => done.push(text))
    const roll: RollResult = {
      fps: 10,
      frames: [
        [0, 1.0, 0, 0, 0, 0, 1],
        [0.5, 0.5, 0.2, 0, 0, 0, 1],
        [1.0, 0.1, 0.4, 0, 0, 0, 1],
      ],
      dice: [{ kind: 'd20', value: 17, label: 'd20', turn: [0, 0, 0, 1] }],
    }
    dice.play(roll, 0, 'rolled 17')
    assert.equal(dice.busy, true)
    assert.equal(done.length, 0)

    // Mid-trajectory interpolation.
    dice.update(0.1)
    const mid = dice.poses()[0]
    assert.ok(mid && Math.abs(mid.p[0] - 0.5) < 1e-4 && Math.abs(mid.p[1] - 0.508) < 1e-4)
    assert.equal(done.length, 0)

    // Passing end fires onRollDone exactly once.
    dice.update(0.5)
    dice.update(1.0)
    assert.deepEqual(done, ['rolled 17'])
    assert.equal(dice.busy, true)

    // After HOLD (5s) + FADE (0.7s), throw clears.
    dice.update(6.0)
    assert.equal(dice.busy, false)
    assert.equal(dice.poses().length, 0)

    // Calm mode jumps straight to final frame and triggers done on first update.
    setOption('calm', true)
    dice.play(roll, 0, 'calm roll')
    dice.update(0.01)
    assert.equal(done.at(-1), 'calm roll')
    assert.ok(Math.abs(dice.poses()[0].p[0] - 1.0) < 1e-4)
  } finally {
    setOption('calm', prevCalm)
  }
})

test('createNativeRenderer sends setOptions, animated auras, dice, bursts, and clearEffects', () => {
  const prevQuality = options.quality
  const prevAuras = options.auras
  const prevCalm = options.calm
  setOption('quality', 'high')
  setOption('auras', true)
  setOption('calm', false)
  try {
    const sent: Record<string, unknown>[] = []
    const canvas = { getContext: () => null } as unknown as HTMLCanvasElement
    const renderer = createNativeRenderer(
      { canvas, seats: seats(2), me: 0 },
      { send: json => { sent.push(JSON.parse(json) as Record<string, unknown>) } },
    )
    assert.equal(sent[0]?.op, 'initRoom')
    assert.equal(sent[1]?.op, 'setMatPrint')
    assert.equal(sent[2]?.op, 'setOptions')

    const c1 = makeCard('attacker', { x: 0, z: 0.9 })
    const c2 = makeCard('defender', { x: 0, z: -0.9, holder: 1, owner: 1 })
    renderer.syncCards([c1, c2], { instant: true })
    renderer.setAuras({ attacker: 'fire' })
    renderer.playRoll({
      fps: 10,
      frames: [[0, 0.5, 0, 0, 0, 0, 1], [0.2, 0.1, 0, 0, 0, 0, 1]],
      dice: [{ kind: 'd6', value: 4, label: 'd6', turn: [0, 0, 0, 1] }],
    }, 0, 'rolled 4')
    const now = performance.now()
    renderer.offerActions([makeAction('a-1')], now)
    renderer.step(now + 20, 0.5)

    const lastFrame = [...sent].reverse().find(m => m.op === 'frame')
    assert.ok(lastFrame)
    assert.equal((lastFrame.auras as { style: number }[]).length, 1)
    assert.equal((lastFrame.auras as { style: number }[])[0].style, 2) // fire
    assert.equal((lastFrame.dice as { kind: string }[]).length, 1)
    assert.equal((lastFrame.dice as { kind: string }[])[0].kind, 'd6')

    setOption('quality', 'low')
    renderer.applyOptions()
    assert.ok(sent.some(m => m.op === 'setOptions' && m.quality === 'low'))

    renderer.stopPlayback()
    assert.ok(sent.some(m => m.op === 'clearEffects'))

    renderer.dispose()
    assert.equal(sent.at(-1)?.op, 'clearScope')
  } finally {
    setOption('quality', prevQuality)
    setOption('auras', prevAuras)
    setOption('calm', prevCalm)
  }
})
