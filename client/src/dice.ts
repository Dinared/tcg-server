import { BufferGeometry, CylinderGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, Quaternion, type Scene } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { COIN_HALF, COIN_R, D6_HALF, FACES } from '../../shared/dice.ts'
import type { DieKind, RollRequest, RollResult } from '../../shared/types.ts'
import { paint } from './textures.ts'

const plastic = (o: object) => new MeshStandardMaterial({ roughness: 0.32, ...o })
function d6(): Mesh {
  const at: Record<number, number[][]> = { 1: [[1, 1]], 2: [[0, 0], [2, 2]], 3: [[0, 0], [1, 1], [2, 2]], 4: [[0, 0], [2, 0], [0, 2], [2, 2]], 5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]], 6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]] }
  const mats = FACES.d6.map(f => plastic({ map: paint(128, 128, g => {
    g.fillStyle = '#fbfaf6'; g.fillRect(0, 0, 128, 128); g.fillStyle = f.value === 1 ? '#c8261c' : '#22242c'
    for (const [x, y] of at[f.value]) { g.beginPath(); g.arc(32 + x * 32, 32 + y * 32, f.value === 1 ? 17 : 12, 0, 7); g.fill() }
  }) }))
  return new Mesh(new RoundedBoxGeometry(D6_HALF * 2, D6_HALF * 2, D6_HALF * 2, 4, 0.024), mats)
}
function d20(): Mesh {
  const pos: number[] = [], uv: number[] = []
  const size = 160, map = paint(size * 5, size * 4, g => {
    FACES.d20.forEach((f, i) => {
      const cx = (i % 5 + 0.5) * size, cy = (Math.floor(i / 5) + 0.5) * size
      g.fillStyle = '#5a2fb0'; g.fillRect(cx - size / 2, cy - size / 2, size, size)
      g.fillStyle = '#ffe9a8'; g.font = 'bold 50px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(f.value), cx, cy + 4)
      if (f.value === 6 || f.value === 9) g.fillRect(cx - 15, cy + 27, 30, 5)
      const mid = f.corners[0].clone().add(f.corners[1]).add(f.corners[2]).divideScalar(3), right = f.up.clone().cross(f.normal), r = mid.distanceTo(f.corners[0])
      for (const c of f.corners) {
        const d = c.clone().sub(mid).divideScalar(r).multiplyScalar(0.47)
        pos.push(c.x, c.y, c.z); uv.push((cx / size + d.dot(right)) / 5, 1 - (cy / size - d.dot(f.up)) / 4)
      }
    })
  })
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new Float32BufferAttribute(uv, 2)); geo.computeVertexNormals()
  return new Mesh(geo, plastic({ map }))
}
function coin(): Mesh {
  const gold = { metalness: 0.35, roughness: 0.35 }
  const side = (heads: boolean) => plastic({ ...gold, map: paint(256, 256, g => {
    g.fillStyle = heads ? '#efbf3f' : '#d8dbe2'; g.fillRect(0, 0, 256, 256); g.strokeStyle = g.fillStyle = heads ? '#8a5d0c' : '#5c6270'; g.lineWidth = 9
    g.beginPath(); g.arc(128, 128, 108, 0, 7); g.stroke(); g.font = 'bold 118px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(heads ? 'H' : 'T', 128, 136)
  }) })
  return new Mesh(new CylinderGeometry(COIN_R, COIN_R, COIN_HALF * 2, 56), [plastic({ ...gold, color: '#cfa445' }), side(true), side(false)])
}
const make: Record<DieKind, () => Mesh> = { d6, d20, coin }
const models = new Map<DieKind, Mesh>()

interface Throw { r: RollResult; t: number; group: Group; told: boolean }
const HOLD = 5, FADE = 0.7

/** Plays back the throws the server simulated. */
export class Dice {
  private active: Throw[] = []
  private scene: Scene
  private done: (r: RollResult, seat: number) => void
  private seatOf = new WeakMap<Throw, number>()
  constructor(scene: Scene, done: (r: RollResult, seat: number) => void) { this.scene = scene; this.done = done }

  async roll(req: RollRequest) {
    const res = await fetch('/api/roll', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req) })
    if (!res.ok) throw new Error('The server could not roll')
    const r = await res.json() as RollResult, group = new Group()
    for (const d of r.dice) {
      let model = models.get(d.kind); if (!model) models.set(d.kind, model = make[d.kind]())
      const holder = new Group(), mesh = model.clone()
      mesh.quaternion.fromArray(d.turn); mesh.castShadow = mesh.receiveShadow = true; holder.add(mesh); group.add(holder)
    }
    const t: Throw = { r, t: 0, group, told: false }
    this.seatOf.set(t, req.seat); this.place(t); this.scene.add(group); this.active.push(t)
  }
  private place(t: Throw) {
    const at = Math.min(t.t * t.r.fps, t.r.frames.length - 1), i = Math.floor(at), k = at - i, a = t.r.frames[i], b = t.r.frames[Math.min(i + 1, t.r.frames.length - 1)]
    t.group.children.forEach((h, n) => {
      const o = n * 7
      h.position.set(a[o] + (b[o] - a[o]) * k, a[o + 1] + (b[o + 1] - a[o + 1]) * k + 0.008, a[o + 2] + (b[o + 2] - a[o + 2]) * k)
      h.quaternion.fromArray(a, o + 3).slerp(new Quaternion().fromArray(b, o + 3), k).normalize()
    })
  }
  update(dt: number): boolean {
    for (const t of this.active) {
      t.t += dt; this.place(t)
      const end = t.r.frames.length / t.r.fps
      if (!t.told && t.t >= end) { t.told = true; this.done(t.r, this.seatOf.get(t)!) }
      const gone = (t.t - end - HOLD) / FADE
      if (gone > 0) t.group.children.forEach(h => h.scale.setScalar(Math.max(0.001, 1 - gone)))
      if (gone >= 1) t.group.removeFromParent()
    }
    this.active = this.active.filter(t => t.group.parent)
    return this.active.length > 0
  }
}
