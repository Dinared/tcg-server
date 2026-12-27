import RAPIER from '@dimforge/rapier3d-compat'
import { randomInt } from 'node:crypto'
import { Quaternion } from 'three'
import { CARD_H, CARD_W, MAT_D, MAT_W, seats } from '../shared/layout.ts'
import { COIN_HALF, COIN_R, D6_HALF, FACES, relabel, topFace, type Face } from '../shared/dice.ts'
import type { DieKind, RollRequest, RollResult } from '../shared/types.ts'

await RAPIER.init()
const STEP = 1 / 240, FPS = 60, MAX_SECONDS = 4
const rnd = (a: number, b: number) => a + (b - a) * randomInt(1e9) / 1e9

function shape(kind: DieKind) {
  if (kind === 'd6') return RAPIER.ColliderDesc.roundCuboid(D6_HALF - 0.02, D6_HALF - 0.02, D6_HALF - 0.02, 0.02)
  if (kind === 'coin') return RAPIER.ColliderDesc.cylinder(COIN_HALF, COIN_R)
  return RAPIER.ColliderDesc.convexHull(new Float32Array(FACES.d20.flatMap(f => f.corners.flatMap(c => [c.x, c.y, c.z]))))!
}

/** Throws the dice once. Null when one of them leans, stands on its edge or does not stop in time. */
function simulate(req: RollRequest): { landed: Face[]; frames: number[][] } | null {
  const seat = seats(req.seats)[req.seat], k = seat.yaw ? -1 : 1
  const world = new RAPIER.World({ x: 0, y: -45, z: 0 })
  world.timestep = STEP
  try {
    const wall = (hx: number, hy: number, hz: number, x: number, y: number, z: number) =>
      world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(0.7).setRestitution(0.3))
    wall(MAT_W, 0.5, MAT_D, seat.x, -0.5, seat.z)
    for (const s of [-1, 1]) {
      wall(0.5, 5, MAT_D, seat.x + s * (MAT_W / 2 + 0.5), 5, seat.z)
      wall(MAT_W, 5, 0.5, seat.x, 5, seat.z + s * (MAT_D / 2 + 0.5))
    }
    for (const p of req.piles) if (p.h > 0.02) wall(CARD_W / 2, p.h / 2, CARD_H / 2, p.x, p.h / 2, p.z)

    const bodies = req.dice.map((kind, i) => {
      const spread = (i - (req.dice.length - 1) / 2) * 0.45
      const q = new Quaternion(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize()
      const isCoin = kind === 'coin'
      const spin = isCoin ? 22 : 26
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(seat.x + k * (spread + rnd(-0.5, 0.1)), rnd(0.7, 1), seat.z + k * (MAT_D / 2 - 0.35))
        .setRotation(isCoin ? { x: 0, y: 0, z: 0, w: 1 } : q)
        .setLinvel(k * rnd(-1.2, 1.2), isCoin ? rnd(6, 7.5) : rnd(1.5, 3), -k * (isCoin ? rnd(2.6, 4.2) : rnd(4.5, 7)))
        // A coin spins end over end, dice tumble any way.
        .setAngvel(isCoin ? { x: -k * rnd(16, spin), y: rnd(-2, 2), z: rnd(-1, 1) } : { x: rnd(-spin, spin), y: rnd(-spin, spin), z: rnd(-spin, spin) })
        .setAngularDamping(isCoin ? 0.9 : 0.4).setLinearDamping(isCoin ? 0.3 : 0.15).setCcdEnabled(true))
      world.createCollider(shape(kind).setRestitution(isCoin ? 0.22 : 0.38).setFriction(isCoin ? 0.8 : 0.55).setDensity(1), body)
      return body
    })

    const frames: number[][] = [], every = Math.round(1 / STEP / FPS)
    const round = (n: number) => Math.round(n * 1e4) / 1e4
    const record = () => frames.push(bodies.flatMap(b => { const t = b.translation(), r = b.rotation(); return [t.x, t.y, t.z, r.x, r.y, r.z, r.w].map(round) }))
    for (let n = 0; n < MAX_SECONDS / STEP; n++) {
      if (n % every === 0) record()
      world.step()
      const still = bodies.every(b => { const v = b.linvel(), w = b.angvel(); return Math.hypot(v.x, v.y, v.z) < 0.02 && Math.hypot(w.x, w.y, w.z) < 0.08 })
      if (!still || n < 60) continue
      const landed = bodies.map((b, i) => { const r = b.rotation(); return topFace(req.dice[i], new Quaternion(r.x, r.y, r.z, r.w), 0.9985) })
      record()
      return landed.every(f => f !== null) ? { landed: landed as Face[], frames } : null
    }
    return null
  } finally { world.free() }
}

/** The result is drawn first; the simulated throw is then relabelled to show it. */
export function roll(req: RollRequest): RollResult {
  const values = req.dice.map(k => { const f = FACES[k]; return f[randomInt(f.length)].value })
  for (let tries = 0; tries < 60; tries++) {
    const r = simulate(req)
    if (r) return { fps: FPS, frames: r.frames, dice: req.dice.map((kind, i) => ({ kind, value: values[i], turn: relabel(kind, r.landed[i], values[i]).toArray() })) }
  }
  throw new Error('no clean throw in 60 tries')
}

export function parseRoll(body: unknown): RollRequest {
  const b = body as RollRequest, num = (n: unknown) => typeof n === 'number' && Math.abs(n) < 100
  const ok = b && Array.isArray(b.dice) && b.dice.length > 0 && b.dice.length <= 10 && b.dice.every(d => Object.hasOwn(FACES, d))
    && Number.isInteger(b.seats) && b.seats >= 2 && b.seats <= 10 && Number.isInteger(b.seat) && b.seat >= 0 && b.seat < b.seats
    && Array.isArray(b.piles) && b.piles.length <= 40 && b.piles.every(p => p && num(p.x) && num(p.z) && num(p.h))
  if (!ok) throw new TypeError('bad roll request')
  return b
}
