import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Quaternion, Scene as ThreeScene, Vector3 } from 'three'
import { animate } from '../client/src/battle/animations.ts'
import { clone, partClock, SHARED, vary, varyShared } from '../client/src/battle/authoring.ts'
import { build, BUILDERS, PRESETS } from '../client/src/battle/catalog.ts'
import { buildMist, mist } from '../client/src/battle/builders.ts'
import { burstEnd, LOOKS, Scene } from '../client/src/battle/parts.ts'
import { FAIRY_MIST_EXAMPLE, GNAW, GUST_FST, MIST_POISON, varyMist, type MistPreset } from '../client/src/battle/presets.ts'
import { Stage } from '../client/src/battle/stage.ts'
import type { BuiltDefinition, Cast, Timeline } from '../client/src/battle/types.ts'
import { BURNS, BURST, Particles, scatter, type Particle } from '../client/src/effects.ts'
import { ATTACK_KEYS, EFFECT_KEYS, MOVE_KEYS, type RegistryKey } from '../shared/battle.ts'
import { fakeCast, hit, outcomesOf, snapshotTimeline, pose, tgt } from './battle-casts.ts'

const KEYS: RegistryKey[] = [...ATTACK_KEYS, ...EFFECT_KEYS, ...MOVE_KEYS]
const contactAt = (tl: Timeline) => { const hit = tl.markers.filter(m => m.sound === 'tick' && m.burst); assert.equal(hit.length, 1, 'one contact marker'); return hit[0].at }
const launchAt = (tl: Timeline) => tl.markers.find(m => m.burst && m.sound === 'hiss')!
const poisonCast = (o: Parameters<typeof fakeCast>[2] = {}): Cast => fakeCast('UNB_011/Poison Powder', [hit()], o)

test('the proposed mist authoring syntax works, merging per named part and preserving omitted fields', () => {
  const poison = {
    puff: { young: '#8d5cd6', old: '#4b2f7a', rate: 1 },
    cloud: { color: '#9d6ad8', travelMs: 800, bobRate: 1, growMs: 500 },
    fade: { startMs: 600, durationMs: 400 },
    sounds: { launch: 'hiss', contact: 'tick' },
  } as const
  const fairy = varyMist(poison, {
    puff: { young: '#ffd4ef', old: '#dc629e', rate: 2 },
    cloud: { color: '#ff93d2', travelMs: 400, bobRate: 2, growMs: 250 },
    fade: { startMs: 300, durationMs: 200 },
  })
  assert.deepEqual(MIST_POISON, poison)
  assert.deepEqual(fairy.sounds, poison.sounds, 'omitted sounds are preserved')
  assert.equal(fairy.cloud.color, '#ff93d2')
  assert.notEqual(fairy.cloud, poison.cloud)
  assert.notEqual(fairy.puff, poison.puff)
  const onlyColor = varyMist(MIST_POISON, { cloud: { color: '#abcdef' } })
  assert.equal(onlyColor.cloud.color, '#abcdef')
  assert.equal(onlyColor.cloud.travelMs, 800)
  assert.equal(onlyColor.cloud.bobRate, 1)
  assert.equal(onlyColor.cloud.growMs, 500)
  assert.deepEqual(onlyColor.fade, MIST_POISON.fade)
  assert.deepEqual(onlyColor.puff, MIST_POISON.puff)
  assert.deepEqual(onlyColor.sounds, MIST_POISON.sounds)
  assert.notEqual(onlyColor, MIST_POISON)
  assert.notEqual(onlyColor.fade, MIST_POISON.fade, 'nested objects are fresh')
  assert.equal(buildMist, mist)
})

test('mist contact is anchored to cloud travel: 800 becomes 400 ms, and changing only the puff leaves it alone', () => {
  const poison = mist(MIST_POISON), fairy = mist(FAIRY_MIST_EXAMPLE)
  assert.equal(contactAt(animate(poisonCast(), poison)), 800)
  assert.equal(contactAt(animate(poisonCast(), fairy)), 400)
  // Fade overlaps travel in the example: 300..500 ms around contact at 400.
  const overlapping = animate(poisonCast(), fairy)
  assert.equal(contactAt(overlapping), 400)
  assert.ok(overlapping.props.some(p => p.look === 'cloud' && p.from === 0 && p.to === 500))
  // Only the cloud travel changed; the original fade keeps the timeline long, but contact still moves.
  const travelOnly = varyMist(MIST_POISON, { cloud: { travelMs: 400 } })
  const travelTl = animate(poisonCast(), mist(travelOnly))
  assert.equal(contactAt(travelTl), 400)
  assert.ok(travelTl.props.some(p => p.look === 'cloud' && p.to === 1000))
  // Changing only the puff leaves contact unchanged and changes just the launch burst.
  const puffOnly = varyMist(MIST_POISON, { puff: { young: '#111111', old: '#222222', rate: 2 } })
  const puffTl = animate(poisonCast(), mist(puffOnly))
  assert.equal(contactAt(puffTl), 800)
  const launch = launchAt(puffTl)
  assert.equal(launch.burst!.rate, 2)
  assert.equal(launch.burst!.look[0].young, '#111111')
  assert.equal(launch.burst!.look[0].old, '#222222')
  assert.equal(puffTl.props.find(p => p.look === 'cloud')!.color, MIST_POISON.cloud.color)
  // The lab's Fairy Dust example does not add an automatic Poison condition.
  assert.ok(!fairy(poisonCast()).props.some(p => p.color === SHARED.conditions.poisoned))
})

test('a rate multiplier divides a part\'s duration and samples its original path at elapsed time times rate', () => {
  const clock = partClock(100, 400, 2)
  assert.equal(clock.from, 100)
  assert.equal(clock.to, 100 + 400 / 2)
  const elapsed = (clock.to - clock.from) * 0.5
  assert.equal(clock.local(0.5), elapsed * 2)
  assert.equal(clock.local(0.5), 200)
  // The gnaw arcs are a repeated part: only index 0 speeds up, index 1 stays at its default duration.
  const slow = build('RCL_001/Gnaw', GNAW), fast = build('RCL_001/Gnaw', vary(GNAW, { arcs: [{ rate: 2 }] }))
  const cast = fakeCast('RCL_001/Gnaw', [hit()])
  const a = slow(cast).props.filter(p => p.look === 'arc'), b = fast(cast).props.filter(p => p.look === 'arc')
  assert.equal(a[0].to - a[0].from, 620)
  assert.equal(b[0].to - b[0].from, 310)
  assert.equal(b[1].to - b[1].from, 620)
  const sampleAt = (p: typeof a[number], k: number) => { const out = { p: new Vector3(), q: new Quaternion(), s: 1 }; return { pose: out, opacity: p.sample(k, out)?.opacity } }
  const ra = sampleAt(a[0], 0.5), rb = sampleAt(b[0], 0.5)
  assert.deepEqual(rb.pose.p, ra.pose.p)
  assert.deepEqual(rb.pose.q, ra.pose.q)
  assert.equal(rb.pose.s, ra.pose.s)
  assert.equal(rb.opacity, ra.opacity)
  const rq = sampleAt(a[0], 0.25), rv = sampleAt(b[0], 0.25)
  assert.ok(Math.abs(rv.pose.p.x - rq.pose.p.x) < 1e-12)
  assert.ok(Math.abs(rv.opacity! - rq.opacity!) < 1e-12)
})

test('burst rate advances particle age in local seconds, including delayed emission and physics, and shortens burstEnd', () => {
  const look = [{ ...LOOKS.puff[0], wait: 0.2, over: 0.3, life: [0.5, 1] as [number, number] }]
  const p = pose(0, 0)
  assert.equal(burstEnd({ look, pose: p }), 1500)
  assert.equal(burstEnd({ look, pose: p, rate: 2 }), 750)
  assert.equal(burstEnd({ look, pose: p, tune: { rate: 4 } }), 375)

  const fixed = () => { let s = 1; return () => (s = s * 16807 % 2147483647) / 2147483647 }
  const slow = scatter(look, BURST, [0, 0], fixed())
  const fast = scatter(look, { ...BURST, rate: 2 }, [0, 0], fixed())
  assert.equal(slow.length, fast.length)
  for (let i = 0; i < slow.length; i++) {
    assert.equal(fast[i].rate, 2)
    assert.equal(fast[i].wait, slow[i].wait, 'emitter times stay in local seconds')
    assert.equal(fast[i].life, slow[i].life)
  }

  const particles = new Particles(new ThreeScene())
  const raw = particles as unknown as { time: number; until: number; parts: { origin: { array: Float32Array }; motion: { array: Float32Array }; rate: { array: Float32Array } } }
  raw.time = 10
  const one: Particle = { ...fast[0], wait: 1, life: 1, rate: 2 }
  particles.add([one], new Vector3(), 0)
  assert.equal(raw.parts.origin.array[3], 10 + 1 / 2, 'delayed emission starts in local seconds')
  assert.equal(raw.parts.motion.array[3], 1, 'life is in local seconds')
  assert.equal(raw.parts.rate.array[0], 2)
  assert.ok(Math.abs(raw.until - (10 + 1 / 2 + 1 / 2)) < 1e-9)

  // Scene.seal uses the converted burst end for the timeline duration.
  const s = new Scene(castForBurst())
  s.mark(0, undefined, { look: [{ ...LOOKS.impact[0], wait: 0, over: 1, life: [2, 2] }], pose: pose(0, 0), rate: 2 })
  assert.equal(s.seal().length, 1550)
})
function castForBurst(): Cast { return fakeCast('RCL_001/Gnaw', [hit()]) }

test('override merging keeps siblings and other keys intact, uses fresh nested emitter data, and rejects invalid input', () => {
  const looksBefore = JSON.stringify({ LOOKS, BURNS }), sharedBefore = JSON.stringify(SHARED)
  const gustBefore = JSON.stringify(GUST_FST), gnawBefore = JSON.stringify(GNAW)
  const poisonBefore = JSON.stringify(MIST_POISON), fairyBefore = JSON.stringify(FAIRY_MIST_EXAMPLE)

  const varied = vary(GUST_FST, { leaves: [{}, { color: '#123456' }], spiral: { spinRate: 2 } })
  assert.equal(varied.leaves[0].color, GUST_FST.leaves[0].color)
  assert.equal(varied.leaves[1].color, '#123456')
  assert.equal(varied.leaves[1].spanMs, GUST_FST.leaves[1].spanMs)
  assert.equal(varied.leaves[2].color, GUST_FST.leaves[2].color)
  assert.equal(varied.spiral.spinRate, 2)
  assert.equal(varied.spiral.spanMs, GUST_FST.spiral.spanMs)
  assert.notEqual(varied.leaves, GUST_FST.leaves)
  assert.notEqual(varied.spiral, GUST_FST.spiral)
  assert.throws(() => { (varied.leaves[0] as unknown as { color: string }).color = '#000000' }, TypeError, 'presets are readonly')

  const a = mist(MIST_POISON)(poisonCast()), b = mist(MIST_POISON)(poisonCast())
  const la = launchAt(a).burst!, lb = launchAt(b).burst!
  assert.notEqual(la.look, lb.look, 'each build gets fresh emitter arrays')
  assert.notEqual(la.look[0], lb.look[0], 'each build gets fresh emitter data')
  assert.notEqual(la.look, LOOKS.puff)
  assert.deepEqual(la.look[0], LOOKS.puff[0])

  // Invalid values are rejected by the vary helpers and by every builder.
  assert.throws(() => varyMist(MIST_POISON, { cloud: { color: 'red' as never } }))
  assert.throws(() => mist({ ...MIST_POISON, cloud: { ...MIST_POISON.cloud, color: '#12345' as never } }))
  assert.throws(() => mist({ ...MIST_POISON, cloud: { ...MIST_POISON.cloud, travelMs: Number.NaN } }))
  assert.throws(() => mist({ ...MIST_POISON, cloud: { ...MIST_POISON.cloud, travelMs: Number.POSITIVE_INFINITY } }))
  assert.throws(() => mist({ ...MIST_POISON, cloud: { ...MIST_POISON.cloud, travelMs: -1 } }))
  assert.throws(() => mist({ ...MIST_POISON, cloud: { ...MIST_POISON.cloud, travelMs: 0 } }))
  assert.throws(() => mist({ ...MIST_POISON, cloud: { ...MIST_POISON.cloud, growMs: 0 } }))
  assert.throws(() => mist({ ...MIST_POISON, cloud: { ...MIST_POISON.cloud, bobRate: 0 } }))
  assert.throws(() => mist({ ...MIST_POISON, cloud: { ...MIST_POISON.cloud, bobRate: Number.POSITIVE_INFINITY } }))
  assert.throws(() => mist({ ...MIST_POISON, puff: { ...MIST_POISON.puff, rate: -1 } }))
  assert.throws(() => mist({ ...MIST_POISON, puff: { ...MIST_POISON.puff, young: '#ggg' as never } }))
  assert.throws(() => mist({ ...MIST_POISON, fade: { startMs: 600, durationMs: 0 } }))
  assert.throws(() => mist({ ...MIST_POISON, fade: { startMs: -1, durationMs: 100 } }))
  assert.throws(() => vary(GNAW, { arcs: [{ fade: { startMs: 500, durationMs: -1 } }] }))
  assert.throws(() => vary(GNAW, { arcs: [{ fromMs: 500, toMs: 400 } as never] }))
  assert.throws(() => vary(GNAW, { arcs: [{ color: 'not-a-colour' as never }] }))

  // Building any of them leaves the defaults and the other presets untouched.
  assert.equal(JSON.stringify({ LOOKS, BURNS }), looksBefore)
  assert.equal(JSON.stringify(SHARED), sharedBefore)
  assert.equal(JSON.stringify(GUST_FST), gustBefore)
  assert.equal(JSON.stringify(GNAW), gnawBefore)
  assert.equal(JSON.stringify(MIST_POISON), poisonBefore)
  assert.equal(JSON.stringify(FAIRY_MIST_EXAMPLE), fairyBefore)
})

test('every existing key has a builder and a preset with per-part colours and timings', () => {
  assert.equal(Object.keys(PRESETS).length, KEYS.length)
  for (const key of KEYS) {
    assert.equal(typeof BUILDERS[key], 'function', key)
    const preset = PRESETS[key]
    assert.ok(preset, key)
    const json = JSON.stringify(preset)
    assert.match(json, /#[0-9a-fA-F]{6}/, `${key} has no colour setting`)
    assert.match(json, /"(?:[a-zA-Z]+Ms|rate|spinRate|pulseRate)"/, `${key} has no timing or rate setting`)
    const varied = vary(preset as object, {})
    assert.notEqual(varied, preset, key)
    assert.equal(typeof build(key, varied), 'function', key)
    assert.equal(typeof animate(fakeCast(key, outcomesOf(key)), build(key, varied)), 'object', key)
  }
})

test('two mist variants work side by side and alternately in one session without mutating each other', () => {
  const poisonDef = mist(MIST_POISON), fairyDef = mist(FAIRY_MIST_EXAMPLE)
  const poisonBefore = JSON.stringify(MIST_POISON), fairyBefore = JSON.stringify(FAIRY_MIST_EXAMPLE), gustBefore = JSON.stringify(PRESETS['FST_003/Gust'])
  const scene = new ThreeScene(), stage = new Stage(scene, { at: () => {} })
  for (let i = 0; i < 3; i++) {
    const p = animate(poisonCast(), poisonDef), f = animate(poisonCast(), fairyDef)
    assert.equal(contactAt(p), 800)
    assert.equal(contactAt(f), 400)
    assert.equal(p.props.find(x => x.look === 'cloud')!.color, '#9d6ad8')
    assert.equal(f.props.find(x => x.look === 'cloud')!.color, '#ff93d2')
    const lp = launchAt(p).burst!.look[0], lf = launchAt(f).burst!.look[0]
    assert.equal(lp.young, '#8d5cd6'); assert.equal(lp.old, '#4b2f7a')
    assert.equal(lf.young, '#ffd4ef'); assert.equal(lf.old, '#dc629e')
    assert.notEqual(launchAt(p).burst!.look, launchAt(f).burst!.look)
    stage.show(p, -1, 800); stage.show(f, -1, 400)
    stage.show(p, 800, p.length); stage.show(f, 400, f.length)
    assert.equal(stage.busy, false)
  }
  stage.dispose()
  assert.equal(JSON.stringify(MIST_POISON), poisonBefore)
  assert.equal(JSON.stringify(FAIRY_MIST_EXAMPLE), fairyBefore)
  assert.equal(JSON.stringify(PRESETS['FST_003/Gust']), gustBefore)
})

test('shared defaults for conditions, shields, misses and calm are overridable without changing the defaults', () => {
  const defaults = JSON.stringify(SHARED)
  const shared = varyShared({
    conditions: { poisoned: '#010203' },
    calm: { ms: 500, color: '#123456', size: 1, opacity: 0.5 },
    miss: { fallbackAt: 123, sound: 'tick' },
    contact: { shield: { color: '#abcdef', sound: 'shield', durationMs: 400, r0: 0.5, r1: 1.1 } },
    fallbackShield: { at: 200, durationMs: 400, color: '#abcdef', sound: 'shield', r0: 0.5, r1: 1.1 },
  })
  assert.notEqual(shared, SHARED)
  assert.equal(SHARED.conditions.poisoned, '#9b4dff')
  const custom = build('UNB_011/Poison Powder', vary(MIST_POISON, { shared }))
  const poisoned = animate(fakeCast('UNB_011/Poison Powder', [hit(), { what: 'condition', target: tgt(), which: 'poisoned' }]), custom)
  assert.ok(poisoned.props.some(p => p.color === '#010203'), 'overridden condition colour')
  assert.ok(!poisoned.props.some(p => p.color === '#9b4dff'), 'default condition colour not used')
  const missed = animate(poisonCast({ missed: true }), custom)
  assert.ok(missed.markers.some(m => m.at === 123 && m.sound === 'tick'), 'overridden miss marker')
  const calm = animate(poisonCast({ calm: true }), custom)
  assert.equal(calm.length, 500)
  assert.ok(calm.props.every(p => p.look === 'glow' && p.color === '#123456'))
  const prevented = animate(fakeCast('UNB_011/Poison Powder', [hit(tgt(), 0, { prevented: true })]), custom)
  assert.ok(prevented.props.some(p => p.look === 'shield' && p.from === 800 && p.to === 1200 && p.color === '#abcdef'))
  assert.equal(JSON.stringify(SHARED), defaults)
})

test('finalize recomputes bounds, sorted markers and duration after every part, including fallback shields', () => {
  const cast = fakeCast('UNB_011/Poison Powder', [hit(tgt(), 0, { prevented: true })])
  const shared = varyShared({ fallbackShield: { at: 2000, durationMs: 500, color: '#abcdef', sound: 'shield', r0: 0.5, r1: 1.1 } })
  const base = Object.assign(((_cast: Cast): Timeline => ({
    length: 500, bounds: [], motions: [], props: [], markers: [{ at: 900 }, { at: 100 }],
  })) as BuiltDefinition, { shared })
  const tl = animate(cast, base)
  assert.ok(tl.length >= 2500, `length is ${tl.length}`)
  assert.deepEqual(tl.markers.map(m => m.at), [100, 900, 2000])
  const shield = tl.props.find(p => p.look === 'shield')!
  assert.ok(shield && shield.color === '#abcdef' && shield.from === 2000 && shield.to === 2500)
  assert.ok(tl.bounds.length > 0, 'bounds still hold the target after the fallback')
  const target = tgtPlacePose(cast).p
  assert.ok(tl.bounds.some(p => Math.abs(p.x - target.x) < 0.4 && Math.abs(p.z - target.z) < 0.4))
})
const tgtPlacePose = (cast: Cast) => cast.at(tgt())

test('changing one part in the lab leaves its siblings and other keys intact', () => {
  const beforePoison = JSON.stringify(MIST_POISON), beforeGust = JSON.stringify(PRESETS['FST_003/Gust'])
  const model = clone(MIST_POISON) as unknown as { cloud: { color: string; travelMs: number; bobRate: number; growMs: number }; fade: { startMs: number; durationMs: number }; puff: { young: string; old: string; rate: number }; sounds: { launch: string; contact: string } }
  const siblings = { fade: { ...model.fade }, puff: { ...model.puff }, sounds: { ...model.sounds }, travelMs: model.cloud.travelMs, bobRate: model.cloud.bobRate, growMs: model.cloud.growMs }
  model.cloud.color = '#abcdef'
  const tl = animate(poisonCast(), build('UNB_011/Poison Powder', model as unknown as object))
  assert.equal(tl.props.find(p => p.look === 'cloud')!.color, '#abcdef')
  assert.equal(contactAt(tl), 800)
  assert.deepEqual(model.fade, siblings.fade)
  assert.deepEqual(model.puff, siblings.puff)
  assert.deepEqual(model.sounds, siblings.sounds)
  assert.equal(model.cloud.travelMs, siblings.travelMs)
  assert.equal(model.cloud.bobRate, siblings.bobRate)
  assert.equal(model.cloud.growMs, siblings.growMs)
  assert.equal(launchAt(tl).burst!.look[0].young, '#8d5cd6')
  assert.equal(JSON.stringify(MIST_POISON), beforePoison)
  assert.equal(JSON.stringify(PRESETS['FST_003/Gust']), beforeGust)
  const gustBase = animate(fakeCast('FST_003/Gust', outcomesOf('FST_003/Gust')))
  const gustVaried = animate(fakeCast('FST_003/Gust', outcomesOf('FST_003/Gust')), build('FST_003/Gust', vary(GUST_FST, {})))
  assert.deepEqual(snapshotTimeline(gustVaried), snapshotTimeline(gustBase))
})
