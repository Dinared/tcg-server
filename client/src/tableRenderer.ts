import type { BattleAction } from '../../shared/battle.ts'
import type { Box, Seat } from '../../shared/layout.ts'
import type { ActionCue, Arrow, RoomInfo } from '../../shared/messages.ts'
import type { CardView, Gaze, RollResult } from '../../shared/types.ts'

export type Vec3 = readonly [x: number, y: number, z: number]
export type Point2 = { x: number; z: number }
export type ScreenPoint = { x: number; y: number; visible: boolean }
export type ListenerPose = { position: Vec3; forward: Vec3; up: Vec3 }
export type PickedCard = { view: CardView; pos: Vec3; distance: number }
export type PointerSurface = { p: Vec3; pile: string | null }
export type FigureSpec = { seat: number; label: string; color: string; portraitUrl: string; online: boolean }
export type MatSpec = { color: string; pictureUrl: string | null }
export type ActionPanelState = { cue: ActionCue | null; box: Box | null; compact: boolean }
export type SyncOptions = { shuffled?: string; instant?: boolean; moves?: [string, string][]; played?: string[] }

export interface RendererCallbacks {
  onBump(seat: number, hard: boolean): void
  onRollDone(result: RollResult, seat: number, text: string): void
  onShotChange(active: boolean): void
  onAfterDraw(): void
  onCameraMoved(): void
  onFps(text: string): void
  isShotEligible(): boolean
  talkLevel(seat: number): number
  clockNow(): number | null
}

export interface TableRendererInit {
  canvas: HTMLCanvasElement
  info: RoomInfo
  seats: Seat[]
  me: number
  head: number | null
  showFps: boolean
}

export interface RendererLoader {
  preload(): Promise<void>
  create(init: TableRendererInit): Promise<TableRenderer>
}

/**
 * Seam between game/UI orchestration and 3D tabletop rendering.
 * Implemented by ThreeTableRenderer in the browser and NativeTableRenderer in Rust/CEF.
 */
export interface TableRenderer {
  // Card state and queries
  card(id: string): CardView | undefined
  cards(): Iterable<CardView>
  cardPosition(id: string): Vec3 | null
  cardScreenBox(id: string): Box | null
  cardScreenPoint(id: string): ScreenPoint | null
  scriptAnchor(id: string, isGridZone: boolean): ScreenPoint | null
  cardsInRect(x0: number, y0: number, x1: number, y1: number, filter: (view: CardView) => boolean): string[]
  readonly selected: ReadonlySet<string>
  setSelected(ids: Iterable<string>): void
  addSelected(id: string): void
  deleteSelected(id: string): void
  clearSelected(): void
  readonly focus: string | null
  setFocus(id: string | null, nudge?: boolean): void
  setHovered(id: string | null): void
  setPointed(id: string | null): void
  setHolding(holding: boolean): void
  setDragged(positions: ReadonlyMap<string, Vec3> | null): void
  clearDragged(nudge?: boolean): void
  hasDragged(id?: string): boolean
  syncCards(views: CardView[], opt?: SyncOptions): void

  // Pointer raycasting and hand queries (screen pixels)
  overHand(x: number, y: number, open: boolean): boolean
  handArea(open: boolean): { half: number; top: number }
  handBare(): boolean
  handRest(): number
  handDropIndex(x: number, excludeIds: readonly string[]): number | 'top'
  behindHand(at: Point2): boolean
  pickCard(x: number, y: number, handOpen: boolean, skipDragged: boolean): PickedCard | null
  groundAt(x: number, y: number, height: number): Vec3 | null
  underPointer(x: number, y: number): PointerSurface | null
  pileAt(p: Point2): string | null
  pickFigure(x: number, y: number, cardDistance: number): number | null
  pickWatcherHead(x: number, y: number, hasCard: boolean): number | null

  // Camera and gaze
  cameraLook(dx: number, dy: number): void
  cameraZoom(amount: number): void
  cameraReset(): void
  cameraVisit(seat: Seat): void
  cameraBounce(): void
  cameraFlyKey(code: string, down: boolean): boolean
  cameraFlyFast(fast: boolean): void
  cameraFlyStop(): void
  gaze(): Gaze

  // Marks, players, auras, dice, action cam and playback
  setMarks(arrows: Arrow[], color: (seat: number) => string, at: (id: string) => Point2 | null): void
  sketchMark(line: { from: Point2; to: Point2; color: string } | null): void
  setPlayers(input: { figures: FigureSpec[]; seats: Seat[]; mats: (MatSpec | null)[]; views: CardView[] }): Promise<void>
  setAuras(playable: Record<string, string>): void
  setGaze(seat: number, gaze: Gaze): void
  setReach(seat: number, at: [x: number, z: number] | null): void
  setMyReach(at: Vec3 | null): void
  resetFigures(): void
  playRoll(result: RollResult, seat: number, text: string): void
  readonly shotActive: boolean
  dismissShot(): boolean
  stopPlayback(): void
  offerActions(actions: BattleAction[], now: number): void
  offerCue(cue: ActionCue, now: number): void
  actionPanelState(width: number, height: number): ActionPanelState

  // Spatial audio queries
  listenerPose(): ListenerPose
  mouthPosition(seat: number): Vec3
  mouthDistance(seat: number): number

  // Lifecycle and frame control
  setConnected(linked: boolean): void
  applyOptions(): void
  resize(width: number, height: number): void
  redraw(): void
  step(t: number, raiseGoal: number): void
  start(callbacks: RendererCallbacks, frameTick: (t: number) => void): void
  dispose(): void
  devHandle?(): Record<string, unknown>
}
