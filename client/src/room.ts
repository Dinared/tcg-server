import {
  BackSide, Box3, BoxGeometry, BufferGeometry, CircleGeometry, Color, DirectionalLight, EquirectangularReflectionMapping, Float32BufferAttribute, Fog, Group, HemisphereLight, LinearFilter, Mesh, MeshLambertMaterial, PlaneGeometry, type Ray, RepeatWrapping, Scene, ShaderMaterial, ShadowMaterial, type Texture, Vector3,
} from 'three'
import { FLOOR, GAP, MAT_D, MAT_W, type Seat, tableTop } from '../../shared/layout.ts'
import type { Slot } from '../../shared/ours.ts'
import type { Zone } from '../../shared/zones.ts'
import { type MatInfo, matTop, SHARED_SIZE, sharedTop } from './mat.ts'
import { COLORS, table, TOP, UNDER } from './models.ts'

/** How far the middle of the legs is from the edges of the table. */
const INSET = 0.5

/**
 * Where the walls and the ceiling of the room in the picture are, seen from its camera, as a multiple of how high that camera was. `SIDE` and `TALL`
 * in tools/room.py, which makes the picture, are the same numbers. In another picture, a wall that meets its floor at an angle `a` below the horizon
 * is 1 / tan(a) away. They must hold the longest table, with 14 units more for those at its ends who lean out.
 */
const WALLS = { left: 9, right: 9, ahead: 9, behind: 9, up: 2.5 }

/** The table and its mats. */
export class Room {
  readonly scene = new Scene()
  private sun = new DirectionalLight('#fff4e2', 1.35)
  private top = new Group()
  private zones: Zone[]; private shared: Zone[]; private slots: Slot[]
  /** The right edge of the mats; shared zones lie beyond it. */
  edge = 0
  private wood: Box3 | null = null
  /** Dark brown until the surroundings are here. */
  private floor = new Mesh<CircleGeometry, MeshLambertMaterial | ShadowMaterial>(new CircleGeometry(80, 48), new MeshLambertMaterial({ color: '#3b2619' }))
  /** Plain brown until the picture of the wood is here. */
  private planks = new MeshLambertMaterial({ color: COLORS.wood, vertexColors: true }); private inlay = new MeshLambertMaterial({ vertexColors: true })
  constructor(zones: Zone[], slots: Slot[] = []) {
    this.slots = slots
    this.zones = zones.filter(z => !z.shared); this.shared = zones.filter(z => z.shared)
    const s = this.scene, sky = new Color('#2b3140')
    s.background = sky; s.fog = new Fog(sky, 18, 45)
    s.add(new HemisphereLight('#ffffff', '#b9b4c8', 2.0), this.sun, this.sun.target, this.top)
    this.sun.castShadow = true
    // It goes on until the fog hides it.
    const floor = this.floor; floor.position.y = FLOOR; floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; s.add(floor)
  }
  /** How far you can see along this line before the table is in the way. */
  reach(ray: Ray): number { const p = this.wood && ray.intersectBox(this.wood, new Vector3()); return p ? p.distanceTo(ray.origin) : Infinity }
  set grain(t: Texture) { t.wrapS = t.wrapT = RepeatWrapping; t.needsUpdate = true; this.planks.map = t; this.planks.color.set('#fff'); this.planks.needsUpdate = true }
  /**
   * Puts a room around the table: a picture of all directions, twice as wide as high, thrown from `eye` onto walls and a floor. From there it looks
   * exactly like the picture; from elsewhere the room moves and stays where it is. On the floor our shadows are drawn. With one `eye` for everybody
   * the room is the same for all, also for those who watch from higher up.
   */
  surround(t: Texture, eye: Vector3) {
    t.mapping = EquirectangularReflectionMapping; t.wrapS = RepeatWrapping; t.generateMipmaps = false; t.minFilter = LinearFilter; t.needsUpdate = true
    const h = eye.y - FLOOR, w = WALLS, walls = new Mesh(new BoxGeometry((w.left + w.right) * h, (1 + w.up) * h, (w.ahead + w.behind) * h), new ShaderMaterial({
      side: BackSide, depthWrite: false, uniforms: { map: { value: t }, eye: { value: eye.clone() } },
      vertexShader: 'varying vec3 at; void main() { vec4 p = modelMatrix * vec4(position, 1.0); at = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
      fragmentShader: /* glsl */`
        uniform sampler2D map; uniform vec3 eye; varying vec3 at;
        void main() {
          vec3 d = normalize(at - eye);
          gl_FragColor = vec4(texture2D(map, vec2(atan(d.z, d.x) / 6.2831853 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.1415927 + 0.5)).rgb, 1.0);
          #include <colorspace_fragment>
        }`,
    }))
    walls.position.set(eye.x + (w.right - w.left) * h / 2, FLOOR + (1 + w.up) * h / 2, eye.z + (w.behind - w.ahead) * h / 2); walls.renderOrder = -1; this.scene.add(walls)
    // Seen past the walls, by those who fly out of the room.
    this.scene.background = t; this.scene.fog = null; this.floor.material.dispose(); this.floor.material = new ShadowMaterial({ opacity: 0.4 })
  }
  set shadows(on: boolean) { this.sun.castShadow = on }
  /** Lays the table for the players who are here now. */
  lay(seats: Seat[], mats: (MatInfo | null)[]) {
    for (const o of this.top.children as Mesh[]) { o.geometry.dispose(); for (const m of [o.material].flat() as MeshLambertMaterial[]) { m.map?.dispose(); m.dispose() } }
    this.top.clear(); const s = this.top
    const { left, right, mats: edge, depth } = tableTop(seats.map(q => q.index), this.shared), mid = (left + right) / 2; this.edge = edge
    const sun = this.sun
    sun.position.set(mid - 3.5, 13, 3.5); sun.target.position.set(mid, 0, 0)
    sun.shadow.mapSize.set(right - left > 9 ? 4096 : 2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.012; sun.shadow.radius = 2.5
    Object.assign(sun.shadow.camera, { left: (left - right) / 2 - 1, right: (right - left) / 2 + 1, top: depth / 2 + 2, bottom: -depth / 2 - 2, near: 4, far: 22 }); sun.shadow.camera.updateProjectionMatrix(); sun.shadow.map?.dispose(); sun.shadow.map = null

    // A pair of legs at each end, and on longer tables one between every two players.
    const long = right - left, { wood, light } = table(long, depth, Math.max(1, Math.round((long - 2 * INSET) / (MAT_W + GAP)))), under = new Box3(new Vector3(left, UNDER, -depth / 2), new Vector3(right, TOP, depth / 2)); this.wood = under
    for (const [g, m] of [[wood, this.planks], [light, this.inlay]] as const) { const o = new Mesh(g, m); o.position.x = mid; o.castShadow = o.receiveShadow = true; s.add(o) }
    for (const z of this.shared) {
      const m = new Mesh(new PlaneGeometry(...SHARED_SIZE), sharedTop(z))
      m.position.set(edge + z.x, -0.028, z.z); m.rotation.x = -Math.PI / 2; m.receiveShadow = true; s.add(m)
    }
    for (const q of seats) {
      const edge = new MeshLambertMaterial({ color: '#23252e' })
      const mat = new Mesh(new BoxGeometry(MAT_W, 0.03, MAT_D), [edge, edge, matTop(q.index, mats[q.index], this.zones, this.slots), edge, edge, edge])
      mat.position.set(q.x, -0.015, q.z); mat.rotation.y = q.yaw; mat.receiveShadow = true; s.add(mat)
    }
  }
}
