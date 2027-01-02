import type { ScreenPoint, Vec3 } from './tableRenderer.ts'

export type Quat = [x: number, y: number, z: number, w: number]
export type Mat4 = [
  number, number, number, number,
  number, number, number, number,
  number, number, number, number,
  number, number, number, number,
]
export interface Ray { origin: Vec3; dir: Vec3 }

export const QUAT_IDENTITY: Quat = [0, 0, 0, 1]

export function vec3Add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

export function vec3Sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

export function vec3Scale(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s]
}

export function vec3Dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

export function vec3Cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ]
}

export function vec3Len(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2])
}

export function vec3Norm(a: Vec3): Vec3 {
  const len = vec3Len(a)
  return len > 1e-8 ? [a[0] / len, a[1] / len, a[2] / len] : [0, 0, 0]
}

export function vec3Lerp(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

export function vec3Dist(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

export function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n))
}

export function smoothstep(x: number, min: number, max: number): number {
  if (x <= min) return 0
  if (x >= max) return 1
  const t = (x - min) / (max - min)
  return t * t * (3 - 2 * t)
}

export function quatFromAxisAngle(axis: Vec3, angle: number): Quat {
  const half = angle * 0.5
  const s = Math.sin(half)
  const n = vec3Norm(axis)
  return [n[0] * s, n[1] * s, n[2] * s, Math.cos(half)]
}

export function quatMul(a: Quat, b: Quat): Quat {
  const ax = a[0], ay = a[1], az = a[2], aw = a[3]
  const bx = b[0], by = b[1], bz = b[2], bw = b[3]
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ]
}

export function quatInvert(q: Quat): Quat {
  const lenSq = q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]
  if (lenSq < 1e-12) return [0, 0, 0, 1]
  const inv = 1 / lenSq
  return [-q[0] * inv, -q[1] * inv, -q[2] * inv, q[3] * inv]
}

export function quatSlerp(a: Quat, b: Quat, t: number): Quat {
  if (t <= 0) return [a[0], a[1], a[2], a[3]]
  if (t >= 1) return [b[0], b[1], b[2], b[3]]
  let bx = b[0], by = b[1], bz = b[2], bw = b[3]
  let cosHalf = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw
  if (cosHalf < 0) {
    cosHalf = -cosHalf
    bx = -bx; by = -by; bz = -bz; bw = -bw
  }
  if (cosHalf >= 0.9999) {
    const q: Quat = [
      a[0] + (bx - a[0]) * t,
      a[1] + (by - a[1]) * t,
      a[2] + (bz - a[2]) * t,
      a[3] + (bw - a[3]) * t,
    ]
    const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1
    return [q[0] / len, q[1] / len, q[2] / len, q[3] / len]
  }
  const halfTheta = Math.acos(clamp(cosHalf, -1, 1))
  const sinHalf = Math.sqrt(1 - cosHalf * cosHalf)
  const ratioA = Math.sin((1 - t) * halfTheta) / sinHalf
  const ratioB = Math.sin(t * halfTheta) / sinHalf
  return [
    a[0] * ratioA + bx * ratioB,
    a[1] * ratioA + by * ratioB,
    a[2] * ratioA + bz * ratioB,
    a[3] * ratioA + bw * ratioB,
  ]
}

export function applyQuat(v: Vec3, q: Quat): Vec3 {
  const vx = v[0], vy = v[1], vz = v[2]
  const qx = q[0], qy = q[1], qz = q[2], qw = q[3]
  const ix = qw * vx + qy * vz - qz * vy
  const iy = qw * vy + qz * vx - qx * vz
  const iz = qw * vz + qx * vy - qy * vx
  const iw = -qx * vx - qy * vy - qz * vz
  return [
    ix * qw + iw * -qx + iy * -qz - iz * -qy,
    iy * qw + iw * -qy + iz * -qx - ix * -qz,
    iz * qw + iw * -qz + ix * -qy - iy * -qx,
  ]
}

/** Matches `client/src/camera.ts::turned(yaw, pitch)`: `Ry(yaw) * Rx(pitch)`. */
export function quatFromYawPitch(yaw: number, pitch: number): Quat {
  const qy = quatFromAxisAngle([0, 1, 0], yaw)
  const qx = quatFromAxisAngle([1, 0, 0], pitch)
  return quatMul(qy, qx)
}

/** Matches `THREE.Matrix4.lookAt(eyeDir, ORIGIN, up)` -> `Quaternion.setFromRotationMatrix`. */
export function quatLookAt(eyeDir: Vec3, up: Vec3 = [0, 1, 0]): Quat {
  let z = vec3Norm(eyeDir)
  if (vec3Len(z) < 1e-8) z = [0, 0, 1]
  let x = vec3Cross(up, z)
  if (vec3Len(x) < 1e-8) {
    const fallbackZ = Math.abs(up[2]) === 1 ? [z[0] + 0.0001, z[1], z[2]] as Vec3 : [z[0], z[1], z[2] + 0.0001] as Vec3
    x = vec3Cross(up, fallbackZ)
  }
  x = vec3Norm(x)
  const y = vec3Cross(z, x)

  const m00 = x[0], m01 = y[0], m02 = z[0]
  const m10 = x[1], m11 = y[1], m12 = z[1]
  const m20 = x[2], m21 = y[2], m22 = z[2]
  const trace = m00 + m11 + m22
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1)
    return [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s]
  }
  if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22)
    return [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]
  }
  if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22)
    return [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]
  }
  const s = 2 * Math.sqrt(1 + m22 - m00 - m11)
  return [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s]
}

export function mat4Mul(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16)
  for (let col = 0; col < 4; col++) {
    const c4 = col * 4
    for (let row = 0; row < 4; row++) {
      out[c4 + row] =
        a[row] * b[c4] +
        a[4 + row] * b[c4 + 1] +
        a[8 + row] * b[c4 + 2] +
        a[12 + row] * b[c4 + 3]
    }
  }
  return out as Mat4
}

export function mat4Invert(m: Mat4): Mat4 {
  const inv = new Array<number>(16)
  inv[0] = m[5] * m[10] * m[15] - m[5] * m[11] * m[14] - m[9] * m[6] * m[15] + m[9] * m[7] * m[14] + m[13] * m[6] * m[11] - m[13] * m[7] * m[10]
  inv[4] = -m[4] * m[10] * m[15] + m[4] * m[11] * m[14] + m[8] * m[6] * m[15] - m[8] * m[7] * m[14] - m[12] * m[6] * m[11] + m[12] * m[7] * m[10]
  inv[8] = m[4] * m[9] * m[15] - m[4] * m[11] * m[13] - m[8] * m[5] * m[15] + m[8] * m[7] * m[13] + m[12] * m[5] * m[11] - m[12] * m[7] * m[9]
  inv[12] = -m[4] * m[9] * m[14] + m[4] * m[10] * m[13] + m[8] * m[5] * m[14] - m[8] * m[6] * m[13] - m[12] * m[5] * m[10] + m[12] * m[6] * m[9]

  inv[1] = -m[1] * m[10] * m[15] + m[1] * m[11] * m[14] + m[9] * m[2] * m[15] - m[9] * m[3] * m[14] - m[13] * m[2] * m[11] + m[13] * m[3] * m[10]
  inv[5] = m[0] * m[10] * m[15] - m[0] * m[11] * m[14] - m[8] * m[2] * m[15] + m[8] * m[3] * m[14] + m[12] * m[2] * m[11] - m[12] * m[3] * m[10]
  inv[9] = -m[0] * m[9] * m[15] + m[0] * m[11] * m[13] + m[8] * m[1] * m[15] - m[8] * m[3] * m[13] - m[12] * m[1] * m[11] + m[12] * m[3] * m[9]
  inv[13] = m[0] * m[9] * m[14] - m[0] * m[10] * m[13] - m[8] * m[1] * m[14] + m[8] * m[2] * m[13] + m[12] * m[1] * m[10] - m[12] * m[2] * m[9]

  inv[2] = m[1] * m[6] * m[15] - m[1] * m[7] * m[14] - m[5] * m[2] * m[15] + m[5] * m[3] * m[14] + m[13] * m[2] * m[7] - m[13] * m[3] * m[6]
  inv[6] = -m[0] * m[6] * m[15] + m[0] * m[7] * m[14] + m[4] * m[2] * m[15] - m[4] * m[3] * m[14] - m[12] * m[2] * m[7] + m[12] * m[3] * m[6]
  inv[10] = m[0] * m[5] * m[15] - m[0] * m[7] * m[13] - m[4] * m[1] * m[15] + m[4] * m[3] * m[13] + m[12] * m[1] * m[7] - m[12] * m[3] * m[5]
  inv[14] = -m[0] * m[5] * m[14] + m[0] * m[6] * m[13] + m[4] * m[1] * m[14] - m[4] * m[2] * m[13] - m[12] * m[1] * m[6] + m[12] * m[2] * m[5]

  inv[3] = -m[1] * m[6] * m[11] + m[1] * m[7] * m[10] + m[5] * m[2] * m[11] - m[5] * m[3] * m[10] - m[9] * m[2] * m[7] + m[9] * m[3] * m[6]
  inv[7] = m[0] * m[6] * m[11] - m[0] * m[7] * m[10] - m[4] * m[2] * m[11] + m[4] * m[3] * m[10] + m[8] * m[2] * m[7] - m[8] * m[3] * m[6]
  inv[11] = -m[0] * m[5] * m[11] + m[0] * m[7] * m[9] + m[4] * m[1] * m[11] - m[4] * m[3] * m[9] - m[8] * m[1] * m[7] + m[8] * m[3] * m[5]
  inv[15] = m[0] * m[5] * m[10] - m[0] * m[6] * m[9] - m[4] * m[1] * m[10] + m[4] * m[2] * m[9] + m[8] * m[1] * m[6] - m[8] * m[2] * m[5]

  const det = m[0] * inv[0] + m[1] * inv[4] + m[2] * inv[8] + m[3] * inv[12]
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) {
    return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  }
  const s = 1 / det
  for (let i = 0; i < 16; i++) inv[i] *= s
  return inv as Mat4
}

/**
 * Right-handed perspective matrix with OpenGL/Three.js NDC depth `[-1, 1]`,
 * ensuring `projectPoint` and `unprojectRay` match `THREE.PerspectiveCamera`.
 */
export function cameraMatrices(eye: Vec3, quat: Quat, fovDeg: number, aspect: number, near: number, far: number) {
  const right = applyQuat([1, 0, 0], quat)
  const up = applyQuat([0, 1, 0], quat)
  const back = applyQuat([0, 0, 1], quat)
  const forward: Vec3 = [-back[0], -back[1], -back[2]]

  const view: Mat4 = [
    right[0], up[0], back[0], 0,
    right[1], up[1], back[1], 0,
    right[2], up[2], back[2], 0,
    -vec3Dot(right, eye), -vec3Dot(up, eye), -vec3Dot(back, eye), 1,
  ]

  const safeAspect = Math.max(0.05, aspect)
  const f = 1 / Math.tan((fovDeg * Math.PI) / 360)
  const nf = 1 / (near - far)
  const proj: Mat4 = [
    f / safeAspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ]

  const viewProj = mat4Mul(proj, view)
  const invViewProj = mat4Invert(viewProj)
  return { view, proj, viewProj, invViewProj, forward, right, up }
}

export function projectPoint(p: Vec3, viewProj: Mat4): { x: number; y: number; z: number } {
  const x = p[0], y = p[1], z = p[2]
  const w = viewProj[3] * x + viewProj[7] * y + viewProj[11] * z + viewProj[15]
  if (Math.abs(w) < 1e-8) return { x: 0, y: 0, z: 2 }
  const invW = 1 / w
  return {
    x: (viewProj[0] * x + viewProj[4] * y + viewProj[8] * z + viewProj[12]) * invW,
    y: (viewProj[1] * x + viewProj[5] * y + viewProj[9] * z + viewProj[13]) * invW,
    z: (viewProj[2] * x + viewProj[6] * y + viewProj[10] * z + viewProj[14]) * invW,
  }
}

export function ndcToScreen(ndc: { x: number; y: number; z: number }, width: number, height: number): ScreenPoint {
  return {
    x: ((ndc.x + 1) * 0.5) * width,
    y: ((1 - ndc.y) * 0.5) * height,
    visible: ndc.z >= -1 && ndc.z < 1,
  }
}

export function unprojectRay(xPx: number, yPx: number, width: number, height: number, eye: Vec3, invViewProj: Mat4): Ray {
  const nx = (xPx / Math.max(1, width)) * 2 - 1
  const ny = 1 - (yPx / Math.max(1, height)) * 2
  const w = invViewProj[3] * nx + invViewProj[7] * ny + invViewProj[11] * 0.5 + invViewProj[15]
  const invW = Math.abs(w) > 1e-8 ? 1 / w : 1
  const wx = (invViewProj[0] * nx + invViewProj[4] * ny + invViewProj[8] * 0.5 + invViewProj[12]) * invW
  const wy = (invViewProj[1] * nx + invViewProj[5] * ny + invViewProj[9] * 0.5 + invViewProj[13]) * invW
  const wz = (invViewProj[2] * nx + invViewProj[6] * ny + invViewProj[10] * 0.5 + invViewProj[14]) * invW
  return { origin: [eye[0], eye[1], eye[2]], dir: vec3Norm([wx - eye[0], wy - eye[1], wz - eye[2]]) }
}

export function intersectPlaneY(ray: Ray, y: number): Vec3 | null {
  if (Math.abs(ray.dir[1]) < 1e-6) return null
  const t = (y - ray.origin[1]) / ray.dir[1]
  if (t < 0) return null
  return [ray.origin[0] + ray.dir[0] * t, y, ray.origin[2] + ray.dir[2] * t]
}
