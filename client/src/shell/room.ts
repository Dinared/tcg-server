import {
  Box3, CircleGeometry, Color, Fog, Group, Mesh, MeshLambertMaterial, type Object3D, type PerspectiveCamera, type Ray, Scene, Vector3, type WebGLRenderer,
} from 'three'
import { FLOOR, GAP, MAT_W, type TableBounds } from '../../../shared/layout.ts'
import type { Day } from '../daytime.ts'
import { dofAsked, Focus } from '../focus.ts'
import { Lights } from '../lights.ts'
import { table, TOP, UNDER } from '../models.ts'
import { Occlusion } from '../occlusion.ts'
import { Surroundings } from '../surroundings.ts'
import { wood } from '../wood.ts'

/** How far the middle of the legs is from the edges of the table. */
const INSET = 0.5

/** Genre-agnostic 3D room, lighting, wood table geometry, and a `surface` group where a mode mounts mats, boards, or props. */
export class TableRoom {
  readonly scene = new Scene()
  /** Mode-specific tabletop overlays (playmats, battlemaps, shared zones). */
  readonly surface = new Group()
  private lights = new Lights(this.scene)
  private corners = new Occlusion(this.scene)
  private focus = dofAsked() ? new Focus(this.scene, this.corners.shared, dofAsked()) : null
  private day: Day | null = null
  protected top = new Group()
  private woodBounds: Box3 | null = null
  private around: Surroundings | null = null
  /** Dark brown until the surroundings are here. */
  private floor = new Mesh(new CircleGeometry(80, 48), new MeshLambertMaterial({ color: '#3b2619' }))
  private inlay = new MeshLambertMaterial({ vertexColors: true })

  constructor() {
    const s = this.scene, sky = new Color('#2b3140')
    s.background = sky; s.fog = new Fog(sky, 18, 45)
    s.add(this.top); s.add(this.surface)
    // It goes on until the fog hides it.
    const floor = this.floor; floor.position.y = FLOOR; floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; s.add(floor)
  }

  /** How far you can see along this line before the table is in the way. */
  reach(ray: Ray): number { const p = this.woodBounds && ray.intersectBox(this.woodBounds, new Vector3()); return p ? p.distanceTo(ray.origin) : Infinity }
  /** Puts the room around the table. It brings its own floor. */
  surround(model: Object3D) {
    this.around = new Surroundings(model, this.scene); if (this.day) this.around.time = this.day
    this.scene.fog = null; this.floor.removeFromParent(); this.floor.geometry.dispose(); this.floor.material.dispose()
  }
  /** Lights the table and the room as at this time of the day. */
  set time(d: Day) { this.day = d; this.lights.time = d; if (this.around) this.around.time = d }
  /** Draws everything as `cam` sees it. */
  draw(gl: WebGLRenderer, cam: PerspectiveCamera) { this.lights.moved(); this.corners.update(gl, this.scene, cam); if (this.woodBounds) this.focus?.keep(this.woodBounds, cam.position); gl.render(this.scene, cam) }
  set shadows(on: boolean) { this.lights.shadows = this.corners.on = on; if (this.focus) this.focus.on = on }

  /** Builds the wooden table planks, inlay and legs for any `TableBounds`. */
  layTable(bounds: TableBounds) {
    for (const o of this.top.children as Mesh[]) { o.geometry.dispose(); for (const m of [o.material].flat() as MeshLambertMaterial[]) { if (m !== wood && m !== this.inlay) { m.map?.dispose(); m.dispose() } } }
    this.top.clear()
    const { left, right, depth } = bounds, mid = (left + right) / 2, long = right - left
    // A pair of legs at each end, and on longer tables one between every two seats.
    const { wood: planks, light } = table(long, depth, Math.max(1, Math.round((long - 2 * INSET) / (MAT_W + GAP))))
    this.woodBounds = new Box3(new Vector3(left, UNDER, -depth / 2), new Vector3(right, TOP, depth / 2))
    for (const [g, m] of [[planks, wood], [light, this.inlay]] as const) { const o = new Mesh(g, m); o.position.x = mid; o.castShadow = o.receiveShadow = true; this.top.add(o) }
  }

  /** Disposes any meshes currently placed in the mode's `surface` group. */
  clearSurface() {
    for (const o of this.surface.children as Mesh[]) { o.geometry?.dispose(); for (const m of [o.material].flat() as MeshLambertMaterial[]) { m?.map?.dispose(); m?.dispose() } }
    this.surface.clear()
  }
}
