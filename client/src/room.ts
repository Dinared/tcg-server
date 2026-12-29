import {
  Box3, CircleGeometry, Color, Fog, Group, Mesh, MeshLambertMaterial, type Object3D, PlaneGeometry, type PerspectiveCamera, type Ray, RepeatWrapping, Scene, type Texture, Vector3, type WebGLRenderer,
} from 'three'
import { FLOOR, GAP, MAT_W, type Seat, tableTop } from '../../shared/layout.ts'
import type { Slot } from '../../shared/ours.ts'
import type { Zone } from '../../shared/zones.ts'
import { cloth, clothGeometry } from './cloth.ts'
import { type MatInfo, matTop, SHARED_SIZE, sharedTop } from './mat.ts'
import type { Day } from './daytime.ts'
import { dofAsked, Focus } from './focus.ts'
import { Lights } from './lights.ts'
import { COLORS, table, TOP, UNDER } from './models.ts'
import { Occlusion } from './occlusion.ts'
import { Surroundings } from './surroundings.ts'

/** How far the middle of the legs is from the edges of the table. */
const INSET = 0.5

/** The table and its mats. */
export class Room {
  readonly scene = new Scene()
  private lights = new Lights(this.scene); private corners = new Occlusion(this.scene); private focus = dofAsked() ? new Focus(this.scene, this.corners.shared, dofAsked()) : null; private day: Day | null = null
  private top = new Group()
  private zones: Zone[]; private shared: Zone[]; private slots: Slot[]
  /** The right edge of the mats; shared zones lie beyond it. */
  edge = 0
  private wood: Box3 | null = null; private around: Surroundings | null = null
  /** Dark brown until the surroundings are here. */
  private floor = new Mesh(new CircleGeometry(80, 48), new MeshLambertMaterial({ color: '#3b2619' }))
  /** Plain brown until the picture of the wood is here. */
  private planks = new MeshLambertMaterial({ color: COLORS.wood, vertexColors: true }); private inlay = new MeshLambertMaterial({ vertexColors: true })
  constructor(zones: Zone[], slots: Slot[] = []) {
    this.slots = slots
    this.zones = zones.filter(z => !z.shared); this.shared = zones.filter(z => z.shared)
    const s = this.scene, sky = new Color('#2b3140')
    s.background = sky; s.fog = new Fog(sky, 18, 45)
    s.add(this.top)
    // It goes on until the fog hides it.
    const floor = this.floor; floor.position.y = FLOOR; floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; s.add(floor)
  }
  /** How far you can see along this line before the table is in the way. */
  reach(ray: Ray): number { const p = this.wood && ray.intersectBox(this.wood, new Vector3()); return p ? p.distanceTo(ray.origin) : Infinity }
  set grain(t: Texture) { t.wrapS = t.wrapT = RepeatWrapping; t.needsUpdate = true; this.planks.map = t; this.planks.color.set('#fff'); this.planks.needsUpdate = true }
  /** Puts the room around the table. It brings its own floor. */
  surround(model: Object3D) {
    this.around = new Surroundings(model, this.scene); if (this.day) this.around.time = this.day
    this.scene.fog = null; this.floor.removeFromParent(); this.floor.geometry.dispose(); this.floor.material.dispose()
  }
  /** Lights the table and the room as at this time of the day. */
  set time(d: Day) { this.day = d; this.lights.time = d; if (this.around) this.around.time = d }
  /** Draws everything as `cam` sees it. */
  draw(gl: WebGLRenderer, cam: PerspectiveCamera) { this.lights.moved(); this.corners.update(gl, this.scene, cam); if (this.wood) this.focus?.keep(this.wood, cam.position); gl.render(this.scene, cam) }
  set shadows(on: boolean) { this.lights.shadows = this.corners.on = on; if (this.focus) this.focus.on = on }
  /** Lays the table for the players who are here now. */
  lay(seats: Seat[], mats: (MatInfo | null)[]) {
    for (const o of this.top.children as Mesh[]) { o.geometry.dispose(); for (const m of [o.material].flat() as MeshLambertMaterial[]) { m.map?.dispose(); m.dispose() } }
    this.top.clear(); const s = this.top
    const { left, right, mats: edge, depth } = tableTop(seats.map(q => q.index), this.shared), mid = (left + right) / 2; this.edge = edge
    // A pair of legs at each end, and on longer tables one between every two players.
    const long = right - left, { wood, light } = table(long, depth, Math.max(1, Math.round((long - 2 * INSET) / (MAT_W + GAP)))), under = new Box3(new Vector3(left, UNDER, -depth / 2), new Vector3(right, TOP, depth / 2)); this.wood = under
    for (const [g, m] of [[wood, this.planks], [light, this.inlay]] as const) { const o = new Mesh(g, m); o.position.x = mid; o.castShadow = o.receiveShadow = true; s.add(o) }
    for (const z of this.shared) {
      const m = new Mesh(new PlaneGeometry(...SHARED_SIZE), sharedTop(z))
      m.position.set(edge + z.x, -0.028, z.z); m.rotation.x = -Math.PI / 2; m.receiveShadow = true; s.add(m)
    }
    for (const q of seats) {
      const mat = new Mesh(clothGeometry(), cloth(matTop(q.index, mats[q.index], this.zones, this.slots), mats[q.index]?.color))
      mat.position.set(q.x, 0, q.z); mat.rotation.y = q.yaw; mat.receiveShadow = true; s.add(mat)
    }
  }
}
