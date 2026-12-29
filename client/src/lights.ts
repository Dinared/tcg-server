import { Color, DirectionalLight, DoubleSide, HemisphereLight, Mesh, MeshBasicMaterial, Path, type Scene, Shape, ShapeGeometry, SpotLight, Vector2, Vector3 } from 'three'
import { FLOOR, HOME } from '../../shared/layout.ts'
import type { Day } from './daytime.ts'
import { gleam } from './porcelain.ts'

/** One length of the model of the room: how high the eyes are over the floor. Its middle is on the floor under the table. */
export const UNIT = HOME.y - FLOOR
/** The layer of what only stops light and is never seen. */
const UNSEEN = 1
/** The room in lengths of the model, as tools/room.py builds it: half its width, its height, the windows in the left wall, and the lamps. */
const SIDE = 9, TALL = 3.5
export const WINDOWS = { at: [-6.3, -2.1, 2.1, 6.3], half: 0.85, low: 1, high: 2.85 }
export const LAMPS = [[-1.25, 0], [1.25, 0], [-3.75, -4.6], [3.75, -4.6], [-3.75, 4.6], [3.75, 4.6]] as const
const at = (x: number, y: number, z: number) => new Vector3(x * UNIT, FLOOR + y * UNIT, z * UNIT)

/** The wall with the windows, and more of it all around, so that the sun only gets in through them. */
function wall(): Mesh {
  const s = new Shape([[-40, -5], [40, -5], [40, 40], [-40, 40]].map(([x, y]) => new Vector2(x, y)))
  for (const z of WINDOWS.at) { const { half, low, high } = WINDOWS, p = new Path(); p.moveTo(z - half, low); p.lineTo(z - half, high); p.lineTo(z + half, high); p.lineTo(z + half, low); p.closePath(); s.holes.push(p) }
  const m = new Mesh(new ShapeGeometry(s), new MeshBasicMaterial({ side: DoubleSide, colorWrite: false, depthWrite: false }))
  m.scale.setScalar(UNIT); m.rotation.y = -Math.PI / 2; m.position.copy(at(-SIDE - 0.02, 0, 0)); m.castShadow = true; m.layers.set(UNSEEN); m.raycast = () => {}; return m
}

/**
 * Everything that gives light, for the table and the room alike: the sun, and either the windows or the lamps. All of it throws shadows from where it is.
 * There are always as many lights, as each change of their number makes the browser build all materials again. So the same ones move from the windows to the lamps.
 */
export class Lights {
  private bounce = new HemisphereLight(); private sun = new DirectionalLight(); private spots = LAMPS.map(() => new SpotLight('#fff', 0, 0, 1.15, 0.6, 2))
  constructor(scene: Scene) {
    const { sun, spots } = this
    for (const l of [sun, ...spots]) {
      l.castShadow = true; l.shadow.autoUpdate = false; l.shadow.radius = 2.5; l.shadow.camera.layers.enable(UNSEEN)
      scene.add(l, l.target)
    }
    scene.add(this.bounce, wall())
    sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.04
    for (const l of spots) { l.shadow.mapSize.set(2048, 2048); l.shadow.bias = -0.0002; l.shadow.normalBias = 0.02; Object.assign(l.shadow.camera, { near: 1, far: 90 }) }
  }
  /** Without shadows no wall would hold back the sun, so it does not shine then. */
  set shadows(on: boolean) { for (const l of [this.sun, ...this.spots]) l.castShadow = on; if (this.day) this.time = this.day }
  private day: Day | null = null
  /** Something moved, so shadows are drawn again, of every light that is on. */
  moved() { for (const l of [this.sun, ...this.spots]) l.shadow.needsUpdate = l.intensity > 0 }

  /** The light at this time of the day. What everything throws back is strong enough to read cards at any hour. */
  set time(d: Day) {
    this.day = d; const { sun, spots, bounce } = this, lamps = d.lamps > 0.5, on = Math.abs(d.lamps - 0.5) * 2, cool = d.light * (1 - d.lamps)
    // The lamps go on when the windows have faded, and in between everything throws back a little more.
    spots.forEach((l, i) => {
      if (lamps) { const [x, z] = LAMPS[i]; l.position.copy(at(x, TALL - 0.13, z)); l.target.position.copy(at(x, 0, z)); l.color.set('#ffe6c8'); l.decay = 2; l.intensity = (i < 2 ? 190 : 400) * on }
      else {
        const z = WINDOWS.at[i]; l.intensity = z === undefined ? 0 : 27 * on * d.light; l.decay = 1
        l.position.copy(at(-SIDE + 0.15, 2.7, z ?? 0)); l.target.position.copy(at(0, 0.9, (z ?? 0) * 0.6)); l.color.copy(d.low).lerp(new Color('#fffaf0'), 0.75)
      }
    })
    bounce.intensity = 1.4 + 0.85 * cool + (1.4 - 0.5 * cool) * (1 - on); bounce.color.set('#fff2e2').lerp(new Color('#ffffff'), cool); bounce.groundColor.set('#c4ab8c').lerp(new Color('#cfc6ba'), cool)
    sun.color.copy(d.shine); sun.intensity = !sun.castShadow ? 0 : d.sun * (4 + 7 * (1 - d.lamps)); sun.target.position.copy(at(0, 1, 0)); sun.position.copy(sun.target.position).addScaledVector(d.to, 150)
    gleam.windows.value.copy(d.low).lerp(d.high, 0.3).multiplyScalar(1.5 + 12 * d.light); gleam.lamps.value = d.lamps
    this.fit()
  }
  /** Spends the shadows of the sun on the inside of the room only. The wall above the windows is much nearer to it. */
  private fit() {
    const { sun } = this, c = sun.shadow.camera; c.position.copy(sun.position); c.lookAt(sun.target.position); c.updateMatrixWorld()
    const p = [-SIDE, SIDE].flatMap(x => [0, TALL].flatMap(y => [-SIDE, SIDE].map(z => at(x, y, z).applyMatrix4(c.matrixWorldInverse)))), xs = p.map(q => q.x), ys = p.map(q => q.y), zs = p.map(q => -q.z)
    Object.assign(c, { left: Math.min(...xs), right: Math.max(...xs), bottom: Math.min(...ys), top: Math.max(...ys), near: 1, far: Math.max(...zs) + 5 }); c.updateProjectionMatrix()
  }
}
