import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Box3, DirectionalLight, Mesh, Raycaster, Scene, SpotLight, Vector3 } from 'three'
import { dayAt, hourNow } from '../client/src/daytime.ts'
import { LAMPS, Lights, UNIT, WINDOWS } from '../client/src/lights.ts'
import { FLOOR } from '../shared/layout.ts'
import { loadSurroundings } from '../client/src/surroundings.ts'

const room = await loadSurroundings(async url => { const b = await readFile(url); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer })
room.updateMatrixWorld(true)

test('the room is closed all around, with all fronts to the table', () => {
  const eye = new Vector3(0, 1, 0)
  for (let i = 0; i < 400; i++) {
    const y = 1 - 2 * (i + 0.5) / 400, a = i * 2.39996, r = Math.sqrt(1 - y * y), d = new Vector3(Math.cos(a) * r, y, Math.sin(a) * r)
    assert.ok(new Raycaster(eye, d).intersectObject(room).length, `nothing is there towards ${d.toArray()}`)
  }
})
test('the floor stays free for the tables', () => {
  const box = new Box3().setFromObject(room); assert.ok(Math.abs(box.min.y) < 0.01 && box.max.y > 3.4 && box.min.x < -8.9 && box.max.x > 8.9 && box.min.z < -8.9 && box.max.z > 8.9)
  const at = new Vector3(); room.traverse(o => { if (!(o instanceof Mesh) || o.name === 'carpet' || o.name === 'shell' || o.name === 'lamp') return; const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i++) { at.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); assert.ok(Math.max(Math.abs(at.x), Math.abs(at.z)) > 7.5, `${o.name} at ${at.toArray()}`) } })
})
test('by day the light comes from the windows, and in the dark from the lamps', () => {
  for (const h of [10, 13, 16]) { const d = dayAt(h); assert.equal(d.lamps, 0, `${h}`); assert.equal(d.light, 1); assert.equal(d.sun, 1) }
  for (const h of [0, 3, 22, 24]) { const d = dayAt(h); assert.equal(d.lamps, 1, `${h}`); assert.equal(d.light, 0); assert.equal(d.sun, 0) }
  for (let h = 0; h < 24; h += 0.1) {
    const a = dayAt(h), b = dayAt(h + 0.1); assert.ok(a.to.x < -0.3 && a.to.y > 0, 'the sun stands behind the windows'); assert.ok(Math.max(a.lamps, a.light) > 0.6, `it is never dark in the room, ${h}`)
    for (const k of ['light', 'sun', 'lamps'] as const) assert.ok(Math.abs(a[k] - b[k]) < 0.25, `${k} does not jump at ${h}`)
  }
})
test('the hour is that of your clock, unless the address names one', () => {
  const at = new Date(2026, 0, 5, 18, 30); assert.equal(hourNow(at, ''), 18.5); assert.equal(hourNow(at, '?hour=0'), 0); assert.equal(hourNow(at, '?hour=7.5'), 7.5); for (const q of ['?hour=', '?hour=99', '?hour=x']) assert.equal(hourNow(at, q), 18.5)
})
test('the sun only gets in through the windows, and every light that is on throws shadows', () => {
  const scene = new Scene(), lights = new Lights(scene), all = () => scene.children.filter(o => o instanceof DirectionalLight || o instanceof SpotLight), wall = scene.children.filter(o => o instanceof Mesh); scene.updateMatrixWorld(true)
  assert.equal(wall.length, 1); const ray = new Raycaster(), n = all().length; ray.layers.enableAll()
  for (let h = 7; h <= 19; h += 0.5) {
    const d = dayAt(h); lights.time = d; lights.moved()
    for (const l of all()) assert.equal(l.shadow.needsUpdate, l.intensity > 0)
    for (let i = 0; i < 60; i++) {
      // From somewhere on the floor towards the sun: where it goes through the wall there is a window, or the wall is in the way.
      const p = new Vector3(((i * 0.618) % 1 - 0.5) * 17, 0.01, ((i * 0.414) % 1 - 0.5) * 17), t = (-9.02 - p.x) / d.to.x, y = p.y + d.to.y * t, z = p.z + d.to.z * t
      const open = y > WINDOWS.low && y < WINDOWS.high && WINDOWS.at.some(w => Math.abs(z - w) < WINDOWS.half); ray.set(p.clone().multiplyScalar(UNIT).setY(FLOOR + p.y * UNIT), d.to.clone().normalize())
      const hits: never[] = []; Mesh.prototype.raycast.call(wall[0], ray, hits); assert.equal(hits.length === 0, open, `${h} o'clock at ${p.toArray()}`)
    }
  }
  assert.equal(all().length, n, 'their number stays the same'); lights.time = dayAt(23); assert.deepEqual(all().map(l => l.intensity > 0), [false, ...LAMPS.map(() => true)])
  lights.time = dayAt(13); const sun = all().find(l => l instanceof DirectionalLight)!; assert.ok(sun.intensity > 0); lights.shadows = false; assert.equal(sun.intensity, 0, 'without shadows it would shine through the walls'); lights.shadows = true; assert.ok(sun.intensity > 0)
})
