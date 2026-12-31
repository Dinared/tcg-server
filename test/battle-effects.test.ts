import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Quaternion, Scene as ThreeScene, Vector3 } from 'three'
import { animate, CALM_MS, MAIN } from '../client/src/battle/animations.ts'
import { vary } from '../client/src/battle/authoring.ts'
import { build, PRESETS } from '../client/src/battle/catalog.ts'
import { Stage } from '../client/src/battle/stage.ts'
import type { Prop, Timeline } from '../client/src/battle/types.ts'
import type { RegistryKey, BattleOutcome } from '../shared/battle.ts'
import { fakeCast, tgt } from './battle-casts.ts'
import {
  FIXTURE_FRONT, attach, bench, cardPlace, cards, fixtureOf, recovery, src, zone,
} from './battle-keys.ts'

const NEW_KEYS: RegistryKey[] = [
  'PAL_105/Gather Materials', 'VIV_064/Lunar Blessing', 'TEU_025/Powerful Squall', 'PGO_017/Vitality Spring',
  'CRZ_141', 'RCL_159', 'SVI_175', 'SCR_133', 'TEF_144', 'CRE_140', 'PAL_171', 'PAL_193',
  'ASR_147', 'CRZ_136', 'BST_129', 'RCL_156', 'GRI_120',
]
const CONTACT_SOUNDS = ['thump', 'knock', 'tick', 'slap', 'crunch', 'shield', 'trill', 'rubber', 'snap', 'clang', 'bump', 'smack', 'bell', 'clank', 'anvil', 'slam', 'crash', 'plink', 'pulse', 'grind', 'whirl', 'splash', 'spurt', 'rush', 'wetthud', 'roar', 'buzz', 'swash', 'crack', 'breaker']
const out = () => ({ p: new Vector3(), q: new Quaternion(), s: 1 })
const at = (p: Prop, k: number) => { const o = out(); const r = p.sample(k, o); return { ...o, opacity: r?.opacity ?? 1 } }
const xz = (p: Vector3, q: Vector3) => Math.hypot(p.x - q.x, p.z - q.z)
const idx = <T extends object>(key: RegistryKey): T => PRESETS[key] as unknown as T

test('Lunar Blessing separates healing light from cleared-condition wisps and shows neither when absent', () => {
  const key: RegistryKey = 'VIV_064/Lunar Blessing'
  const P = idx<{ heal: { color: string }; cure: { color: string }; crescent: { color: string } }>(key)
  const full = animate(fakeCast(key, [recovery(src(), 30, ['poisoned'])]))
  assert.ok(full.props.some(p => p.look === 'crescent' && p.rim === (PRESETS[key] as unknown as { crescent: { rim: string } }).crescent.rim), 'crescent with rim')
  assert.ok(full.props.some(p => p.look === 'glow' && p.color === P.heal.color), 'healing light for restored HP')
  assert.ok(full.props.some(p => p.look === 'cloud' && p.color === P.cure.color), 'cure wisps for cleared conditions')
  const cureOnly = animate(fakeCast(key, [recovery(src(), 0, ['poisoned'])]))
  assert.equal(cureOnly.props.some(p => p.color === P.heal.color), false, 'no healing light when healed is 0')
  assert.ok(cureOnly.props.some(p => p.look === 'cloud' && p.color === P.cure.color), 'cure wisps when only cured')
  const healOnly = animate(fakeCast(key, [recovery(src(), 30, [])]))
  assert.ok(healOnly.props.some(p => p.look === 'glow' && p.color === P.heal.color), 'healing light when only healed')
  assert.equal(healOnly.props.some(p => p.color === P.cure.color), false, 'no cure wisps when nothing was cured')
  const empty = animate(fakeCast(key, []))
  assert.equal(empty.props.some(p => p.color === P.heal.color || p.color === P.cure.color), false, 'no marks when nothing happened')
  assert.ok(empty.props.some(p => p.look === 'crescent'), 'crescent still lowers on its own')
})

test('Gather Materials sweeps the discard cost and drums out the draws', () => {
  const key: RegistryKey = 'PAL_105/Gather Materials', sample = fixtureOf(key).outcomes
  const tl = animate(fakeCast(key, [...sample]))
  assert.equal(tl.props.filter(p => p.look === 'sweep').length, 1, 'one discard sweep')
  assert.ok(tl.markers.some(m => m.sound === 'sweep'), 'sweep sound')
  assert.equal(tl.props.filter(p => p.look === 'cardback').length, 2, 'two drawn card backs')
  assert.ok(tl.markers.filter(m => m.sound === 'tap').length >= 2, 'drummed draw beats')
  const drawOnly = animate(fakeCast(key, [cards('deck', 'hand', 3)]))
  assert.equal(drawOnly.props.filter(p => p.look === 'sweep').length, 0, 'no discard sweep without the cost')
  assert.equal(drawOnly.props.filter(p => p.look === 'cardback').length, 3, 'draw beats still play')
})

test('Powerful Squall and Vitality Spring use ordered attach recipients and counts', () => {
  const host = cardPlace('own', { seat: 0, x: 1, z: 1, turn: 0 })
  const energy = [cardPlace('energy1', { seat: 0, x: 1.2, z: 1.1, turn: 0 }), cardPlace('energy2', { seat: 0, x: 1.4, z: 1.1, turn: 0 })]
  const sqKey: RegistryKey = 'TEU_025/Powerful Squall'
  const sqCast = fakeCast(sqKey, [attach(host, energy, zone('deck'))]), sq = animate(sqCast)
  assert.equal(sq.props.filter(p => p.look === 'spiral' || p.look === 'cloud').length, 4, 'rain swirl above the deck')
  const drops = sq.props.filter(p => p.look === 'bubble')
  assert.equal(drops.length, 2, 'one drop per attached card')
  const sqBounds = sq.bounds
  for (const p of energy) assert.ok(sqBounds.some(b => xz(b, sqCast.at(p).p) < 0.8), 'recipient card stays in frame')
  for (const drop of drops) {
    const end = at(drop, 1).p
    assert.ok(energy.some(p => xz(sqCast.at(p).p, end) < 1e-6), 'drop lands on an actual recipient card')
  }
  const ring = sq.props.find(p => p.look === 'ring')!
  assert.ok(ring && xz(at(ring, 0.5).p, sqCast.at(host).p) < 1e-6, 'landing ring on the host outcome, not the guessed board')
  assert.notEqual(Math.hypot(sqCast.at(host).p.x - sqCast.at(tgt()).p.x, sqCast.at(host).p.z - sqCast.at(tgt()).p.z) < 1e-6, true)

  const vsKey: RegistryKey = 'PGO_017/Vitality Spring'
  const vsCast = fakeCast(vsKey, [attach(host, energy, zone('hand'))]), vs = animate(vsCast)
  const arcs = vs.props.filter(p => p.look === 'trail')
  assert.equal(arcs.length, 2, 'one fountain arc per attached card')
  for (const arc of arcs) {
    const end = at(arc, 1).p
    assert.ok(energy.some(p => xz(vsCast.at(p).p, end) < 1e-6), 'arc lands on an actual recipient card')
  }
  assert.equal(vs.props.filter(p => p.look === 'bubble').length, 2, 'ascending pops per recipient')
  for (const p of [host, ...energy]) assert.ok(vs.bounds.some(b => xz(b, vsCast.at(p).p) < 0.8), 'outcome place stays in frame')
  assert.equal(vs.markers.some(m => m.sound === 'spring'), true)
})

test('Crispin splits sparks toward the hand and the attachment host', () => {
  const key: RegistryKey = 'SCR_133', cast = fakeCast(key, [...fixtureOf(key).outcomes]), tl = animate(cast)
  const trails = tl.props.filter(p => p.look === 'trail')
  assert.equal(trails.length, 2, 'two split branches')
  const hand = cast.at(zone('hand')).p, host = cast.at(tgt()).p
  const ends = trails.map(p => at(p, 1).p)
  assert.ok(ends.some(p => xz(p, hand) < 1e-6), 'one branch reaches the hand')
  assert.ok(ends.some(p => xz(p, host) < 1e-6), 'one branch reaches the attachment host')
  assert.ok(tl.props.filter(p => p.look === 'starburst').length >= 2, 'sparks at both destinations')
  assert.ok(tl.markers.some(m => m.sound === 'sizzle'), 'sizzling split tone')
  const handOnly = animate(fakeCast(key, [cards('deck', 'hand', 2, [FIXTURE_FRONT])]))
  assert.equal(handOnly.props.filter(p => p.look === 'trail').length, 1, 'no host branch without an attach outcome')
})

test('Poffin, Artazon and Brooklet Hill mark their ordered Bench destinations', () => {
  for (const key of ['TEF_144', 'PAL_171', 'GRI_120'] as RegistryKey[]) {
    const sample = fixtureOf(key).outcomes, cast = fakeCast(key, [...sample]), tl = animate(cast)
    const spots = sample.flatMap(o => (o.what === 'bench' ? [o.card] : [])).map(p => cast.at(p))
    const rings = tl.props.filter(p => p.look === 'ring')
    assert.equal(rings.length, spots.length, `${key} has one landing ring per Bench card`)
    for (const ring of rings) assert.ok(spots.some(s => xz(at(ring, 0).p, s.p) < 1e-6), `${key} ring at a Bench destination`)
    if (key !== 'TEF_144') {
      const trails = tl.props.filter(p => p.look === 'trail')
      assert.ok(trails.length >= 1, `${key} trail from the Stadium`)
      for (const trail of trails) assert.ok(spots.some(s => xz(at(trail, 1).p, s.p) < 1e-6), `${key} trail ends at the Bench card`)
      for (const trail of trails) assert.ok(xz(at(trail, 0).p, cast.source.p) < 1e-6, `${key} trail starts at the Stadium anchor`)
    }
  }
})

test('Rare Candy shows its two bands and pile trail only with an evolve outcome', () => {
  const key: RegistryKey = 'CRZ_141'
  const P = PRESETS[key] as unknown as { bands: readonly { color: string }[] }
  const tl = animate(fakeCast(key, [...fixtureOf(key).outcomes]))
  const spirals = tl.props.filter(p => p.look === 'spiral')
  assert.equal(spirals.length, 2)
  assert.deepEqual(new Set(spirals.map(p => p.color)), new Set(P.bands.map(b => b.color)))
  assert.ok(tl.props.some(p => p.look === 'trail'), 'trail from the evolve pile')
  assert.ok(tl.markers.some(m => m.sound === 'rise'))
  const none = animate(fakeCast(key, []))
  assert.equal(none.props.some(p => p.look === 'spiral' || p.look === 'trail'), false, 'no bands without an evolve outcome')
  assert.ok(none.markers.some(m => m.sound === 'rise'), 'source-only fallback marker')
})

test('Full Heal and Therapeutic Energy are cure-only and do not add healing light or repeat marks', () => {
  const fhKey: RegistryKey = 'RCL_159'
  const FH = PRESETS[fhKey] as unknown as { heal: { color: string }; cure: { color: string } }
  const fh = animate(fakeCast(fhKey, [...fixtureOf(fhKey).outcomes]))
  assert.ok(fh.props.some(p => p.look === 'cloud' && p.color === FH.cure.color), 'cure wisps')
  assert.equal(fh.props.some(p => p.color === FH.heal.color), false, 'no healing light for a cure-only sample')
  assert.ok(fh.props.some(p => p.look === 'sweep'), 'clean sweep')
  assert.ok(fh.markers.some(m => m.sound === 'cleanse'))
  const fhEmpty = animate(fakeCast(fhKey, []))
  assert.equal(fhEmpty.props.some(p => p.look === 'sweep' || p.color === FH.cure.color), false, 'no marks when nothing was cured')
  assert.ok(fhEmpty.markers.some(m => m.sound === 'cleanse'))

  const thKey: RegistryKey = 'PAL_193'
  const TH = PRESETS[thKey] as unknown as { heal: { color: string }; cure: { color: string } }
  const th = animate(fakeCast(thKey, [...fixtureOf(thKey).outcomes]))
  assert.ok(th.props.some(p => p.look === 'ring'), 'unwind rings around the host')
  assert.ok(th.props.some(p => p.look === 'cloud' && p.color === TH.cure.color), 'cure wisps')
  assert.equal(th.props.some(p => p.color === TH.heal.color), false, 'no healing light')
  assert.ok(th.markers.some(m => m.sound === 'release'))
  const thEmpty = animate(fakeCast(thKey, []))
  assert.equal(thEmpty.props.some(p => p.look === 'ring' || p.color === TH.cure.color), false, 'no unwind without cured conditions')
  assert.ok(thEmpty.markers.some(m => m.sound === 'release'))
})

test('Irida and Jacq gate ribbons and sparkles on public fronts, and Nessa pulls discard to hand', () => {
  const irKey: RegistryKey = 'ASR_147'
  const publicFind = animate(fakeCast(irKey, [cards('deck', 'hand', 1, [FIXTURE_FRONT])]))
  assert.ok(publicFind.props.some(p => p.look === 'sweep'), 'blue ribbon around a public find')
  assert.ok(publicFind.props.some(p => p.look === 'star'), 'icy sparkle')
  const hidden = animate(fakeCast(irKey, [cards('deck', 'hand', 1)]))
  assert.equal(hidden.props.some(p => p.look === 'sweep' || p.look === 'star'), false, 'no ribbon or sparkle without fronts')
  assert.equal(hidden.props.filter(p => p.look === 'cardback').length, 1, 'card back still travels')
  assert.ok(publicFind.markers.some(m => m.sound === 'tinkle'))

  const jacKey: RegistryKey = 'SVI_175'
  const fanCount = (PRESETS[jacKey] as unknown as { fan: { count: number } }).fan.count
  const jac = animate(fakeCast(jacKey, [...fixtureOf(jacKey).outcomes]))
  assert.ok(jac.props.filter(p => p.look === 'cardback').length >= fanCount + 2, 'fan silhouettes plus two cards')
  assert.ok(jac.props.some(p => p.look === 'star'), 'revealed-front sparkle')
  const jacHidden = animate(fakeCast(jacKey, [cards('deck', 'hand', 1)]))
  assert.equal(jacHidden.props.some(p => p.look === 'star'), false, 'no sparkle without fronts')
  assert.ok(jac.markers.some(m => m.sound === 'riffle'))

  const nessKey: RegistryKey = 'CRZ_136', nessCast = fakeCast(nessKey, [...fixtureOf(nessKey).outcomes]), ness = animate(nessCast)
  const wash = ness.props.find(p => p.look === 'wave')!
  assert.ok(wash && wash.rim, 'receding wash')
  assert.ok(xz(at(wash, 0).p, nessCast.at(zone('discard')).p) < 1e-6, 'wash starts at discard')
  assert.ok(xz(at(wash, 1).p, nessCast.at(zone('hand')).p) < 1e-6, 'wash pulls to hand')
  assert.equal(ness.props.filter(p => p.look === 'cardback').length, 2)
  assert.ok(ness.markers.some(m => m.sound === 'recede'))
})

test('Fog Crystal, Level Ball and Capacious Bucket build their simple card flows', () => {
  const fogKey: RegistryKey = 'CRE_140'
  const fog = animate(fakeCast(fogKey, [...fixtureOf(fogKey).outcomes]))
  const prism = fog.props.find(p => p.look === 'prism')
  assert.ok(prism && prism.rim, 'prism with rim')
  const cloudCount = (PRESETS[fogKey] as unknown as { clouds: readonly unknown[] }).clouds.length
  assert.equal(fog.props.filter(p => p.look === 'cloud').length, cloudCount, 'mist clouds gather into the prism')
  assert.equal(fog.props.filter(p => p.look === 'cardback').length, 1)
  assert.ok(fog.markers.some(m => m.sound === 'glass'))

  const levelKey: RegistryKey = 'BST_129'
  const level = animate(fakeCast(levelKey, [...fixtureOf(levelKey).outcomes]))
  const ring = level.props.find(p => p.look === 'ring')!
  assert.ok(ring, 'measuring ring')
  assert.ok(at(ring, 0).s > at(ring, 1).s, 'ring contracts over the deck')
  assert.equal(level.props.filter(p => p.look === 'cardback').length, 1)
  assert.ok(level.markers.some(m => m.sound === 'latch'))

  const bucketKey: RegistryKey = 'RCL_156'
  const bucket = animate(fakeCast(bucketKey, [...fixtureOf(bucketKey).outcomes]))
  const dropCount = (PRESETS[bucketKey] as unknown as { droplets: { count: number } }).droplets.count
  assert.equal(bucket.props.filter(p => p.look === 'bubble').length, dropCount, 'droplets tipped toward the hand')
  assert.equal(bucket.props.filter(p => p.look === 'cardback').length, 3)
  assert.ok(bucket.markers.some(m => m.sound === 'slosh'))
})

test('the new effects keep empty-outcome fallbacks and calm and miss policies', () => {
  const sample = (key: RegistryKey): BattleOutcome[] => [...fixtureOf(key).outcomes]
  for (const key of NEW_KEYS) {
    const empty = animate(fakeCast(key, []))
    assert.ok(empty.length >= 1000 && empty.length <= 2600, `${key} empty length ${empty.length}`)
    assert.ok(empty.markers.length > 0 || empty.props.length > 0, `${key} has no source-only fallback`)
    const calmTl = animate(fakeCast(key, sample(key), { calm: true }))
    assert.equal(calmTl.length, CALM_MS, key)
    assert.equal(calmTl.motions.length, 0, key)
    assert.ok(calmTl.props.length > 0 && calmTl.props.every(p => p.look === 'glow'), `${key} calm glows`)
    assert.equal(calmTl.markers.find(m => m.at === 0)?.sound, MAIN[key], key)
    const miss = animate(fakeCast(key, sample(key), { missed: true })), tl: Timeline = miss
    assert.ok(tl.markers.some(m => m.sound === 'swish'), `${key} miss swish`)
    assert.equal(tl.markers.some(m => m.burst), false, `${key} miss burst`)
    assert.equal(tl.motions.some(m => m.id === 'tgt'), false, `${key} miss recoil`)
    for (const m of tl.markers) assert.ok(!CONTACT_SOUNDS.includes(m.sound!), `${key} miss plays contact ${m.sound}`)
  }
})

test('the stage draws the new crescent and prism shapes with their rims and leaves nothing behind', () => {
  for (const key of ['VIV_064/Lunar Blessing', 'CRE_140'] as RegistryKey[]) {
    const scene = new ThreeScene(), stage = new Stage(scene, { at: () => {} })
    const tl = animate(fakeCast(key, [...fixtureOf(key).outcomes]))
    stage.show(tl, -1, tl.length / 2)
    assert.ok(stage.count > 0, `${key} props are drawn`)
    assert.ok(tl.props.some(p => (p.look === 'crescent' || p.look === 'prism') && p.rim), `${key} has a rimmed new shape`)
    stage.show(tl, tl.length / 2, tl.length + 500)
    assert.equal(stage.count, 0, `${key} leaves nothing drawn`)
    assert.ok(scene.children.every(c => !c.visible), `${key} hides its meshes`)
    stage.dispose()
  }
})

test('new effect presets accept per-part overrides and reset without mutating defaults or siblings', () => {
  for (const key of NEW_KEYS) {
    const preset = PRESETS[key] as object, before = JSON.stringify(preset)
    const blank = vary(preset, {})
    assert.notEqual(blank, preset)
    assert.equal(typeof build(key, blank), 'function')
    assert.equal(JSON.stringify(preset), before)
  }
  const key: RegistryKey = 'VIV_064/Lunar Blessing'
  type Moon = { crescent: { color: string }; heal: { color: string }; cure: { color: string } }
  const base = PRESETS[key] as unknown as Moon, before = JSON.stringify(PRESETS[key])
  const varied = vary(base as object, { crescent: { color: '#123456' } }) as unknown as Moon
  assert.equal(varied.crescent.color, '#123456')
  assert.equal(varied.heal.color, base.heal.color)
  assert.equal(varied.cure.color, base.cure.color)
  const tl = animate(fakeCast(key, [recovery(src(), 30, ['poisoned'])]), build(key, varied as unknown as object))
  assert.ok(tl.props.some(p => p.look === 'crescent' && p.color === '#123456'))
  assert.ok(tl.props.some(p => p.look === 'glow' && p.color === base.heal.color))
  assert.equal(JSON.stringify(PRESETS[key]), before, 'the default preset is untouched')
})

test('new effect presets use the reusable builders and attach sample outcomes do not touch board places', () => {
  const host = cardPlace('far', { seat: 0, x: -2, z: 2, turn: 0 })
  const card = cardPlace('far2', { seat: 0, x: -1.8, z: 2, turn: 0 })
  for (const key of ['TEU_025/Powerful Squall', 'PGO_017/Vitality Spring'] as RegistryKey[]) {
    const cast = fakeCast(key, [attach(host, [card], zone('deck'))]), tl = animate(cast)
    const rings = tl.props.filter(p => p.look === 'ring')
    assert.equal(rings.length, 1, key)
    assert.ok(xz(at(rings[0], 0).p, cast.at(host).p) < 1e-6, `${key} uses the outcome host, not the board`)
    assert.equal(xz(at(rings[0], 0).p, cast.at(tgt()).p) < 1e-6, false, `${key} does not use the board Active`)
    assert.equal(xz(at(rings[0], 0).p, cast.at(bench()).p) < 1e-6, false, `${key} does not use the board Bench`)
  }
})
