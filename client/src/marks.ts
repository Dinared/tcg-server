import { DoubleSide, Group, Mesh, MeshBasicMaterial, RingGeometry, Shape, ShapeGeometry, type Scene } from 'three'
import type { Arrow, Point } from '../../shared/messages.ts'

const HEIGHT = 0.13
type At = { x: number; z: number }
/** Arrows and rings that players draw on the table. */
export class Marks {
  private shown: Group[] = []
  private scene: Scene
  constructor(scene: Scene) { this.scene = scene }
  /** `at` tells where a card lies now. */
  set(arrows: Arrow[], color: (seat: number) => string, at: (id: string) => At | null) {
    this.shown.forEach(this.wipe)
    const place = (p: Point) => ('id' in p ? at(p.id) : p)
    this.shown = arrows.flatMap((a, i) => { const from = place(a.from), to = place(a.to); return from && to ? [this.draw(from, to, color(a.seat), i)] : [] })
  }
  /** The arrow being drawn right now. */
  private own: Group | null = null
  private wipe = (g: Group) => { g.removeFromParent(); for (const m of g.children as Mesh[]) { m.geometry.dispose(); (m.material as MeshBasicMaterial).dispose() } }
  sketch(line: { from: At; to: At; color: string } | null) {
    if (this.own) this.wipe(this.own)
    this.own = line && this.draw(line.from, line.to, line.color, 40)
  }
  /** In the player's colour with a white edge, so it can be seen on every mat. */
  private draw(from: At, to: At, color: string, order: number): Group {
    const dx = to.x - from.x, dz = to.z - from.z, l = Math.hypot(dx, dz), ring = l < 0.3, g = new Group()
    for (const [paint, e, up] of [['#ffffff', 0.022, 0], [color, 0, 0.002]] as const) {
      const material = new MeshBasicMaterial({ color: paint, transparent: true, opacity: 0.94, side: DoubleSide, depthWrite: false }), s = new Shape(), w = 0.045 + e, h = 0.17 + e * 1.8, neck = l - 0.28 - e
      if (!ring) s.moveTo(-e, -w * 0.6).lineTo(neck, -w).lineTo(neck, -h).lineTo(l + e * 2, 0).lineTo(neck, h).lineTo(neck, w).lineTo(-e, w * 0.6).closePath()
      const m = new Mesh(ring ? new RingGeometry(0.4 - e, 0.47 + e, 48) : new ShapeGeometry(s), material); m.rotation.x = -Math.PI / 2; m.position.y = up; m.renderOrder = 2 + order * 2 + (up ? 1 : 0); g.add(m)
    }
    const at = ring ? to : from; g.position.set(at.x, HEIGHT + order * 0.0005, at.z); if (!ring) g.rotation.y = -Math.atan2(dz, dx)
    this.scene.add(g); return g
  }
}
