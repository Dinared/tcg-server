import { AdditiveBlending, BufferGeometry, CircleGeometry, ConeGeometry, Group, Mesh, MeshBasicMaterial, NormalBlending, PlaneGeometry, Quaternion, RingGeometry, Scene, Shape, ShapeGeometry, SphereGeometry, TorusGeometry, Vector3 } from 'three'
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
/** The lighter edge round a card back. */
const RIM = '#9a5566'
/** A star with `points` points, `inner` and `outer` in units. */
function star(points: number, inner: number, outer: number): BufferGeometry {
  const s = new Shape()
  for (let i = 0; i < points * 2; i++) { const r = i % 2 ? inner : outer, a = i * Math.PI / points, x = Math.cos(a) * r, y = Math.sin(a) * r; if (i) s.lineTo(x, y); else s.moveTo(x, y) }
  return new ShapeGeometry(s).rotateX(FLAT)
}
/** The shape of every kind of prop, one unit across. Sizes come from the pose. Lying flat, except bubbles and darts. */
function shape(look: Prop['look']): { geometry: BufferGeometry; rim?: BufferGeometry } {
  switch (look) {
    case 'dart': return { geometry: new ConeGeometry(0.06, 1, 6).rotateZ(-Math.PI / 2) }
    case 'trail': return { geometry: new PlaneGeometry(1, 0.12).rotateX(FLAT) }
    case 'ring': return { geometry: new RingGeometry(0.85, 1, 40).rotateX(FLAT) }
    case 'starburst': return { geometry: star(6, 0.45, 1) }
    case 'arc': return { geometry: new TorusGeometry(1, 0.05, 6, 40, Math.PI * 0.8).rotateX(FLAT) }
    case 'blade': return { geometry: new PlaneGeometry(1, 0.1).rotateX(FLAT) }
    case 'spiral': return { geometry: new TorusGeometry(0.8, 0.05, 6, 48, Math.PI * 3.5).rotateX(FLAT) }
    case 'cloud': return { geometry: new CircleGeometry(1, 20).rotateX(FLAT) }
    case 'bubble': return { geometry: new SphereGeometry(1, 10, 8) }
    case 'leaf': return { geometry: new CircleGeometry(1, 3).rotateX(FLAT) }
    case 'net': return { geometry: new PlaneGeometry(1, 1, 6, 6).rotateX(FLAT) }
    case 'shield': return { geometry: new CircleGeometry(1, 24).rotateX(FLAT) }
    case 'glow': return { geometry: new CircleGeometry(1, 24).rotateX(FLAT) }
    case 'sweep': return { geometry: new RingGeometry(0.6, 1, 32, 1, 0, Math.PI).rotateX(FLAT) }
    case 'cardback': return { geometry: new PlaneGeometry(CARD_W, CARD_H).rotateX(FLAT), rim: new PlaneGeometry(CARD_W + 0.04, CARD_H + 0.04).rotateX(FLAT) }
  }
}
const ADDITIVE = new Set<Prop['look']>(['dart', 'trail', 'ring', 'starburst', 'arc', 'blade', 'spiral', 'bubble', 'shield', 'glow', 'sweep', 'leaf'])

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
      if (m.burst) this.effects.at(m.burst.pose, m.burst.look, { ...BURST, ...m.burst.tune })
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
      d.mats.forEach((m, i) => { m.color.set(d.look === 'cardback' && i === 0 ? RIM : p.color); m.opacity = opacity })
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
    const add = (g: BufferGeometry, lift: number, blend: typeof AdditiveBlending | typeof NormalBlending) => {
      const m = new MeshBasicMaterial({ transparent: true, depthWrite: false, blending: blend }), mesh = new Mesh(g, m)
      mesh.position.y = lift; mesh.frustumCulled = false; mesh.raycast = () => {}; mesh.renderOrder = 6; root.add(mesh); mats.push(m)
    }
    if (rim) { add(rim, 0, NormalBlending); add(geometry, 0.003, NormalBlending) }
    else add(geometry, 0.01, ADDITIVE.has(look) ? AdditiveBlending : NormalBlending)
    if (look === 'net') for (const m of mats) m.wireframe = true
    root.visible = false; root.frustumCulled = false; this.scene.add(root)
    const d = { root, mats, look }; this.all.push(d); return d
  }
}
