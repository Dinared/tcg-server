import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Quaternion, Scene, Vector3 } from 'three'
import type { CardPose } from '../client/src/actionCam.ts'
import { ANIMATIONS, animate, CALM_MS, MAIN } from '../client/src/battle/animations.ts'
import { CONTACT, flat, lunge, trace, bounds, END, figure, poses } from '../client/src/battle/moves.ts'
import { CONDITION_COLOR, LOOKS } from '../client/src/battle/parts.ts'
import { RECIPES, play } from '../client/src/battle/sounds.ts'
import { Stage } from '../client/src/battle/stage.ts'
import type { Cast, Motion, Prop, SoundName, Timeline } from '../client/src/battle/types.ts'
import { ATTACK_KEYS, EFFECT_KEYS, FALLBACK, MOVE_KEYS, TACKLE, battleKey, type BattleKey, type RegistryKey } from '../shared/battle.ts'
import { PRESETS } from '../client/src/battle/catalog.ts'
import { ACCENTS } from '../client/src/battle/movePresets.ts'
import { snapshotTimeline } from './battle-casts.ts'
import type { BattleAction, BattleOutcome, BattlePlace, Condition } from '../shared/battle.ts'
import type { ActionCue } from '../shared/messages.ts'
import type { CardFront } from '../shared/types.ts'
import { CARD_H, CARD_W, seats } from '../shared/layout.ts'
import { options } from '../client/src/options.ts'
import { ActionCam, TRAVEL_MS } from '../client/src/actionCam.ts'
import { SeatCamera } from '../client/src/camera.ts'
import { BATTLE_KEY_FIXTURES, fixtureOf } from './battle-keys.ts'
import { SHARED } from '../client/src/battle/authoring.ts'

const UP = new Vector3(0, 1, 0)
const KEYS: RegistryKey[] = [...ATTACK_KEYS, ...EFFECT_KEYS, ...MOVE_KEYS]
const MOVE_SOUNDS: SoundName[] = MOVE_KEYS.map((name): SoundName => `move:${name}`)
const SOUNDS: SoundName[] = ['dart', 'tick', 'whoosh', 'thump', 'swish', 'shield', 'bubble', 'crunch', 'knock', 'flutter', 'pop', 'whistle', 'coil', 'gale', 'ping', 'slap', 'zip', 'hiss', 'chime', 'airbeat', 'shimmer', 'rattle', 'paper', 'tap', 'whisper', 'click', 'plume', 'rustle', 'slide', 'ratchet', 'breeze', 'trill', 'rubber', 'flick', 'snap', 'clink', 'clang', 'bump', 'smack', 'bell', 'clank', 'anvil', 'slam', 'crash', 'twinkle', 'plink', 'pulse', 'chirp', 'grind', 'patter', 'whirl', 'squeeze', 'splash', 'spurt', 'rush', 'wetthud', 'roar', 'bloop', 'buzz', 'swash', 'crack', 'breaker', 'sweep', 'glassy', 'squall', 'spring', 'rise', 'cleanse', 'riffle', 'sizzle', 'plop', 'glass', 'brush', 'release', 'tinkle', 'recede', 'latch', 'slosh', 'trickle', ...MOVE_SOUNDS]
/** The sounds that mean contact with something. A miss has none of them. */
const CONTACT_SOUNDS: SoundName[] = ['thump', 'knock', 'tick', 'slap', 'crunch', 'shield', 'trill', 'rubber', 'snap', 'clang', 'bump', 'smack', 'bell', 'clank', 'anvil', 'slam', 'crash', 'plink', 'pulse', 'grind', 'whirl', 'splash', 'spurt', 'rush', 'wetthud', 'roar', 'buzz', 'swash', 'crack', 'breaker', ...MOVE_SOUNDS]
const front = { name: 'Test card', text: '', url: '' } as unknown as CardFront
const CONDITION_ORDER: Condition[] = ['poisoned', 'confused', 'burned', 'asleep', 'paralyzed']

/** A pose lying flat at (x, z) and turned `yaw` radians. */
const pose = (x: number, z: number, yaw = 0, s = 1): CardPose => ({ p: new Vector3(x, 0.01, z), q: new Quaternion().setFromAxisAngle(UP, yaw), s })

/** A cast for the test: the source is in front of the seat, the defender across the mat, and the seat is turned by `yaw` (0 or PI are the two seats). */
function fakeCast(key: BattleKey, outcomes: BattleOutcome[], o: { missed?: true; calm?: boolean; yaw?: number; turn?: number; accent?: string; cue?: ActionCue } = {}): Cast {
  const yaw = o.yaw ?? 0
  const seat = (x: number, z: number): [number, number] => [x * Math.cos(yaw) + z * Math.sin(yaw), -x * Math.sin(yaw) + z * Math.cos(yaw)]
  const spots: Record<string, [number, number, number]> = { src: [0, 1.5, 0], tgt: [0, -1.5, o.turn ?? 1], bench: [2, -1.5, 0] }
  const card = (id: string): BattlePlace => { const [x, z, t] = spots[id]; const [wx, wz] = seat(x, z); return { at: 'card', id, seat: 0, x: wx, z: wz, turn: t, front } }
  const source = card('src') as Extract<BattlePlace, { at: 'card' }>
  const action: BattleAction = { id: 'a', key, seat: 0, cue: o.cue ?? {} as ActionCue, source, missed: o.missed, outcomes, ...(o.accent ? { accent: o.accent } : {}) }
  const world: Record<string, CardPose> = Object.fromEntries(Object.entries(spots).map(([id, [x, z, t]]) => { const [wx, wz] = seat(x, z); return [id, { p: new Vector3(wx, 0.01, wz), q: new Quaternion().setFromAxisAngle(UP, yaw + t * Math.PI / 2), s: 1 }] }))
  const at = (place: BattlePlace): CardPose => {
    if (place.at === 'card' && world[place.id]) return world[place.id]
    if (place.at === 'card') return { p: new Vector3(place.x, 0.01, place.z), q: new Quaternion().setFromAxisAngle(UP, yaw + place.turn * Math.PI / 2), s: 1 }
    const [x, z] = place.zone === 'deck' ? [-3, 0] : place.zone === 'discard' ? [3, -1] : [3, 0.5]; const [wx, wz] = seat(x, z)
    return { p: new Vector3(wx, 0.01, wz), q: new Quaternion().setFromAxisAngle(UP, yaw), s: 1 }
  }
  return { action, source: at(source), at, calm: !!o.calm }
}
const tgt = (id = 'tgt'): BattlePlace => ({ at: 'card', id, seat: 1, x: 0, z: -1.5, turn: 1, front })
const hit = (target: BattlePlace = tgt(), damage = 30, extra: Partial<{ prevented: true }> = {}): BattleOutcome => ({ what: 'hit', target, damage, ...extra })
/** The explicit outcome sample of each key, from the checked-in fixture. */
const outcomesOf = (key: RegistryKey): BattleOutcome[] => [...fixtureOf(key).outcomes]
/** The keys whose sample reaches a defender, so that conditions on it are visible. */
const TARGETED = new Set<RegistryKey>(KEYS.filter(key => outcomesOf(key).some(o => (o.what === 'hit' || o.what === 'condition' || o.what === 'recovery') && o.target.at === 'card')))

const near = (a: Vector3, b: Vector3) => a.distanceTo(b) < 1e-9
const finite = (n: number) => assert.ok(Number.isFinite(n), `not finite: ${n}`)
const finiteP = (p: CardPose) => { for (const n of [p.p.x, p.p.y, p.p.z, p.q.x, p.q.y, p.q.z, p.q.w, p.s]) finite(n) }
/** Where the points of a motion go, in the picture's box. */
const inside = (pts: Vector3[], list: Vector3[]) => {
  const x0 = Math.min(...list.map(p => p.x)), x1 = Math.max(...list.map(p => p.x)), z0 = Math.min(...list.map(p => p.z)), z1 = Math.max(...list.map(p => p.z))
  for (const p of pts) assert.ok(p.x >= x0 - 1e-9 && p.x <= x1 + 1e-9 && p.z >= z0 - 1e-9 && p.z <= z1 + 1e-9, `outside the bounds: ${p.x}, ${p.z}`)
}
/** Gap between two flat rectangles along a flat direction: above zero, they do not overlap. */
function gapAlong(a: CardPose, b: CardPose, u: { x: number; z: number }): number {
  const support = (c: CardPose) => {
    const ex = new Vector3(1, 0, 0).applyQuaternion(c.q), ez = new Vector3(0, 0, 1).applyQuaternion(c.q)
    return c.s * (CARD_W / 2 * Math.abs(ex.x * u.x + ex.z * u.z) + CARD_H / 2 * Math.abs(ez.x * u.x + ez.z * u.z))
  }
  const d = Math.abs((b.p.x - a.p.x) * u.x + (b.p.z - a.p.z) * u.z)
  return d - support(a) - support(b)
}
const burstAt = (tl: Timeline, p: CardPose) => tl.markers.filter(m => m.burst && near(new Vector3(m.burst.pose.p.x, 0, m.burst.pose.p.z), new Vector3(p.p.x, 0, p.p.z)))
const motionOf = (tl: Timeline, id: string): Motion | undefined => tl.motions.find(m => m.id === id)

test('the registry reaches exactly 318 keys, and every fixture printing and line maps back through battleKey', () => {
  assert.equal(ATTACK_KEYS.length, 53)
  assert.equal(EFFECT_KEYS.length, 35)
  assert.equal(MOVE_KEYS.length, 230)
  assert.equal(KEYS.length, 318)
  for (const entry of BATTLE_KEY_FIXTURES) {
    if (entry.category === 'tackle') {
      assert.equal(battleKey({ faces: ['Any card'] }, 'Tackle'), entry.key)
    } else if (entry.category === 'attack' || entry.category === 'ability') {
      assert.equal(battleKey({ faces: [entry.printing] }, entry.line), entry.key, `${entry.printing} / ${entry.line}`)
    } else if (entry.category === 'move') {
      assert.ok(entry.line)
      assert.equal(entry.key, entry.line)
      assert.equal(battleKey({ faces: [entry.printing] }, entry.line), entry.key, entry.line)
    } else {
      assert.equal(battleKey({ faces: [entry.printing] }), entry.key, entry.printing)
      assert.equal(entry.line, undefined)
    }
  }
})
test('every key has a definition, a printing and line fixture, and calm and main sounds are distinct within attacks and within effects', () => {
  for (const k of KEYS) assert.equal(typeof ANIMATIONS[k], 'function', k)
  const fixtureKeys = BATTLE_KEY_FIXTURES.map(entry => entry.key)
  assert.equal(new Set(fixtureKeys).size, fixtureKeys.length, 'no duplicate fixture keys')
  assert.deepEqual([...fixtureKeys].sort(), [...KEYS].sort(), 'the fixture covers exactly the registry')
  for (const entry of BATTLE_KEY_FIXTURES) {
    assert.ok(entry.printing.length > 0, entry.key)
    assert.ok(entry.card.length > 0, entry.key)
    assert.ok(Array.isArray(entry.outcomes), entry.key)
    if (entry.category === 'tackle') { assert.equal(entry.key, TACKLE); assert.equal(entry.line, 'Tackle') }
    else if (entry.category === 'attack' || entry.category === 'ability') { assert.ok(entry.line, entry.key); assert.equal(entry.key, `${entry.printing}/${entry.line}`) }
    else if (entry.category === 'move') { assert.ok(entry.line, entry.key); assert.equal(entry.key, entry.line) }
    else { assert.equal(entry.line, undefined, entry.key); assert.equal(entry.key, entry.printing) }
  }
  assert.equal(new Set(ATTACK_KEYS.map(k => MAIN[k])).size, ATTACK_KEYS.length)
  assert.equal(new Set(EFFECT_KEYS.map(k => MAIN[k])).size, EFFECT_KEYS.length)
  assert.equal(new Set([...ATTACK_KEYS, ...MOVE_KEYS].map(k => MAIN[k])).size, ATTACK_KEYS.length + MOVE_KEYS.length)
  assert.equal(MAIN[TACKLE], 'thump')
  for (const k of KEYS) assert.ok(SOUNDS.includes(MAIN[k]), k)
})
test('every key, from both seats, is finite, covers all of its parts and stays in its bounds', () => {
  for (const key of KEYS) for (const yaw of [0, Math.PI]) {
    const tl = animate(fakeCast(key, outcomesOf(key), { yaw }))
    assert.ok(tl.length >= 1000 && tl.length <= 2600, `${key} lasts ${tl.length}`)
    for (const m of tl.motions) {
      assert.ok(m.from >= 0 && m.to > m.from && m.to <= tl.length, `${key} motion ${m.id}`)
      const out = { p: new Vector3(), q: new Quaternion(), s: 1 }
      for (const t of [m.from, (m.from + m.to) / 2, m.to]) { m.sample(t, out); finiteP(out) }
      inside(trace(m), tl.bounds)
    }
    for (const p of tl.props) {
      assert.ok(p.from >= 0 && p.to >= p.from && p.to <= tl.length, `${key} prop ${p.look} ${p.from}-${p.to} of ${tl.length}`)
      for (const k of [0, 0.5, 1]) { const out = { p: new Vector3(), q: new Quaternion(), s: 1 }; const r = p.sample(k, out); finiteP(out); if (r?.opacity !== undefined) finite(r.opacity) }
    }
    for (const m of tl.markers) {
      finite(m.at); assert.ok(m.at >= 0 && m.at <= tl.length, `${key} marker at ${m.at}`)
      if (m.burst) { const end = m.at + Math.max(...m.burst.look.map(e => (e.wait ?? 0) + e.over + e.life[1])); assert.ok(end <= tl.length, `${key} burst ends at ${end} of ${tl.length}`); finiteP(m.burst.pose) }
      if (m.sound) assert.ok(SOUNDS.includes(m.sound), m.sound)
    }
    assert.ok(tl.markers.every((m, i, all) => i === 0 || all[i - 1].at <= m.at))
  }
})
test('the attacker begins and ends at exactly the pose of the source, the defender at its own', () => {
  for (const key of [TACKLE, 'RCL_002/Ram', 'ASR_028/Ram'] as RegistryKey[]) for (const yaw of [0, Math.PI]) {
    const cast = fakeCast(key, outcomesOf(key), { yaw }), tl = animate(cast), lunged = motionOf(tl, 'src')!
    assert.ok(lunged, key)
    const out = { p: new Vector3(), q: new Quaternion(), s: 1 }
    for (const t of [lunged.from, lunged.to]) { lunged.sample(t, out); assert.ok(near(out.p, cast.source.p) && out.q.equals(cast.source.q) && out.s === cast.source.s, `${key} at ${t}`) }
    const recoiled = motionOf(tl, 'tgt')
    if (recoiled) { const target = cast.at(tgt()); for (const t of [recoiled.from, recoiled.to]) { recoiled.sample(t, out); assert.ok(near(out.p, target.p) && out.q.equals(target.q), `recoil at ${t}`) } }
  }
})
test('the charge is a single motion with contact at exactly 650 and no overlap of the cards', () => {
  const src: CardPose = { p: new Vector3(0.2, 0.01, 1.3), q: new Quaternion().setFromAxisAngle(UP, 0.37), s: 1 }
  const def: CardPose = { p: new Vector3(-0.1, 0.01, -1.2), q: new Quaternion().setFromAxisAngle(UP, 1.1), s: 1 }
  const cast = { action: { source: tgt('src') }, source: src, at: () => src, calm: false } as unknown as Cast
  const hitMotion = lunge(cast, def), u = flat(src, def), out = { p: new Vector3(), q: new Quaternion(), s: 1 }
  hitMotion.sample(CONTACT, out)
  const gap = gapAlong(out, def, u)
  assert.ok(gap > 0 && gap <= 0.1, `gap ${gap} at contact`)
  for (let t = 0; t <= END; t += 10) { hitMotion.sample(t, out); assert.ok(gapAlong(out, def, u) > -1e-9, `overlap at ${t}`) }
  const missed = lunge({ ...cast, action: { source: tgt('src'), missed: true } } as unknown as Cast, def)
  for (let t = 0; t <= END; t += 5) {
    missed.sample(t, out)
    // A miss never overlaps: it is apart along the charge or across it, which is the separating axis.
    const across = { x: -u.z, z: u.x }
    assert.ok(gapAlong(out, def, u) > 0 || gapAlong(out, def, across) > 0, `miss overlaps at ${t}`)
  }
  missed.sample(END, out); assert.ok(near(out.p, src.p) && out.q.equals(src.q))
})
test('a rotated defender still stops the charge short of it, with a small gap', () => {
  for (const turn of [0, 0.4, 0.9, Math.PI / 2, 2.2]) {
    const src: CardPose = pose(0, 1.5, 0.3), def: CardPose = pose(0.6, -1.4, turn), u = flat(src, def), cast = { action: { source: tgt('src') }, source: src, calm: false } as unknown as Cast
    const out = { p: new Vector3(), q: new Quaternion(), s: 1 }
    lunge(cast, def).sample(CONTACT, out)
    const gap = gapAlong(out, def, u)
    assert.ok(gap > 0 && gap < 0.1, `turn ${turn}: ${gap}`)
  }
})
test('a miss has no contact sound, burst or recoil on the defender, and a swish', () => {
  for (const key of KEYS) for (const yaw of [0, Math.PI]) {
    const cast = fakeCast(key, outcomesOf(key), { yaw, missed: true }), tl = animate(cast), target = cast.at(tgt())
    assert.equal(burstAt(tl, target).length, 0, `${key} burst on target`)
    assert.equal(motionOf(tl, 'tgt'), undefined, `${key} recoil`)
    for (const m of tl.markers) assert.ok(!CONTACT_SOUNDS.includes(m.sound!), `${key} plays ${m.sound}`)
    assert.ok(tl.markers.some(m => m.sound === 'swish'), `${key} has no swish`)
  }
})
test('a prevented hit shows a shield, with no recoil and no impact burst', () => {
  for (const key of KEYS.filter(k => TARGETED.has(k))) {
    const cast = fakeCast(key, [hit(tgt(), 0, { prevented: true })]), tl = animate(cast), target = cast.at(tgt())
    assert.ok(tl.markers.some(m => m.sound === 'shield'), `${key} has no shield`)
    assert.equal(motionOf(tl, 'tgt'), undefined, `${key} recoil`)
    assert.equal(burstAt(tl, target).length, 0, `${key} impact on target`)
    assert.ok(tl.props.some(p => p.look === 'shield'), `${key} has no shield prop`)
  }
})
test('a zero damage hit without prevention is an ordinary contact', () => {
  for (const key of [TACKLE, 'RCL_002/Ram', 'DAA_001/Dizzying Poison'] as RegistryKey[]) {
    const cast = fakeCast(key, [hit(tgt(), 0)]), tl = animate(cast), target = cast.at(tgt())
    if (key === 'DAA_001/Dizzying Poison') { assert.equal(tl.markers.some(m => m.sound === 'shield'), false); continue }
    assert.equal(tl.markers.some(m => m.sound === 'shield'), false, key)
    assert.ok(burstAt(tl, target).length > 0, `${key} has no impact`)
  }
})
test('Tackle makes exactly one thump, at contact, after one whoosh from 500 ms', () => {
  for (const yaw of [0, Math.PI]) {
    const tl = animate(fakeCast(TACKLE, [hit()], { yaw }))
    const thumps = tl.markers.filter(m => m.sound === 'thump')
    assert.equal(thumps.length, 1)
    assert.equal(thumps[0].at, CONTACT)
    assert.equal(tl.markers.filter(m => m.sound === 'whoosh').length, 1)
    assert.ok(tl.markers.find(m => m.sound === 'whoosh')!.at >= 500)
  }
})
test('conditions are shown only where the outcomes give them', () => {
  const colors = (tl: Timeline) => tl.props.map(p => p.color)
  const shows = (tl: Timeline, c: Condition) => colors(tl).includes(CONDITION_COLOR[c]) || (c === 'burned' && tl.markers.some(m => m.burst?.look === LOOKS.burn))
  for (const key of KEYS) {
    const sample = outcomesOf(key), applied = new Set(sample.flatMap(o => (o.what === 'condition' ? [o.which] : [])))
    const tl = animate(fakeCast(key, sample))
    for (const c of CONDITION_ORDER) assert.equal(shows(tl, c), applied.has(c), `${key}: ${c} is shown only when applied`)
    assert.equal(tl.markers.some(m => m.burst?.look === LOOKS.burn), applied.has('burned'), `${key} burns only when applied`)
    const extra = CONDITION_ORDER.find(c => !applied.has(c))!
    const where = sample.find(o => o.what === 'hit' || o.what === 'condition')
    const target = where && (where.what === 'hit' || where.what === 'condition') ? where.target : tgt()
    const tl2 = animate(fakeCast(key, [...sample, { what: 'condition', target, which: extra }]))
    if (TARGETED.has(key)) assert.ok(shows(tl2, extra), `${key} does not show the added ${extra}`)
    else assert.ok(!shows(tl2, extra), `${key} should not show ${extra}`)
    for (const c of CONDITION_ORDER) if (c !== extra) assert.equal(shows(tl2, c), applied.has(c), `${key}: adding ${extra} must not add ${c}`)
  }
})
test('Miracle Powder tints its finish from the condition that applied', () => {
  const tl = animate(fakeCast('SIT_002/Miracle Powder', [hit(), { what: 'condition', target: tgt(), which: 'asleep' }]))
  assert.ok(tl.props.some(p => p.look === 'glow' && p.color === CONDITION_COLOR.asleep), 'finish is not tinted')
  assert.ok(tl.props.some(p => p.color === CONDITION_COLOR.asleep))
})
test('Shining Fingers shows sleep only when it was applied, with no damage impact', () => {
  const without = animate(fakeCast('RCL_074/Shining Fingers', []))
  assert.ok(!without.props.some(p => p.color === CONDITION_COLOR.asleep), 'sleep shown without an outcome')
  assert.equal(without.markers.some(m => m.burst), false, 'no damage burst')
  assert.ok(!without.props.some(p => p.look === 'ring' || p.look === 'starburst'), 'no damage impact shapes')
  assert.ok(without.props.filter(p => p.look === 'star').length >= 5, 'fans small stars')
  const withSleep = animate(fakeCast('RCL_074/Shining Fingers', [{ what: 'condition', target: tgt(), which: 'asleep' }]))
  assert.ok(withSleep.props.some(p => p.look === 'cloud' && p.color === CONDITION_COLOR.asleep), 'sleep cloud')
  assert.equal(withSleep.markers.some(m => m.burst), false, 'no damage burst with sleep')
  assert.ok(!withSleep.props.some(p => p.look === 'ring' || p.look === 'starburst'), 'no damage impact shapes with sleep')
  assert.ok(withSleep.markers.some(m => m.sound === 'twinkle'), 'soft twinkle')
})
test('Crushing Blow and Crunch show their falling chip only with a detach outcome', () => {
  for (const key of ['PAR_085/Crushing Blow', 'SSH_129/Crunch'] as RegistryKey[]) {
    const sample = outcomesOf(key)
    assert.ok(sample.some(o => o.what === 'detach'), `${key} sample has a detach`)
    const withDetach = animate(fakeCast(key, sample))
    assert.ok(withDetach.props.filter(p => p.look === 'leaf').length > 0, `${key} has no falling chips`)
    const without = animate(fakeCast(key, sample.filter(o => o.what !== 'detach')))
    assert.equal(without.props.filter(p => p.look === 'leaf').length, 0, `${key} shows chips without detach`)
    assert.ok(without.markers.some(m => m.sound === (key === 'PAR_085/Crushing Blow' ? 'clank' : 'grind')), `${key} keeps its hit sound`)
  }
})
test('Spin Turn shows crossing trails only for a confirmed swap', () => {
  const hitOnly = animate(fakeCast('PAF_036/Spin Turn', [hit(tgt(), 50)]))
  assert.equal(hitOnly.props.filter(p => p.look === 'trail').length, 0, 'trails without a switch')
  assert.equal(hitOnly.markers.some(m => m.sound === 'slide'), false, 'switch sound without a switch')
  assert.ok(hitOnly.markers.some(m => m.sound === 'whirl'), 'whirling slap')
  const sample = outcomesOf('PAF_036/Spin Turn')
  assert.ok(sample.some(o => o.what === 'switch'), 'sample has a switch')
  const swapped = animate(fakeCast('PAF_036/Spin Turn', sample))
  assert.ok(swapped.props.filter(p => p.look === 'trail').length >= 2, 'crossing trails for the swap')
  assert.ok(swapped.markers.some(m => m.sound === 'slide'), 'switch slide sound')
})
test('Play Rough scales its dust bonus by resolved damage and caps at the full bonus', () => {
  const sizeOf = (damage: number) => {
    const tl = animate(fakeCast('PAL_104/Play Rough', [hit(tgt(), damage)])), cloud = tl.props.find(p => p.look === 'cloud')!
    const out = { p: new Vector3(), q: new Quaternion(), s: 1 }
    cloud.sample(0.5, out)
    return out.s
  }
  const base = sizeOf(30), bonus = sizeOf(60), over = sizeOf(180)
  assert.ok(bonus > base, 'the 60 damage bonus is larger than the 30 base')
  assert.ok(Math.abs(over - bonus) < 1e-12, 'the bonus scale is capped')
  const cast = fakeCast('PAL_104/Play Rough', [hit(tgt(), 30)]), tails = animate(cast)
  assert.ok(burstAt(tails, cast.at(tgt())).length > 0, 'the base hit on tails still impacts')
  assert.equal(tails.markers.some(m => m.sound === 'bump'), true)
})
test('Big Hammer scales its shockwave by resolved damage with a cap', () => {
  const sizeOf = (damage: number) => {
    const tl = animate(fakeCast('PAL_240/Big Hammer', [hit(tgt(), damage)])), ring = tl.props.find(p => p.look === 'ring' && p.color !== SHARED.contact.ring.color)!
    assert.ok(ring, 'a shockwave ring')
    const out = { p: new Vector3(), q: new Quaternion(), s: 1 }
    ring.sample(0, out)
    return out.s
  }
  const low = sizeOf(30), mid = sizeOf(90), high = sizeOf(180), over = sizeOf(900)
  assert.ok(low < mid && mid < high, 'grows with resolved damage')
  assert.ok(Math.abs(high - over) < 1e-12, 'the shockwave scale is capped')
})
test('card-flow entries use their real outcome samples', () => {
  const collect = animate(fakeCast('PAL_100/Collect', outcomesOf('PAL_100/Collect')))
  assert.equal(collect.props.filter(p => p.look === 'cardback').length, 1)
  assert.ok(collect.props.some(p => p.look === 'sweep'), 'paper flick')
  assert.ok(collect.markers.some(m => m.sound === 'flick'))
  const scrap = animate(fakeCast('PAL_101/Scrap Pickup', outcomesOf('PAL_101/Scrap Pickup')))
  assert.equal(scrap.props.filter(p => p.look === 'cardback').length, 1)
  assert.ok(scrap.props.some(p => p.look === 'trail'), 'reel line')
  assert.ok(scrap.markers.some(m => m.sound === 'clink'))
  const find = animate(fakeCast('SSH_129/Find a Friend', outcomesOf('SSH_129/Find a Friend')))
  assert.ok(find.props.some(p => p.look === 'sweep') && find.props.some(p => p.look === 'ring' && p.color !== SHARED.contact.ring.color), 'scanning arc and ring')
  assert.equal(find.props.filter(p => p.look === 'cardback').length, 1)
  assert.ok(find.props.some(p => p.look === 'star'), 'revealed card sparkle')
  assert.ok(find.markers.some(m => m.sound === 'chirp'))
  const minor = animate(fakeCast('PAF_036/Minor Errand-Running', outcomesOf('PAF_036/Minor Errand-Running')))
  assert.equal(minor.props.filter(p => p.look === 'cardback').length, 2, 'two revealed cards hop')
  assert.ok(minor.markers.filter(m => m.sound === 'patter').length >= 3, 'quick pattering taps')
  assert.ok(minor.props.some(p => p.look === 'star'), 'revealed energy sparkle')
  for (const key of ['PAL_100/Collect', 'PAL_101/Scrap Pickup', 'SSH_129/Find a Friend', 'PAF_036/Minor Errand-Running'] as RegistryKey[]) {
    const tl = animate(fakeCast(key, outcomesOf(key)))
    assert.equal(tl.motions.some(m => m.id === 'tgt'), false, `${key} does not move the defender`)
    assert.equal(tl.markers.some(m => m.burst), false, `${key} has no damage burst`)
  }
})
test('effects with no usable outcome still have a timeline from the source alone', () => {
  for (const key of KEYS) {
    const tl = animate(fakeCast(key, []))
    assert.ok(tl.length >= 1000 && tl.length <= 2600, key)
    assert.ok(tl.markers.length > 0 || tl.props.length > 0, key)
  }
})
test('calm has no motion, only still glows and the main sound, for 900 ms', () => {
  for (const key of KEYS) {
    const cast = fakeCast(key, outcomesOf(key), { calm: true }), tl = animate(cast)
    assert.equal(tl.length, CALM_MS)
    assert.equal(tl.motions.length, 0, key)
    assert.ok(tl.props.length > 0 && tl.props.every(p => p.look === 'glow'), key)
    assert.ok(tl.markers.every(m => !m.burst), key)
    assert.equal(tl.markers.find(m => m.at === 0)?.sound, MAIN[key], key)
    for (const p of tl.props) assert.ok(p.to <= CALM_MS && p.sample(0, { p: new Vector3(), q: new Quaternion(), s: 1 })?.opacity !== undefined)
  }
})
test('the stage fires each marker once, with large steps, and leaves nothing drawn at the end', () => {
  const scene = new Scene(), bursts: number[] = []
  const stage = new Stage(scene, { at: (_pose, _look, _tune) => { bursts.push(1) } })
  for (const key of ['RCL_002/Ram', 'UNB_177', 'SIT_002/Miracle Powder', 'PAR_084/Alloy Aswing', 'PAL_105/Special Hammer', 'RCL_074/Magical Shot'] as RegistryKey[]) {
    bursts.length = 0
    const tl = animate(fakeCast(key, outcomesOf(key))), expect = tl.markers.filter(m => m.burst).length
    let before = -1
    for (const ms of [0, 300, 700, 1500, tl.length + 500]) { stage.show(tl, before, ms); before = ms }
    assert.equal(bursts.length, expect, key)
    assert.equal(stage.busy, false, key)
    assert.equal(stage.count, 0)
    assert.ok(scene.children.every(c => !c.visible), `${key} left something visible`)
    // Scrubbing back draws again, fires nothing, and clear takes it all away.
    stage.show(tl, tl.length + 500, 400, true); assert.equal(bursts.length, expect)
    stage.show(tl, 400, 900); assert.ok(stage.count >= 0)
    stage.clear(); assert.equal(stage.count, 0); assert.ok(scene.children.every(c => !c.visible))
  }
  stage.dispose()
})
test('the stage draws props from their samples, and its pool does not grow when they come back', () => {
  const scene = new Scene(), stage = new Stage(scene, { at: () => {} })
  const probe: Prop = { look: 'cardback', color: '#5b2333', from: 0, to: 500, sample: (k, out) => { out.p.set(k, 0, 0); return { opacity: 0.5 } } }
  const tl: Timeline = { length: 1000, bounds: [], motions: [], props: [probe], markers: [] }
  stage.show(tl, -1, 250); assert.equal(stage.count, 1)
  stage.show(tl, 250, 900); assert.equal(stage.count, 0)
  stage.show(tl, 900, 100); assert.equal(stage.count, 1)
  const before = scene.children.length
  stage.show(tl, 100, 100); stage.show(tl, 100, 1000)
  assert.equal(scene.children.length, before)
  stage.dispose()
})
test('every sound has a recipe of at most 0.9 seconds, and playing one without audio does not throw', () => {
  assert.equal(Object.keys(RECIPES).length, SOUNDS.length)
  for (const s of SOUNDS) {
    const recipe = RECIPES[s]
    assert.ok(recipe && recipe.length > 0, s)
    const end = Math.max(...recipe.map(v => (v.at ?? 0) + (v.attack ?? 0.005) + v.decay))
    assert.ok(end >= 0.05 && end <= 0.9, `${s} lasts ${end}`)
  }
  const volume = options.volume
  options.volume = 0.5
  for (const s of SOUNDS) assert.doesNotThrow(() => play(s))
  options.volume = volume
})
test('bounds keep the cards and the way between them, with room for their effects', () => {
  const a = pose(0, 1.5), b = pose(0, -1.5, 0.5), box = bounds([a, b], [new Vector3(0, 0, 0)], 0.3)
  inside([a.p, b.p], box)
  assert.ok(box.length > 8 * 5 - 1)
})
test('every motion moves a card of the action, by its id in the game', () => {
  let n = 0
  for (const key of KEYS) for (const m of animate(fakeCast(key, outcomesOf(key))).motions) { n++; assert.ok(['src', 'tgt', 'bench'].includes(m.id), `${key} moves ${m.id}`) }
  assert.ok(n >= 6)
})
test('an animation is not over before its last particle', () => {
  for (const key of KEYS) { const tl = animate(fakeCast(key, outcomesOf(key))); for (const m of tl.markers) for (const e of m.burst?.look ?? []) assert.ok(tl.length >= m.at + 1000 * ((e.wait ?? 0) + e.over + e.life[1]) - 1, key) }
})

test('a miss goes towards the opponent, however the attacker is turned and from both seats', () => {
  // Confused cards lie upside down. The angle is the one that the table draws a turn with.
  for (const yaw of [0, Math.PI]) for (const turn of [0, 1, 2, 3]) {
    const cast = fakeCast('RCL_002/Ram', [], { missed: true, yaw }), src = cast.action.source as Extract<BattlePlace, { at: 'card' }>, m = (src.turn = turn, cast.source.q.setFromAxisAngle(UP, yaw - turn * Math.PI / 2), animate(cast).motions[0])
    const farthest = trace(m).reduce((a, p) => Math.min(a, p.z * Math.cos(yaw)), Infinity), side = Math.max(...trace(m).map(p => Math.abs(p.x)))
    assert.ok(farthest < -1.5, `it passes the place across: ${farthest}`); assert.ok(side < 2, `it does not run off to the side: ${side}`)
  }
})

test('the bounds of Ram hold the whole figure of every card at each sampled time, from both seats and turned', () => {
  for (const yaw of [0, Math.PI]) for (const turn of [0, 1, 2, 3]) {
    const cast = fakeCast('RCL_002/Ram', [hit()], { yaw, turn }), tl = animate(cast)
    // The attacker from its start to the return, the defender at rest; each of their figures is in the bounds exactly.
    const stands = [cast.source, cast.at(tgt()), ...tl.motions.flatMap(m => poses(m))]
    for (const pose of stands) for (const corner of figure(pose)) assert.ok(tl.bounds.some(b => near(b, corner)), `${yaw} ${turn}: ${corner.toArray()} is outside the bounds`)
  }
})
test('the figure stands towards the printed top, 40% of the card in, and is 70% of its height and as wide as the card', () => {
  // Corners of the bottom (0 to 3) and the top (4 to 7), from the printed bottom: the foot is the middle of the bottom.
  const foot = (pose: CardPose) => { const pts = figure(pose); return new Vector3((pts[0].x + pts[4].x) / 2, pts[0].y, (pts[0].z + pts[4].z) / 2) }
  const up = new Vector3(0, 0, -0.4 * CARD_H), pts = figure({ p: new Vector3(), q: new Quaternion(), s: 1 })
  assert.ok(near(foot({ p: new Vector3(), q: new Quaternion(), s: 1 }), up), 'the foot is 40% of the height towards -z, the printed top')
  assert.ok(Math.abs(pts[1].y - 0.7 * CARD_H) < 1e-12 && Math.abs(pts[2].x - pts[0].x - CARD_W) < 1e-12)
  const turned = new Quaternion().setFromAxisAngle(UP, Math.PI / 2), at = new Vector3(1, 0, 2)
  assert.ok(near(foot({ p: at, q: turned, s: 1 }), at.clone().add(up.clone().applyQuaternion(turned))), 'turned with the card')
})
test('on a narrow window the shot of Ram fits both cards and their figures above the panel, from both seats', () => {
  for (const yaw of [0, Math.PI]) {
    const mine = seats(4)[0], seat = new SeatCamera(mine)
    for (let i = 0; i < 400; i++) seat.update(1 / 60)
    seat.cam.aspect = 0.5; seat.cam.updateProjectionMatrix()
    const cam = new ActionCam({ base: seat.cam, eligible: () => seat.ready, pose: () => null }), tl = animate(fakeCast('RCL_002/Ram', [hit()], { yaw }))
    cam.show({ cue: { id: 'src', kind: 'attack', name: 'Ram', title: 'Ram', text: '' } as ActionCue, points: tl.bounds, length: tl.length }, 0); cam.update(0); cam.update(TRAVEL_MS)
    const W = 450, H = 900, box = cam.box(W, H)!
    const x0 = box.left / W * 2 - 1, x1 = box.right / W * 2 - 1, y0 = 1 - box.bottom / H * 2, y1 = 1 - box.top / H * 2
    assert.ok(x0 >= -0.9 - 1e-6 && x1 <= 0.9 + 1e-6, `across: ${x0} ${x1}`); assert.ok(y0 >= -0.45 - 1e-6 && y1 <= 0.84 + 1e-6, `up: ${y0} ${y1}`)
  }
})
test('Hydro Tackle marks self-damage only for a source hit, on the return, distinct from the opponent impact', () => {
  const key: RegistryKey = 'TEU_025/Hydro Tackle', self = (PRESETS[key] as unknown as { self: { ring: { color: string }; sound: string } }).self
  const sample = outcomesOf(key), isSelf = (o: BattleOutcome) => o.what === 'hit' && o.target.at === 'card' && o.target.id === 'src'
  assert.ok(sample.some(isSelf), 'sample has a source hit')
  const fullCast = fakeCast(key, sample), full = animate(fullCast)
  assert.ok(burstAt(full, fullCast.at(tgt())).length > 0, 'opponent impact is distinct')
  assert.ok(full.markers.some(m => m.sound === self.sound), 'self-damage sound on the return')
  assert.ok(full.props.some(p => p.look === 'ring' && p.color === self.ring.color), 'self-damage ring')
  const oppOnly = animate(fakeCast(key, sample.filter(o => !isSelf(o))))
  assert.equal(oppOnly.markers.some(m => m.sound === self.sound), false, 'no self-damage sound without a source hit')
  assert.equal(oppOnly.props.some(p => p.look === 'ring' && p.color === self.ring.color), false, 'no self-damage ring without a source hit')
})
test('Spacing Out shows a healing ring only when HP is actually restored', () => {
  const key: RegistryKey = 'ASR_028/Spacing Out', healColor = (PRESETS[key] as unknown as { heal: { color: string } }).heal.color
  const healed = animate(fakeCast(key, outcomesOf(key)))
  assert.ok(healed.markers.some(m => m.sound === 'bloop'), 'hollow bloop')
  assert.ok(healed.props.some(p => p.look === 'bubble'), 'bubble above the user')
  assert.ok(healed.props.some(p => p.look === 'ring' && p.color === healColor), 'healing ring for restored HP')
  assert.equal(healed.markers.some(m => m.burst), false, 'no damage impact')
  const cureOnly = animate(fakeCast(key, [{ what: 'recovery', target: tgt(), healed: 0, cured: ['poisoned'] }]))
  assert.equal(cureOnly.props.some(p => p.look === 'ring' && p.color === healColor), false, 'no healing ring when healed is 0')
  const empty = animate(fakeCast(key, [{ what: 'recovery', target: tgt(), healed: 0, cured: [] }]))
  assert.equal(empty.props.some(p => p.look === 'ring' && p.color === healColor), false, 'no healing ring for zero healing')
})
test('Psybeam shows Confusion only when it is applied', () => {
  const key: RegistryKey = 'EVS_025/Psybeam', cast = fakeCast(key, [hit(tgt(), 20)]), hitOnly = animate(cast)
  assert.ok(hitOnly.markers.some(m => m.sound === 'buzz'), 'wavering buzz')
  assert.ok(burstAt(hitOnly, cast.at(tgt())).length > 0, 'damage impact')
  assert.equal(hitOnly.props.some(p => p.color === CONDITION_COLOR.confused), false, 'no Confusion without a condition outcome')
  const applied = animate(fakeCast(key, outcomesOf(key)))
  assert.ok(applied.props.some(p => p.color === CONDITION_COLOR.confused), 'Confusion shown when applied')
})
test('Ice Beam keeps damage impact on tails and shows Paralysis only when it is applied', () => {
  const key: RegistryKey = 'PGO_023/Ice Beam', tailsCast = fakeCast(key, [hit(tgt(), 20)]), tails = animate(tailsCast)
  assert.ok(tails.markers.some(m => m.sound === 'crack'), 'crystalline crack')
  assert.ok(burstAt(tails, tailsCast.at(tgt())).length > 0, 'damage impact on tails')
  assert.equal(tails.props.some(p => p.color === CONDITION_COLOR.paralyzed), false, 'no Paralysis on tails')
  const headsCast = fakeCast(key, outcomesOf(key)), heads = animate(headsCast)
  assert.ok(heads.markers.some(m => m.sound === 'crack'), 'crystalline crack on heads')
  assert.ok(burstAt(heads, headsCast.at(tgt())).length > 0, 'damage impact still shows with Paralysis')
  assert.ok(heads.props.some(p => p.color === CONDITION_COLOR.paralyzed), 'Paralysis shown when applied')
})
test('PGO_017 Hydro Pump scales its spray by resolved damage with a cap and shows no spray or impact on a miss', () => {
  const key: RegistryKey = 'PGO_017/Hydro Pump'
  const sizeOf = (damage: number) => {
    const tl = animate(fakeCast(key, [hit(tgt(), damage)])), spray = tl.props.find(p => p.look === 'bubble')!
    assert.ok(spray, 'spray bubbles')
    const out = { p: new Vector3(), q: new Quaternion(), s: 1 }
    spray.sample(0, out)
    return out.s
  }
  const low = sizeOf(30), mid = sizeOf(90), high = sizeOf(900), over = sizeOf(5000)
  assert.ok(low < mid && mid < high, 'spray grows with resolved damage')
  assert.ok(Math.abs(high - over) < 1e-12, 'spray scale is capped')
  const missCast = fakeCast(key, outcomesOf(key), { missed: true }), miss = animate(missCast)
  assert.equal(burstAt(miss, missCast.at(tgt())).length, 0, 'no impact on a miss')
  assert.equal(motionOf(miss, 'tgt'), undefined, 'no recoil on a miss')
  assert.equal(miss.props.length, 0, 'no spray on a miss')
  assert.equal(miss.markers.some(m => CONTACT_SOUNDS.includes(m.sound!)), false, 'no contact sound on a miss')
  assert.ok(miss.markers.some(m => m.sound === 'swish'), 'shared swish on a miss')
})
test('Surf keys use the breaking-wave silhouette with a foam rim and the stage draws it', () => {
  for (const key of ['EVS_025/Surf', 'PGO_023/Surf'] as RegistryKey[]) {
    const tl = animate(fakeCast(key, outcomesOf(key)))
    assert.ok(tl.props.some(p => p.look === 'wave' && p.rim), `${key} has a breaking wave with foam`)
  }
  const scene = new Scene(), stage = new Stage(scene, { at: () => {} }), tl = animate(fakeCast('EVS_025/Surf', outcomesOf('EVS_025/Surf')))
  let before = -1, seen = 0
  for (const ms of [0, 200, 400, 700, 1500]) { stage.show(tl, before, ms); seen = Math.max(seen, stage.count); before = ms }
  assert.ok(seen > 0, 'wave props are drawn')
  stage.show(tl, before, tl.length + 500)
  assert.equal(stage.count, 0)
  stage.dispose()
})

test('a shared move key resolves by name, while tuned printing keys and printing-only effects still win', () => {
  assert.equal(battleKey({ faces: ['ZZZ_001'] }, 'Water Gun'), 'Water Gun')
  assert.equal(battleKey({ faces: ['PGO_015'] }, 'Water Gun'), 'PGO_015/Water Gun')
  assert.equal(battleKey({ faces: ['Tackle'] }, 'Tackle'), TACKLE)
  assert.equal(battleKey({ faces: ['ZZZ_001'] }, 'Not a printed move'), FALLBACK)
  assert.equal(battleKey({ faces: ['SSH_165'] }, 'Rest'), 'SSH_165')
  assert.equal(battleKey({ faces: ['SSH_183'] }), 'SSH_183')
  assert.equal(battleKey({ faces: ['ZZZ_001'] }), FALLBACK)
})

test('Take Down marks self-damage only for a source hit, and Flamethrower drops a chip only for a detach', () => {
  const takeDown: RegistryKey = 'Take Down', withSelf = animate(fakeCast(takeDown, outcomesOf(takeDown)))
  assert.ok(withSelf.markers.some(m => m.sound === 'thump'), 'self-damage sound on the return')
  assert.ok(withSelf.props.some(p => p.look === 'ring' && p.color === '#b7826b'), 'self-damage ring from the palette')
  const noSelf = animate(fakeCast(takeDown, outcomesOf(takeDown).filter(o => !(o.what === 'hit' && o.target.at === 'card' && o.target.id === 'src'))))
  assert.equal(noSelf.markers.some(m => m.sound === 'thump'), false, 'no self-damage sound without a source hit')

  const flamethrower: RegistryKey = 'Flamethrower', withDetach = animate(fakeCast(flamethrower, outcomesOf(flamethrower)))
  assert.ok(withDetach.props.filter(p => p.look === 'leaf').length > 0, 'falling chip on detach')
  const noDetach = animate(fakeCast(flamethrower, outcomesOf(flamethrower).filter(o => o.what !== 'detach')))
  assert.equal(noDetach.props.filter(p => p.look === 'leaf').length, 0, 'no chip without a detach')
  assert.ok(noDetach.markers.some(m => m.sound === 'move:Flamethrower'), 'keeps its own hit sound')
})

test('shared attacks draw cards, Bench placements and healing only from their outcomes', () => {
  const call = animate(fakeCast('Call for Family', outcomesOf('Call for Family')))
  assert.ok(call.props.some(p => p.look === 'ring'), 'landing ring on the new Bench spot')
  const callEmpty = animate(fakeCast('Call for Family', []))
  assert.equal(callEmpty.props.length, 0, 'no Bench marks for an empty search')
  assert.ok(callEmpty.markers.length > 0, 'still has its launch sound')

  const collect = animate(fakeCast('Collect', outcomesOf('Collect')))
  assert.equal(collect.props.filter(p => p.look === 'cardback').length, 1)
  const collectEmpty = animate(fakeCast('Collect', []))
  assert.equal(collectEmpty.props.filter(p => p.look === 'cardback').length, 0, 'no cards flow without a cards outcome')

  const absorb: RegistryKey = 'Absorb', healed = animate(fakeCast(absorb, outcomesOf(absorb)))
  assert.ok(healed.props.some(p => p.look === 'glow'), 'healing glow for restored HP')
  const noHeal = animate(fakeCast(absorb, outcomesOf(absorb).filter(o => o.what !== 'recovery')))
  assert.equal(noHeal.props.some(p => p.look === 'glow'), false, 'no healing glow without a recovery')
  assert.ok(noHeal.markers.some(m => m.sound === 'move:Absorb'), 'keeps its own hit sound')
  const cureOnly = animate(fakeCast(absorb, [...outcomesOf(absorb).filter(o => o.what !== 'recovery'), { what: 'recovery', target: tgt(), healed: 0, cured: [] }]))
  assert.equal(cureOnly.props.some(p => p.look === 'glow'), false, 'no healing glow for zero healing')
})

test('a shared move\'s accent retints only its accent slots and keeps geometry, timing, markers and condition colours', () => {
  for (const [token, color] of Object.entries(ACCENTS)) {
    assert.match(color, /^#[0-9a-f]{6}$/i, token)
    for (const condition of Object.values(CONDITION_COLOR)) assert.notEqual(color.toLowerCase(), condition.toLowerCase(), `${token} matches a condition colour`)
  }
  const withAccent = (key: RegistryKey, outcomes: BattleOutcome[], token: string) => {
    const cast = fakeCast(key, outcomes); cast.action.accent = token; return animate(cast)
  }
  const base = animate(fakeCast('Water Gun', outcomesOf('Water Gun')))
  const accented = withAccent('Water Gun', outcomesOf('Water Gun'), 'R')
  const geometry = (tl: Timeline) => tl.props.map(p => {
    const out = { p: new Vector3(), q: new Quaternion(), s: 1 }, opacity = p.sample(0.5, out)?.opacity
    return [p.look, p.from, p.to, out.p.toArray(), out.q.toArray(), out.s, opacity]
  })
  assert.deepEqual(geometry(accented), geometry(base), 'same shapes, poses and timings')
  assert.deepEqual(accented.markers.map(m => [m.at, m.sound]), base.markers.map(m => [m.at, m.sound]), 'same sounds at the same times')
  assert.deepEqual(accented.bounds.map(b => b.toArray()), base.bounds.map(b => b.toArray()), 'same framing')
  assert.equal(accented.length, base.length)
  assert.ok(accented.props.some(p => p.look === 'trail' && p.color === ACCENTS.R), 'the jet takes the accent colour')
  assert.equal(base.props.some(p => p.color === ACCENTS.R), false, 'the default jet does not')

  assert.deepEqual(snapshotTimeline(withAccent('Water Gun', outcomesOf('Water Gun'), 'Z')), snapshotTimeline(base), 'an unknown token falls back exactly')
  assert.deepEqual(snapshotTimeline(withAccent('PGO_015/Water Gun', outcomesOf('PGO_015/Water Gun'), 'R')), snapshotTimeline(animate(fakeCast('PGO_015/Water Gun', outcomesOf('PGO_015/Water Gun')))), 'a tuned printing key ignores the accent')
  assert.deepEqual(snapshotTimeline(withAccent(TACKLE, outcomesOf(TACKLE), 'R')), snapshotTimeline(animate(fakeCast(TACKLE, outcomesOf(TACKLE)))), 'Tackle keeps its prototype')

  const confuse = outcomesOf('Confuse Ray'), condBase = animate(fakeCast('Confuse Ray', confuse)), condAccent = withAccent('Confuse Ray', confuse, 'R')
  assert.ok(condAccent.props.some(p => p.look === 'spiral' && p.color === ACCENTS.R && p.color !== CONDITION_COLOR.confused), 'the swirl takes the accent')
  assert.equal(condAccent.props.filter(p => p.color === CONDITION_COLOR.confused).length, condBase.props.filter(p => p.color === CONDITION_COLOR.confused).length, 'condition colour unchanged')
  assert.ok(condAccent.props.some(p => p.color === CONDITION_COLOR.confused), 'confusion colour still shown')
})

const fallbackCue = (kind: ActionCue['kind'], title: string, text = ''): ActionCue => ({ id: 'src', kind, name: 'Fixture creature', title, text })
test('a line without its own key reuses an existing attack animation, coloured by its printed type', () => {
  const cue = fallbackCue('attack', 'Fixture Slash')
  for (const yaw of [0, Math.PI]) {
    const tl = animate(fakeCast(FALLBACK, [hit(tgt(), 30)], { yaw, cue }))
    assert.ok(tl.length >= 1000 && tl.length <= 2600)
    assert.ok(tl.props.length > 0 && tl.markers.length > 0)
    for (const p of tl.props) for (const k of [0, 1]) { const out = { p: new Vector3(), q: new Quaternion(), s: 1 }; p.sample(k, out); finiteP(out) }
  }
  const base = animate(fakeCast(FALLBACK, [hit(tgt(), 30)], { cue })), accented = animate(fakeCast(FALLBACK, [hit(tgt(), 30)], { cue, accent: 'R' }))
  assert.deepEqual(accented.bounds.map(b => b.toArray()), base.bounds.map(b => b.toArray()), 'the same framing')
  assert.equal(accented.length, base.length, 'the same timing')
  assert.ok(accented.props.some(p => p.color === ACCENTS.R), 'an accent slot takes the printed type colour')
  assert.equal(base.props.some(p => p.color === ACCENTS.R), false, 'without the accent it keeps its family palette')
  const miss = fakeCast(FALLBACK, [hit(tgt(), 30)], { cue, missed: true }), missed = animate(miss)
  assert.equal(burstAt(missed, miss.at(tgt())).length, 0, 'no impact on a miss')
  assert.equal(missed.markers.some(m => CONTACT_SOUNDS.includes(m.sound!)), false, 'no contact sound on a miss')
  assert.ok(missed.markers.some(m => m.sound === 'swish'), 'shared swish on a miss')
  const calm = animate(fakeCast(FALLBACK, [hit(tgt(), 30)], { cue, calm: true }))
  assert.equal(calm.length, CALM_MS)
  assert.equal(calm.motions.length, 0)
  assert.ok(calm.props.every(p => p.look === 'glow'))
})
test('a line without its own key reuses an existing effect animation from its outcomes', () => {
  const reveal = { name: 'Fixture reveal', text: '', url: '' }
  const search = animate(fakeCast(FALLBACK, [{ what: 'cards', from: { at: 'zone', seat: 0, zone: 'deck' }, to: { at: 'zone', seat: 0, zone: 'hand' }, n: 2, fronts: [reveal, reveal] }], { cue: fallbackCue('play', '', 'Search your deck for a card and put it into your hand.') }))
  assert.ok(search.props.some(p => p.look === 'sweep' || p.look === 'ring'), 'a search draws its scan or ring')
  assert.ok(search.props.some(p => p.look === 'cardback'), 'cards flow to the hand')
  const attachCast = fakeCast(FALLBACK, [fixtureOf('TEU_025/Powerful Squall').outcomes[0]!], { cue: fallbackCue('ability', 'Fixture Charge', 'Attach an Energy card from your hand to your Pokemon.') })
  const attached = animate(attachCast)
  assert.ok(attached.props.some(p => p.look === 'trail' || p.look === 'bubble' || p.look === 'ring'), 'an attachment draws its flow')
  assert.ok(attached.markers.length > 0)
  const healedCast = fakeCast(FALLBACK, [{ what: 'recovery', target: tgt(), healed: 30, cured: [] }], { cue: fallbackCue('ability', 'Fixture Cure', 'Heal 30 damage from your Pokemon.') })
  assert.ok(animate(healedCast).props.some(p => p.look === 'glow'), 'healing draws its glow')
  const switchCast = fakeCast(FALLBACK, [{ what: 'switch', from: { at: 'card', id: 'src', seat: 0, x: 0, z: 1.5, turn: 0, front: { name: 'Fixture creature', text: '', url: '' } }, to: { at: 'card', id: 'bench', seat: 0, x: 2, z: -1.5, turn: 0, front: { name: 'Fixture creature', text: '', url: '' } } }], { cue: fallbackCue('play', 'Fixture Switch', 'Switch your Active Pokemon with 1 of your Benched Pokemon.') })
  assert.ok(animate(switchCast).props.filter(p => p.look === 'trail').length >= 2, 'a switch draws crossing trails')
  const calm = animate(fakeCast(FALLBACK, [], { cue: fallbackCue('play', 'Fixture Glow', 'Put a marker on your Pokemon.'), calm: true }))
  assert.equal(calm.length, CALM_MS)
  assert.equal(calm.motions.length, 0)
  assert.ok(calm.props.every(p => p.look === 'glow'))
})
