import {
  BoxGeometry, Color, DirectionalLight, Fog, HemisphereLight, Mesh, MeshLambertMaterial, Scene,
} from 'three'
import { GAP, MAT_D, MAT_W, type Seat } from '../../shared/layout.ts'
import { paint } from './textures.ts'

const COLORS = [['#1f6f78', '#38b0a0'], ['#7b3f61', '#d17b8f'], ['#3b4a8c', '#7a8fe0'], ['#8a5a2b', '#e0a85a'], ['#3d6b35', '#94c96a'], ['#5b3d85', '#a987dd']]
const defaultMat = (i: number) => paint(1220, 712, g => {
  const c = g.createLinearGradient(0, 0, 1220, 712), [a, b] = COLORS[i % COLORS.length]
  c.addColorStop(0, a); c.addColorStop(1, b); g.fillStyle = c; g.fillRect(0, 0, 1220, 712)
  g.globalAlpha = 0.13; g.fillStyle = '#fff'
  for (let k = 0; k < 16; k++) { g.beginPath(); g.arc((k * 263 + i * 90) % 1220, (k * 181 + i * 50) % 712, 30 + (k * 37) % 110, 0, 7); g.fill() }
  g.globalAlpha = 0.6; g.strokeStyle = '#fff'; g.lineWidth = 6; g.strokeRect(12, 12, 1196, 688)
})

/** The table and its mats. */
export class Room {
  readonly scene = new Scene()
  private sun = new DirectionalLight('#fff4e2', 1.35)
  constructor(seats: Seat[]) {
    const s = this.scene, sky = new Color('#2b3140')
    s.background = sky; s.fog = new Fog(sky, 18, 45)
    s.add(new HemisphereLight('#ffffff', '#b9b4c8', 2.0))
    const xs = seats.map(q => q.x), left = Math.min(...xs) - MAT_W / 2 - 0.55, right = Math.max(...xs) + MAT_W / 2 + 0.55, mid = (left + right) / 2, depth = 2 * MAT_D + GAP + 0.9
    const sun = this.sun
    sun.position.set(mid - 3.5, 13, 3.5); sun.target.position.set(mid, 0, 0); s.add(sun, sun.target)
    sun.castShadow = true; sun.shadow.mapSize.set(right - left > 9 ? 4096 : 2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.012; sun.shadow.radius = 2.5
    Object.assign(sun.shadow.camera, { left: (left - right) / 2 - 1, right: (right - left) / 2 + 1, top: depth / 2 + 2, bottom: -depth / 2 - 2, near: 4, far: 22 })

    const wood = paint(1024, 512, g => {
      g.fillStyle = '#5e4433'; g.fillRect(0, 0, 1024, 512)
      for (let y = 0; y < 512; y += 3) { g.fillStyle = `rgba(${y % 128 < 3 ? '20,12,8,.55' : `255,220,180,${0.03 + 0.03 * Math.sin(y * 1.7)}`})`; g.fillRect(0, y, 1024, 2) }
    })
    const table = new Mesh(new BoxGeometry(right - left, 0.35, depth), new MeshLambertMaterial({ map: wood }))
    table.position.set(mid, -0.205, 0); table.receiveShadow = true; s.add(table)
    for (const q of seats) {
      const edge = new MeshLambertMaterial({ color: '#23252e' })
      const mat = new Mesh(new BoxGeometry(MAT_W, 0.03, MAT_D), [edge, edge, new MeshLambertMaterial({ map: defaultMat(q.index) }), edge, edge, edge])
      mat.position.set(q.x, -0.015, q.z); mat.rotation.y = q.yaw; mat.receiveShadow = true; s.add(mat)
    }
  }
}
