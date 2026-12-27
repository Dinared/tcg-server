import { Matrix4, Quaternion, Vector3 } from 'three'
import type { DieKind } from './types.ts'

export interface Face { value: number; normal: Vector3; /** Direction of the top of the printed number. */ up: Vector3; corners: Vector3[] }
export const D6_HALF = 0.115, D20_R = 0.19, COIN_R = 0.17, COIN_HALF = 0.014

function d6(): Face[] {
  const v = (x: number, y: number, z: number) => new Vector3(x, y, z)
  // Same order as the sides of a three.js box: +x -x +y -y +z -z
  const n = [v(1, 0, 0), v(-1, 0, 0), v(0, 1, 0), v(0, -1, 0), v(0, 0, 1), v(0, 0, -1)]
  return n.map((normal, i) => ({ value: [3, 4, 5, 2, 1, 6][i], normal, up: Math.abs(normal.y) ? v(0, 0, 1) : v(0, 1, 0), corners: [] }))
}

function d20(): Face[] {
  const g = (1 + Math.sqrt(5)) / 2, p: Vector3[] = []
  for (const a of [-1, 1]) for (const b of [-g, g]) p.push(new Vector3(0, a, b), new Vector3(a, b, 0), new Vector3(b, 0, a))
  const out: Face[] = []
  for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) for (let k = j + 1; k < 12; k++) {
    if ([[i, j], [j, k], [i, k]].some(([a, b]) => Math.abs(p[a].distanceTo(p[b]) - 2) > 1e-6)) continue
    let c = [p[i], p[j], p[k]]
    const mid = new Vector3().add(c[0]).add(c[1]).add(c[2]).divideScalar(3)
    if (c[1].clone().sub(c[0]).cross(c[2].clone().sub(c[0])).dot(mid) < 0) c = [c[0], c[2], c[1]]
    const s = D20_R / Math.hypot(1, g)
    out.push({ value: 0, normal: mid.clone().normalize(), up: c[0].clone().sub(mid).normalize(), corners: c.map(q => q.clone().multiplyScalar(s)) })
  }
  // Opposite faces add up to 21, high and low numbers alternate.
  const order = [1, 19, 3, 17, 5, 15, 7, 13, 9, 11]
  let n = 0
  for (const f of out) if (!f.value) {
    f.value = order[n++]
    out.find(o => o.normal.dot(f.normal) < -0.999)!.value = 21 - f.value
  }
  return out
}

/** Heads is 1, tails is 0. */
const coin = (): Face[] => [1, 0].map(value => ({ value, normal: new Vector3(0, value ? 1 : -1, 0), up: new Vector3(1, 0, 0), corners: [] }))

export const FACES: Record<DieKind, Face[]> = { d6: d6(), d20: d20(), coin: coin() }

const basis = (f: Face) => new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(f.up, f.normal, f.up.clone().cross(f.normal)))

/** Which face points up, or null when the die is leaning. */
export function topFace(kind: DieKind, q: Quaternion, flat = 0.995): Face | null {
  let best: Face | null = null, y = flat
  for (const f of FACES[kind]) { const d = f.normal.clone().applyQuaternion(q).y; if (d > y) { y = d; best = f } }
  return best
}

/** The turn that puts `value` where `landed` is. It is a symmetry of the shape, so the physics stay correct. */
export const relabel = (kind: DieKind, landed: Face, value: number): Quaternion =>
  basis(landed).multiply(basis(FACES[kind].find(f => f.value === value)!).invert())
