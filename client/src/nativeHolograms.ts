import { CARD_H, CARD_T, CARD_W, type Seat } from '../../shared/layout.ts'
import { asideOf, type Ours, vitalsOf, type Vitals } from '../../shared/ours.ts'
import type { CardFront, CardView } from '../../shared/types.ts'
import { TABLE } from '../../shared/zones.ts'
import {
  applyQuat, clamp, quatFromAxisAngle, quatInvert, quatMul, vec3Add, vec3Dist, vec3Len, vec3Lerp, vec3Sub,
  type Quat,
} from './nativeMath.ts'
import { options } from './options.ts'
import type { Vec3 } from './tableRenderer.ts'

export const SHOWN = 10_000
const WIDE = 0.54
const HIGH = 0.4
const FOOT = 0.12
const KEPT = 1.5
const BRIEF = 2
const BACK = 0.18
const FAINT = 0.22

export const NOTE = { own: 0.92, theirs: 1.35 }
const SCRAP = 0.23
const AFAR = 1.25
const LEAN = 0.6
const ASIDE = { gap: 0.06, away: CARD_H / 2 + 0.2, pitch: 0.33, room: 1.5 }
const PAPER_WIDE = CARD_W * 0.6

const UP: Vec3 = [0, 1, 0]
const X_AXIS: Vec3 = [1, 0, 0]

const PAINT: Record<string, string> = {
  red: '#d9544d',
  blue: '#4d82d9',
  green: '#5ab35e',
  yellow: '#e6c240',
  orange: '#e68c3e',
  purple: '#9a59d6',
  black: '#3a3a42',
  white: '#e8e4da',
}

export interface NativePoseRef {
  p: Vec3
  q: Quat
  s: number
}

export interface FrameHologram {
  id: string
  pos: Vec3
  yaw: number
  w: number
  h: number
  foot: number
  artUrl: string | null
  cardFrontUrl: string | null
  box: [number, number, number, number]
  power: number
  light: number
  time: number
  plain: boolean
  vitalsText: string | null
  vitalsHurt: boolean
}

export interface FramePaper {
  id: string
  pos: Vec3
  yaw: number
  scale: number
  text: string
  hurt: boolean
}

export interface FrameScrap {
  id: string
  pos: Vec3
  quat: Quat
  scale: number
  kind: 'scrap' | 'note' | 'beaten'
  text: string
  draw: string
  tint: string
  ink: string
}

interface HoloState {
  id: string
  artUrl: string | null
  cardFrontUrl: string | null
  at: [number, number, number, number]
  k: number
  light: number
  leaving: boolean
  until: number
  seen: boolean
  bare: boolean
  art: number
  far: number
  stand: Vec3
  vitalsText: string | null
  vitalsHurt: boolean
  noteText: string | null
}

/** Pure-TS port of `towards` from `client/src/cardSprites.ts`. */
export function towards(pose: NativePoseRef, facingYaw: number, part: number): Vec3 {
  const fwd: Vec3 = [-Math.sin(facingYaw), 0, -Math.cos(facingYaw)]
  const rawLocal = applyQuat(fwd, quatInvert(pose.q))
  let lx = rawLocal[0]
  let lz = rawLocal[2]
  const len = Math.hypot(lx, lz)
  if (len < 1e-9) {
    lx = 0
    lz = -1
  } else {
    lx /= len
    lz /= len
  }
  const dist = part * Math.min(CARD_H / 2 / Math.max(1e-9, Math.abs(lz)), CARD_W / 2 / Math.max(1e-9, Math.abs(lx)))
  const scaled: Vec3 = [lx * dist * pose.s, CARD_T * pose.s, lz * dist * pose.s]
  return vec3Add(applyQuat(scaled, pose.q), pose.p)
}

/** Pure-TS port of `covers` from `client/src/holograms.ts`. */
export function covers(at: Vec3, wide: number, tall: number, eye: Vec3, p: Vec3): boolean {
  const x = eye[0] - at[0]
  const z = eye[2] - at[2]
  const far = Math.hypot(x, z) || 1
  const along = ((eye[0] - p[0]) * x + (eye[2] - p[2]) * z) / far
  const t = far / along
  if (!(t > 0 && t < 1)) return false
  const h = vec3Lerp(eye, p, t)
  return Math.abs((h[0] - at[0]) * z - (h[2] - at[2]) * x) / far < wide / 2 && h[1] > at[1] && h[1] < at[1] + tall
}

/** Pure-TS port of `standing` from `client/src/holograms.ts`. */
export function standing(views: CardView[], stay: readonly string[], showing: { has(id: string): boolean }): CardView[] {
  const could = views.filter(v => v.faceUp && !v.on && v.front?.art)
  const over = (v: CardView, q: CardView) =>
    q.zone === v.zone && q.holder === v.holder && q.index > v.index &&
    (v.zone !== TABLE || (q.front!.name === v.front!.name && Math.abs(q.x - v.x) < CARD_W / 3 && Math.abs(q.z - v.z) < CARD_H / 5))
  return could.filter(v => (stay.includes(v.front!.kind ?? '') || showing.has(v.id)) && !could.some(q => over(v, q)))
}

function scrapAt(state: boolean, across: boolean, n: number, all: number, half: number) {
  if (!state) return { aside: 0, away: across ? 0.14 : 0, lift: 0 }
  if (!across) return { aside: (n - (all - 1) / 2) * 0.22, away: 0.24, lift: 0 }
  return { aside: (n % 2 ? -1 : 1) * (0.34 + (n >> 1) * 0.21), away: -NOTE.theirs * half, lift: Math.PI / 2 - LEAN }
}

function sideOfTurn(turn: number) {
  return (turn % 2 ? CARD_H : CARD_W) / 2
}

function asideNote(side: number) {
  return { aside: -(side + ASIDE.gap + (PAPER_WIDE * AFAR) / 2), away: ASIDE.away }
}

function asideScrap(n: number, all: number, side: number) {
  return { aside: side + ASIDE.gap + (SCRAP * AFAR) / 2 + n * Math.min(ASIDE.pitch, ASIDE.room / Math.max(1, all - 1)), away: ASIDE.away, lift: Math.PI / 2 - LEAN }
}

function formatVitals(v: Vitals, unit: string): { glass: string; paper: string; hurt: boolean } {
  const prefix = v.power === null ? '' : `${v.power}/`
  const suffix = unit ? ` ${unit}` : ''
  const text = `${prefix}${v.health}${suffix}`
  return { glass: text, paper: text, hurt: v.hurt }
}

function changeChips(n: number, chips: readonly number[]): { chip: number; n: number }[] {
  const sorted = [...chips].sort((a, b) => b - a)
  const out: { chip: number; n: number }[] = []
  let left = Math.max(0, Math.floor(n))
  for (const chip of sorted) {
    if (chip <= 0) continue
    const k = Math.floor(left / chip)
    if (k > 0) out.push({ chip, n: k })
    left %= chip
  }
  return out
}

const CHIP_PALETTE: [tint: string, scale: number][] = [
  ['red', 1.0],
  ['orange', 1.08],
  ['purple', 1.15],
  ['yellow', 1.2],
]

export interface NativeHologramsInit {
  ours: Ours | null
  seats: Seat[]
  me: number
  worth: Record<string, number>
  zoneLabels: Map<string, string>
  spriteReady: (front: CardFront | null) => boolean
  now?: () => number
}

/** Pure-TS port of `Holograms` plus card counter/note scrap placement from `cards.ts`. */
export class NativeHolograms {
  private all: HoloState[] = []
  private showing = new Map<string, number>()
  private time = 0
  private on = options.holograms
  private off = false
  private ours: Ours | null
  private stay: string[]
  private unit: string
  private seats: Seat[]
  private me: number
  private worth: Record<string, number>
  private zoneLabels: Map<string, string>
  private spriteReady: (front: CardFront | null) => boolean
  private nowFn: () => number
  reader: number

  constructor(init: NativeHologramsInit) {
    this.ours = init.ours
    this.stay = init.ours?.holograms?.stay ?? []
    this.unit = init.ours?.vitals?.unit ?? ''
    this.seats = init.seats.slice()
    this.me = init.me
    this.worth = init.worth
    this.zoneLabels = init.zoneLabels
    this.spriteReady = init.spriteReady
    this.nowFn = init.now ?? (() => (typeof performance === 'object' ? performance.now() : Date.now()))
    this.reader = init.me >= 0 ? (init.seats[init.me]?.yaw ?? 0) : 0
  }

  setSeats(seats: Seat[]) {
    this.seats = seats.slice()
    if (this.me >= 0) this.reader = seats[this.me]?.yaw ?? 0
  }

  set hidden(off: boolean) {
    this.off = off
  }

  get seen(): string[] {
    return this.all.filter(h => !h.leaving).map(h => h.id)
  }

  noted(id: string): boolean {
    return this.all.some(h => h.id === id && h.bare && !!h.noteText && !h.leaving)
  }

  sync(views: CardView[], played: string[] = []) {
    const now = this.nowFn()
    for (const id of played) this.showing.set(id, now + SHOWN)
    const ids = new Set(views.map(v => v.id))
    for (const [id, end] of [...this.showing.entries()]) {
      if (end <= now || !ids.has(id)) this.showing.delete(id)
    }
    const eligibleViews = options.holograms
      ? standing(views.filter(v => !vitalsOf(this.ours, v)?.beaten), this.stay, this.showing)
      : []
    const want = new Map(eligibleViews.map(v => [v.id, v]))

    for (const h of this.all) {
      const v = want.get(h.id)
      const art = v?.front?.art
      const artUrl = art && 'url' in art ? art.url : null
      const at: [number, number, number, number] = art && 'at' in art ? [art.at[0], art.at[1], art.at[2], art.at[3]] : [0, 0, 1, 1]
      const same = Boolean(v && art && h.artUrl === artUrl && h.at.join() === at.join())
      if (same && v) {
        const vit = vitalsOf(this.ours, v)
        if (vit) {
          const fmt = formatVitals(vit, this.unit)
          h.vitalsText = fmt.glass
          h.vitalsHurt = fmt.hurt
          h.noteText = fmt.paper
        } else {
          h.vitalsText = null
          h.noteText = null
        }
        h.cardFrontUrl = v.front?.url ?? null
        h.leaving = false
        h.until = this.stay.includes(v.front!.kind ?? '') ? Infinity : (this.showing.get(v.id) ?? now + SHOWN)
        if (played.includes(v.id)) h.seen = false
        want.delete(h.id)
      } else {
        h.leaving = true
      }
    }

    for (const v of want.values()) {
      const art = v.front!.art!
      const artUrl = 'url' in art ? art.url : null
      const at: [number, number, number, number] = 'at' in art ? [art.at[0], art.at[1], art.at[2], art.at[3]] : [0, 0, 1, 1]
      const vit = vitalsOf(this.ours, v)
      const fmt = vit ? formatVitals(vit, this.unit) : null
      const bare = this.spriteReady(v.front)
      this.all.push({
        id: v.id,
        artUrl,
        cardFrontUrl: v.front?.url ?? null,
        at,
        k: 0,
        light: 1,
        leaving: false,
        until: this.stay.includes(v.front!.kind ?? '') ? Infinity : (this.showing.get(v.id) ?? now + SHOWN),
        seen: false,
        bare,
        art: bare ? 0 : 1,
        far: 1,
        stand: [v.x, CARD_T, v.z],
        vitalsText: fmt?.glass ?? null,
        vitalsHurt: fmt?.hurt ?? false,
        noteText: fmt?.paper ?? null,
      })
    }
  }

  update(
    dt: number,
    eye: Vec3,
    viewsById: Map<string, { view: CardView; pose: NativePoseRef; t: number }>,
    pointed: string | null,
  ): boolean {
    if (this.on !== options.holograms) {
      this.on = options.holograms
      this.sync([...viewsById.values()].map(c => c.view))
    }
    const now = this.nowFn()
    const at = pointed ? viewsById.get(pointed) : undefined
    const lookPts = at
      ? [-0.4, 0, 0.4].map(z => vec3Add(applyQuat([0, 0, z * CARD_H], at.pose.q), at.pose.p))
      : []
    if (!options.calm) this.time += dt
    if (this.me < 0 && Math.abs(eye[2]) > 0.4) this.reader = eye[2] > 0 ? 0 : Math.PI

    let moving = false
    const next: HoloState[] = []
    for (const h of this.all) {
      const c = viewsById.get(h.id)
      if (now >= h.until) h.leaving = true
      if (!h.leaving && c) {
        h.bare = this.spriteReady(c.view.front)
        if (!h.bare && !h.k && c.t < 1) {
          next.push(h)
          continue
        }
        if (!h.seen) {
          h.seen = true
          if (h.until < Infinity) {
            h.until = now + SHOWN
            this.showing.set(h.id, h.until)
          }
        }
        h.stand = [c.pose.p[0], c.pose.p[1] + CARD_T, c.pose.p[2]]
      }
      const goal = h.leaving ? 0 : 1
      h.k = options.calm ? goal : h.leaving ? Math.max(0, h.k - dt / 0.4) : Math.min(1, h.k + dt / 0.7)
      if (h.leaving && h.k <= 0) {
        moving = true
        continue
      }
      const artGoal = h.bare ? 0 : 1
      h.art = options.calm ? artGoal : h.art + Math.sign(artGoal - h.art) * Math.min(Math.abs(artGoal - h.art), dt / 0.4)
      const dx = eye[0] - h.stand[0]
      const dz = eye[2] - h.stand[2]
      const back = BACK / Math.max(1, Math.hypot(dx, dz))
      const pos: Vec3 = [h.stand[0] - dx * back, h.stand[1], h.stand[2] - dz * back]
      const big = h.until < Infinity ? BRIEF : KEPT
      const w = big * WIDE * 0.75
      const tall = big * HIGH
      const foot = big * FOOT
      const clear = lookPts.some(q => covers(pos, w, foot + tall, eye, q)) ? FAINT : 1
      const step = dt * 5
      h.light = options.calm ? clear : clear < h.light ? Math.max(clear, h.light - step) : Math.min(clear, h.light + step)
      if (h.k !== goal || h.light !== clear || h.art !== artGoal) moving = true
      next.push(h)
    }
    this.all = next
    return moving
  }

  serialize(
    eye: Vec3,
    viewsById: Map<string, { view: CardView; pose: NativePoseRef; t: number }>,
  ): { holograms: FrameHologram[]; papers: FramePaper[] } {
    if (this.off) return { holograms: [], papers: [] }
    const holograms: FrameHologram[] = []
    const papers: FramePaper[] = []
    const simple = options.quality === 'low'

    for (const h of this.all) {
      if (h.k <= 0.002) continue
      const dx = eye[0] - h.stand[0]
      const dz = eye[2] - h.stand[2]
      const back = BACK / Math.max(1, Math.hypot(dx, dz))
      const pos: Vec3 = [h.stand[0] - dx * back, h.stand[1], h.stand[2] - dz * back]
      const yaw = Math.atan2(dx, dz)
      const big = h.until < Infinity ? BRIEF : KEPT
      const w = big * WIDE * 0.75
      const tall = big * HIGH
      const foot = big * FOOT
      const distLight = clamp((vec3Dist(eye, pos) - 0.5) / 0.9, 0.1, 1)
      const power = h.k * h.art

      if (!h.bare && power > 0.005) {
        holograms.push({
          id: h.id,
          pos,
          yaw,
          w,
          h: foot + tall,
          foot: foot / (foot + tall),
          artUrl: h.artUrl,
          cardFrontUrl: h.cardFrontUrl,
          box: [h.at[0], 1 - h.at[3], h.at[2], 1 - h.at[1]],
          power,
          light: h.light * distLight,
          time: this.time,
          plain: simple,
          vitalsText: h.bare ? null : h.vitalsText,
          vitalsHurt: h.vitalsHurt,
        })
      }

      if (h.bare && h.noteText) {
        const c = viewsById.get(h.id)
        if (c) {
          const seatYaw = this.seats[c.view.holder]?.yaw ?? 0
          const across = Math.cos(seatYaw - this.reader) < 0
          const beside = asideOf(this.ours, this.seats[c.view.holder] ?? this.seats[0], c.view, !across)
          let p: Vec3
          if (beside) {
            const at = asideNote(sideOfTurn(c.view.turn))
            const rx = Math.cos(this.reader), rz = -Math.sin(this.reader)
            const fx = Math.sin(this.reader), fz = Math.cos(this.reader)
            p = [c.pose.p[0] + rx * at.aside - fx * at.away, 0, c.pose.p[2] + rz * at.aside - fz * at.away]
          } else {
            p = towards(c.pose, this.reader + Math.PI, across ? NOTE.theirs : NOTE.own)
          }
          const skew = (((h.id.charCodeAt(0) + h.id.charCodeAt(h.id.length - 1)) % 7) - 3) * 0.02
          papers.push({
            id: h.id,
            pos: p,
            yaw: this.reader + skew,
            scale: Math.max(0.001, h.k * (across || beside ? AFAR : 1)),
            text: h.noteText,
            hurt: h.vitalsHurt,
          })
        }
      }
    }
    return { holograms, papers }
  }

  buildScraps(viewsById: Map<string, { view: CardView; pose: NativePoseRef; t: number }>): FrameScrap[] {
    const out: FrameScrap[] = []
    const tax = this.ours?.tax
    for (const c of viewsById.values()) {
      const v = c.view
      const hasTax = Boolean(tax && v.tax && this.zoneLabels.get(v.zone) === tax.zone)
      if (v.zone !== TABLE && !hasTax) continue
      const seatYaw = this.seats[v.holder]?.yaw ?? 0
      const hasPaper = v.zone === TABLE && this.noted(v.id)
      const across = hasPaper && Math.cos(seatYaw - this.reader) < 0
      const half = (v.turn % 2 ? CARD_W : CARD_H) / 2
      const beside = hasPaper && asideOf(this.ours, this.seats[v.holder] ?? this.seats[0], v, !across) ? sideOfTurn(v.turn) : null
      const dead = Boolean(vitalsOf(this.ours, v)?.beaten)

      const pending: { key: string; lx: number; lz: number; ly: number; scale: number; state?: number; aside?: number; away?: number; text: string; draw: string; tint: string; ink: string; kind: FrameScrap['kind']; upright: boolean }[] = []
      let row = 0
      let states = 0
      for (const [color, n] of Object.entries(v.counters)) {
        if (!n) continue
        const own = this.ours?.counters[color]
        if (own?.chips) {
          const all = changeChips(n, own.chips).reverse()
          const at = own.at ?? [0.5, 0.5]
          all.forEach(({ chip, n: k }, i) => {
            const pile = (i - (all.length - 1) / 2) * 0.36
            const [paint, size] = CHIP_PALETTE[Math.min(CHIP_PALETTE.length - 1, own.chips!.length - 1 - own.chips!.indexOf(chip))]
            for (let j = 0; j < k; j++) {
              const off = (j - (k - 1) / 2) * 0.03
              pending.push({
                key: `${v.id}-chip-${chip}-${j}`,
                lx: (at[0] + pile - 0.5) * CARD_W + off,
                lz: (at[1] - 0.5) * CARD_H + off,
                ly: CARD_T / 2 + 0.008 + j * 0.011,
                scale: size,
                aside: pile * CARD_W + off,
                away: -off,
                text: String(chip * (own.worth ?? 1)),
                draw: '',
                tint: PAINT[paint] ?? PAINT.red,
                ink: '#2d1210',
                kind: 'scrap',
                upright: true,
              })
            }
          })
          continue
        }
        const at = own?.at ?? [0.18 + (row % 4) * 0.21, 0.36 + Math.floor(row++ / 4) * 0.22]
        const tint = PAINT[own?.marker === 'poison' ? 'purple' : own?.marker ? 'red' : color] ?? PAINT.white
        const ink = color === 'white' && !own?.marker ? '#1d1c22' : '#261b18'
        pending.push({
          key: `${v.id}-c-${color}`,
          lx: (at[0] - 0.5) * CARD_W,
          lz: (at[1] - 0.5) * CARD_H,
          ly: CARD_T / 2 + 0.008,
          scale: 1,
          state: states++,
          text: own?.marker ? (n > 1 ? String(n) : '') : String(n * (this.worth[color] ?? 1)),
          draw: own?.marker ?? '',
          tint,
          ink,
          kind: 'scrap',
          upright: true,
        })
      }

      if (hasTax && v.tax) {
        pending.push({
          key: `${v.id}-tax`,
          lx: (0.16 - 0.5) * CARD_W,
          lz: (0.13 + (v.index % 3) * 0.25 - 0.5) * CARD_H,
          ly: CARD_T / 2 + 0.008,
          scale: 1,
          text: `+${v.tax}`,
          draw: '',
          tint: PAINT.orange,
          ink: '#3a1d08',
          kind: 'scrap',
          upright: true,
        })
      }
      if (v.still) {
        pending.push({
          key: `${v.id}-lock`,
          lx: (0.88 - 0.5) * CARD_W,
          lz: (0.09 - 0.5) * CARD_H,
          ly: CARD_T / 2 + 0.008,
          scale: 0.7,
          text: '',
          draw: 'lock',
          tint: PAINT.white,
          ink: '#1d1c22',
          kind: 'scrap',
          upright: true,
        })
      }
      if (dead) {
        out.push({
          id: `${v.id}-beaten`,
          pos: vec3Add(c.pose.p, applyQuat([0, CARD_T / 2 + 0.006, 0], c.pose.q)),
          quat: c.pose.q,
          scale: c.pose.s,
          kind: 'beaten',
          text: '',
          draw: '',
          tint: '#000000',
          ink: '#000000',
        })
      }
      if (v.note) {
        out.push({
          id: `${v.id}-note`,
          pos: vec3Add(c.pose.p, applyQuat([0, 0.004, CARD_H * 0.5], c.pose.q)),
          quat: c.pose.q,
          scale: c.pose.s,
          kind: 'note',
          text: v.note,
          draw: '',
          tint: '#f7f2e4',
          ink: '#1d1c22',
        })
      }

      const scrapList = pending.filter(p => p.state !== undefined || p.aside !== undefined)
      for (const s of pending) {
        if (hasPaper && (s.state !== undefined || s.aside !== undefined)) {
          const idx = scrapList.indexOf(s)
          const pos = beside !== null
            ? asideScrap(idx, scrapList.length, beside)
            : scrapAt(s.state !== undefined, across, s.state ?? 0, states, half)
          const asideOff = pos.aside + (beside !== null ? 0 : (s.aside ?? 0))
          const awayOff = pos.away + (beside !== null ? 0 : (s.away ?? 0))
          const rx = Math.cos(this.reader), rz = -Math.sin(this.reader)
          const fx = Math.sin(this.reader), fz = Math.cos(this.reader)
          const worldPos: Vec3 = [
            c.pose.p[0] + rx * asideOff - fx * awayOff,
            c.pose.p[1] + s.ly,
            c.pose.p[2] + rz * asideOff - fz * awayOff,
          ]
          const q = quatMul(quatFromAxisAngle(UP, this.reader), quatFromAxisAngle(X_AXIS, pos.lift))
          out.push({
            id: s.key,
            pos: worldPos,
            quat: q,
            scale: s.scale * (across || beside !== null ? AFAR : 1),
            kind: s.kind,
            text: s.text,
            draw: s.draw,
            tint: s.tint,
            ink: s.ink,
          })
        } else {
          const worldPos = vec3Add(c.pose.p, applyQuat([s.lx * c.pose.s, s.ly * c.pose.s, s.lz * c.pose.s], c.pose.q))
          const q = s.upright ? quatMul(quatFromAxisAngle(UP, this.reader), quatFromAxisAngle(X_AXIS, 0)) : c.pose.q
          out.push({
            id: s.key,
            pos: worldPos,
            quat: q,
            scale: s.scale * c.pose.s,
            kind: s.kind,
            text: s.text,
            draw: s.draw,
            tint: s.tint,
            ink: s.ink,
          })
        }
      }
    }
    return out
  }

  clear() {
    this.all = []
    this.showing.clear()
  }
}
