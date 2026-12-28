import {
  Box3, BoxGeometry, Color, DirectionalLight, Fog, Group, HemisphereLight, Mesh, MeshLambertMaterial, PlaneGeometry, type Ray, Scene, Vector3,
} from 'three'
import { CARD_H, CARD_W, MAT_D, MAT_W, type Seat, tableTop } from '../../shared/layout.ts'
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

/** The table and its mats. */
export class Room {
  readonly scene = new Scene()
  private sun = new DirectionalLight('#fff4e2', 1.35)
  private top = new Group()
  private zones: Zone[]; private shared: Zone[]; private slots: Slot[]
  /** The right edge of the mats; shared zones lie beyond it. */
  edge = 0
  private wood: Box3 | null = null
  constructor(zones: Zone[], slots: Slot[] = []) {
    this.slots = slots
    this.zones = zones.filter(z => !z.shared); this.shared = zones.filter(z => z.shared)
    const s = this.scene, sky = new Color('#2b3140')
    s.background = sky; s.fog = new Fog(sky, 18, 45)
    s.add(new HemisphereLight('#ffffff', '#b9b4c8', 2.0), this.sun, this.sun.target, this.top)
    this.sun.castShadow = true
  }
  /** How far you can see along this line before the table is in the way. */
  reach(ray: Ray): number { const p = this.wood && ray.intersectBox(this.wood, new Vector3()); return p ? p.distanceTo(ray.origin) : Infinity }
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

    const wood = paint(1024, 512, g => {
      g.fillStyle = '#5e4433'; g.fillRect(0, 0, 1024, 512)
      for (let y = 0; y < 512; y += 3) { g.fillStyle = `rgba(${y % 128 < 3 ? '20,12,8,.55' : `255,220,180,${0.03 + 0.03 * Math.sin(y * 1.7)}`})`; g.fillRect(0, y, 1024, 2) }
    })
    const table = new Mesh(new BoxGeometry(right - left, 0.35, depth), new MeshLambertMaterial({ map: wood }))
    table.position.set(mid, -0.205, 0); table.receiveShadow = true; s.add(table); this.wood = new Box3().setFromObject(table)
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
