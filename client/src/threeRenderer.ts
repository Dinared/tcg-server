import { PCFShadowMap, type PerspectiveCamera, Plane, Quaternion, Raycaster, Vector2, Vector3, WebGLRenderer } from 'three'
import type { BattleAction, BattlePlace } from '../../shared/battle.ts'
import { CARD_H, CARD_T, type Seat, toTable } from '../../shared/layout.ts'
import type { ActionCue, Arrow, RoomInfo } from '../../shared/messages.ts'
import { asideOf, vitalsOf } from '../../shared/ours.ts'
import { WATCHERS } from '../../shared/messages.ts'
import type { CardView, Gaze, RollResult } from '../../shared/types.ts'
import { HAND, seatOf, SHARED, TABLE } from '../../shared/zones.ts'
import { ActionCam, type CardPose } from './actionCam.ts'
import { animate } from './battle/animations.ts'
import { Playback } from './battle/playback.ts'
import { Stage } from './battle/stage.ts'
import type { Cast } from './battle/types.ts'
import { Background, loadMatches } from './background.ts'
import { Bumps } from './bumps.ts'
import { FlyCamera, SeatCamera, type View } from './camera.ts'
import { CardTable } from './cards.ts'
import { CardSprites } from './cardSprites.ts'
import { dayAt, hourNow } from './daytime.ts'
import { Dice } from './dice.ts'
import { AURAS, Effects } from './effects.ts'
import { Figures } from './figures.ts'
import { Holograms } from './holograms.ts'
import { Marks } from './marks.ts'
import { loadModels } from './models.ts'
import { detailed, options } from './options.ts'
import { loadPicture } from './pictures.ts'
import { rendererName, Resolution } from './resolution.ts'
import { Room } from './room.ts'
import { loadSurroundings } from './surroundings.ts'
import type {
  ActionPanelState, FigureSpec, ListenerPose, MatSpec, PickedCard, Point2, PointerSurface,
  RendererCallbacks, ScreenPoint, SyncOptions, TableRenderer, TableRendererInit, Vec3,
} from './tableRenderer.ts'
import { loadTexture, paint } from './textures.ts'
import { setGrain } from './wood.ts'

const UP = new Vector3(0, 1, 0)
const toVec3 = (v: Vector3): Vec3 => [v.x, v.y, v.z]

let modelsPromise: Promise<void> | null = null
export function preloadThree(): Promise<void> {
  return (modelsPromise ??= loadModels())
}

export async function createThreeRenderer(init: TableRendererInit): Promise<TableRenderer> {
  const back = await loadTexture(init.info.back).catch(() => paint(315, 440, g => { g.fillStyle = '#5b2333'; g.fillRect(0, 0, 315, 440) }))
  await preloadThree()
  return new ThreeTableRenderer(init, back)
}

const NOOP_CALLBACKS: RendererCallbacks = {
  onBump: () => {},
  onRollDone: () => {},
  onShotChange: () => {},
  onAfterDraw: () => {},
  onCameraMoved: () => {},
  onFps: () => {},
  isShotEligible: () => false,
  talkLevel: () => 0,
  clockNow: () => Date.now(),
}

export class ThreeTableRenderer implements TableRenderer {
  private gl: WebGLRenderer
  private canvas: HTMLCanvasElement
  private info: RoomInfo
  private seats: Seat[]
  private me: number
  private watching: boolean
  private faced: boolean
  private fly: FlyCamera | null
  private camera: View
  private room: Room
  private figures: Figures
  private cardTable: CardTable
  private effects: Effects
  private lit = new Map<string, string>()
  private resolution = new Resolution()
  private sprites: CardSprites
  private holograms: Holograms
  private others: Background
  private dice: Dice
  private marks: Marks
  private shot: ActionCam
  private stage: Stage
  private playback: Playback
  private bumps: Bumps
  private raycaster = new Raycaster()
  private mouse = new Vector2()
  private mouthScratch = new Vector3()
  private pictures = new Map<string, Promise<ImageBitmap | null>>()
  private gazes = new Map<number, Gaze>()
  private laid = ''
  private round = 0
  private linked = true
  private awake = true
  private rendered = false
  private last = performance.now()
  private speed: { frames: number; work: number; since: number; renderer: string } | null
  private callbacks: RendererCallbacks = NOOP_CALLBACKS
  private daylightTimer: ReturnType<typeof setInterval>
  private raf = 0
  private disposed = false

  constructor(init: TableRendererInit, back: Awaited<ReturnType<typeof loadTexture>>) {
    const { canvas, info, seats, me, head, showFps } = init
    this.canvas = canvas
    this.info = info
    this.seats = seats
    this.me = me
    this.watching = me < 0
    this.faced = !this.watching || head !== null

    this.gl = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.gl.shadowMap.enabled = true
    this.gl.shadowMap.type = PCFShadowMap

    this.fly = this.watching ? new FlyCamera(Math.max(0, (head ?? 0) - WATCHERS)) : null
    this.camera = this.fly ?? new SeatCamera(seats[me])
    this.room = new Room(info.zones, info.ours?.slots)
    this.figures = new Figures(this.room.scene, seats, me)
    this.cardTable = new CardTable(this.room.scene, seats, me, this.camera.cam, back, 6000, info, s => this.figures.hold(s))
    this.effects = new Effects(this.room.scene, this.cardTable.cards)

    loadTexture(new URL('./wood.jpg', import.meta.url).href, undefined, detailed() ? 0 : 512)
      .then(t => { setGrain(t); this.redraw() }, e => console.warn('wood', e))
    loadSurroundings()
      .then(m => { this.room.surround(m); this.redraw() }, e => console.warn('surroundings', e))
    const daylight = () => { this.room.time = dayAt(hourNow()); this.redraw() }
    daylight()
    this.daylightTimer = setInterval(daylight, 60_000)

    this.sprites = new CardSprites(this.room.scene, () => this.redraw())
    this.holograms = new Holograms(
      this.room.scene,
      this.cardTable.cards,
      info.ours?.holograms?.stay ?? [],
      () => this.redraw(),
      undefined,
      v => vitalsOf(info.ours, v),
      info.ours?.vitals?.unit,
      f => options.sprites && this.sprites.ready(f),
      { home: this.watching ? null : seats[me].yaw, of: holder => seats[holder]?.yaw },
      (v, own) => asideOf(info.ours, seats[v.holder], v, own),
    )
    this.cardTable.paperOf = id => (this.holograms.noted(id) ? this.holograms.reader : null)
    this.others = new Background(this.room.scene, loadMatches)
    this.dice = new Dice(this.room.scene, (r, seat, text) => this.callbacks.onRollDone(r, seat, text))
    this.marks = new Marks(this.room.scene)

    this.shot = new ActionCam({
      base: this.camera.cam,
      eligible: () => this.callbacks.isShotEligible() && !this.watching && this.camera.ready,
      pose: id => {
        const c = this.cardTable.cards.get(id)
        return c && c.view.faceUp && !!c.view.front && c.view.zone !== HAND ? c.now : null
      },
    })
    this.stage = new Stage(this.room.scene, this.effects)
    this.playback = new Playback({
      stage: this.stage,
      camera: this.shot,
      cast: action => this.castOf(action),
      pretend: (id, pose, front) => this.cardTable.pretend(id, pose, front),
      live: id => this.cardTable.cards.get(id)?.now ?? null,
      gone: id => this.cardTable.cards.get(id)?.view.zone !== TABLE,
      animate,
    })
    this.bumps = new Bumps((seat, hard) => this.callbacks.onBump(seat, hard))
    this.speed = showFps ? { frames: 0, work: 0, since: this.last, renderer: rendererName(this.gl.getContext()) } : null
    this.applyOptions()
  }

  private drawSprites() {
    this.sprites.update({
      cards: this.linked ? this.cardTable.drawn() : [],
      eye: this.shot.view.position,
      reader: options.holograms ? this.holograms.reader : undefined,
      only: this.shot.active && this.shot.animated ? this.playback.participants : null,
      hidden: !this.linked || !options.sprites || (this.shot.active && !this.shot.animated),
      pointed: this.cardTable.dragged.keys().next().value ?? this.cardTable.pointed,
    })
  }

  private seatAt(i: number) { return this.seats[i] ?? this.seats[0] }

  private poseOf(place: BattlePlace): CardPose {
    if (place.at === 'card') {
      const seat = this.seatAt(place.seat), live = this.cardTable.cards.get(place.id)
      return {
        p: new Vector3(place.x, live?.view.zone === TABLE ? live.y : CARD_T / 2 + 0.004, place.z),
        q: new Quaternion().setFromAxisAngle(UP, seat.yaw - place.turn * Math.PI / 2),
        s: 1,
      }
    }
    const owner = seatOf(place.zone, place.seat), seat = this.seatAt(owner === SHARED ? this.me : place.seat)
    const at = place.zone !== HAND && this.cardTable.hasZone(place.zone) ? this.cardTable.spot(owner, place.zone) : toTable(seat, 0, 1.55)
    return { p: new Vector3(at.x, CARD_T / 2 + 0.004, at.z), q: new Quaternion().setFromAxisAngle(UP, seat.yaw), s: 1 }
  }

  private castOf(action: BattleAction): Cast | null {
    if (action.source.at === 'card' && !action.source.front.url) return null
    const known = new Map<string, CardPose>()
    const at = (place: BattlePlace) => {
      const k = JSON.stringify(place)
      let p = known.get(k)
      if (!p) known.set(k, p = this.poseOf(place))
      return p
    }
    return { action, source: at(action.source), at, calm: options.calm }
  }

  private aimRay(x: number, y: number) {
    this.mouse.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2)
    this.raycaster.setFromCamera(this.mouse, this.camera.cam)
    this.raycaster.far = this.room.reach(this.raycaster.ray)
  }

  private picture(url: string) {
    let p = this.pictures.get(url)
    if (!p) this.pictures.set(url, p = loadPicture(url, undefined, undefined, detailed() ? 0 : 1220).catch(() => null))
    return p
  }

  // Card state and queries
  card(id: string): CardView | undefined { return this.cardTable.cards.get(id)?.view }
  *cards(): Iterable<CardView> { for (const c of this.cardTable.cards.values()) yield c.view }
  cardPosition(id: string): Vec3 | null { const c = this.cardTable.cards.get(id); return c ? toVec3(c.now.p) : null }
  cardScreenBox(id: string) { const c = this.cardTable.cards.get(id); return c ? this.cardTable.onScreen(c) : null }
  cardScreenPoint(id: string): ScreenPoint | null {
    const c = this.cardTable.cards.get(id); if (!c) return null
    const p = c.now.p.clone().project(this.camera.cam)
    return { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight, visible: p.z < 1 }
  }
  scriptAnchor(id: string, isGridZone: boolean): ScreenPoint | null {
    const c = this.cardTable.cards.get(id); if (!c) return null
    const p = c.now.p.clone(), k = this.seats[this.me]?.yaw ? 1 : -1
    if (!isGridZone) { const at = this.cardTable.spot(c.view.holder, c.view.zone); p.x = at.x; p.z = at.z }
    p.z += k * CARD_H / 2
    p.project(this.camera.cam)
    return { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight, visible: p.z < 1 }
  }
  cardsInRect(x0: number, y0: number, x1: number, y1: number, filter: (view: CardView) => boolean): string[] {
    const [loX, hiX] = x0 <= x1 ? [x0, x1] : [x1, x0]
    const [loY, hiY] = y0 <= y1 ? [y0, y1] : [y1, y0]
    const q = new Vector3(), out: string[] = []
    for (const c of this.cardTable.cards.values()) if (filter(c.view)) {
      q.copy(c.now.p).project(this.camera.cam)
      const x = (q.x + 1) / 2 * innerWidth, y = (1 - q.y) / 2 * innerHeight
      if (q.z < 1 && x > loX && x < hiX && y > loY && y < hiY) out.push(c.view.id)
    }
    return out
  }
  get selected(): ReadonlySet<string> { return this.cardTable.selected }
  setSelected(ids: Iterable<string>) { this.cardTable.selected.clear(); for (const id of ids) this.cardTable.selected.add(id) }
  addSelected(id: string) { this.cardTable.selected.add(id) }
  deleteSelected(id: string) { this.cardTable.selected.delete(id) }
  clearSelected() { this.cardTable.selected.clear() }
  get focus(): string | null { return this.cardTable.focus }
  setFocus(id: string | null, nudge = true) {
    if (id === this.cardTable.focus) return
    const old = this.cardTable.focus
    this.cardTable.focus = id
    if (nudge) { this.cardTable.nudge(old); this.cardTable.nudge(id) }
    this.redraw()
  }
  setHovered(id: string | null) {
    if (id === this.cardTable.hovered) return
    const old = this.cardTable.hovered
    this.cardTable.hovered = id
    this.cardTable.nudge(old)
    this.cardTable.nudge(id)
  }
  setPointed(id: string | null) {
    if (id === this.cardTable.pointed) return
    this.cardTable.pointed = id
    this.redraw()
  }
  setHolding(holding: boolean) { this.cardTable.holding = holding }
  setDragged(positions: ReadonlyMap<string, Vec3> | null) {
    if (!positions) { this.cardTable.dragged = new Map(); return }
    const next = new Map<string, Vector3>()
    for (const [id, p] of positions) next.set(id, new Vector3(p[0], p[1], p[2]))
    this.cardTable.dragged = next
  }
  clearDragged(nudge = true) {
    const held = this.cardTable.dragged
    this.cardTable.dragged = new Map()
    if (nudge) for (const id of held.keys()) this.cardTable.nudge(id, 0.25)
    this.redraw()
  }
  hasDragged(id?: string): boolean { return id === undefined ? this.cardTable.dragged.size > 0 : this.cardTable.dragged.has(id) }
  syncCards(views: CardView[], opt: SyncOptions = {}) {
    this.cardTable.sync(views, opt)
    if (opt.instant) this.playback.stop()
    for (const { seat, p } of this.cardTable.touched) this.figures.touch(seat, p)
    this.holograms.sync(opt.played)
    this.redraw()
  }

  // Pointer raycasting and hand queries
  overHand(x: number, y: number, open: boolean): boolean {
    return this.cardTable.overHand(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2, open)
  }
  handArea(open: boolean) { return this.cardTable.handArea(open) }
  handBare(): boolean { return this.cardTable.handBare }
  handRest(): number { return this.cardTable.rest }
  handDropIndex(x: number, excludeIds: readonly string[]): number | 'top' {
    const ndcX = x / innerWidth * 2 - 1
    const row = [...this.cardTable.cards.values()]
      .filter(c => c.view.holder === this.me && c.view.zone === HAND && !excludeIds.includes(c.view.id))
      .sort((a, b) => a.view.index - b.view.index)
    const i = row.findIndex(c => c.now.p.clone().project(this.camera.cam).x > ndcX)
    return i < 0 ? 'top' : i
  }
  behindHand(at: Point2): boolean { return this.cardTable.behindHand(at) }
  pickCard(x: number, y: number, handOpen: boolean, skipDragged: boolean): PickedCard | null {
    this.aimRay(x, y)
    const c = (handOpen && this.cardTable.handAt(this.mouse.x)) || this.cardTable.pick(this.raycaster.ray, skipDragged ? q => this.cardTable.dragged.has(q.view.id) : undefined)
    return c ? { view: c.view, pos: toVec3(c.now.p), distance: c.now.p.distanceTo(this.raycaster.ray.origin) } : null
  }
  groundAt(x: number, y: number, height: number): Vec3 | null {
    this.aimRay(x, y)
    const p = this.raycaster.ray.intersectPlane(new Plane(UP, -height), new Vector3())
    return p ? toVec3(p) : null
  }
  underPointer(x: number, y: number): PointerSurface | null {
    this.aimRay(x, y)
    const to = this.cardTable.under(this.raycaster.ray)
    return to ? { p: toVec3(to.p), pile: to.pile } : null
  }
  pileAt(p: Point2): string | null { return this.cardTable.pileAt(p) }
  pickFigure(x: number, y: number, cardDistance: number): number | null {
    this.aimRay(x, y)
    const hit = this.raycaster.intersectObjects(this.figures.roots, true)[0]
    return hit && hit.distance < cardDistance ? (hit.object.userData.seat as number) : null
  }
  pickWatcherHead(x: number, y: number, hasCard: boolean): number | null {
    if (hasCard) return null
    this.aimRay(x, y)
    const hit = this.raycaster.intersectObjects(this.figures.heads, true)[0]
    const face = hit && this.raycaster.intersectObjects(this.figures.roots, true)[0]
    return hit && !(face && face.distance < hit.distance) ? (hit.object.userData.seat as number) : null
  }

  // Camera and gaze
  cameraLook(dx: number, dy: number) { this.camera.look(dx, dy) }
  cameraZoom(amount: number) { this.camera.zoom(amount) }
  cameraReset() { this.camera.reset() }
  cameraVisit(seat: Seat) { this.camera.visit(seat) }
  cameraBounce() { this.camera.bounce(); this.redraw() }
  cameraFlyKey(code: string, down: boolean): boolean { return this.fly ? this.fly.key(code, down) : false }
  cameraFlyFast(fast: boolean) { if (this.fly) this.fly.fast = fast }
  cameraFlyStop() { this.fly?.stop() }
  gaze(): Gaze { return this.camera.gaze() }

  // Marks, players, auras, dice, action cam and playback
  setMarks(arrows: Arrow[], color: (seat: number) => string, at: (id: string) => Point2 | null) {
    this.marks.set(arrows, color, at)
  }
  sketchMark(line: { from: Point2; to: Point2; color: string } | null) { this.marks.sketch(line) }
  async setPlayers(input: { figures: FigureSpec[]; seats: Seat[]; mats: (MatSpec | null)[]; views: CardView[] }): Promise<void> {
    const mine = ++this.round
    const [faces, mats] = await Promise.all([
      Promise.all(input.figures.map(f => this.picture(f.portraitUrl))),
      Promise.all(input.mats.map(m => (m?.pictureUrl ? this.picture(m.pictureUrl) : null))),
    ])
    if (mine !== this.round) return
    this.figures.seat(input.figures.map((f, i) => ({ seat: f.seat, label: f.label, color: f.color, look: f.portraitUrl, pic: faces[i] })))
    for (const f of input.figures) {
      if (f.seat >= WATCHERS) { const g = this.gazes.get(f.seat); if (g) this.figures.look(f.seat, g) }
      else if (!f.online) this.figures.look(f.seat, null)
    }
    const want = JSON.stringify(input.seats.map((s, i) => [s.index, input.mats[i]?.color ?? null, input.mats[i]?.pictureUrl ?? null]))
    if (want !== this.laid) {
      this.laid = want
      this.room.lay(input.seats, input.seats.map((_, i) => {
        const m = input.mats[i]
        return m ? { color: m.color, picture: mats[i] } : null
      }))
      if (this.cardTable.edge !== this.room.edge) { this.cardTable.edge = this.room.edge; this.cardTable.sync(input.views, { instant: true }) }
    }
    this.redraw()
  }
  setAuras(playable: Record<string, string>) {
    const now = options.auras ? playable : {}
    for (const id of this.lit.keys()) if (!(id in now)) { this.effects.aura(id, null); this.lit.delete(id) }
    for (const [id, type] of Object.entries(now)) if (this.lit.get(id) !== type) { this.effects.aura(id, (AURAS[type] ?? AURAS.plain).look); this.lit.set(id, type) }
    this.redraw()
  }
  setGaze(seat: number, gaze: Gaze) {
    if (seat >= WATCHERS) this.gazes.set(seat, gaze)
    this.figures.look(seat, gaze)
    this.redraw()
  }
  setReach(seat: number, at: [x: number, z: number] | null) { this.figures.reach(seat, at); this.redraw() }
  setMyReach(at: Vec3 | null) { this.figures.reachFor(at ? new Vector3(at[0], at[1], at[2]) : null) }
  resetFigures() { this.figures.letGo() }
  playRoll(result: RollResult, seat: number, text: string) { this.dice.play(result, seat, text); this.redraw() }
  get shotActive(): boolean { return this.shot.active }
  dismissShot(): boolean { const was = this.shot.active; this.playback.release(); return was }
  stopPlayback() { this.playback.stop() }
  offerActions(actions: BattleAction[], now: number) { this.playback.offer(actions, now) }
  offerCue(cue: ActionCue, now: number) { this.playback.cue(cue, now) }
  actionPanelState(width: number, height: number): ActionPanelState {
    return { cue: this.shot.shown, box: this.shot.box(width, height), compact: this.shot.animated && width < height }
  }

  // Spatial audio queries
  listenerPose(): ListenerPose {
    const p = this.camera.cam.position, e = this.camera.cam.matrixWorld.elements
    return { position: [p.x, p.y, p.z], forward: [-e[8], -e[9], -e[10]], up: [e[4], e[5], e[6]] }
  }
  mouthPosition(seat: number): Vec3 { return toVec3(this.figures.mouth(seat, this.mouthScratch)) }
  mouthDistance(seat: number): number { return this.figures.mouth(seat, this.mouthScratch).distanceTo(this.camera.cam.position) }

  // Lifecycle and frame control
  setConnected(linked: boolean) { this.linked = linked; this.redraw() }
  applyOptions() {
    this.resolution.configure(options.quality, devicePixelRatio)
    this.gl.setPixelRatio(this.resolution.ratio)
    this.room.shadows = options.quality !== 'low'
  }
  resize(width: number, height: number) {
    this.gl.setSize(width, height, false)
    this.camera.cam.aspect = width / height
    this.camera.cam.updateProjectionMatrix()
    this.redraw()
  }
  redraw() { this.awake = true }
  step(t: number, raiseGoal: number) {
    if (options.adaptive && this.rendered) this.resolution.sample(t - this.last)
    this.rendered = false
    const dt = Math.min(0.05, (t - this.last) / 1000)
    this.last = t
    if (this.figures.talk(s => this.callbacks.talkLevel(s))) this.awake = true
    const lifting = Math.abs(raiseGoal - this.cardTable.raise) > 0.002
    const elsewhere = this.others.update(this.callbacks.clockNow(), this.shot.view)
    if (this.awake || this.cardTable.dirty || lifting || this.speed || this.shot.active || this.playback.busy) {
      this.rendered = true
      if (this.gl.getPixelRatio() !== this.resolution.ratio) this.gl.setPixelRatio(this.resolution.ratio)
      const before = performance.now()
      this.cardTable.raise = lifting ? this.cardTable.raise + (raiseGoal - this.cardTable.raise) * (1 - Math.exp(-dt * 11)) : raiseGoal
      const flying = this.camera.update(dt)
      const face = this.faced ? this.figures.myFace(this.camera.gaze()) : null
      this.figures.mineAt = face
      if (face) this.bumps.update(t, face, this.figures.faces(), this.camera)
      if (flying) this.callbacks.onCameraMoved()
      const posing = this.figures.update(dt, s => this.cardTable.handSize(s), this.camera.cam.position, this.camera.gaze())
      const moving = this.cardTable.update(dt)
      const shining = this.holograms.update(dt, this.camera.cam.position, this.cardTable.dragged.keys().next().value ?? this.cardTable.pointed)
      const rolling = this.dice.update(dt)
      const glowing = this.effects.update(dt)
      this.shot.update(t)
      const playing = this.playback.update(t)
      const shooting = this.shot.update(t)
      if (this.cardTable.dirty) this.cardTable.write()
      if (this.cardTable.closeUp !== this.shot.active) {
        this.cardTable.closeUp = this.shot.active
        this.holograms.hidden = this.shot.active
        this.callbacks.onShotChange(this.shot.active)
        this.cardTable.update(0)
      }
      this.drawSprites()
      this.room.draw(this.gl, this.shot.view)
      this.callbacks.onAfterDraw()
      this.awake = flying || posing || moving || shining || rolling || glowing || lifting || shooting || playing
      if (this.speed) { this.speed.frames++; this.speed.work += performance.now() - before }
    } else if (elsewhere) {
      this.drawSprites()
      this.room.draw(this.gl, this.shot.view)
    }
    if (this.speed && t - this.speed.since > 1000) {
      this.callbacks.onFps(`${Math.round(this.speed.frames * 1000 / (t - this.speed.since))} fps · ${(this.speed.work / this.speed.frames).toFixed(1)} ms per frame · ${this.gl.info.render.calls} draws · ${this.cardTable.cards.size} cards · ${this.canvas.width}×${this.canvas.height} · ${this.speed.renderer}`)
      Object.assign(this.speed, { frames: 0, work: 0, since: t })
    }
  }
  start(callbacks: RendererCallbacks, frameTick: (t: number) => void) {
    this.callbacks = callbacks
    const loop = (t: number) => {
      if (this.disposed) return
      frameTick(t)
      this.raf = requestAnimationFrame(loop)
    }
    this.raf = requestAnimationFrame(loop)
  }
  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.raf)
    clearInterval(this.daylightTimer)
    this.gl.dispose()
  }
  devHandle() {
    return {
      gl: this.gl, cards: this.cardTable, camera: this.camera, figures: this.figures,
      holograms: this.holograms, room: this.room, others: this.others, dice: this.dice,
      marks: this.marks, shot: this.shot, playback: this.playback, redraw: () => this.redraw(),
    }
  }
}

/** Lightweight adapter wrapping a CardTable and PerspectiveCamera for unit tests such as test/drag.test.ts. */
export function createCardTableTestRenderer(o: { cards: CardTable; cam: PerspectiveCamera; seats: Seat[]; me: number }): TableRenderer {
  const { cards, cam, seats, me } = o
  const raycaster = new Raycaster(), mouse = new Vector2()
  const aim = (x: number, y: number) => {
    mouse.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2)
    raycaster.setFromCamera(mouse, cam)
    raycaster.far = 90
  }
  const noop = () => {}
  return {
    card: id => cards.cards.get(id)?.view,
    *cards() { for (const c of cards.cards.values()) yield c.view },
    cardPosition: id => { const c = cards.cards.get(id); return c ? toVec3(c.now.p) : null },
    cardScreenBox: id => { const c = cards.cards.get(id); return c ? cards.onScreen(c) : null },
    cardScreenPoint: id => {
      const c = cards.cards.get(id); if (!c) return null
      const p = c.now.p.clone().project(cam)
      return { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight, visible: p.z < 1 }
    },
    scriptAnchor: () => null,
    cardsInRect: (x0, y0, x1, y1, filter) => {
      const [loX, hiX] = x0 <= x1 ? [x0, x1] : [x1, x0], [loY, hiY] = y0 <= y1 ? [y0, y1] : [y1, y0], q = new Vector3(), out: string[] = []
      for (const c of cards.cards.values()) if (filter(c.view)) {
        q.copy(c.now.p).project(cam)
        const x = (q.x + 1) / 2 * innerWidth, y = (1 - q.y) / 2 * innerHeight
        if (q.z < 1 && x > loX && x < hiX && y > loY && y < hiY) out.push(c.view.id)
      }
      return out
    },
    get selected() { return cards.selected },
    setSelected: ids => { cards.selected.clear(); for (const id of ids) cards.selected.add(id) },
    addSelected: id => { cards.selected.add(id) },
    deleteSelected: id => { cards.selected.delete(id) },
    clearSelected: () => { cards.selected.clear() },
    get focus() { return cards.focus },
    setFocus: (id, nudge = true) => {
      if (id === cards.focus) return
      const old = cards.focus; cards.focus = id
      if (nudge) { cards.nudge(old); cards.nudge(id) }
    },
    setHovered: id => { if (id === cards.hovered) return; const old = cards.hovered; cards.hovered = id; cards.nudge(old); cards.nudge(id) },
    setPointed: id => { cards.pointed = id },
    setHolding: holding => { cards.holding = holding },
    setDragged: positions => {
      if (!positions) { cards.dragged = new Map(); return }
      const next = new Map<string, Vector3>()
      for (const [id, p] of positions) next.set(id, new Vector3(p[0], p[1], p[2]))
      cards.dragged = next
    },
    clearDragged: (nudge = true) => {
      const held = cards.dragged; cards.dragged = new Map()
      if (nudge) for (const id of held.keys()) cards.nudge(id, 0.25)
    },
    hasDragged: id => (id === undefined ? cards.dragged.size > 0 : cards.dragged.has(id)),
    syncCards: (views, opt) => cards.sync(views, opt),
    overHand: (x, y, open) => cards.overHand(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2, open),
    handArea: open => cards.handArea(open),
    handBare: () => cards.handBare,
    handRest: () => cards.rest,
    handDropIndex: (x, excludeIds) => {
      const ndcX = x / innerWidth * 2 - 1
      const row = [...cards.cards.values()].filter(c => c.view.holder === me && c.view.zone === HAND && !excludeIds.includes(c.view.id)).sort((a, b) => a.view.index - b.view.index)
      const i = row.findIndex(c => c.now.p.clone().project(cam).x > ndcX)
      return i < 0 ? 'top' : i
    },
    behindHand: at => cards.behindHand(at),
    pickCard: (x, y, handOpen, skipDragged) => {
      aim(x, y)
      const c = (handOpen && cards.handAt(mouse.x)) || cards.pick(raycaster.ray, skipDragged ? q => cards.dragged.has(q.view.id) : undefined)
      return c ? { view: c.view, pos: toVec3(c.now.p), distance: c.now.p.distanceTo(raycaster.ray.origin) } : null
    },
    groundAt: (x, y, height) => {
      aim(x, y)
      const p = raycaster.ray.intersectPlane(new Plane(UP, -height), new Vector3())
      return p ? toVec3(p) : null
    },
    underPointer: (x, y) => {
      aim(x, y)
      const to = cards.under(raycaster.ray)
      return to ? { p: toVec3(to.p), pile: to.pile } : null
    },
    pileAt: p => cards.pileAt(p),
    pickFigure: () => null,
    pickWatcherHead: () => null,
    cameraLook: noop,
    cameraZoom: noop,
    cameraReset: noop,
    cameraVisit: s => { void seats[s.index] },
    cameraBounce: noop,
    cameraFlyKey: () => false,
    cameraFlyFast: noop,
    cameraFlyStop: noop,
    gaze: () => ({ eye: [0, 0, 0], yaw: 0, pitch: 0 }),
    setMarks: noop,
    sketchMark: noop,
    setPlayers: async () => {},
    setAuras: noop,
    setGaze: noop,
    setReach: noop,
    setMyReach: noop,
    resetFigures: noop,
    playRoll: noop,
    shotActive: false,
    dismissShot: () => false,
    stopPlayback: noop,
    offerActions: noop,
    offerCue: noop,
    actionPanelState: () => ({ cue: null, box: null, compact: false }),
    listenerPose: () => ({ position: [0, 0, 0], forward: [0, 0, -1], up: [0, 1, 0] }),
    mouthPosition: () => [0, 0, 0],
    mouthDistance: () => 0,
    setConnected: noop,
    applyOptions: noop,
    resize: noop,
    redraw: noop,
    step: noop,
    start: noop,
    dispose: noop,
  }
}
