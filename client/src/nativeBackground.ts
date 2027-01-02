import { CARD_T } from '../../shared/layout.ts'
import { apply, type Board, boardAfter, GATHER, LOOK, type Match, movesBy, ownerOf, type Showing, showing } from '../../shared/replay.ts'
import { applyQuat, clamp, quatFromAxisAngle, quatMul, quatSlerp, smoothstep, vec3Add, vec3Lerp, type Quat } from './nativeMath.ts'
import { options } from './options.ts'
import type { Vec3 } from './tableRenderer.ts'

export const SITES: readonly { x: number; z: number; yaw: number }[] = [
  { x: -10, z: -22, yaw: 0.35 }, { x: 10, z: 22, yaw: 0.25 },
  { x: 11, z: -22, yaw: -0.5 }, { x: -11, z: 22, yaw: -0.45 },
  { x: 0.5, z: -27.5, yaw: 1.45 }, { x: -0.5, z: 27.5, yaw: 1.7 },
  { x: -21, z: -27, yaw: 1.2 }, { x: 21, z: 27, yaw: 1.25 },
  { x: 21.5, z: -27, yaw: -1.3 }, { x: -21.5, z: 27, yaw: -1.2 },
]

const EFFORT = {
  rtx: { tables: SITES.length, rate: 1000 },
  veryhigh: { tables: SITES.length, rate: 1000 },
  high: { tables: SITES.length, rate: 10 },
  medium: { tables: 6, rate: 8 },
} as const

const CLOTH = 0.03
const SHEET = CARD_T
const DECK = { x: 2, z: 1.75 }
const DISCARD = { x: 2, z: 0.75 }
const BODY = 3.75
const HOLD: Vec3 = [0, 0.66, BODY - 0.85]
const TRAVEL = 0.5
const BEFORE = 0.45
const AFTER = 0.6
const RIFFLES = 9

const X_AXIS: Vec3 = [1, 0, 0]
const Y_AXIS: Vec3 = [0, 1, 0]
const Z_AXIS: Vec3 = [0, 0, 1]
const UPSIDE: Quat = quatFromAxisAngle(Z_AXIS, Math.PI)
const HELD: Quat = quatFromAxisAngle(X_AXIS, Math.PI / 2 - 0.25)
const SEAT_TURN: [Quat, Quat] = [[0, 0, 0, 1], quatFromAxisAngle(Y_AXIS, Math.PI)]

const ENERGY: Record<string, string> = {
  G: '#8cc66b', R: '#e8795a', W: '#6fb3e6', L: '#f2d35c', P: '#b98ad0', F: '#cf9560', D: '#6d7487', M: '#b4bcc4',
}
const PASTELS = ['#f6d7a8', '#cfe6b8', '#bcdcf2', '#e6c6ea', '#f4bfb2', '#f3eab0', '#d3cdf0']

function tintOf([kind, by]: Match['looks'][number]): string {
  if (kind === 'trainer') return '#cfd6e2'
  if (kind === 'energy') return ENERGY[by ?? ''] ?? '#d9d9d9'
  return PASTELS[Number(by ?? 0) % PASTELS.length]
}

const fanStep = (n: number) => Math.min(0.34, 2 / Math.max(1, n))
const mixing = (t: number) => Math.abs(Math.sin(t * 4)) * 0.36
const gesture = (a: Match['moves'][number]['action']) =>
  a === 'attack' ? 0.9 : a === 'shuffle' ? 2.6 : a === 'win' ? LOOK / 2 + 0.5 : TRAVEL

interface Pose { p: Vec3; q: Quat }

export interface BackgroundCard { p: Vec3; q: Quat; color: string }
export interface BackgroundStack { p: Vec3; yaw: number; height: number }
export interface BackgroundBody { left: Vec3; right: Vec3; yaw: number; pitch: number }
export interface BackgroundSiteUpdate {
  site: number
  cards: BackgroundCard[]
  stacks: BackgroundStack[]
  bodies: [BackgroundBody, BackgroundBody]
}
export interface BackgroundPayload {
  enabled: boolean
  tableCount: number
  updates: BackgroundSiteUpdate[]
}

function posesOfBoard(b: Board): Map<number, Pose> {
  const at = new Map<number, Pose>()
  b.piles.forEach((piles, seat) => {
    const turn = SEAT_TURN[seat]
    const put = (card: number, x: number, y: number, z: number, q: Quat = [0, 0, 0, 1]) => {
      at.set(card, { p: applyQuat([x, y, z], turn), q: quatMul(turn, q) })
    }
    piles.deck.forEach((c, i) => put(c, DECK.x, CLOTH + i * SHEET, DECK.z, UPSIDE))
    piles.discard.forEach((c, i) => put(c, DISCARD.x, CLOTH + i * SHEET, DISCARD.z, quatFromAxisAngle(Y_AXIS, ((c * 7) % 11 - 5) * 0.02)))
    piles.prizes.forEach((c, i) => put(c, -2.1 + (i % 2) * 0.12, CLOTH + (i % 2) * SHEET * 3, 0.5 + Math.floor(i / 2) * 0.68, UPSIDE))
    piles.active.forEach((c, i) => put(c, i * 0.7, CLOTH + SHEET * 9, 0.6))
    const step = Math.min(0.72, 2.9 / Math.max(1, piles.bench.length - 1))
    piles.bench.forEach((c, i) => put(c, (i - (piles.bench.length - 1) / 2) * step - 0.15, CLOTH + SHEET * (9 + (i % 2)), 1.72))
    piles.stadium.forEach(c => put(c, -1.1, CLOTH, 0.5, quatFromAxisAngle(Y_AXIS, Math.PI / 2)))
    piles.aside.forEach((c, i) => put(c, 1.05 + i * 0.1, CLOTH + SHEET * (1 + i), 0.62))
    const n = piles.hand.length
    const wide = fanStep(n)
    const bend = Math.min(0.09, 0.6 / Math.max(1, n))
    piles.hand.forEach((c, i) => {
      const k = i - (n - 1) / 2
      put(c, k * wide, HOLD[1] - Math.abs(k) * k * Math.sign(k) * wide * bend * 0.5, HOLD[2] + i * 0.006, quatMul(HELD, quatFromAxisAngle(Y_AXIS, -k * bend)))
    })
  })
  const under = new Map<number, number>()
  for (const [card, host] of b.on) {
    const h = at.get(host)
    if (!h) continue
    const k = (under.get(host) ?? 0) + 1
    under.set(host, k)
    at.set(card, { p: vec3Add(h.p, applyQuat([0, -SHEET * k, Math.min(0.5, 0.13 * k)], h.q)), q: h.q })
  }
  return at
}

function lookAtSeat(b: Board, seat: number, n: number): [number, number] {
  const h = (Math.imul(n * 2 + seat + 1, 0x9e3779b1) >>> 0) / 2 ** 32
  return b.turn === seat || h < 0.45
    ? [(((h * 5) % 1) - 0.5) * 0.5, -0.62 - ((h * 3) % 1) * 0.25]
    : [(((h * 7) % 1) - 0.5) * 0.35, -0.12 - ((h * 5) % 1) * 0.14]
}

class MatchPlayer {
  private match: Match
  private n = -1
  private board!: Board
  private from!: Map<number, Pose>
  private to!: Map<number, Pose>
  private was!: { hand: number[]; look: [number, number][] }
  private is!: { hand: number[]; look: [number, number][] }

  constructor(match: Match) {
    this.match = match
  }

  static busy(m: Match, s: Showing): boolean {
    if (s.phase === 'gather') return true
    if (s.phase === 'shuffle') return s.t < RIFFLES + 1
    const n = movesBy(m.moves, s.t)
    const last = m.moves[n - 1]
    const next = m.moves[n]
    return Boolean((last && s.t < last.at + gesture(last.action) + AFTER) || (next && s.t > next.at - BEFORE))
  }

  private go(n: number) {
    if (n === this.n) return
    const facts = () => ({ hand: this.board.piles.map(p => p.hand.length), look: [0, 1].map(s => lookAtSeat(this.board, s, n)) })
    if (n === this.n + 1 && this.n >= 0) {
      this.from = this.to
      this.was = this.is
      apply(this.board, this.match.moves[n - 1])
    } else {
      this.board = boardAfter(this.match, Math.max(0, n - 1))
      this.from = posesOfBoard(this.board)
      this.was = facts()
      if (n) apply(this.board, this.match.moves[n - 1])
    }
    this.n = n
    this.to = n ? posesOfBoard(this.board) : this.from
    this.is = facts()
  }

  sample(s: Showing, still: boolean): BackgroundSiteUpdate {
    const m = this.match
    const over = s.phase !== 'play'
    const n = over ? m.moves.length : movesBy(m.moves, s.t)
    this.go(n)
    const last = n && !over ? m.moves[n - 1] : null
    const next = over || still ? null : m.moves[n]
    const since = last ? s.t - last.at : 99
    const k = still ? 1 : smoothstep(since / TRAVEL, 0, 1)
    const cardPoses = new Map<number, Pose>()

    if (over) {
      const seen = [0, 0]
      const packK = s.phase === 'gather' && !still ? s.t / GATHER : 1
      for (const [c, from] of this.to) {
        const seat = ownerOf(m, c)
        const i = seen[seat]++
        const t = smoothstep(packK * 1.6 - (i / Math.max(1, m.decks[seat].length)) * 0.6, 0, 1)
        const p = applyQuat([DECK.x, CLOTH + i * SHEET, DECK.z], SEAT_TURN[seat])
        const q = quatMul(SEAT_TURN[seat], UPSIDE)
        cardPoses.set(c, t >= 1 ? { p, q } : { p: vec3Lerp(from.p, p, t), q: quatSlerp(from.q, q, t) })
      }
    } else {
      for (const [c, to] of this.to) {
        const from = this.from.get(c)
        if (k >= 1 || !from) {
          cardPoses.set(c, to)
          continue
        }
        const p0 = vec3Lerp(from.p, to.p, k)
        const p: Vec3 = c === last?.card ? [p0[0], p0[1] + Math.sin(k * Math.PI) * 0.45, p0[2]] : p0
        cardPoses.set(c, { p, q: quatSlerp(from.q, to.q, k) })
      }
    }

    if (last?.action === 'attack' && !still && since < gesture('attack')) {
      const c = last.card !== undefined ? cardPoses.get(last.card) : undefined
      if (c && last.card !== undefined) {
        const a = Math.sin((since / gesture('attack')) * Math.PI)
        cardPoses.set(last.card, {
          p: [c.p[0], c.p[1] + a * 0.5, c.p[2] + (last.seat ? 1 : -1) * a * 0.75],
          q: quatMul(c.q, quatFromAxisAngle(X_AXIS, a * 0.35)),
        })
      }
    }

    const riffle: [number, number] = [0, 1].map(seat =>
      still ? 0 : s.phase === 'shuffle' && s.t < RIFFLES ? mixing(s.t + seat * 0.4) : last?.action === 'shuffle' && last.seat === seat && since < gesture('shuffle') ? mixing(since) : 0,
    ) as [number, number]

    const allCards = m.decks.flat()
    const tops = new Map<string, { card: number; p: Vec3; q: Quat }>()
    const cards: BackgroundCard[] = []
    const stacks: BackgroundStack[] = []
    for (const [card, pose] of cardPoses) {
      const ax = Math.abs(pose.p[0]), az = Math.abs(pose.p[2])
      const pile = [DECK, DISCARD].findIndex(q => Math.abs(q.x - ax) + Math.abs(q.z - az) < 1e-4)
      if (pile < 0) {
        cards.push({ p: pose.p, q: pose.q, color: tintOf(m.looks[allCards[card]]) })
        continue
      }
      const key = `${pile} ${pose.p[2] < 0}`
      const top = tops.get(key)
      if (!top || pose.p[1] > top.p[1]) tops.set(key, { card, p: pose.p, q: pose.q })
    }
    for (const [key, top] of tops) {
      const seat = top.p[2] < 0 ? 1 : 0
      const apart = key.startsWith('0') ? riffle[seat] : 0
      for (const side of apart ? [-1, 1] : [0]) {
        const high = side ? top.p[1] / 2 : top.p[1]
        const p: Vec3 = [top.p[0] + side * apart, high, top.p[2]]
        const q = side ? quatMul(top.q, quatFromAxisAngle(Z_AXIS, side * apart * 0.4)) : top.q
        cards.push({ p, q, color: tintOf(m.looks[allCards[top.card]]) })
        const h = Math.max(0.002, high - 0.018)
        stacks.push({ p: [p[0], 0.014 + h / 2, p[2]], yaw: seat ? Math.PI : 0, height: h })
      }
    }

    const bodies = [0, 1].map((seat): BackgroundBody => {
      const own = (p: Vec3) => applyQuat(p, SEAT_TURN[seat])
      const rest = (hc: number): [Vec3, Vec3] => {
        const half = hc ? (fanStep(hc) * (hc - 1)) / 2 : 0
        return hc
          ? [[-half - 0.08, HOLD[1] - 0.34, HOLD[2] + 0.04], [half + 0.08, HOLD[1] - 0.34, HOLD[2] + 0.1]]
          : [[-0.55, 0.12, 2.35], [0.55, 0.12, 2.35]]
      }
      const a = rest(over ? 0 : this.was.hand[seat])
      const b = rest(over ? 0 : this.is.hand[seat])
      let left = own(vec3Lerp(a[0], b[0], k))
      let right = own(vec3Lerp(a[1], b[1], k))
      const above = (mv: Match['moves'][number], map: Map<number, Pose>) => {
        const c = mv.card === undefined ? undefined : map.get(mv.card)
        return c ? vec3Add(c.p, [0, 0.1, 0]) : own(mv.action === 'coin' ? [0.5, 0.95, 2] : mv.action === 'shuffle' ? [2, 0.35, 1.9] : [0.9, 0.12, 1.2])
      }
      if (!still && last?.seat === seat && last.action !== 'win') {
        right = vec3Lerp(right, above(last, cardPoses), 1 - smoothstep((since - gesture(last.action)) / AFTER, 0, 1))
      }
      if (next?.seat === seat) {
        right = vec3Lerp(right, above(next, this.to), smoothstep((s.t - next.at + BEFORE) / BEFORE, 0, 1))
      }
      if (riffle[seat]) {
        left = own([1.75 - riffle[seat], 0.3, 1.8])
        right = own([2.25 + riffle[seat], 0.3, 1.8])
      }
      if (over && s.phase === 'gather' && !still) {
        const sweep = Math.sin(s.t * 2.2 + seat)
        left = own([-0.8 + sweep * 0.8, 0.15, 1.5])
        right = own([1.1 - sweep * 0.8, 0.15, 1.5])
      }
      if (last?.action === 'win' && last.seat === seat) {
        const up = (still ? 1 : smoothstep(since / 0.5, 0, 1)) * (since > LOOK / 2 && !still ? 1 - smoothstep(since - LOOK / 2, 0, 1) : 1)
        right = vec3Lerp(right, own([0.75, 1.9, 3.2]), up)
      }
      const [y0, p0] = this.was.look[seat]
      const [y1, p1] = over ? [0, -0.6] : this.is.look[seat]
      return { left, right, yaw: y0 + (y1 - y0) * k, pitch: p0 + (p1 - p0) * k }
    }) as [BackgroundBody, BackgroundBody]

    return { site: 0, cards: cards.slice(0, 124), stacks: stacks.slice(0, 6), bodies }
  }
}

const defaultLoadMatches = (): Promise<Match[]> =>
  import('./matches.ts').then(m => m.matches).catch(() => [])

/** Pure-TS port of `Background` from `client/src/background.ts` sending incremental IPC updates. */
export class NativeBackground {
  private load: () => Promise<Match[]>
  private matches: Match[] | null = null
  private asked = false
  private shown: string[] = []
  private players: { match: Match; player: MatchPlayer }[] = []
  private tick = NaN
  private effort = ''
  private visible = false

  constructor(load: () => Promise<Match[]> = defaultLoadMatches) {
    this.load = load
  }

  update(nowMs: number | null): BackgroundPayload | null {
    const quality = options.quality
    const wanted = options.others && quality !== 'low'
    if (wanted && !this.asked) {
      this.asked = true
      void this.load().then(m => { this.matches = m })
    }
    if (!wanted || nowMs === null || !this.matches?.length) {
      const was = this.visible
      this.visible = false
      this.shown = []
      this.tick = NaN
      this.effort = ''
      return was ? { enabled: false, tableCount: 0, updates: [] } : null
    }

    const { tables, rate } = EFFORT[quality]
    const tick = Math.floor((nowMs / 1000) * rate)
    const effort = `${quality} ${options.calm}`
    if (tick === this.tick && effort === this.effort) return null

    let changed = false
    if (effort !== this.effort || !this.visible) {
      this.effort = effort
      this.visible = true
      this.shown = []
      changed = true
    }
    this.tick = tick

    const updates: BackgroundSiteUpdate[] = []
    for (let t = 0; t < tables; t++) {
      const s = showing(this.matches, t, SITES.length, (tick * 1000) / rate)
      if (!s) continue
      const m = this.matches[s.match]
      const busy = !options.calm && MatchPlayer.busy(m, s)
      const key = `${s.match} ${s.phase} ${s.phase === 'play' ? movesBy(m.moves, s.t) : ''} ${busy ? tick : ''}`
      if (this.shown[t] === key) continue
      this.shown[t] = key
      if (this.players[t]?.match !== m) {
        this.players[t] = { match: m, player: new MatchPlayer(m) }
      }
      const sample = this.players[t].player.sample(s, options.calm)
      sample.site = t
      updates.push(sample)
    }

    if (!changed && updates.length === 0) return null
    return { enabled: true, tableCount: clamp(tables, 0, SITES.length), updates }
  }

  reset() {
    this.visible = false
    this.shown = []
    this.tick = NaN
    this.effort = ''
  }
}
