import { Matrix4, Quaternion, Vector3 } from 'three'
import type { DieKind } from './types.ts'

/** A result: `normal` points up when it was rolled. For a D4 that is a corner, for all others a side. */
export interface Face { value: number; normal: Vector3; /** Direction of the top of the printed number. */ up: Vector3; corners: Vector3[] }
export const D6_HALF = 0.115, COIN_R = 0.17, COIN_HALF = 0.014
const v = (x: number, y: number, z: number) => new Vector3(x, y, z)

/** The flat sides of a solid with these corners, each with its corners in order. */
function sides(points: Vector3[], first: (corners: Vector3[]) => Vector3 = c => c[0]): Omit<Face, 'value'>[] {
  const out: Omit<Face, 'value'>[] = []
  for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) for (let k = j + 1; k < points.length; k++) {
    const normal = points[j].clone().sub(points[i]).cross(points[k].clone().sub(points[i])).normalize(); if (normal.dot(points[i]) < 0) normal.negate()
    const d = normal.dot(points[i]); if (points.some(p => p.dot(normal) > d + 1e-6) || out.some(f => f.normal.dot(normal) > 0.9999)) continue
    const on = points.filter(p => Math.abs(p.dot(normal) - d) < 1e-6), mid = normal.clone().multiplyScalar(d)
    const up = first(on).clone().sub(mid); up.addScaledVector(normal, -up.dot(normal)).normalize()
    const right = up.clone().cross(normal), angle = (p: Vector3) => { const q = p.clone().sub(mid); return Math.atan2(q.dot(up), q.dot(right)) }
    out.push({ normal, up, corners: on.sort((a, b) => angle(a) - angle(b)) })
  }
  return out
}
/** Opposite sides add up to the same number, and high and low ones alternate. */
function numbered(list: Omit<Face, 'value'>[], low = 1): Face[] {
  const n = list.length, out = list.map(f => ({ ...f, value: NaN })), sum = 2 * low + n - 1
  let i = 0
  for (const f of out) if (Number.isNaN(f.value)) { f.value = i % 2 ? low + n - 1 - i : low + i; i++; out.find(o => o.normal.dot(f.normal) < -0.999)!.value = sum - f.value }
  return out
}
const G = (1 + Math.sqrt(5)) / 2
const icosahedron = () => { const p: Vector3[] = []; for (const a of [-1, 1]) for (const b of [-G, G]) p.push(v(0, a, b), v(a, b, 0), v(b, 0, a)); return p }
const dodecahedron = () => { const p: Vector3[] = []; for (const a of [-1, 1]) for (const b of [-1, 1]) { p.push(v(a, b, 1), v(a, b, -1), v(0, a / G, b * G), v(a / G, b * G, 0), v(a * G, 0, b / G)) } return p }
const TIP = (1 - Math.cos(Math.PI / 5)) / (1 + Math.cos(Math.PI / 5))
const kites = () => [v(0, 1, 0), v(0, -1, 0), ...Array.from({ length: 10 }, (_, i) => v(Math.cos(i * Math.PI / 5), i % 2 ? TIP : -TIP, Math.sin(i * Math.PI / 5)))]
const sized = (p: Vector3[], r: number) => { const k = r / Math.max(...p.map(q => q.length())); return p.map(q => q.multiplyScalar(k)) }

const box = (values: number[]): Face[] => [v(1, 0, 0), v(-1, 0, 0), v(0, 1, 0), v(0, -1, 0), v(0, 0, 1), v(0, 0, -1)]
  // Same order as the sides of a three.js box: +x -x +y -y +z -z
  .map((normal, i) => ({ value: values[i], normal, up: Math.abs(normal.y) ? v(0, 0, 1) : v(0, 1, 0), corners: [] }))
const D4 = sized([v(1, 1, 1), v(1, -1, -1), v(-1, 1, -1), v(-1, -1, 1)], 0.2), D10 = sized(kites(), 0.19)
/** Heads is 1, tails is 0. */
const coin = (): Face[] => [1, 0].map(value => ({ value, normal: v(0, value ? 1 : -1, 0), up: v(1, 0, 0), corners: [] }))
const pole = (c: Vector3[]) => c.reduce((a, b) => (Math.abs(b.y) > Math.abs(a.y) ? b : a))

export const FACES: Record<DieKind, Face[]> = {
  d4: D4.map((p, i) => { const normal = p.clone().normalize(), up = D4[(i + 1) % 4].clone(); return { value: i + 1, normal, up: up.addScaledVector(normal, -up.dot(normal)).normalize(), corners: [] } }),
  d6: box([3, 4, 5, 2, 1, 6]), d3: box([1, 1, 2, 2, 3, 3]), any: box([0, 0, 0, 0, 0, 0]),
  d8: numbered(sides(sized([v(1, 0, 0), v(-1, 0, 0), v(0, 1, 0), v(0, -1, 0), v(0, 0, 1), v(0, 0, -1)], 0.18))),
  d10: numbered(sides(D10, pole), 0), tens: numbered(sides(D10, pole), 0).map(f => ({ ...f, value: f.value * 10 })),
  d12: numbered(sides(sized(dodecahedron(), 0.185))), d20: numbered(sides(sized(icosahedron(), 0.19))), coin: coin(),
}
/** The four sides of a D4. Each shows the numbers of its three corners. */
export const D4_SIDES = sides(D4).map(f => ({ ...f, numbers: f.corners.map(c => D4.indexOf(c) + 1) }))
export const isBox = (k: DieKind) => k === 'd6' || k === 'd3' || k === 'any'
/** Corners for the physics. */
export const corners = (k: DieKind): Vector3[] => (k === 'd4' ? D4 : FACES[k].flatMap(f => f.corners))

/** Turns the die so that this side lies upwards, its number towards +x. */
export const upright = (f: Face) => basis(f).invert()
const basis = (f: Face) => new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(f.up, f.normal, f.up.clone().cross(f.normal)))

/** Which face points up, or null when the die is leaning. */
export function topFace(kind: DieKind, q: Quaternion, flat = 0.995): Face | null {
  let best: Face | null = null, y = flat
  for (const f of FACES[kind]) { const d = f.normal.clone().applyQuaternion(q).y; if (d > y) { y = d; best = f } }
  return best
}

/** The turn that puts `value` where `landed` is. It is a symmetry of the shape, so the physics stay correct. */
export function relabel(kind: DieKind, landed: Face, value: number): Quaternion {
  return kind === 'any' ? new Quaternion() : basis(landed).multiply(basis(FACES[kind].find(f => f.value === value)!).invert())
}
