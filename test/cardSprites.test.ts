import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { PerspectiveCamera, Group, Mesh, Quaternion, Scene, Texture, Vector3 } from 'three'
import { CARD_H, CARD_T, CARD_W } from '../shared/layout.ts'
import type { CardFront, CardView, SpritePair } from '../shared/types.ts'
import { TABLE, HAND } from '../shared/zones.ts'
import type { CardPose } from '../client/src/actionCam.ts'
import { awayOf, anchorOf, CardSprites, type DrawnCard, eligible, opaqueBox, type Side, sideOf, turnOf } from '../client/src/cardSprites.ts'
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
function pictures(t: TestContext, { broken = new Set<string>(), late = false } = {}) {
  const loads: string[] = [], made: Texture[] = [], waiting: (() => void)[] = [], gone = { n: 0 }
  const load = async (url: string) => {
    loads.push(url)
    if (broken.has(url)) throw new Error('no picture')
    const b = url.startsWith('back') ? BACK : FRONT, tex = new Texture(); tex.image = { width: b.w, height: b.h, rgba: art(b.w, b.h, b.box) }
    tex.addEventListener('dispose', () => gone.n++); made.push(tex)
    if (late) await new Promise<void>(ok => waiting.push(ok))
    return tex
  }
  return { load, loads, made, waiting, gone }
}
function sprites(t: TestContext, load: (url: string) => Promise<Texture>, now = { t: 0 }) {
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

test('from either seat, the team you sit with shows its backs and the other team its fronts', () => {
  for (const yaw of [0, Math.PI]) {
    const mine = Math.sign(Math.cos(yaw)), eye = new Vector3(0, 2, mine * 4)
    assert.equal(sideOf(pose(0, mine * 1, 0, yaw), eye, null), 'back', `own card, seat ${yaw}`)
    assert.equal(sideOf(pose(0, -mine * 1, 2, yaw), eye, null), 'front', `other card, seat ${yaw}`)
  }
})

test('the thresholds keep the side between them, and an overhead view keeps it too', () => {
  const at = pose(0, 0), a = anchorOf(at), eyeAt = (cos: number) => new Vector3(Math.sqrt(1 - cos * cos) * 5, 0.5, 0).add(new Vector3(0, 0, -5 * cos)).add(a)
  assert.equal(sideOf(at, eyeAt(0.1), 'back'), 'back', 'inside the band keeps the side before')
  assert.equal(sideOf(at, eyeAt(0.1), null), 'front', 'inside the band with no side takes the sign')
  assert.equal(sideOf(at, eyeAt(-0.1), null), 'back')
  assert.equal(sideOf(at, eyeAt(0.5), 'back'), 'front', 'beyond the band the view decides')
  assert.equal(sideOf(at, eyeAt(-0.5), 'front'), 'back')
  const over = a.clone().add(new Vector3(0.01, 5, 0))
  assert.equal(sideOf(at, over, 'back'), 'back', 'overhead keeps the side')
  assert.equal(sideOf(at, over, 'front'), 'front')
  assert.equal(sideOf(at, a.clone().add(new Vector3(0, 0, 0)), null), 'front', 'degenerate with no side is front')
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
  for (let i = 0; i < 400; i++) { const eye = a.clone().add(new Vector3(Math.sin(i) * 0.3, 6, Math.cos(i * 1.7) * 0.3)), side = sideOf(pose(0, 0), eye, before); if (side !== before) flips++; before = side }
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
  const p = pictures(t, { late: true }), { s, scene } = sprites(t, p.load), eye = new Vector3(0, 1, 5)
  s.update(frame([card('a', pose(0, 0))], eye)); await tick()
  s.dispose(); assert.equal(scene.children.length, 0)
  for (const ok of p.waiting) ok(); await tick(); await tick()
  assert.equal(p.gone.n, p.made.length, 'every picture that came is disposed')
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
  s.update(frame([near, behind], eye)); await tick(); await tick()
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
  assert.equal(scene.children.length, 2)
  s.dispose()
  assert.equal(scene.children.length, 0)
  assert.equal(p.gone.n, p.made.length)
  s.update(frame([card('a', pose(0, 0))], eye)); assert.equal(scene.children.length, 0, 'nothing after dispose')
})

test('the feet stay in line with the top edge of the card, wherever the camera is, until it looks from far to the side', async t => {
  const p = pictures(t), { s, scene } = sprites(t, p.load), rad = Math.PI / 180
  for (const turn of [0, 1, 2, 3]) for (const [x, z] of [[0, 0], [2, -1], [-3, 1]]) for (const high of [10, 45, 80]) for (const yaw of [-30, 0, 20]) {
    // The camera looks past the card, which lies anywhere in the picture.
    const at = pose(x, z, turn), cam = new PerspectiveCamera(), y = (yaw + turn * 90) * rad, e = high * rad
    cam.position.set(Math.sin(y) * Math.cos(e), Math.sin(e), Math.cos(y) * Math.cos(e)).multiplyScalar(5); cam.lookAt(0, 0, 0)
    const f = { ...frame([card('a', at)], cam.position), away: awayOf(cam.quaternion) }; s.update(f); await tick(); s.update(f)
    const feet = new Vector3(1, 0, 0).applyQuaternion(groupOf(scene, 'a')!.quaternion), edge = new Vector3(1, 0, 0).applyQuaternion(at.q)
    assert.ok(Math.abs(feet.dot(edge)) > 1 - 1e-9, `turn ${turn} at ${x}, ${z}, from ${yaw} and ${high} up`)
  }
})
test('the picture turns smoothly to a viewer who goes around the card, and is never seen from its edge', () => {
  let before = turnOf(pose(0, 0), new Vector3(0, 0, -1))
  for (let d = 0; d <= 720; d++) {
    const a = d / 2 * Math.PI / 180, now = turnOf(pose(0, 0), new Vector3(-Math.sin(a), 0, -Math.cos(a)))
    assert.ok(Math.abs(Math.atan2(Math.sin(now - before), Math.cos(now - before))) < 0.03, `no jump at ${d / 2}`); before = now
    assert.ok(Math.cos(now - a) > 0.75, `faces the viewer at ${d / 2}`)
  }
})
test('the way a camera looks over the table does not jump when it looks straight down', () => {
  const cam = new PerspectiveCamera(); cam.rotation.order = 'YXZ'
  for (const pitch of [-0.1, -1.2, -Math.PI / 2, -1.6]) { cam.rotation.set(pitch, 0.7, 0); assert.ok(awayOf(cam.quaternion).distanceTo(new Vector3(-Math.sin(0.7), 0, -Math.cos(0.7))) < 1e-9) }
})
