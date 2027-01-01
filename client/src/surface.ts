import type { PerspectiveCamera, Scene, WebGLRenderer } from 'three'
import type { Seat, TableLayout } from '../../shared/layout.ts'
import type { Gaze } from '../../shared/types.ts'
import type { FlyCamera, SeatCamera } from './camera.ts'
import type { Dice } from './dice.ts'
import type { Figures } from './figures.ts'
import type { Music } from './music.ts'
import type { TableRoom } from './shell/room.ts'
import type { Speech } from './speech.ts'
import type { Voice } from './voice.ts'

/** Platform services handed by `TableShell` to whichever mode surface is mounted on the table. */
export interface SurfaceHost<R extends TableRoom = TableRoom> {
  readonly gl: WebGLRenderer
  readonly scene: Scene
  readonly canvas: HTMLCanvasElement
  readonly layout: TableLayout
  readonly seats: readonly Seat[]
  readonly camera: SeatCamera | FlyCamera
  readonly fly: FlyCamera | null
  readonly me: number
  readonly head: number | null
  readonly watching: boolean
  readonly room: R
  readonly figures: Figures
  readonly dice: Dice
  readonly voice: Voice
  readonly speech: Speech
  readonly music: Music
  readonly gazes: Map<number, Gaze>
  redraw(): void
  look(): void
}

/** A pluggable 3D tabletop surface (e.g. card table or TTRPG battlemap) mounted inside `TableShell`. */
export interface TableSurface {
  readonly mode: string
  /** Runs every animation frame before checking whether a WebGL draw is needed (e.g. reaching hands). */
  beforeFrame?(dt: number, now: number): void
  /** Whether the surface has pending visual state that requires a render frame. */
  wantsRender?(): boolean
  /** Runs after camera movement on a rendered frame. */
  onCameraMoved?(flying: boolean): void
  /** Advances surface animations on a rendered frame; returns true if another frame is needed. */
  update(dt: number, now: number): boolean
  /** Runs right before `room.draw` (e.g. billboard sprites, close-up overlays). */
  beforeDraw?(): void
  /** Runs right after `room.draw` (e.g. projected HTML controls). */
  afterDraw?(): void
  /** Optional low-cost background update when the main table is idle; returns true to trigger a draw. */
  idleDraw?(now: number, cam: PerspectiveCamera): boolean
  /** Optional camera override (e.g. Action Cam) used when rendering the scene. */
  renderCamera?(): PerspectiveCamera
  /** Optional hand card count per seat for avatar hand posing (0 for modes without hands). */
  handSize?(seat: number): number
  /** Optional extra diagnostic token appended to the `?fps` readout. */
  fpsExtra?(): string
  onResize?(): void
  onOptionsChanged?(): void
  dispose(): void
}
