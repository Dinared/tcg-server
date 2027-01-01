import RAPIER from '@dimforge/rapier3d-compat'
import { randomInt } from 'node:crypto'
import { Quaternion } from 'three'
import { CARD_H, CARD_W, MAT_D, MAT_W, seats } from '../shared/layout.ts'
import { COIN_HALF, COIN_R, corners, D6_HALF, FACES, isBox, relabel, topFace, type Face } from '../shared/dice.ts'
import type { DieKind, RollArea, RollObstacle, RollRequest, RollResult } from '../shared/types.ts'

await RAPIER.init()
const STEP = 1 / 240, FPS = 60, MAX_SECONDS = 4
const rnd = (a: number, b: number) => a + (b - a) * randomInt(1e9) / 1e9

function shape(kind: DieKind, coin: number) {
  if (isBox(kind)) return RAPIER.ColliderDesc.roundCuboid(D6_HALF - 0.02, D6_HALF - 0.02, D6_HALF - 0.02, 0.02)
  if (kind === 'coin') return RAPIER.ColliderDesc.cylinder(COIN_HALF * coin, COIN_R * coin)
  return RAPIER.ColliderDesc.convexHull(new Float32Array(corners(kind).flatMap(c => [c.x, c.y, c.z])))!
}

/** Converts a card-table mat seat and its pile heights into a generic drop area and box obstacles. */
export function matRollSurface(seat: number, count: number, piles: { x: number; z: number; h: number }[]): { area: RollArea; obstacles: RollObstacle[] } {
  const s = seats(count)[seat]
  return {
    area: { x: s.x, z: s.z, width: MAT_W, depth: MAT_D, yaw: s.yaw },
    obstacles: piles.filter(p => p.h > 0.02).map(p => ({ x: p.x, z: p.z, width: CARD_W, depth: CARD_H, height: p.h })),
  }
}

function resolveSurface(req: RollRequest): { area: RollArea; obstacles: RollObstacle[] } {
  return 'area' in req ? { area: req.area, obstacles: req.obstacles ?? [] } : matRollSurface(req.seat, req.seats, req.piles)
}

/** Throws the dice once. Null when one of them leans, stands on its edge or does not stop in time. */
function simulate(req: RollRequest): { landed: Face[]; frames: number[][] } | null {
  const { area, obstacles } = resolveSurface(req), big = req.coin ?? 1
  const cos = area.yaw === 0 ? 1 : area.yaw === Math.PI ? -1 : Math.cos(area.yaw)
  const sin = area.yaw === 0 || area.yaw === Math.PI ? 0 : Math.sin(area.yaw)
  const toWorld = (lx: number, lz: number) => ({ x: area.x + lx * cos + lz * sin, z: area.z - lx * sin + lz * cos })
  const rotVec = (vx: number, vz: number) => ({ x: vx * cos + vz * sin, z: -vx * sin + vz * cos })
  const areaRot = { x: 0, y: Math.sin(area.yaw / 2), z: 0, w: Math.cos(area.yaw / 2) }
  const world = new RAPIER.World({ x: 0, y: -45, z: 0 })
  world.timestep = STEP
  try {
    const wall = (hx: number, hy: number, hz: number, x: number, y: number, z: number, rot?: { x: number; y: number; z: number; w: number }) => {
      const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(0.7).setRestitution(0.3)
      if (rot) desc.setRotation(rot)
      world.createCollider(desc)
    }
    wall(area.width, 0.5, area.depth, area.x, -0.5, area.z, areaRot)
    for (const s of [-1, 1]) {
      const side = toWorld(s * (area.width / 2 + 0.5), 0)
      wall(0.5, 5, area.depth, side.x, 5, side.z, areaRot)
      const end = toWorld(0, s * (area.depth / 2 + 0.5))
      wall(area.width, 5, 0.5, end.x, 5, end.z, areaRot)
    }
    for (const o of obstacles) if (o.height > 0.02) wall(o.width / 2, o.height / 2, o.depth / 2, o.x, o.height / 2, o.z)

    // Coins stand in rows with room for each one so they do not jump apart.
    const coinCount = req.dice.filter(k => k === 'coin').length
    const coinR = COIN_R * big, coinLane = Math.max(coinR + 0.1, area.width / 2 - 0.4 - CARD_W / 2 - coinR - 0.05)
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
        localZ = area.depth / 2 - Math.max(0.35, coinR + 0.1) - row * (2 * coinR + 0.1) + (coinJit ? rnd(-coinJit, coinJit) : 0)
      } else {
        localX = (i - (req.dice.length - 1) / 2) * 0.45 + rnd(-0.5, 0.1)
        localZ = area.depth / 2 - 0.35
      }
      const pos = toWorld(localX, localZ)
      const lv = rotVec(rnd(-1.2, 1.2), -(isCoin ? rnd(2.6, 4.2) : rnd(4.5, 7)))
      const spin = isCoin ? 22 : 26
      const av = isCoin ? rotVec(-rnd(16, spin), rnd(-1, 1)) : { x: rnd(-spin, spin), z: rnd(-spin, spin) }
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(pos.x, rnd(0.7, 1), pos.z)
        .setRotation(isCoin ? areaRot : q)
        .setLinvel(lv.x, isCoin ? rnd(6, 7.5) : rnd(1.5, 3), lv.z)
        // A coin spins end over end, dice tumble any way.
        .setAngvel(isCoin ? { x: av.x, y: rnd(-2, 2), z: av.z } : { x: av.x, y: rnd(-spin, spin), z: av.z })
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
type RollInput =
  | { dice: Drawn[]; area: RollArea; obstacles?: RollObstacle[]; coin?: number }
  | { dice: Drawn[]; seat: number; seats: number; coin?: number; piles: { x: number; z: number; h: number }[] }
/** The results are drawn first; the simulated throw is then relabelled to show them. */
export function roll(req: RollInput): RollResult {
  const kinds: RollRequest = 'area' in req
    ? { dice: req.dice.map(d => d.kind), area: req.area, obstacles: req.obstacles, coin: req.coin }
    : { dice: req.dice.map(d => d.kind), seat: req.seat, seats: req.seats, piles: req.piles, coin: req.coin }
  for (let tries = 0; tries < 200; tries++) {
    const r = simulate(kinds)
    if (r) return { ...(req.coin ? { coin: req.coin } : {}), fps: FPS, frames: r.frames, dice: req.dice.map((d, i) => ({ ...d, turn: relabel(d.kind, r.landed[i], d.value).toArray() })) }
  }
  throw new Error('no clean throw in 200 tries')
}
