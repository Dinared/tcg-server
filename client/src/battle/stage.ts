import { BufferGeometry, ConeGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, Scene, Vector3 } from 'three'
import { CARD_H, CARD_W } from '../../../shared/layout.ts'
import type { CardPose } from '../actionCam.ts'
import { BURST } from '../effects.ts'
import type { BurstTune, Emitter } from '../effects.ts'
import { play, stopAll } from './sounds.ts'
import type { BattleStage, Prop, Timeline } from './types.ts'

/** What the stage starts bursts with. `Effects` has it. */
export interface Bursts { at(pose: { p: Vector3; q: Quaternion }, look: Emitter[], tune?: BurstTune): void }
/** A pooled drawing of one kind of prop: a group of meshes, and the materials to colour and fade. */
interface Drawing { root: Group; mats: MeshBasicMaterial[]; look: Prop['look'] }
interface Showing { shown: Map<Prop, Drawing> }

const FLAT = -Math.PI / 2
/** The lighter edge round a card back, unless the prop gives its own. */
const RIM = '#9a5566'
/** A flat shape from rows of points: each row goes across, and each point has how much of it can be seen, 0 to 1. */
function sheet(rows: number, across: number, at: (i: number, j: number) => [x: number, z: number, alpha: number]): BufferGeometry {
  const pos: number[] = [], color: number[] = [], index: number[] = []
  for (let i = 0; i < rows; i++) for (let j = 0; j < across; j++) {
    const [x, z, a] = at(i, j); pos.push(x, 0, z); color.push(1, 1, 1, a)
    if (i && j) { const n = i * across + j, up = n - across; index.push(up - 1, n - 1, n, up - 1, n, up) }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('color', new Float32BufferAttribute(color, 4)); g.setIndex(index); return g
}
/** A round one, by how much is seen from its middle, 0, to its border, 1. `radius` can make the border wavy. */
const round = (alpha: (r: number) => number, radius: (a: number) => number = () => 1) => sheet(13, 49, (i, j) => { const r = i / 12, a = j / 48 * 2 * Math.PI, k = r * radius(a); return [Math.cos(a) * k, Math.sin(a) * k, alpha(r)] })
/** A ribbon along x, from -0.5 to 0.5, with soft sides. `wide` is half its width and `alpha` how much is seen, along the way. */
const ribbon = (wide: (k: number) => number, alpha: (k: number) => number) => sheet(25, 5, (i, j) => { const k = i / 24, v = j / 2 - 1; return [k - 0.5, v * wide(k), alpha(k) * (1 - v * v * 0.85)] })
/** A flat polygon or union of convex polygons, in the x-z plane. */
function flatPolys(polys: [number, number][][]): BufferGeometry {
  const pos: number[] = []
  for (const pts of polys) {
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length
    for (let i = 0; i < pts.length; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % pts.length]
      pos.push(cx, 0, cz, x0, 0, z0, x1, 0, z1)
    }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3)); return white(g)
}
/** A breaking-wave silhouette: a rounded wave body with a curling lip on its leading (+x) edge, flat in the x-z plane. The long crest runs across z. */
function waveShape(scale = 1): BufferGeometry {
  const scaled = (pts: [number, number][]) => pts.map(([x, z]) => [x * scale, z * scale] as [number, number])
  const body: [number, number][] = [[-0.18, -0.5], [-0.24, -0.25], [-0.22, 0], [-0.24, 0.25], [-0.18, 0.5], [0.05, 0.45], [0.18, 0.28], [0.22, 0], [0.18, -0.28], [0.05, -0.45]]
  const lip: [number, number][] = [[0.12, -0.22], [0.36, -0.12], [0.42, 0.0], [0.3, 0.14], [0.14, 0.22]]
  return flatPolys([scaled(body), scaled(lip)])
}

/** A hammer head silhouette: a bevelled bar with a short handle stub, flat in the x-z plane. */
function hammerShape(scale = 1): BufferGeometry {
  const head: [number, number][] = [[-0.42, -0.22], [0.42, -0.22], [0.5, -0.12], [0.5, 0.12], [0.42, 0.22], [-0.42, 0.22], [-0.5, 0.12], [-0.5, -0.12]]
  const handle: [number, number][] = [[-0.1, 0.22], [0.1, 0.22], [0.09, 0.55], [-0.09, 0.55]]
  const scaled = (pts: [number, number][]) => pts.map(([x, z]) => [x * scale, z * scale] as [number, number])
  return flatPolys([scaled(head), scaled(handle)])
}

/** A crescent moon silhouette: an outer arc and the inner edge of an offset disc, flat in the x-z plane. */
function crescentShape(scale = 1): BufferGeometry {
  const pts: [number, number][] = [], rad = Math.PI / 180
  for (let i = 0; i <= 18; i++) { const a = (57.9 + (302.1 - 57.9) * i / 18) * rad; pts.push([Math.cos(a) * scale, Math.sin(a) * scale]) }
  for (let i = 0; i <= 14; i++) { const a = (280.2 - (280.2 - 79.8) * i / 14) * rad; pts.push([(0.38 + Math.cos(a) * 0.86) * scale, Math.sin(a) * 0.86 * scale]) }
  return flatPolys([pts])
}

/** A faceted crystal prism silhouette, tall in z, flat in the x-z plane. */
function prismShape(scale = 1): BufferGeometry {
  const pts: [number, number][] = [[0, -0.55], [0.28, -0.3], [0.36, 0], [0.28, 0.3], [0, 0.55], [-0.28, 0.3], [-0.36, 0], [-0.28, -0.3]]
  return flatPolys([pts.map(([x, z]) => [x * scale, z * scale] as [number, number])])
}

/** The shape of every kind of prop, one unit from its middle or across. Sizes come from the pose. All lie flat but the dart. */
function shape(look: Prop['look']): { geometry: BufferGeometry; rim?: BufferGeometry } {
  switch (look) {
    case 'dart': return { geometry: white(new ConeGeometry(0.09, 1, 8).rotateZ(-Math.PI / 2)) }
    // Thin and faint where it began, full where it is now.
    case 'trail': return { geometry: ribbon(k => 0.01 + 0.05 * k, k => k) }
    case 'ring': return { geometry: round(r => Math.max(0, 1 - Math.abs(r - 0.88) / 0.12)) }
    case 'starburst': return { geometry: round(r => 1 - r * 0.75, a => 0.4 + 0.6 * Math.abs(Math.cos(a * 4)) ** 3) }
    // A jaw: a bow with teeth on its inside.
    case 'arc': return { geometry: sheet(33, 3, (i, j) => { const a = (i / 32 - 0.5) * Math.PI * 0.95, r = j === 0 ? 1.12 : j === 1 ? 1 : i % 4 === 2 ? 0.5 : 0.92; return [Math.cos(a) * r, Math.sin(a) * r, 1] }) }
    case 'blade': return { geometry: ribbon(k => 0.075 * Math.sin(Math.PI * k), k => Math.sin(Math.PI * k)) }
    // Two turns from the outside in, which get thinner on their way.
    case 'spiral': return { geometry: sheet(81, 3, (i, j) => { const k = i / 80, a = k * 4 * Math.PI, r = 1 - 0.85 * k + (j - 1) * 0.06 * (1 - k * 0.6); return [Math.cos(a) * r, Math.sin(a) * r, Math.min(1, k * 6)] }) }
    case 'cloud': return { geometry: round(r => 0.75 * (1 - r) ** 1.3, a => 0.85 + 0.15 * Math.sin(a * 5)) }
    case 'bubble': return { geometry: round(r => (r < 0.7 ? 0.35 : r < 0.99 ? 1 : 0)) }
    case 'leaf': return { geometry: ribbon(k => 0.32 * Math.sin(Math.PI * k) ** 0.8, () => 1).scale(1.6, 1, 1) }
    case 'net': return { geometry: white(new PlaneGeometry(1, 1, 8, 8).rotateX(FLAT)) }
    case 'shield': return { geometry: round(r => (r > 0.99 ? 0 : 0.15 + 0.85 * r ** 5)) }
    case 'glow': return { geometry: round(r => (1 - r) ** 1.2) }
    case 'sweep': return { geometry: sheet(25, 5, (i, j) => { const k = i / 24, a = k * Math.PI, r = 0.6 + 0.1 * j; return [Math.cos(a) * r, Math.sin(a) * r, Math.sin(Math.PI * k) * (0.4 + 0.15 * j)] }) }
    case 'cardback': return { geometry: white(new PlaneGeometry(CARD_W, CARD_H).rotateX(FLAT)), rim: white(new PlaneGeometry(CARD_W + 0.04, CARD_H + 0.04).rotateX(FLAT)) }
    case 'hammer': return { geometry: hammerShape(), rim: hammerShape(1.13) }
    case 'wave': return { geometry: waveShape(), rim: waveShape(1.16) }
    // A crescent moon and a faceted crystal, both flat with a rim.
    case 'crescent': return { geometry: crescentShape(), rim: crescentShape(1.18) }
    case 'prism': return { geometry: prismShape(), rim: prismShape(1.14) }
    // A five-pointed star.
    case 'star': return { geometry: round(r => (r > 0.99 ? 0 : 1), a => 0.45 + 0.55 * Math.abs(Math.cos(a * 2.5))) }
  }
}
/** Seen everywhere, as the materials take that from the shape. */
const white = (g: BufferGeometry) => g.setAttribute('color', new Float32BufferAttribute(new Array(g.getAttribute('position').count * 4).fill(1), 4))

/** Draws the props of battle timelines, and begins their bursts and sounds as their times are passed. It knows nothing of cameras. */
export class Stage implements BattleStage {
  private live = new Map<Timeline, Showing>()
  private free = new Map<Prop['look'], Drawing[]>()
  private shapes = new Map<Prop['look'], ReturnType<typeof shape>>()
  private pose: CardPose = { p: new Vector3(), q: new Quaternion(), s: 1 }
  private all: Drawing[] = []
  private scene: Scene; private effects: Bursts
  constructor(scene: Scene, effects: Bursts) { this.scene = scene; this.effects = effects }

  /** Whether any timeline is still drawn. */
  get busy(): boolean { return this.live.size > 0 }
  /** How many props are drawn now. */
  get count(): number { let n = 0; for (const r of this.live.values()) n += r.shown.size; return n }

  /** Shows `line` at `ms`. Markers in (`before`, `ms`] begin once each, when moving forward; nothing begins when `ms` is before `before`. `mute` is for scrubbing: sounds only. */
  show(line: Timeline, before: number, ms: number, mute = false) {
    let rec = this.live.get(line)
    if (!rec && ms < line.length) { rec = { shown: new Map() }; this.live.set(line, rec) }
    if (ms >= before) for (const m of line.markers) {
      if (!(before < m.at && m.at <= ms)) continue
      if (m.sound && !mute) play(m.sound)
      if (m.burst) this.effects.at(m.burst.pose, m.burst.look, { ...BURST, ...m.burst.tune, rate: m.burst.rate ?? m.burst.tune?.rate ?? BURST.rate })
    }
    if (!rec) return
    if (ms >= line.length) { this.release(rec); this.live.delete(line); return }
    for (const p of line.props) {
      const on = ms >= p.from && ms <= p.to
      if (!on) { const d = rec.shown.get(p); if (d) { this.give(d); rec.shown.delete(p) }; continue }
      const d = rec.shown.get(p) ?? this.take(p.look)
      if (!rec.shown.has(p)) rec.shown.set(p, d)
      const k = p.to > p.from ? Math.min(1, Math.max(0, (ms - p.from) / (p.to - p.from))) : 1
      const r = p.sample(k, this.pose), opacity = r?.opacity ?? 1
      d.root.position.copy(this.pose.p); d.root.quaternion.copy(this.pose.q); d.root.scale.setScalar(this.pose.s); d.root.visible = true
      d.mats.forEach((m, i) => {
        const edge = i === 0 && d.mats.length > 1
        m.color.set(edge ? (p.rim ?? (d.look === 'cardback' ? RIM : p.color)) : p.color)
        m.opacity = opacity
      })
    }
  }
  /** Takes away every prop of every timeline, and ends the sounds. */
  clear() { for (const r of this.live.values()) this.release(r); this.live.clear(); stopAll() }
  /** Removes everything from the scene and frees the shapes. */
  dispose() {
    this.clear()
    for (const d of this.all) { d.root.removeFromParent(); for (const c of d.root.children) { if (c instanceof Mesh) { c.geometry.dispose(); (c.material as MeshBasicMaterial).dispose() } } }
    for (const { geometry, rim } of this.shapes.values()) { geometry.dispose(); rim?.dispose() }
    this.all = []; this.free.clear(); this.shapes.clear()
  }

  private release(rec: Showing) { for (const d of rec.shown.values()) this.give(d); rec.shown.clear() }
  private give(d: Drawing) { d.root.visible = false; const list = this.free.get(d.look) ?? []; list.push(d); this.free.set(d.look, list) }
  /** A drawing of this kind, from the pool if one is free. */
  private take(look: Prop['look']): Drawing {
    const spare = this.free.get(look)?.pop(); if (spare) { spare.root.visible = false; return spare }
    if (!this.shapes.has(look)) this.shapes.set(look, shape(look))
    const { geometry, rim } = this.shapes.get(look)!, root = new Group(), mats: MeshBasicMaterial[] = []
    const add = (g: BufferGeometry, lift: number) => {
      const m = new MeshBasicMaterial({ transparent: true, depthWrite: false, vertexColors: true, side: DoubleSide }), mesh = new Mesh(g, m)
      mesh.position.y = lift; mesh.frustumCulled = false; mesh.raycast = () => {}; mesh.renderOrder = 6; root.add(mesh); mats.push(m)
    }
    if (rim) { add(rim, 0); add(geometry, 0.003) }
    else add(geometry, 0.01)
    if (look === 'net') for (const m of mats) m.wireframe = true
    root.visible = false; root.frustumCulled = false; this.scene.add(root)
    const d = { root, mats, look }; this.all.push(d); return d
  }
}
