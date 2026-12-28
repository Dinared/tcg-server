import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Mesh, type MeshLambertMaterial, type Object3D, PerspectiveCamera, Raycaster, Scene, Vector3 } from 'three'
import { AHEAD, Shy } from '../client/src/reach.ts'
import { HOME, seats, toTable } from '../shared/layout.ts'
import { models } from './models.ts'

// The client paints a few pictures as it loads; here nobody looks at them.
const brush: unknown = new Proxy(() => {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 1 : brush), apply: () => brush, set: () => true })
Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => brush }) } })
const { Figures } = await import('../client/src/figures.ts'), { options } = await import('../client/src/options.ts')
await models()

test('nobody can tell from the hand where a card was in the hand of cards', () => {
  /** What is told of a straight way from `x` at your hand to the same place on the table, with a stop there and a move on. */
  const told = (x: number) => {
    const shy = new Shy(), out: string[] = []; let t = 0; const say = (px: number, z: number) => { out.push(JSON.stringify(shy.at(t += 16, { p: { x: px, z }, open: false }))) }
    for (let i = 0; i <= 30; i++) say(x + (0.5 - x) * i / 30, 1.6 - 2.6 * i / 30)
    for (let i = 0; i < 20; i++) say(0.5, -1); for (let i = 0; i < 10; i++) say(0.5 + i * 0.1, -1)
    return out
  }
  const all = [-1.2, 0, 1.2].map(told); for (const one of all) assert.deepEqual([...new Set(one)], [...new Set(all[0])])
  assert.equal(all[0][0], JSON.stringify(AHEAD)); assert.equal(all[0].at(-1), '[1.4,-1]')
  // Waiting right where it left the hand tells nothing either, however long.
  const shy = new Shy(); for (let t = 0; t < 5000; t += 50) assert.deepEqual(shy.at(t, { p: { x: -1, z: 1.6 }, open: false }), AHEAD); assert.equal(shy.at(5000, null), null)
})
test('what lay in the open is followed at once', () => { const shy = new Shy(); assert.deepEqual(shy.at(0, { p: { x: 1.234, z: 0 }, open: true }), [1.23, 0]); assert.equal(shy.at(1, null), null) })

/** The parts of a figure's right arm: `green`, and where its elbow and hand are, from the seat. */
function arm(root: Object3D) {
  const [, , , , , upper, fore, , elbow, , hand] = root.children.filter(o => o instanceof Mesh).slice(-11) as Mesh[]; void upper
  const o = { uniforms: {} as { green: { value: number } }, vertexShader: '', fragmentShader: '' }; (fore.material as MeshLambertMaterial).onBeforeCompile(o as never, null as never)
  return { green: o.uniforms.green, elbow: elbow.position, hand: hand.position, all: hand }
}
const others = () => { const f = new Figures(new Scene(), seats(3)); f.seat([0, 1].map(seat => ({ seat, label: 'x', color: '#112233', look: '', pic: null }))); const run = (s: number, cards = 5) => { let on = false; for (let i = 0; i < s * 60; i++) on = f.update(1 / 60, () => cards, new Vector3()); return on }; run(1); return { f, run, of: (n: number) => arm(f.roots[n]) } }

test('a hand goes to the card, green as far as it stretches, and back to where it was', () => {
  for (const cards of [5, 0]) {
    const { f, run, of } = others(); run(1, cards); const a = of(0), rest = a.hand.clone(); assert.equal(a.green.value, 0)
    f.reach(0, [0, 1.3]); assert.ok(run(0.1, cards)); assert.ok(!run(2, cards), 'it lies still again'); const near = a.green.value; assert.ok(a.hand.distanceTo(new Vector3(0, 0.3, 1.5)) < 0.2)
    f.reach(0, [-1, -4]); run(2, cards); assert.ok(near < 0.4 && a.green.value > 0.95); assert.ok(a.elbow.y > 0.3 && a.hand.y > 0.2, 'above the table'); assert.equal(of(1).green.value, 0, 'nobody else is green')
    // A new drag on the way back starts from where the hand is.
    f.reach(0, null); run(0.15, cards); const way = a.hand.clone(); assert.ok(way.distanceTo(rest) > 0.5); f.reach(0, [2, 0]); f.update(1 / 60, () => cards, new Vector3()); assert.ok(a.hand.distanceTo(way) < 0.4)
    f.reach(0, null); assert.ok(!run(3, cards)); assert.ok(a.hand.distanceTo(rest) < 1e-9); assert.equal(a.green.value, 0)
  }
})
test('a touch is short, and there is none with less movement', t => {
  const { f, run, of } = others(), a = of(1), rest = a.hand.clone(), p = toTable(seats(2)[1], 0.5, 0); f.touch(1, new Vector3(p.x, 0, p.z)); run(0.5); assert.ok(a.hand.distanceTo(rest) > 1); assert.ok(!run(3)); assert.ok(a.hand.distanceTo(rest) < 1e-9)
  options.calm = true; t.after(() => { options.calm = false }); f.touch(1, new Vector3(p.x, 0, p.z)); run(0.1); assert.ok(a.hand.distanceTo(rest) < 1e-9)
  f.reach(1, [0, 0]); f.update(1 / 60, () => 5, new Vector3()); assert.ok(a.hand.z < 0.5, 'there at once')
})
test('a hand that reaches is not in the way of a click', () => {
  const { f, run, of } = others(), hits = () => { const p = of(0).all.getWorldPosition(new Vector3()); for (const r of f.roots) r.updateMatrixWorld(true); const ray = new Raycaster(p.setY(3), new Vector3(0, -1, 0)); ray.camera = new PerspectiveCamera(); return ray.intersectObjects(f.roots, true).length }
  assert.ok(hits() > 0); f.reach(0, [0, 0]); run(2); for (const r of f.roots) r.updateMatrixWorld(true); assert.equal(hits(), 0)
})
test('your own hand reaches too', () => {
  const scene = new Scene(), f = new Figures(scene, seats(2), 1), look = () => f.update(1 / 60, () => 0, new Vector3(), { eye: [0, HOME.y, HOME.back], yaw: 0, pitch: HOME.pitch }); look(); look(); const a = arm(scene.children[0]), rest = a.hand.clone(); assert.equal(look(), false)
  f.reachFor(toTable(seats(2)[1], 0, -1)); for (let i = 0; i < 120; i++) look(); assert.ok(a.hand.distanceTo(new Vector3(0, 0.3, -0.3)) < 0.4); f.reachFor(null); for (let i = 0; i < 200; i++) look(); assert.ok(a.hand.distanceTo(rest) < 1e-9); assert.equal(look(), false)
})
