import {
  BufferAttribute, type BufferGeometry, BoxGeometry, Color, CylinderGeometry, DynamicDrawUsage, Frustum, Group, InstancedMesh, MathUtils, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  type PerspectiveCamera, PlaneGeometry, Quaternion, type Scene, Sphere, SphereGeometry, Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { CARD_H, CARD_T, CARD_W, FLOOR } from '../../shared/layout.ts'
import { apply, type Board, boardAfter, GATHER, type Kind, LOOK, type Match, movesBy, ownerOf, type Showing, showing } from '../../shared/replay.ts'
import { options } from './options.ts'
import { plank } from './room.ts'
import { paint } from './textures.ts'

const v = (x: number, y: number, z: number) => new Vector3(x, y, z)
const X = v(1, 0, 0), Y = v(0, 1, 0), Z = v(0, 0, 1), about = (axis: Vector3, a: number) => new Quaternion().setFromAxisAngle(axis, a)

/**
 * Where the other tables stand, the first ones being those that are shown when there are fewer. Every one is behind the players on one side, farther away than anybody
 * can fly or stretch their neck past the end of a table for ten, and near enough to stand inside the walls for everybody.
 */
export const SITES: readonly { x: number; z: number; yaw: number }[] = [
  { x: -10, z: -22, yaw: 0.35 }, { x: 10, z: 22, yaw: 0.25 }, { x: 11, z: -22, yaw: -0.5 }, { x: -11, z: 22, yaw: -0.45 }, { x: 0.5, z: -27.5, yaw: 1.45 }, { x: -0.5, z: 27.5, yaw: 1.7 },
  { x: -21, z: -27, yaw: 1.2 }, { x: 21, z: 27, yaw: 1.25 }, { x: 21.5, z: -27, yaw: -1.3 }, { x: -21.5, z: 27, yaw: -1.2 },
]
/** How many tables there are and how often they move in a second. Between these steps nothing is drawn for them. At a step each millisecond they move in every frame. In low quality there are none. */
const EFFORT = { veryhigh: { tables: SITES.length, rate: 1000 }, high: { tables: SITES.length, rate: 10 }, medium: { tables: 6, rate: 8 } }
/** Half the length and width of a table, and where the hips of a player are. */
const LONG = 2.75, WIDE = 2.6, BODY = 3.75, THICK = 0.3
/** How far everything at one table is from its middle at most. */
export const REACH = 4.9

// ---- Where cards lie, seen from their player as at the big table: +z points at them, +x to their right.
export interface Pose { p: Vector3; q: Quaternion }
/** A card lies face up and a little over the cloth. */
const CLOTH = 0.03, SHEET = CARD_T
/** The piles of each player. Only the cards on top are drawn, over a block as high as the rest. */
const DECK = { x: 2, z: 1.75 }, DISCARD = { x: 2, z: 0.75 }
const UPSIDE = about(Z, Math.PI), HELD = about(X, Math.PI / 2 - 0.25), HOLD = v(0, 0.66, BODY - 0.85)
const fanStep = (n: number) => Math.min(0.34, 2 / n)
const seatTurn = [new Quaternion(), about(Y, Math.PI)]
/** Where every card is on a board, from the middle of the table. */
export function poses(b: Board): Map<number, Pose> {
  const at = new Map<number, Pose>()
  b.piles.forEach((piles, seat) => {
    const put = (card: number, x: number, y: number, z: number, q = new Quaternion()) => at.set(card, { p: v(x, y, z).applyQuaternion(seatTurn[seat]), q: seatTurn[seat].clone().multiply(q) })
    piles.deck.forEach((c, i) => put(c, DECK.x, CLOTH + i * SHEET, DECK.z, UPSIDE))
    piles.discard.forEach((c, i) => put(c, DISCARD.x, CLOTH + i * SHEET, DISCARD.z, about(Y, ((c * 7) % 11 - 5) * 0.02)))
    piles.prizes.forEach((c, i) => put(c, -2.1 + (i % 2) * 0.12, CLOTH + (i % 2) * SHEET * 3, 0.5 + Math.floor(i / 2) * 0.68, UPSIDE))
    piles.active.forEach((c, i) => put(c, i * 0.7, CLOTH + SHEET * 9, 0.6))
    const step = Math.min(0.72, 2.9 / Math.max(1, piles.bench.length - 1)); piles.bench.forEach((c, i) => put(c, (i - (piles.bench.length - 1) / 2) * step - 0.15, CLOTH + SHEET * (9 + i % 2), 1.72))
    piles.stadium.forEach(c => put(c, -1.1, CLOTH, 0.5, about(Y, Math.PI / 2)))
    piles.aside.forEach((c, i) => put(c, 1.05 + i * 0.1, CLOTH + SHEET * (1 + i), 0.62))
    const n = piles.hand.length, wide = fanStep(n), bend = Math.min(0.09, 0.6 / n)
    piles.hand.forEach((c, i) => { const k = i - (n - 1) / 2; put(c, k * wide, HOLD.y - Math.abs(k) * k * Math.sign(k) * wide * bend * 0.5, HOLD.z + i * 0.006, HELD.clone().multiply(about(Y, -k * bend))) })
  })
  // What is attached sticks out below its card.
  const under = new Map<number, number>()
  for (const [card, host] of b.on) {
    const h = at.get(host); if (!h) continue
    const k = (under.get(host) ?? 0) + 1; under.set(host, k); at.set(card, { p: v(0, -SHEET * k, Math.min(0.5, 0.13 * k)).applyQuaternion(h.q).add(h.p), q: h.q.clone() })
  }
  return at
}

// ---- What a table looks like at a moment.
/** Seconds a card is on its way, a hand goes there before, and it goes back after. A step takes no longer than the shortest pause between two moves. */
const TRAVEL = 0.5, BEFORE = 0.45, AFTER = 0.6
const smooth = (x: number) => MathUtils.smoothstep(x, 0, 1)
/** Two hands, and where the eyes look, all from the middle of the table. */
export interface Body { left: Vector3; right: Vector3; yaw: number; pitch: number }
export interface Scenery { cards: Map<number, Pose>; bodies: [Body, Body]; /** How far the halves of each deck are apart while it is shuffled. */ riffle: [number, number] }
/** Somebody whose turn it is looks at the cards; the other one sometimes at them, sometimes at their own. The same for everybody who asks. */
function look(b: Board, seat: number, n: number): [yaw: number, pitch: number] {
  const h = (Math.imul(n * 2 + seat + 1, 0x9e3779b1) >>> 0) / 2 ** 32
  return b.turn === seat || h < 0.45 ? [(h * 5 % 1 - 0.5) * 0.5, -0.62 - (h * 3 % 1) * 0.25] : [(h * 7 % 1 - 0.5) * 0.35, -0.12 - (h * 5 % 1) * 0.14]
}

/** Remembers the boards around the last move asked for, so the next one is quick. */
export class Player {
  private match: Match; private n = -1; private board!: Board
  private from!: Map<number, Pose>; private to!: Map<number, Pose>; private was!: { hand: number[]; look: [number, number][] }; private is!: { hand: number[]; look: [number, number][] }
  constructor(match: Match) { this.match = match }
  private facts(n: number) { return { hand: this.board.piles.map(p => p.hand.length), look: [0, 1].map(s => look(this.board, s, n)) } }
  private go(n: number) {
    if (n === this.n) return
    const { match } = this
    if (n === this.n + 1 && this.n >= 0) { this.from = this.to; this.was = this.is; apply(this.board, match.moves[n - 1]) } else {
      this.board = boardAfter(match, Math.max(0, n - 1)); this.from = poses(this.board); this.was = this.facts(n - 1); if (n) apply(this.board, match.moves[n - 1])
    }
    this.n = n; this.to = n ? poses(this.board) : this.from; this.is = this.facts(n)
  }
  /** Whether something moves at this moment. If not, the table looks as it did after the last move. */
  static busy(m: Match, s: Showing): boolean {
    if (s.phase === 'gather') return true
    if (s.phase === 'shuffle') return s.t < RIFFLES + 1
    const n = movesBy(m.moves, s.t), last = m.moves[n - 1], next = m.moves[n]
    return (!!last && s.t < last.at + gesture(last.action) + AFTER) || (!!next && s.t > next.at - BEFORE)
  }
  /** `still` leaves out everything between two moves. */
  at(s: Showing, still = false): Scenery {
    const { moves } = this.match, over = s.phase !== 'play', n = over ? moves.length : movesBy(moves, s.t); this.go(n)
    const last = n && !over ? moves[n - 1] : null, next = over || still ? null : moves[n], since = last ? s.t - last.at : 99, k = still ? 1 : smooth(since / TRAVEL)
    const cards = new Map<number, Pose>()
    if (over) this.pack(cards, s.phase === 'gather' && !still ? s.t / GATHER : 1)
    else for (const [c, to] of this.to) {
      const from = this.from.get(c); if (k >= 1 || !from || (from.p.equals(to.p) && from.q.equals(to.q))) { cards.set(c, to); continue }
      const p = from.p.clone().lerp(to.p, k); if (c === last?.card) p.y += Math.sin(k * Math.PI) * 0.45
      cards.set(c, { p, q: from.q.clone().slerp(to.q, k) })
    }
    // Attacking: it jumps at the other side and back.
    if (last?.action === 'attack' && !still && since < gesture('attack')) {
      const c = cards.get(last.card!), a = Math.sin(since / gesture('attack') * Math.PI); if (c) cards.set(last.card!, { p: c.p.clone().add(v(0, a * 0.5, (last.seat ? 1 : -1) * a * 0.75)), q: c.q.clone().multiply(about(X, a * 0.35)) })
    }
    const riffle = [0, 1].map(seat => (still ? 0 : s.phase === 'shuffle' && s.t < RIFFLES ? mixing(s.t + seat * 0.4) : last?.action === 'shuffle' && last.seat === seat && since < gesture('shuffle') ? mixing(since) : 0)) as [number, number]
    return { cards, riffle, bodies: [0, 1].map(seat => this.body(seat, s, over, k, since, last, next, cards, riffle[seat], still)) as [Body, Body] }
  }
  /** All cards go back to the decks, one after the other. */
  private pack(cards: Map<number, Pose>, k: number) {
    const seen = [0, 0]
    for (const [c, from] of this.to) {
      const seat = ownerOf(this.match, c), i = seen[seat]++, t = smooth(k * 1.6 - (i / this.match.decks[seat].length) * 0.6)
      const p = v(DECK.x, CLOTH + i * SHEET, DECK.z).applyQuaternion(seatTurn[seat]), q = seatTurn[seat].clone().multiply(UPSIDE)
      cards.set(c, t >= 1 ? { p, q } : { p: from.p.clone().lerp(p, t), q: from.q.clone().slerp(q, t) })
    }
  }
  private body(seat: number, s: Showing, over: boolean, k: number, since: number, last: Move | null, next: Move | null | undefined, cards: Map<number, Pose>, riffle: number, still: boolean): Body {
    const own = (p: Vector3) => p.applyQuaternion(seatTurn[seat]), rest = (n: number) => { const half = n ? fanStep(n) * (n - 1) / 2 : 0; return n ? [v(-half - 0.08, HOLD.y - 0.34, HOLD.z + 0.04), v(half + 0.08, HOLD.y - 0.34, HOLD.z + 0.1)] : [v(-0.55, 0.12, 2.35), v(0.55, 0.12, 2.35)] }
    const a = rest(over ? 0 : this.was.hand[seat]), b = rest(over ? 0 : this.is.hand[seat]), left = own(a[0].lerp(b[0], k)), right = own(a[1].lerp(b[1], k))
    /** On top of a card, or in the air for moves without one. */
    const above = (m: Move, at: Map<number, Pose>) => { const c = m.card === undefined ? undefined : at.get(m.card); return c ? c.p.clone().add(v(0, 0.1, 0)) : own(m.action === 'coin' ? v(0.5, 0.95, 2) : m.action === 'shuffle' ? v(2, 0.35, 1.9) : v(0.9, 0.12, 1.2)) }
    if (!still && last?.seat === seat && last.action !== 'win') right.lerp(above(last, cards), 1 - smooth((since - gesture(last.action)) / AFTER))
    if (next?.seat === seat) right.lerp(above(next, this.to), smooth((s.t - next.at + BEFORE) / BEFORE))
    if (riffle) { left.copy(own(v(1.75 - riffle, 0.3, 1.8))); right.copy(own(v(2.25 + riffle, 0.3, 1.8))) }
    if (over && s.phase === 'gather' && !still) { const sweep = Math.sin(s.t * 2.2 + seat); left.copy(own(v(-0.8 + sweep * 0.8, 0.15, 1.5))); right.copy(own(v(1.1 - sweep * 0.8, 0.15, 1.5))) }
    // The winner throws up the hand without cards, until it is time to pack up.
    if (last?.action === 'win' && last.seat === seat) { const up = (still ? 1 : smooth(since / 0.5)) * (since > LOOK / 2 && !still ? 1 - smooth(since - LOOK / 2) : 1); right.lerp(own(v(0.75, 1.9, 3.2)), up) }
    const [y0, p0] = this.was.look[seat], [y1, p1] = over ? [0, -0.6] : this.is.look[seat]
    return { left, right, yaw: MathUtils.lerp(y0, y1, k), pitch: MathUtils.lerp(p0, p1, k) }
  }
}
type Move = Match['moves'][number]
/** How long a hand is busy with a move itself. */
const gesture = (a: Move['action']) => (a === 'attack' ? 0.9 : a === 'shuffle' ? 2.6 : a === 'win' ? LOOK / 2 + 0.5 : TRAVEL)
/** Seconds they shuffle between two matches. After that they rest until it begins. */
const RIFFLES = 9
const mixing = (t: number) => Math.abs(Math.sin(t * 4)) * 0.36

// ---- Drawing. Everything that looks alike is one mesh for all tables together.
const SKINS = ['#f3ead6', '#e9d3b4', '#d8b48c', '#f0dfc8'], MATS = ['#7d3b46', '#35577d', '#3d6b4f', '#6d4a80', '#8a6330', '#2f6d73'], ENERGY: Record<string, string> = { G: '#8cc66b', R: '#e8795a', W: '#6fb3e6', L: '#f2d35c', P: '#b98ad0', F: '#cf9560', D: '#6d7487', M: '#b4bcc4' }
const PASTELS = ['#f6d7a8', '#cfe6b8', '#bcdcf2', '#e6c6ea', '#f4bfb2', '#f3eab0', '#d3cdf0']
/** Plain colours, so no picture of a card is downloaded for this. */
function tint([name, kind]: [string, Kind]): string {
  if (kind === 'trainer') return '#cfd6e2'
  if (kind === 'energy') return ENERGY[/\{(\w)\}/.exec(name)?.[1] ?? ''] ?? (/Grass/.test(name) ? ENERGY.G : /Psychic/.test(name) ? ENERGY.P : /Fighting/.test(name) ? ENERGY.F : '#d9d9d9')
  let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return PASTELS[h % PASTELS.length]
}
const CARDS = 124, LIMB = 0.05, UP = Y
const colored = (g: BufferGeometry, color: string, ...moves: ((g: BufferGeometry) => unknown)[]) => {
  for (const m of moves) m(g)
  g.deleteAttribute('uv'); if (g.index) g = g.toNonIndexed()
  const c = new Color(color), n = g.attributes.position.count, all = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(all, i * 3)
  return g.setAttribute('color', new BufferAttribute(all, 3))
}
const between = (a: Vector3, b: Vector3, r: number) => { const d = b.clone().sub(a), l = d.length() || 1e-4; return new Matrix4().compose(a.clone().addScaledVector(d, 0.5), new Quaternion().setFromUnitVectors(UP, d.divideScalar(l)), v(r, l, r)) }
const HEAD = v(0, 1.62, BODY - 0.3), CHEST = v(0, 0.98, BODY - 0.05), HIPS = v(0, -0.95, BODY)

/** Everything at the tables that never moves, in one piece; each table has as many corners as the others. */
function furniture(): { geometry: BufferGeometry; each: number } {
  const all = SITES.map((s, i) => {
    const wood = ['#7d4e2e', '#6b4329', '#86582f'][i % 3], leg = -THICK - FLOOR, parts = [colored(plank(2 * WIDE, THICK, 2 * LONG), wood, g => g.translate(0, -THICK / 2 - 0.01, 0))]
    for (const x of [-1, 1]) for (const z of [-1, 1]) parts.push(colored(new BoxGeometry(0.3, leg, 0.3), wood, g => g.translate(x * (WIDE - 0.4), FLOOR + leg / 2, z * (LONG - 0.4))))
    for (const seat of [0, 1]) {
      const skin = SKINS[(i * 3 + seat) % SKINS.length], turn = (g: BufferGeometry) => g.applyQuaternion(seatTurn[seat]), limb = (a: Vector3, b: Vector3, color = skin) => parts.push(colored(new CylinderGeometry(1, 1, 1, 7, 1, true), color, g => g.applyMatrix4(between(a, b, LIMB)), turn)), ball = (p: Vector3, r: number) => parts.push(colored(new SphereGeometry(r, 8, 6), skin, g => g.translate(p.x, p.y, p.z), turn))
      parts.push(colored(new BoxGeometry(2 * WIDE - 0.3, 0.02, LONG - 0.25), MATS[(i * 2 + seat * 3 + (i >> 1)) % MATS.length], g => g.translate(0, 0.005, LONG / 2), turn))
      limb(HIPS, CHEST); limb(CHEST, HEAD); limb(v(-0.27, CHEST.y, CHEST.z), v(0.27, CHEST.y, CHEST.z))
      for (const x of [-0.3, 0.3]) { const knee = v(x, -0.95, BODY - 0.8), foot = v(x, FLOOR + 0.1, BODY - 0.75); limb(HIPS, knee); limb(knee, foot); ball(knee, LIMB); ball(foot, 0.1) }
      parts.push(colored(new CylinderGeometry(0.42, 0.42, 0.08, 16), '#6d4d38', g => g.translate(0, -1.04, BODY), turn)); limb(v(0, -1.05, BODY), v(0, FLOOR, BODY), '#6d4d38')
    }
    return mergeGeometries(parts).applyMatrix4(placeOf(s))
  })
  return { geometry: mergeGeometries(all), each: all[0].attributes.position.count }
}
const placeOf = (s: (typeof SITES)[number]) => new Matrix4().makeRotationY(s.yaw).setPosition(s.x, 0, s.z)

/** A round face of paper in front, plain paper behind. */
function maskShape(): BufferGeometry {
  const make = (back: boolean) => {
    const g = new PlaneGeometry(0.92, 0.92, 6, 1), p = g.attributes.position, uv = g.attributes.uv
    for (let i = 0; i < p.count; i++) { p.setZ(i, -0.42 * p.getX(i) ** 2 + 0.37); if (back) { p.setZ(i, p.getZ(i) - 0.004); uv.setXY(i, 0.5, 0.93) } }
    if (back) { const at = [...g.index!.array]; for (let i = 0; i < at.length; i += 3) [at[i], at[i + 1]] = [at[i + 1], at[i]]; g.setIndex(at) }
    g.computeVertexNormals(); return g
  }
  return mergeGeometries([make(false), make(true)])
}
const face = () => paint(128, 128, g => {
  g.fillStyle = '#fbf8f0'; g.fillRect(0, 0, 128, 128); g.fillStyle = g.strokeStyle = '#3b4358'; g.lineWidth = 7; g.lineCap = 'round'
  for (const x of [42, 86]) { g.beginPath(); g.ellipse(x, 52, 7, 11, 0, 0, 7); g.fill() }
  g.beginPath(); g.arc(64, 70, 24, 0.5, Math.PI - 0.5); g.stroke()
})
const front = () => paint(63, 88, g => {
  g.fillStyle = '#fff'; g.fillRect(0, 0, 63, 88); g.fillStyle = '#c9c9c9'; g.fillRect(3, 3, 57, 82); g.fillStyle = '#fff'; g.fillRect(7, 13, 49, 32)
  g.fillStyle = '#666'; g.fillRect(7, 6, 32, 4); for (const y of [52, 60, 68]) g.fillRect(8, y, y === 68 ? 30 : 46, 3)
})
const back = () => paint(63, 88, g => { g.fillStyle = '#e8e4da'; g.fillRect(0, 0, 63, 88); g.fillStyle = '#34508c'; g.fillRect(4, 4, 55, 80); g.fillStyle = '#5d7cc0'; g.beginPath(); g.ellipse(31.5, 44, 17, 24, 0, 0, 7); g.fill() })
const shade = () => paint(64, 64, g => { const c = g.createRadialGradient(32, 32, 6, 32, 32, 32); c.addColorStop(0, '#000000b0'); c.addColorStop(0.55, '#00000070'); c.addColorStop(1, '#00000000'); g.fillStyle = c; g.clearRect(0, 0, 64, 64); g.fillRect(0, 0, 64, 64) })

/** Other tables far behind the players, where matches that were really played are played again. Nothing here can be clicked or gets in the way of the mouse, and it throws no shadows. */
export class Background {
  readonly root = new Group()
  /** What each table showed when it was drawn last. */
  private shown: string[] = []; private players: { match: Match; player: Player }[] = []
  private matches: Match[] | null = null; private asked = false; private built = false; private tick = NaN; private effort = ''
  private load: () => Promise<Match[]>
  private still!: Mesh; private shades!: Mesh; private each = 0
  private fronts!: InstancedMesh; private backs!: InstancedMesh; private stacks!: InstancedMesh; private limbs!: InstancedMesh; private balls!: InstancedMesh; private masks!: InstancedMesh
  private places = SITES.map(placeOf); private bounds = SITES.map(s => new Sphere(v(s.x, -0.3, s.z), REACH + 0.4))
  constructor(scene: Scene, load: () => Promise<Match[]>) { this.load = load; this.root.visible = false; scene.add(this.root) }

  private build() {
    this.built = true; const n = SITES.length, r = this.root, { geometry, each } = furniture(); this.each = each
    const many = (g: BufferGeometry, m: MeshLambertMaterial, per: number) => { const i = new InstancedMesh(g, m, n * per); i.instanceMatrix.setUsage(DynamicDrawUsage); i.instanceMatrix.array.fill(0); r.add(i); return i }
    this.still = new Mesh(geometry, new MeshLambertMaterial({ vertexColors: true })); r.add(this.still)
    // Without a shadow of some kind they would seem to float.
    this.shades = new Mesh(mergeGeometries(SITES.map(s => new PlaneGeometry(2 * WIDE + 2, 2 * BODY + 2).rotateX(-Math.PI / 2).translate(0, FLOOR + 0.02, 0).applyMatrix4(placeOf(s)))), new MeshBasicMaterial({ map: shade(), transparent: true, depthWrite: false })); r.add(this.shades)
    const quad = (up: boolean) => new PlaneGeometry(CARD_W, CARD_H).rotateX(-Math.PI / 2).applyQuaternion(up ? new Quaternion() : UPSIDE)
    this.fronts = many(quad(true), new MeshLambertMaterial({ map: front() }), CARDS); this.backs = many(quad(false), new MeshLambertMaterial({ map: back() }), CARDS)
    this.stacks = many(new BoxGeometry(CARD_W, 1, CARD_H), new MeshLambertMaterial({ color: '#e8e4da' }), 6)
    this.limbs = many(new CylinderGeometry(1, 1, 1, 7, 1, true), new MeshLambertMaterial(), 8); this.balls = many(new SphereGeometry(1, 14, 10), new MeshLambertMaterial(), 10); this.masks = many(maskShape(), new MeshLambertMaterial({ map: face() }), 2)
    const c = new Color()
    for (let t = 0; t < n; t++) for (let seat = 0; seat < 2; seat++) {
      c.set(SKINS[(t * 3 + seat) % SKINS.length]); for (let i = 0; i < 4; i++) this.limbs.setColorAt(t * 8 + seat * 4 + i, c); for (let i = 0; i < 5; i++) this.balls.setColorAt(t * 10 + seat * 5 + i, c)
      this.masks.setColorAt(t * 2 + seat, c.set(PASTELS[(t * 5 + seat * 2) % PASTELS.length]).lerp(new Color('#fff'), 0.45))
    }
    this.fronts.setColorAt(0, c)
    // One look at where all of an instanced mesh is would only be right for a moment.
    for (const o of r.children) { o.frustumCulled = false; o.raycast = () => {}; o.matrixAutoUpdate = false; o.updateMatrix() }
  }

  /** Moves the tables on to `now` by the clock of the server. Returns whether that can be seen, so the picture has to be drawn again. */
  update(now: number | null, cam: PerspectiveCamera): boolean {
    const { quality } = options, wanted = options.others && quality !== 'low'
    if (wanted && !this.asked) { this.asked = true; this.load().then(m => { this.matches = m }, e => console.warn('background tables', e)) }
    if (!wanted || now === null || !this.matches?.length) { const was = this.root.visible; this.root.visible = false; this.shown = []; this.tick = NaN; return was }
    const { tables, rate } = EFFORT[quality], tick = Math.floor(now / 1000 * rate), effort = `${quality} ${options.calm}`
    if (tick === this.tick && effort === this.effort) return false
    if (!this.built) this.build()
    let changed = false
    if (effort !== this.effort || !this.root.visible) {
      this.effort = effort; this.root.visible = changed = true; this.shown = []
      this.still.geometry.setDrawRange(0, tables * this.each); this.shades.geometry.setDrawRange(0, tables * 6)
      for (const m of this.parts()) m.count = m.instanceMatrix.count / SITES.length * tables
    }
    this.tick = tick; const view = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)), dirty: number[] = []
    for (let t = 0; t < tables; t++) {
      // What nobody sees is left as it was. It catches up as soon as it comes into view.
      if (!view.intersectsSphere(this.bounds[t])) continue
      const list = this.matches!, s = showing(list, t, SITES.length, tick * 1000 / rate); if (!s) continue
      const m = list[s.match], moving = !options.calm && Player.busy(m, s), key = `${s.match} ${s.phase} ${s.phase === 'play' ? movesBy(m.moves, s.t) : ''} ${moving ? tick : ''}`
      if (this.shown[t] === key) continue
      this.shown[t] = key; if (this.players[t]?.match !== m) this.players[t] = { match: m, player: new Player(m) }
      this.draw(t, m, this.players[t].player.at(s, options.calm)); dirty.push(t)
    }
    for (const m of dirty.length ? this.parts() : []) for (const a of m === this.fronts ? [m.instanceMatrix, m.instanceColor!] : [m.instanceMatrix]) {
      // Only what belongs to these tables goes to the graphics card.
      const per = a.array.length / SITES.length; for (const t of dirty) a.addUpdateRange(t * per, per); a.needsUpdate = true
    }
    return changed || dirty.length > 0
  }
  private parts() { return [this.fronts, this.backs, this.stacks, this.limbs, this.balls, this.masks] }

  private draw(t: number, m: Match, s: Scenery) {
    const place = this.places[t], one = v(1, 1, 1), at = new Matrix4(), none = new Matrix4().makeScale(0, 0, 0), color = new Color(), cards = m.decks.flat()
    // Whatever is on its way is not in a pile.
    const tops = new Map<string, { card: number; n: number; p: Vector3; q: Quaternion }>(), loose: [number, Pose][] = []
    for (const [card, pose] of s.cards) {
      const x = Math.abs(pose.p.x), z = Math.abs(pose.p.z), pile = [DECK, DISCARD].findIndex(q => Math.abs(q.x - x) + Math.abs(q.z - z) < 1e-4)
      if (pile < 0) { loose.push([card, pose]); continue }
      const key = `${pile} ${pose.p.z < 0}`, top = tops.get(key); if (!top || pose.p.y > top.p.y) tops.set(key, { card, n: (top?.n ?? 0) + 1, ...pose }); else top.n++
    }
    let i = 0, k = 0
    const card = (n: number, p: Vector3, q: Quaternion) => {
      if (i >= CARDS) return
      at.compose(p, q, one).premultiply(place); const slot = t * CARDS + i++; this.fronts.setMatrixAt(slot, at); this.backs.setMatrixAt(slot, at); this.fronts.setColorAt(slot, color.set(tint(m.names[cards[n]])))
    }
    for (const [n, p] of loose) card(n, p.p, p.q)
    for (const [key, top] of tops) {
      const seat = top.p.z < 0 ? 1 : 0, apart = key.startsWith('0') ? s.riffle[seat] : 0
      for (const side of apart ? [-1, 1] : [0]) {
        const p = top.p.clone(), high = side ? top.p.y / 2 : top.p.y; p.x += side * apart; p.y = high; card(top.card, p, side ? top.q.clone().multiply(about(Z, side * apart * 0.4)) : top.q)
        if (k < 6) { const h = Math.max(0.002, high - 0.018); at.compose(v(p.x, 0.014 + h / 2, p.z), seatTurn[seat], v(1, h, 1)).premultiply(place); this.stacks.setMatrixAt(t * 6 + k++, at) }
      }
    }
    while (i < CARDS) { const slot = t * CARDS + i++; this.fronts.setMatrixAt(slot, none); this.backs.setMatrixAt(slot, none) }
    while (k < 6) this.stacks.setMatrixAt(t * 6 + k++, none)
    s.bodies.forEach((b, seat) => {
      const turn = seatTurn[seat]; let ball = t * 10 + seat * 5, limb = t * 8 + seat * 4
      const round = (p: Vector3, r: number) => this.balls.setMatrixAt(ball++, at.makeScale(r, r, r).setPosition(p).premultiply(place)), rod = (a: Vector3, c: Vector3) => this.limbs.setMatrixAt(limb++, between(a, c, LIMB).premultiply(place))
      const head = HEAD.clone().applyQuaternion(turn); round(head, 0.33)
      this.masks.setMatrixAt(t * 2 + seat, at.compose(head, turn.clone().multiply(about(Y, b.yaw + Math.PI)).multiply(about(X, -b.pitch)), one).premultiply(place))
      for (const [side, hand] of [[-1, b.left], [1, b.right]] as const) {
        const from = v(side * 0.27, CHEST.y, CHEST.z).applyQuaternion(turn), d = hand.clone().sub(from), slack = Math.sqrt(Math.max(0.01, 0.75 ** 2 - (d.length() / 2) ** 2))
        const elbow = from.clone().addScaledVector(d, 0.5).add(v(side * 0.75, -0.5, 0.2).normalize().multiplyScalar(slack).applyQuaternion(turn))
        rod(from, elbow); rod(elbow, hand); round(elbow, LIMB); round(hand, 0.115)
      }
    })
  }
}
/** The matches, which are only loaded once somebody wants to see them. */
export async function loadMatches(): Promise<Match[]> { return (await import('./matches.ts')).matches }
