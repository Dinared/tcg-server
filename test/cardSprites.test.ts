import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { Group, Mesh, Quaternion, Scene, Vector3 } from 'three'
import { CARD_H, CARD_T, CARD_W } from '../shared/layout.ts'
import type { CardFront, CardView, SpritePair } from '../shared/types.ts'
import { TABLE, HAND } from '../shared/zones.ts'
import type { CardPose } from '../client/src/actionCam.ts'
import { anchorOf, CardSprites, type DrawnCard, eligible, frameAt, opaqueBox, type Side, sideOf, turnOf } from '../client/src/cardSprites.ts'
import type { Gif } from '../client/src/gif.ts'
import { options } from '../client/src/options.ts'

const Y = new Vector3(0, 1, 0), tick = () => new Promise(r => setImmediate(r))
/** A card lying at (x, z) on the table: turned by `turn` quarters, and seated at `yaw`. */
const pose = (x: number, z: number, turn = 0, yaw = 0, s = 1): CardPose => ({ p: new Vector3(x, 0.004 + CARD_T / 2, z), q: new Quaternion().setFromAxisAngle(Y, yaw - turn * Math.PI / 2), s })
const sprite = (k = 1): SpritePair => ({ species: k, height: 1, front: { url: `front-${k}.png` }, back: { url: `back-${k}.png` } })
/** The front of a card that has the sprite. */
const printed = (sp: SpritePair | null = sprite()): CardFront => ({ name: '', text: '', url: 'x', sprite: sp ?? undefined })
const table = { zone: TABLE, on: null } as unknown as CardView
/** A card in play, as the table draws it. Copies have no view. */
const card = (id: string, at: CardPose, o: Partial<DrawnCard> = {}, sp: SpritePair | null = sprite()): DrawnCard => ({ id, view: table, front: { name: id, text: '', url: 'x', sprite: sp ?? undefined }, faceUp: true, pose: at, ...o })
/** Pictures for the tests: the front is 200 by 260, the back 240 by 300 with more empty border. Both have the same opaque art, 140 by 210 pixels. */
const FRONT = { w: 200, h: 260, box: [30, 40, 170, 250] as const }, BACK = { w: 240, h: 300, box: [50, 60, 190, 270] as const }
function art(w: number, h: number, box: readonly number[]) {
  const rgba = new Uint8ClampedArray(w * h * 4); const [l, t, r, b] = box
  for (let y = t; y < b; y++) for (let x = l; x < r; x++) rgba[(y * w + x) * 4 + 3] = 255
  return rgba
}
/** Loads without any network: a picture is its size and its art, and `broken` addresses fail. */
function pictures(t: TestContext, { broken = new Set<string>(), late = false, frames = [100] } = {}) {
  const loads: string[] = [], waiting: (() => void)[] = []
  const load = async (url: string): Promise<Gif> => {
    loads.push(url)
    if (broken.has(url)) throw new Error('no picture')
    const b = url.startsWith('back') ? BACK : FRONT, [left, top, right, bottom] = b.box
    // Later frames are the same art, one row lower at its top.
    if (late) await new Promise<void>(ok => waiting.push(ok))
    return { width: b.w, height: b.h, frames: frames.map((ms, i) => ({ rgba: art(b.w, b.h, [left, top + i, right, bottom]), ms })) }
  }
  return { load, loads, waiting }
}
function sprites(t: TestContext, load: (url: string) => Promise<Gif>, now = { t: 0 }) {
  const scene = new Scene(); let redraws = 0
  const s = new CardSprites(scene, () => redraws++, load, () => now.t)
  t.after(() => s.dispose())
  return { s, scene, now, redraws: () => redraws }
}
const frame = (cards: DrawnCard[], eye: Vector3, o: { only?: Set<string> | null; hidden?: boolean; pointed?: string | null } = {}) => ({ cards, eye, only: o.only ?? null, hidden: o.hidden ?? false, pointed: o.pointed ?? null })
const groupOf = (scene: Scene, id: string) => scene.children.find(c => c.name === id) as Group | undefined
const meshOf = (scene: Scene, id: string) => groupOf(scene, id)!.children[0] as Mesh<any, any>

test('only cards that are face up, on the table and with a sprite are eligible, one for each id', () => {
  const at = pose(0, 0)
  const ok = card('a', at), hand = { ...card('h', at), view: { zone: HAND, on: null } as unknown as CardView }, down = card('d', at, { faceUp: false }), none = card('n', at, {}, null), attached = { ...card('t', at), view: { zone: TABLE, on: 'a' } as unknown as CardView }
  const copy = { id: 'c', view: null, front: { name: 'c', text: '', url: 'x', sprite: sprite() }, faceUp: true, pose: pose(3, 0) }
  assert.deepEqual(eligible([ok, hand, down, none, attached, copy]).map(d => d.id), ['a', 'c'], 'copies with a sprite count')
  assert.deepEqual(eligible([ok, ok, copy]).map(d => d.id), ['a', 'c'], 'one for each id')
  assert.deepEqual(eligible([ok, copy], new Set(['c'])).map(d => d.id), ['c'], 'only the chosen ones')
  const lying = (id: string, at: CardPose, index: number) => { const d = card(id, at); d.view = { ...d.view!, id, index, x: at.p.x, z: at.p.z }; return d }
  const stack = [lying('low', pose(0, 0), 0), lying('top', pose(0.05, 0.1), 1)]
  assert.deepEqual(eligible(stack).map(d => d.id), ['top'], 'of a stack only the top has one')
  const flying = lying('flies', pose(0, 3), 2); flying.pose = pose(0, 0); flying.pose.p.y += 0.3
  assert.deepEqual(eligible([lying('still', pose(0, 0), 0), flying]).map(d => d.id), ['still', 'flies'], 'a card that flies past hides nothing')
})

test('the foot is 40% of the card towards its printed top, just above it, for every turn, seat and scale', () => {
  for (const yaw of [0, Math.PI]) for (let turn = 0; turn < 4; turn++) for (const s of [0.5, 1, 1.4]) {
    const p = pose(1, -2, turn, yaw, s), a = anchorOf(p), rel = a.clone().sub(p.p), top = new Vector3(0, 0, -1).applyQuaternion(p.q)
    assert.ok(Math.abs(rel.y - CARD_T * s) < 1e-9, 'just above the card')
    const flat = new Vector3(rel.x, 0, rel.z)
    assert.ok(Math.abs(flat.length() - 0.4 * CARD_H * s) < 1e-9, 'at 40% of the height from the middle')
    assert.ok(flat.normalize().dot(top) > 1 - 1e-9, 'towards the printed top')
  }
})

test('on a card that lies turned, a figure still looks the way its player does, and stands at the edge furthest from them', async t => {
  const p = pictures(t), { s, scene } = sprites(t, p.load)
  for (const yaw of [0, Math.PI]) for (let turn = 0; turn < 4; turn++) {
    const at = pose(1, -2, turn, yaw), ahead = new Vector3(0, 0, yaw ? 1 : -1), far = (turn % 2 ? CARD_W : CARD_H) * 0.4, foot = anchorOf(at, yaw).sub(at.p)
    assert.ok(foot.distanceTo(ahead.clone().multiplyScalar(far).setY(CARD_T)) < 1e-9, `seat ${yaw}, turn ${turn}`)
    for (const side of ['front', 'back'] as const) {
      const f = frame([card('a', at, { facing: yaw })], at.p.clone().addScaledVector(ahead, side === 'front' ? 4 : -4).setY(2)); s.update(f); await tick(); await tick(); s.update(f)
      assert.equal(s.sides().get('a'), side, `seat ${yaw}, turn ${turn}`)
      assert.ok(new Vector3(0, 0, 1).applyQuaternion(groupOf(scene, 'a')!.quaternion).dot(ahead) * (side === 'front' ? 1 : -1) > 1 - 1e-9)
    }
  }
  // While the card is being turned, the foot moves with no jump.
  let before = anchorOf(pose(0, 0), 0)
  for (let i = 1; i <= 360; i++) { const now = anchorOf(pose(0, 0, i / 90), 0); assert.ok(now.distanceTo(before) < 0.02, `${i}`); before = now }
})
test('a figure across from the reader stands further back, behind its paper, and yours stays at the edge', async t => {
  const p = pictures(t), { s, scene } = sprites(t, p.load), mine = card('mine', pose(0, 1), { facing: 0 }), theirs = card('theirs', pose(0, -1, 0, Math.PI), { facing: Math.PI }), eye = new Vector3(0, 2, 5)
  const f = frame([mine, theirs], eye); s.update(f); await tick(); await tick(); const at = (reader?: number) => { s.update({ ...f, reader }); return ['mine', 'theirs'].map(id => groupOf(scene, id)!.position.z) }
  const [a, b] = at(); assert.ok(Math.abs(a - (1 - 0.4 * CARD_H)) < 1e-9 && Math.abs(b - (-1 + 0.4 * CARD_H)) < 1e-9, 'without papers both stand at the edge')
  const [c, d] = at(0); assert.equal(c, a); assert.ok(d < -1.2 && d > -1 - CARD_H / 2, `on the back half, and still on the card: ${d}`); const [e, g] = at(Math.PI); assert.ok(e > a + 0.2); assert.equal(g, b); assert.deepEqual([...s.sides().values()], ['back', 'front'])
})
test('from either seat, the team you sit with shows its backs and the other team its fronts', () => {
  for (const yaw of [0, Math.PI]) {
    const mine = Math.sign(Math.cos(yaw)), eye = new Vector3(0, 2, mine * 4)
    assert.equal(sideOf(pose(0, mine * 1, 0, yaw), eye, null), 'back', `own card, seat ${yaw}`)
    assert.equal(sideOf(pose(0, -mine * 1, 2, yaw), eye, null), 'front', `other card, seat ${yaw}`)
  }
})

test('seen from its edge or from straight above, a figure keeps its side, and anywhere else shows the one that is seen', () => {
  const at = pose(0, 0), a = anchorOf(at), eye = (x: number, y: number, z: number) => a.clone().add(new Vector3(x, y, z))
  for (const before of ['front', 'back'] as const) {
    assert.equal(sideOf(at, eye(5, 0.5, -0.1), before), before, 'from the edge'); assert.equal(sideOf(at, eye(0, 5, 0.1), before), before, 'from above')
    assert.equal(sideOf(at, eye(5, 0.5, -0.5), before), 'front'); assert.equal(sideOf(at, eye(5, 0.5, 0.5), before), 'back'); assert.equal(sideOf(at, eye(0, 5, 0.5), before), 'back')
  }
  assert.equal(sideOf(at, eye(5, 0.5, -0.1), null), 'front', 'with no side before, the sign decides'); assert.equal(sideOf(at, eye(5, 0.5, 0.1), null), 'back')
  assert.equal(sideOf(at, a, null), 'front', 'right in it')
})

test('one swap for each crossing in a slow orbit, both ways, and none while overhead', () => {
  const at = pose(0, 0)
  for (const dir of [1, -1]) {
    let before: Side | null = null, swaps = 0
    for (let i = 0; i <= 3000; i++) {
      const angle = dir * i / 3000 * 2 * Math.PI, a = anchorOf(at)
      // The eye goes round the card, starting on the printed top's side.
      const eye = a.clone().add(new Vector3(Math.sin(angle) * 4, 0.5, -Math.cos(angle) * 4)), side = sideOf(at, eye, before)
      if (before && side !== before) swaps++
      before = side
    }
    assert.equal(swaps, 2, `direction ${dir}`)
  }
  const a = anchorOf(pose(0, 0)); let before: Side = 'back', flips = 0
  for (let i = 0; i < 400; i++) { const eye = a.clone().add(new Vector3(Math.sin(i) * 0.3, 6, Math.cos(i * 1.7) * 0.15)), side = sideOf(pose(0, 0), eye, before); if (side !== before) flips++; before = side }
  assert.equal(flips, 0, 'jitter straight above keeps the side')
})

test('opaque art is found from pixels, and a picture with no visible pixel has no box', () => {
  assert.deepEqual(opaqueBox(art(10, 12, [2, 3, 7, 9]), 10, 12), { left: 2, top: 3, right: 7, bottom: 9 })
  const halo = art(10, 10, [0, 0, 10, 10]); for (let i = 0; i < halo.length; i += 4) halo[i + 3] = 40
  assert.equal(opaqueBox(halo, 10, 10), null, 'faint pixels are not art')
  halo[(5 * 10 + 5) * 4 + 3] = 200
  assert.deepEqual(opaqueBox(halo, 10, 10), { left: 5, top: 5, right: 6, bottom: 6 })
  assert.equal(opaqueBox(new Uint8ClampedArray(40), 10, 1), null)
})

test('both sides have the same feet and the same apparent size, and a swap keeps the feet where they are', async t => {
  const p = pictures(t), { s, scene } = sprites(t, p.load), eye = (side: 'front' | 'back') => new Vector3(0, 0.6, side === 'front' ? -5 : 5)
  const at = pose(0, 0, 0, 0, 1.2), id = 'a'
  s.update(frame([card(id, at)], eye('front'))); await tick(); await tick()
  s.update(frame([card(id, at)], eye('front')))
  const m = meshOf(scene, id), texture = m.material.map
  assert.equal(s.sides().get(id), 'front')
  // The foot is the bottom middle of the opaque art: it must land on the anchor, which is the group's origin.
  const footAt = (fu: number, fv: number) => { m.updateMatrix(); return new Vector3(fu - 0.5, 1 - fv, 0).applyMatrix4(m.matrix) }
  const frontFoot = footAt((FRONT.box[0] + FRONT.box[2]) / 2 / FRONT.w, FRONT.box[3] / FRONT.h), frontArt = m.scale.y / FRONT.h * (FRONT.box[3] - FRONT.box[1])
  assert.ok(frontFoot.length() < 1e-9, 'front foot is at the anchor')
  s.update(frame([card(id, at)], eye('back')))
  assert.equal(s.sides().get(id), 'back')
  assert.equal(meshOf(scene, id), m, 'the same body shows the other side')
  assert.notEqual(m.material.map, texture)
  const backFoot = footAt((BACK.box[0] + BACK.box[2]) / 2 / BACK.w, BACK.box[3] / BACK.h), backArt = m.scale.y / BACK.h * (BACK.box[3] - BACK.box[1])
  assert.ok(backFoot.length() < 1e-9, 'back foot is at the same place')
  assert.ok(Math.abs(frontArt - backArt) < 1e-9, 'same apparent size')
})

test('a sprite is loaded once, shared by cards with the same address, and only the chosen ones show', async t => {
  const p = pictures(t), { s, scene } = sprites(t, p.load), eye = new Vector3(0, 1, 5), cards = [card('a', pose(0, 0)), card('b', pose(2, 0))]
  s.update(frame(cards, eye)); await tick(); await tick(); s.update(frame(cards, eye))
  assert.equal(p.loads.length, 2, 'one front and one back for both cards')
  assert.equal(meshOf(scene, 'a').material.map, meshOf(scene, 'b').material.map, 'one texture for both')
  assert.deepEqual([...s.sides().keys()].sort(), ['a', 'b'])
  s.update(frame(cards, eye, { only: new Set(['b']) })); assert.deepEqual([...s.sides().keys()], ['b'], 'only the chosen card')
  assert.equal(groupOf(scene, 'a'), undefined, 'the other one is taken away')
  s.update(frame(cards, eye, { hidden: true })); assert.equal(scene.children.length, 0, 'hidden means no sprites at all')
  s.update(frame(cards, eye)); await tick(); s.update(frame(cards, eye)); assert.equal(p.loads.length, 2, 'the pictures come back from the cache')
})

test('a picture that fails leaves the card as it is, with no sprite and no retry each frame', async t => {
  const p = pictures(t, { broken: new Set(['back-1.png']) }), { s, scene, redraws } = sprites(t, p.load), eye = new Vector3(0, 1, 5)
  assert.equal(s.ready(printed()), false, 'not ready at first')
  s.update(frame([card('a', pose(0, 0))], eye)); await tick(); await tick(); const after = redraws()
  for (let i = 0; i < 20; i++) { s.update(frame([card('a', pose(0, 0))], eye)); await tick() }
  assert.equal(s.ready(printed()), false)
  assert.equal(scene.children.filter(c => c.visible).length, 0, 'no sprite')
  assert.equal(p.loads.filter(u => u === 'back-1.png').length, 1, 'tried once')
  assert.equal(redraws(), after, 'no more redraws for the picture that failed')
})

test('a load that ends after the sprites are gone is thrown away', async t => {
  const p = pictures(t, { late: true }), r = sprites(t, p.load), { s, scene } = r, eye = new Vector3(0, 1, 5)
  s.update(frame([card('a', pose(0, 0))], eye)); await tick()
  const { redraws } = r; s.dispose(); assert.equal(scene.children.length, 0); const before = redraws()
  for (const ok of p.waiting) ok(); await tick(); await tick()
  assert.equal(redraws(), before, 'nobody draws for it')
  assert.equal(s.ready(printed()), false)
})

test('a sprite is shown with the card it was on, and an evolution puts the new one in the same frame', async t => {
  const p = pictures(t), { s, scene } = sprites(t, p.load), eye = new Vector3(0, 1, 5)
  s.update(frame([card('old', pose(0, 0))], eye)); await tick(); await tick()
  s.update(frame([card('old', pose(0, 0))], eye))
  assert.equal(scene.children.length, 1)
  s.update(frame([card('new', pose(0, 0, 0, 0), {}, sprite(2))], eye))
  assert.deepEqual(scene.children.map(c => c.name), ['new'], 'the old one is gone in the same frame')
  await tick(); await tick(); assert.equal(s.ready(printed(sprite(2))), true, 'the new one comes with its own pictures')
})

test('a card that is turned face down has no sprite, and one that lies upside down keeps its sprite up', async t => {
  const p = pictures(t), { s, scene } = sprites(t, p.load), eye = new Vector3(0, 1, 5)
  s.update(frame([card('a', pose(0, 0))], eye)); await tick(); await tick()
  const flipped = pose(0, 0); flipped.q.setFromAxisAngle(new Vector3(1, 0, 0), Math.PI)
  s.update(frame([card('a', flipped)], eye))
  assert.equal(groupOf(scene, 'a')!.visible, false, 'its face is not visible any more')
  s.update(frame([card('a', pose(0, 0, 2))], eye))
  assert.equal(groupOf(scene, 'a')!.visible, true, 'upside down, still with its face up')
})

test('a sprite in front of the pointed card fades, and not when calm', async t => {
  const p = pictures(t), now = { t: 0 }, { s, scene } = sprites(t, p.load, now), eye = new Vector3(0, 0.6, 5)
  const near = card('near', pose(0, 2)), behind = card('behind', pose(0, 0, 0, 0), {}, null)
  s.update(frame([near, behind], eye)); await tick(); await tick(); s.update(frame([near, behind], eye)); assert.equal(meshOf(scene, 'near').material.opacity, 1)
  for (let i = 0; i < 40; i++) { now.t += 50; s.update(frame([near, behind], eye, { pointed: 'behind' })) }
  assert.ok(Math.abs(meshOf(scene, 'near').material.opacity - 0.22) < 1e-6, 'faint')
  assert.equal(groupOf(scene, 'near')!.visible, true, 'still there')
  assert.equal(meshOf(scene, 'near').raycast(null as never, []), undefined, 'cannot be picked')
  options.calm = true
  try { s.update(frame([near, behind], eye, { pointed: 'near' })); assert.equal(meshOf(scene, 'near').material.opacity, 1) } finally { options.calm = false }
})

test('dispose leaves nothing in the scene and frees every picture', async t => {
  const p = pictures(t), { s, scene } = sprites(t, p.load), eye = new Vector3(0, 1, 5)
  s.update(frame([card('a', pose(0, 0)), card('b', pose(2, 0))], eye)); await tick(); await tick()
  s.update(frame([card('a', pose(0, 0)), card('b', pose(2, 0))], eye))
  assert.equal(scene.children.length, 2); let solids = 0, textures = 0; const { geometry, material } = meshOf(scene, 'a'); geometry.addEventListener('dispose', () => solids++); material.map.addEventListener('dispose', () => textures++)
  s.dispose()
  assert.equal(scene.children.length, 0)
  assert.deepEqual([solids, textures], [1, 1])
  s.update(frame([card('a', pose(0, 0))], eye)); assert.equal(scene.children.length, 0, 'nothing after dispose')
})

test('a figure stands upright in line with its card, however the card lies, and does not turn to the viewer', async t => {
  const p = pictures(t), { s, scene } = sprites(t, p.load)
  for (const turn of [0, 1, 2, 3]) for (const eye of [[0, 1, 5], [4, 1, 3], [-3, 6, 1], [1, 2, -5]]) {
    const at = pose(2, -1, turn), f = frame([card('a', at)], new Vector3(...eye)); s.update(f); await tick(); s.update(f)
    const g = groupOf(scene, 'a')!, looks = new Vector3(0, 0, 1).applyQuaternion(g.quaternion), top = new Vector3(0, 0, -1).applyQuaternion(at.q), side = s.sides().get('a')
    assert.ok(new Vector3(0, 1, 0).applyQuaternion(g.quaternion).y > 1 - 1e-9, 'upright')
    assert.ok(looks.dot(top) * (side === 'front' ? 1 : -1) > 1 - 1e-9, `the ${side} looks along the card at turn ${turn}`)
    assert.ok(looks.dot(f.eye.clone().sub(anchorOf(at))) > 0, 'you see the picture and not its mirror image')
  }
  const tumbling = pose(0, 0, 1); tumbling.q.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.8)); assert.ok(Math.abs(turnOf(tumbling) + Math.PI / 2) < 1e-9, 'also while the card tumbles')
})
test('a figure is as thick as the smaller of its card and its species make it', async t => {
  const p = pictures(t), { s, scene } = sprites(t, p.load), eye = new Vector3(0, 1, 5), small = { ...sprite(2), height: 0.5 }, cards = [card('a', pose(0, 0)), card('b', pose(2, 0), {}, small), card('c', pose(4, 0, 0, 0, 2))]
  s.update(frame(cards, eye)); await tick(); await tick(); s.update(frame(cards, eye))
  const [a, b, c] = ['a', 'b', 'c'].map(id => meshOf(scene, id).scale)
  assert.ok(a.z > 0 && Math.abs(b.z / a.z - 0.5) < 1e-9 && Math.abs(c.z / a.z - 2) < 1e-9)
  for (const q of [b, c]) assert.ok(Math.abs(q.z / q.y - a.z / a.y) < 1e-9, 'the same shape')
})
test('an animated picture says which frame is shown, and how long it stays', () => {
  const ends = [100, 300, 350]
  for (const [now, index, left] of [[0, 0, 100], [99, 0, 1], [100, 1, 200], [349, 2, 1], [350, 0, 100], [800, 1, 200]]) assert.deepEqual(frameAt(ends, now), { index, left }, `${now}`)
  assert.deepEqual(frameAt([0], 1234), { index: 0, left: Infinity })
})
test('a figure moves with its pictures, asks for a new drawing at each change, and its feet stay', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const p = pictures(t, { frames: [100, 130] }), now = { t: 0 }, { s, scene, redraws } = sprites(t, p.load, now), f = frame([card('a', pose(0, 0))], new Vector3(0, 1, 5))
  s.update(f); await tick(); await tick(); s.update(f)
  const m = meshOf(scene, 'a'), first = m.geometry, map = m.material.map, at = m.position.clone(); let asked = redraws()
  const wait = (ms: number) => { now.t += ms; t.mock.timers.tick(ms) }
  wait(299); assert.equal(redraws(), asked, 'nothing before the change'); wait(1); assert.equal(redraws(), ++asked, 'three times as long as the file says')
  s.update(f); assert.notEqual(m.geometry, first); assert.notEqual(m.material.map, map); assert.deepEqual(m.position, at)
  wait(399); assert.equal(redraws(), asked); wait(1); assert.equal(redraws(), ++asked, 'at the next whole beat after 690')
  s.update(f); assert.equal(m.geometry, first, 'from the start again, with the same solid')
  options.calm = true
  try { wait(100); asked = redraws(); s.update(f); assert.equal(m.geometry, first, 'still when calm'); wait(5000); assert.equal(redraws(), asked) } finally { options.calm = false }
  s.update({ ...f, hidden: true }); wait(5000); assert.equal(redraws(), asked, 'no drawing for figures that are not there')
  s.update(f); asked = redraws(); s.dispose(); wait(5000); assert.equal(redraws(), asked)
})
