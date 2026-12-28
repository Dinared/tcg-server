import {
  BackSide, Box3, BoxGeometry, BufferGeometry, CircleGeometry, Color, DirectionalLight, EquirectangularReflectionMapping, Float32BufferAttribute, Fog, Group, HemisphereLight, LinearFilter, Mesh, MeshLambertMaterial, PlaneGeometry, type Ray, RepeatWrapping, Scene, ShaderMaterial, ShadowMaterial, type Texture, Vector3,
} from 'three'
import { CARD_H, CARD_W, FLOOR, GAP, MAT_D, MAT_W, type Seat, tableTop } from '../../shared/layout.ts'
import type { Slot } from '../../shared/ours.ts'
import { cell, HAND, type Zone } from '../../shared/zones.ts'
import { paint } from './textures.ts'

export interface MatInfo { color: string; picture: ImageBitmap | null }
const shade = (hex: string, by: number) => `#${new Color(hex).offsetHSL(0, 0, by).getHexString()}`
/** A mat in the player's colour or with their own picture, with the plugin's zones marked on it. */
const drawMat = (i: number, info: MatInfo | null, zones: Zone[], slots: Slot[]) => paint(1220, 712, g => {
  const c = g.createLinearGradient(0, 0, 1220, 712), base = info?.color ?? '#4a5063'
  c.addColorStop(0, shade(base, -0.1)); c.addColorStop(1, shade(base, 0.12)); g.fillStyle = c; g.fillRect(0, 0, 1220, 712)
  if (info?.picture) {
    const p = info.picture, k = Math.max(1220 / p.width, 712 / p.height); g.drawImage(p, 610 - p.width * k / 2, 356 - p.height * k / 2, p.width * k, p.height * k)
  } else {
    g.globalAlpha = 0.13; g.fillStyle = '#fff'
    for (let k = 0; k < 16; k++) { g.beginPath(); g.arc((k * 263 + i * 90) % 1220, (k * 181 + i * 50) % 712, 30 + (k * 37) % 110, 0, 7); g.fill() }
    g.globalAlpha = 0.6; g.strokeStyle = '#fff'; g.lineWidth = 6; g.strokeRect(12, 12, 1196, 688)
  }
  g.globalAlpha = 1; g.textAlign = 'center'; g.textBaseline = 'middle'
  const places = [
    ...zones.filter(z => z.key !== HAND).flatMap(z => Array.from({ length: z.grid && z.grid.step[0] > CARD_W / 2 ? z.grid.columns * z.grid.rows : 1 }, (_, i) => { const c = cell(z, i); return { label: z.label, x: z.x + c.x, z: z.z + c.z, dash: false } })),
    ...slots.filter(s => !s.row).flatMap(s => Array.from({ length: s.max }, (_, i) => ({ label: s.label, x: s.at[0] + i * (s.step?.[0] ?? 0), z: s.at[1] + i * (s.step?.[1] ?? 0), dash: true }))),
  ]
  for (const s of slots) if (s.row) {
    const px = (x: number) => (x / MAT_W + 0.5) * 1220, x = px(s.at[0] - CARD_W / 2 - 0.04), w = px(s.at[0] + (s.max - 1) * (s.step?.[0] ?? 0) + CARD_W / 2 + 0.04) - x, h = (CARD_H + 0.03) * 200, y = (s.at[1] / MAT_D + 0.5) * 712 - h / 2
    g.beginPath(); g.roundRect(x, y, w, h, 10); g.fillStyle = '#0000001f'; g.fill(); g.strokeStyle = '#ffffff45'; g.lineWidth = 2; g.stroke(); g.fillStyle = '#ffffff8c'; g.font = '600 26px system-ui'; g.fillText(s.label, x + w / 2, y + h / 2)
  }
  for (const z of places) {
    const x = (z.x / MAT_W + 0.5) * 1220, y = (z.z / MAT_D + 0.5) * 712, w = CARD_W * 200, h = CARD_H * 200
    g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, 8); g.fillStyle = '#0000002e'; g.fill(); g.strokeStyle = '#ffffff80'; g.lineWidth = 2; g.setLineDash(z.dash ? [9, 6] : []); g.stroke()
    g.fillStyle = '#ffffffc8'; g.font = '600 21px system-ui'; g.fillText(z.label, x, y, w - 14)
  }
})

/** How far one copy of the wood picture reaches on the table. A card is 0.63 wide. */
const WOOD = 4
/** How round the table is at its corners seen from above, and along its edges. A dropped card may reach the edge, so big corners would leave it in the air. */
const CORNER = 0.3, BEVEL = 0.07
/** A table top with round corners and edges. The picture keeps its size however big the table is, with the grain along its length, and folds over the edge without a seam. */
export function plank(w: number, h: number, d: number, corner = CORNER): BufferGeometry {
  const at: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = []
  // Around the table: where each corner is round, and which way is out.
  const around: { x: number; z: number; nx: number; nz: number }[] = []
  for (let c = 0; c < 4; c++) for (let i = 0; i <= 12; i++) {
    const a = (c + i / 12) * Math.PI / 2, nx = Math.cos(a), nz = Math.sin(a), sx = c === 0 || c === 3 ? 1 : -1, sz = c < 2 ? 1 : -1
    around.push({ x: sx * (w / 2 - corner), z: sz * (d / 2 - corner), nx, nz })
  }
  // Down the edge: a quarter circle, the straight side, and a quarter circle.
  const profile: { out: number; y: number; flat: number; up: number; down: number }[] = []
  for (const end of [0, 1]) for (let i = 0; i <= 6; i++) {
    const a = (end + i / 6) * Math.PI / 2, arc = BEVEL * Math.PI / 2
    profile.push({ out: corner - BEVEL + BEVEL * Math.sin(a), y: (end ? -1 : 1) * (h / 2 - BEVEL) + BEVEL * Math.cos(a), flat: Math.sin(a), up: Math.cos(a), down: end * (arc + h - 2 * BEVEL) + arc * i / 6 })
  }
  const n = around.length
  for (const p of profile) for (const o of around) {
    at.push(o.x + o.nx * p.out, p.y, o.z + o.nz * p.out); normal.push(o.nx * p.flat, p.up, o.nz * p.flat)
    const r = corner - BEVEL + p.down; uv.push((o.z + o.nz * r) / WOOD, (o.x + o.nx * r) / WOOD)
  }
  for (let j = 0; j + 1 < profile.length; j++) for (let i = 0; i < n; i++) {
    const a = j * n + i, b = j * n + (i + 1) % n; index.push(a, b, a + n, b, b + n, a + n)
  }
  const last = (profile.length - 1) * n
  for (let i = 1; i + 1 < n; i++) index.push(0, i + 1, i, last, last + i, last + i + 1)
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(at, 3)).setAttribute('normal', new Float32BufferAttribute(normal, 3)).setAttribute('uv', new Float32BufferAttribute(uv, 2)).setIndex(index)
}

/** How thick the table and its legs are, and how far the legs stand from its edges. */
const THICK = 0.35, LEG = 0.4, INSET = 0.5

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
  private planks = new MeshLambertMaterial({ color: '#7d4e2e' })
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

    const table = new Mesh(plank(right - left, THICK, depth), this.planks)
    table.position.set(mid, -0.205, 0); table.castShadow = table.receiveShadow = true; s.add(table); this.wood = new Box3().setFromObject(table)
    // A pair at each end, and on longer tables one between every two players. They reach a little into the table, so no gap shows.
    const under = table.position.y - THICK / 2 + BEVEL, tall = under - FLOOR, leg = plank(tall, LEG, LEG, BEVEL), long = right - left - 2 * INSET, spans = Math.max(1, Math.round(long / (MAT_W + GAP)))
    for (let i = 0; i <= spans; i++) for (const side of [-1, 1]) {
      const m = new Mesh(leg, this.planks); m.position.set(left + INSET + long * i / spans, FLOOR + tall / 2, side * (depth / 2 - INSET)); m.rotation.z = Math.PI / 2; m.castShadow = m.receiveShadow = true; s.add(m)
    }
    for (const z of this.shared) {
      const m = new Mesh(new PlaneGeometry(CARD_W + 0.06, CARD_H + 0.06), new MeshLambertMaterial({ transparent: true, map: paint(138, 188, g => {
        g.beginPath(); g.roundRect(2, 2, 134, 184, 10); g.fillStyle = '#00000059'; g.fill(); g.strokeStyle = '#ffffff90'; g.lineWidth = 3; g.stroke()
        g.fillStyle = '#ffffffd8'; g.font = '600 21px system-ui'; g.textAlign = 'center'; g.fillText(z.label, 69, 90, 124); g.font = '14px system-ui'; g.fillText('for everybody', 69, 114, 124)
      }) }))
      m.position.set(edge + z.x, -0.028, z.z); m.rotation.x = -Math.PI / 2; m.receiveShadow = true; s.add(m)
    }
    for (const q of seats) {
      const edge = new MeshLambertMaterial({ color: '#23252e' })
      const mat = new Mesh(new BoxGeometry(MAT_W, 0.03, MAT_D), [edge, edge, new MeshLambertMaterial({ map: drawMat(q.index, mats[q.index], this.zones, this.slots) }), edge, edge, edge])
      mat.position.set(q.x, -0.015, q.z); mat.rotation.y = q.yaw; mat.receiveShadow = true; s.add(mat)
    }
  }
}
