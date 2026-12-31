import { Quaternion, Vector3 } from 'three'
import type { CardPose } from '../client/src/actionCam.ts'
import type { Cast, Timeline } from '../client/src/battle/types.ts'
import { type BattleKey, type BattleAction, type BattleOutcome, type BattlePlace } from '../shared/battle.ts'
import type { ActionCue } from '../shared/messages.ts'
import type { CardFront } from '../shared/types.ts'

const UP = new Vector3(0, 1, 0)
const front = { name: 'Test card', text: '', url: '' } as unknown as CardFront

/** A pose lying flat at (x, z) and turned `yaw` radians. */
export const pose = (x: number, z: number, yaw = 0, s = 1): CardPose => ({ p: new Vector3(x, 0.01, z), q: new Quaternion().setFromAxisAngle(UP, yaw), s })

/** A cast for the test: the source is in front of the seat, the defender across the mat, and the seat is turned by `yaw` (0 or PI are the two seats). */
export function fakeCast(key: BattleKey, outcomes: BattleOutcome[], o: { missed?: true; calm?: boolean; yaw?: number; turn?: number } = {}): Cast {
  const yaw = o.yaw ?? 0
  const seat = (x: number, z: number): [number, number] => [x * Math.cos(yaw) + z * Math.sin(yaw), -x * Math.sin(yaw) + z * Math.cos(yaw)]
  const spots: Record<string, [number, number, number]> = { src: [0, 1.5, 0], tgt: [0, -1.5, o.turn ?? 1], bench: [2, -1.5, 0] }
  const card = (id: string): BattlePlace => { const [x, z, t] = spots[id]; const [wx, wz] = seat(x, z); return { at: 'card', id, seat: 0, x: wx, z: wz, turn: t, front } }
  const source = card('src') as Extract<BattlePlace, { at: 'card' }>
  const action: BattleAction = { id: 'a', key, seat: 0, cue: {} as ActionCue, source, missed: o.missed, outcomes }
  const world: Record<string, CardPose> = Object.fromEntries(Object.entries(spots).map(([id, [x, z, t]]) => { const [wx, wz] = seat(x, z); return [id, { p: new Vector3(wx, 0.01, wz), q: new Quaternion().setFromAxisAngle(UP, yaw + t * Math.PI / 2), s: 1 }] }))
  const at = (place: BattlePlace): CardPose => {
    if (place.at === 'card' && world[place.id]) return world[place.id]
    if (place.at === 'card') return { p: new Vector3(place.x, 0.01, place.z), q: new Quaternion().setFromAxisAngle(UP, yaw + place.turn * Math.PI / 2), s: 1 }
    const [x, z] = place.zone === 'deck' ? [-3, 0] : place.zone === 'discard' ? [3, -1] : [3, 0.5]; const [wx, wz] = seat(x, z)
    return { p: new Vector3(wx, 0.01, wz), q: new Quaternion().setFromAxisAngle(UP, yaw), s: 1 }
  }
  return { action, source: at(source), at, calm: !!o.calm }
}
export const tgt = (id = 'tgt'): BattlePlace => ({ at: 'card', id, seat: 1, x: 0, z: -1.5, turn: 1, front })
export const hit = (target: BattlePlace = tgt(), damage = 30, extra: Partial<{ prevented: true }> = {}): BattleOutcome => ({ what: 'hit', target, damage, ...extra })
/** The outcomes for what each key is meant to show: a hit on the defender, and the Bench card for Assassin Flight. */
export const outcomesOf = (key: BattleKey): BattleOutcome[] => key === 'UNB_011/Assassin Flight' ? [hit({ at: 'card', id: 'bench', seat: 1, x: 2, z: -1.5, turn: 0, front })] : key === 'UNB_009/Radar Eyes' || key === 'SSH_178' || key === 'SSH_165' || key === 'LOT_187' ? [{ what: 'cards', from: { at: 'zone', seat: 0, zone: 'deck' }, to: { at: 'zone', seat: 0, zone: 'hand' }, n: 3 }] : [hit()]

const round = (n: number, digits = 9): number => { const p = 10 ** digits; const r = Math.round(n * p) / p; return Object.is(r, -0) ? 0 : r }
const nums = (v: number[], digits = 9) => v.map(n => round(n, digits))
const poseNums = (p: CardPose) => nums([p.p.x, p.p.y, p.p.z, p.q.x, p.q.y, p.q.z, p.q.w, p.s])
const vectorNums = (v: Vector3) => nums([v.x, v.y, v.z])

/** A stable, JSON-ready picture of a timeline's behaviour, sampled at fixed points. */
export function snapshotTimeline(tl: Timeline) {
  const out = { p: new Vector3(), q: new Quaternion(), s: 1 }
  const seen = new Map<string, Vector3>()
  for (const b of tl.bounds) { const r = vectorNums(b); const key = r.join(','); if (!seen.has(key)) seen.set(key, new Vector3(r[0], r[1], r[2])) }
  const bounds = [...seen.values()].map(vectorNums).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])
  return {
    length: round(tl.length),
    motions: tl.motions.map(m => ({
      id: m.id, from: round(m.from), to: round(m.to),
      samples: [0, 0.25, 0.5, 0.75, 1].map(k => { m.sample(m.from + (m.to - m.from) * k, out); return poseNums(out) }),
    })),
    props: tl.props.map(p => ({
      look: p.look, color: p.color, from: round(p.from), to: round(p.to),
      samples: [0, 0.25, 0.5, 0.75, 1].map(k => { const r = p.sample(k, out); return { opacity: round(r?.opacity ?? 1), pose: poseNums(out) } }),
    })),
    markers: tl.markers.map(m => ({
      at: round(m.at), sound: m.sound ?? null,
      burst: m.burst ? { look: JSON.parse(JSON.stringify(m.burst.look)), pose: poseNums(m.burst.pose), tune: m.burst.tune ?? null, rate: m.burst.rate ?? 1 } : null,
    })),
    bounds,
  }
}
