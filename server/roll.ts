import RAPIER from '@dimforge/rapier3d-compat'
import { randomInt } from 'node:crypto'
import { Quaternion } from 'three'
import { CARD_H, CARD_W, MAT_D, MAT_W, seats } from '../shared/layout.ts'
import { COIN_HALF, COIN_R, corners, D6_HALF, FACES, isBox, relabel, topFace, type Face } from '../shared/dice.ts'
import type { DieKind, RollRequest, RollResult } from '../shared/types.ts'

await RAPIER.init()
const STEP = 1 / 240, FPS = 60, MAX_SECONDS = 4
const rnd = (a: number, b: number) => a + (b - a) * randomInt(1e9) / 1e9

function shape(kind: DieKind, coin: number) {
  if (isBox(kind)) return RAPIER.ColliderDesc.roundCuboid(D6_HALF - 0.02, D6_HALF - 0.02, D6_HALF - 0.02, 0.02)
  if (kind === 'coin') return RAPIER.ColliderDesc.cylinder(COIN_HALF * coin, COIN_R * coin)
  return RAPIER.ColliderDesc.convexHull(new Float32Array(corners(kind).flatMap(c => [c.x, c.y, c.z])))!
}

/** Throws the dice once. Null when one of them leans, stands on its edge or does not stop in time. */
function simulate(req: RollRequest): { landed: Face[]; frames: number[][] } | null {
  const seat = seats(req.seats)[req.seat], k = seat.yaw ? -1 : 1, big = req.coin ?? 1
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

    // Coins stand in rows between the card piles, with room for each one so they do not jump apart.
    const coinCount = req.dice.filter(k => k === 'coin').length
    const coinR = COIN_R * big, coinLane = Math.max(coinR + 0.1, MAT_W / 2 - 0.4 - CARD_W / 2 - coinR - 0.05)
    const coinMin = 2 * coinR + 0.05, coinMaxCols = Math.max(1, Math.floor(2 * coinLane / coinMin) + 1)
    const coinRows = Math.max(1, Math.ceil(coinCount / coinMaxCols)), coinCols = Math.ceil(coinCount / coinRows)
    const coinStep = coinCols > 1 ? Math.max(coinMin, Math.min(0.45 * big, 2 * coinLane / (coinCols - 1))) : 0
    const coinJit = coinCols > 1 ? Math.min(0.08 * big, Math.max(0, (coinStep - 2 * coinR) * 0.3)) : 0
    let coinIndex = 0
    const bodies = req.dice.map((kind, i) => {
      const q = new Quaternion(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize()
      const isCoin = kind === 'coin'
      let localX: number, localZ: number
      if (isCoin) {
        const row = Math.floor(coinIndex / coinCols), j = coinIndex++ - row * coinCols, inRow = Math.min(coinCols, coinCount - row * coinCols)
        localX = (j - (inRow - 1) / 2) * coinStep + (coinJit ? rnd(-coinJit, coinJit) : 0)
        localZ = MAT_D / 2 - Math.max(0.35, coinR + 0.1) - row * (2 * coinR + 0.1) + (coinJit ? rnd(-coinJit, coinJit) : 0)
      } else {
        localX = (i - (req.dice.length - 1) / 2) * 0.45 + rnd(-0.5, 0.1)
        localZ = MAT_D / 2 - 0.35
      }
      const spin = isCoin ? 22 : 26
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(seat.x + k * localX, rnd(0.7, 1), seat.z + k * localZ)
        .setRotation(isCoin ? { x: 0, y: 0, z: 0, w: 1 } : q)
        .setLinvel(k * rnd(-1.2, 1.2), isCoin ? rnd(6, 7.5) : rnd(1.5, 3), -k * (isCoin ? rnd(2.6, 4.2) : rnd(4.5, 7)))
        // A coin spins end over end, dice tumble any way.
        .setAngvel(isCoin ? { x: -k * rnd(16, spin), y: rnd(-2, 2), z: rnd(-1, 1) } : { x: rnd(-spin, spin), y: rnd(-spin, spin), z: rnd(-spin, spin) })
        .setAngularDamping(isCoin ? 0.9 : 0.4).setLinearDamping(isCoin ? 0.3 : 0.15).setCcdEnabled(true))
      world.createCollider(shape(kind, big).setRestitution(isCoin ? 0.22 : 0.38).setFriction(isCoin ? 0.8 : 0.55).setDensity(1), body)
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

export interface Drawn { kind: DieKind; value: number; label: string }
export const MOST_DICE = 10
/** Picks fair numbers for `n` dice with this many sides (2 is a coin) and the dice that show them. */
export function draw(sides: number, n: number): { values: number[]; dice: Drawn[] } {
  const values = Array.from({ length: n }, () => (sides === 2 ? randomInt(2) : 1 + randomInt(sides))); return { values, dice: diceFor(sides, values) }
}
export function diceFor(sides: number, values: number[]): Drawn[] {
  return values.flatMap((x): Drawn[] => {
    if (sides === 2) return [{ kind: 'coin', value: x, label: x ? 'heads' : 'tails' }]
    if (sides === 10) return [{ kind: 'd10', value: x % 10, label: String(x) }]
    if (sides === 100) return [{ kind: 'tens', value: Math.floor(x % 100 / 10) * 10, label: String(x) }, { kind: 'd10', value: x % 10, label: '' }]
    const kind = `d${sides}` as DieKind
    return [{ kind: Object.hasOwn(FACES, kind) ? kind : 'any', value: x, label: String(x) }]
  })
}
/** The results are drawn first; the simulated throw is then relabelled to show them. */
export function roll(req: Omit<RollRequest, 'dice'> & { dice: Drawn[] }): RollResult {
  const kinds = { ...req, dice: req.dice.map(d => d.kind) }
  for (let tries = 0; tries < 200; tries++) {
    const r = simulate(kinds)
    if (r) return { ...(req.coin ? { coin: req.coin } : {}), fps: FPS, frames: r.frames, dice: req.dice.map((d, i) => ({ ...d, turn: relabel(d.kind, r.landed[i], d.value).toArray() })) }
  }
  throw new Error('no clean throw in 200 tries')
}
