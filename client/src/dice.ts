import { BufferGeometry, CylinderGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, Quaternion, type Scene, type Vector3 } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { upright, COIN_HALF, COIN_R, D4_SIDES, D6_HALF, FACES, isBox, type Face } from '../../shared/dice.ts'
import type { DieKind, RollResult } from '../../shared/types.ts'
import { options } from './options.ts'
import { paint } from './textures.ts'

const plastic = (o: object) => new MeshStandardMaterial({ roughness: 0.32, ...o })
function d6(ground = '#fbfaf6', ink = ''): Mesh {
  const at: Record<number, number[][]> = { 1: [[1, 1]], 2: [[0, 0], [2, 2]], 3: [[0, 0], [1, 1], [2, 2]], 4: [[0, 0], [2, 0], [0, 2], [2, 2]], 5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]], 6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]] }
  const mats = FACES.d6.map(f => plastic({ map: paint(128, 128, g => {
    g.fillStyle = ground; g.fillRect(0, 0, 128, 128); g.fillStyle = ink || (f.value === 1 ? '#c8261c' : '#22242c')
    for (const [x, y] of at[f.value]) { g.beginPath(); g.arc(32 + x * 32, 32 + y * 32, f.value === 1 ? 17 : 12, 0, 7); g.fill() }
  }) }))
  return new Mesh(new RoundedBoxGeometry(D6_HALF * 2, D6_HALF * 2, D6_HALF * 2, 4, 0.024), mats)
}
const LOOKS: Partial<Record<DieKind, [ground: string, ink: string, size: number]>> = {
  d4: ['#1f7a5c', '#fff3c9', 34], d8: ['#24539e', '#ffffff', 52], d10: ['#9c2f3f', '#ffffff', 46], tens: ['#3d3f4a', '#ffd36b', 38], d12: ['#a8641c', '#fff6dd', 54], d20: ['#5a2fb0', '#ffe9a8', 50],
}
/** A solid with numbers printed on its sides. */
function solid(kind: DieKind, look = LOOKS[kind]!): Mesh {
  const [ground, ink, font] = look, pos: number[] = [], uv: number[] = [], size = 160
  const faces: (Omit<Face, 'value'> & { value?: number; numbers?: number[] })[] = kind === 'd4' ? D4_SIDES : FACES[kind], rows = Math.ceil(faces.length / 5)
  const map = paint(size * 5, size * rows, g => {
    g.fillStyle = ground; g.fillRect(0, 0, size * 5, size * rows); g.fillStyle = ink; g.font = `bold ${font}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'
    faces.forEach((f, i) => {
      const cx = (i % 5 + 0.5) * size, cy = (Math.floor(i / 5) + 0.5) * size, n = f.corners.length
      const mid = f.corners[0].clone().multiplyScalar(0); for (const c of f.corners) mid.addScaledVector(c, 1 / n)
      const right = f.up.clone().cross(f.normal), r = Math.max(...f.corners.map(c => mid.distanceTo(c)))
      const flat = (c: Vector3) => { const d = c.clone().sub(mid).divideScalar(r).multiplyScalar(0.47); return [d.dot(right), -d.dot(f.up)] }
      if (f.numbers) f.numbers.forEach((v, k) => {
        // Each corner of a D4 has its number, which stands upright when that corner is on top.
        const [x, y] = flat(f.corners[k]); g.save(); g.translate(cx + x * size * 0.55, cy + y * size * 0.55); g.rotate(Math.atan2(x, -y)); g.fillText(String(v), 0, 0); g.restore()
      }); else {
        const v = f.value!; g.fillText(kind === 'tens' ? String(v).padStart(2, '0') : String(v), cx, cy + 4)
        if (v === 6 || v === 9) g.fillRect(cx - font * 0.3, cy + font * 0.54, font * 0.6, 5)
      }
      for (let k = 1; k < n - 1; k++) for (const c of [f.corners[0], f.corners[k], f.corners[k + 1]]) { const [x, y] = flat(c); pos.push(c.x, c.y, c.z); uv.push((cx / size + x) / 5, 1 - (cy / size + y) / rows) }
    })
  })
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new Float32BufferAttribute(uv, 2)); geo.computeVertexNormals()
  return new Mesh(geo, plastic({ map }))
}
/** A cube with words on its sides: a D3, or a die with an unusual number of sides, which shows its result all round. */
function cube(words: string[], ground: string): Mesh {
  const side = (w: string) => plastic({ map: paint(128, 128, g => { g.fillStyle = ground; g.fillRect(0, 0, 128, 128); g.fillStyle = '#fff'; g.font = `bold ${w.length < 3 ? 66 : 180 / w.length}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(w, 64, 69) }) })
  return new Mesh(new RoundedBoxGeometry(D6_HALF * 2, D6_HALF * 2, D6_HALF * 2, 4, 0.024), words.length === 1 ? side(words[0]) : words.map(side))
}
function coin(): Mesh {
  const gold = { metalness: 0.35, roughness: 0.35 }
  const side = (heads: boolean) => plastic({ ...gold, map: paint(256, 256, g => {
    g.fillStyle = heads ? '#efbf3f' : '#d8dbe2'; g.fillRect(0, 0, 256, 256); g.strokeStyle = g.fillStyle = heads ? '#8a5d0c' : '#5c6270'; g.lineWidth = 9
    g.beginPath(); g.arc(128, 128, 108, 0, 7); g.stroke(); g.font = 'bold 118px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(heads ? 'H' : 'T', 128, 136)
  }) })
  return new Mesh(new CylinderGeometry(COIN_R, COIN_R, COIN_HALF * 2, 56), [plastic({ ...gold, color: '#cfa445' }), side(true), side(false)])
}
const make = (kind: DieKind, label: string) => (kind === 'd6' ? d6() : kind === 'coin' ? coin() : kind === 'd3' ? cube(FACES.d3.map(f => String(f.value)), '#b0458b') : isBox(kind) ? cube([label], '#4a5a70') : solid(kind))
const models = new Map<string, Mesh>()
/** A small die that lies on a card and shows a number: a D6, then a D20, then a cube with the number on every side. */
export function counterDie(n: number, [ground, ink]: [string, string]): { mesh: Mesh; h: number } {
  const kind: DieKind = n <= 6 ? 'd6' : n <= 20 ? 'd20' : 'any', key = `counter ${kind} ${ground} ${kind === 'any' ? n : ''}`; let model = models.get(key)
  if (!model) models.set(key, model = kind === 'd6' ? d6(ground, ink) : kind === 'd20' ? solid('d20', [ground, ink, 62]) : cube([String(n)], ground))
  const mesh = model.clone(), face = FACES[kind].find(f => (kind === 'any' ? f.normal.y > 0.9 : f.value === n))!, size = kind === 'd20' ? 0.6 : 0.52
  mesh.quaternion.copy(upright(face)); mesh.scale.setScalar(size); return { mesh, h: size * (kind === 'd20' ? face.normal.dot(face.corners[0]) : D6_HALF) }
}

interface Throw { r: RollResult; t: number; group: Group; told: boolean; seat: number; text: string }
const HOLD = 5, FADE = 0.7

/** Plays back the throws the server simulated. */
export class Dice {
  private active: Throw[] = []
  private scene: Scene
  private done: (r: RollResult, seat: number, text: string) => void
  constructor(scene: Scene, done: (r: RollResult, seat: number, text: string) => void) { this.scene = scene; this.done = done }

  play(r: RollResult, seat: number, text: string) {
    const group = new Group()
    for (const d of r.dice) {
      const name = d.kind === 'any' ? `any ${d.label}` : d.kind; let model = models.get(name); if (!model) models.set(name, model = make(d.kind, d.label))
      const holder = new Group(), mesh = model.clone()
      mesh.quaternion.fromArray(d.turn); mesh.castShadow = mesh.receiveShadow = true; if (d.kind === 'coin') mesh.scale.setScalar(r.coin ?? 1); holder.add(mesh); group.add(holder)
    }
    const t: Throw = { r, t: options.calm ? r.frames.length / r.fps : 0, group, told: false, seat, text }
    this.place(t); this.scene.add(group); this.active.push(t)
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
      if (!t.told && t.t >= end) { t.told = true; this.done(t.r, t.seat, t.text) }
      const gone = (t.t - end - HOLD) / FADE
      if (gone > 0) t.group.children.forEach(h => h.scale.setScalar(Math.max(0.001, 1 - gone)))
      if (gone >= 1) t.group.removeFromParent()
    }
    this.active = this.active.filter(t => t.group.parent)
    return this.active.length > 0
  }
}
