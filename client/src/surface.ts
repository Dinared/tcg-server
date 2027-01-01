import type { PerspectiveCamera, Scene } from 'three'
import type { Seat, TableLayout } from '../../shared/layout.ts'
import type { Dice } from './dice.ts'
import type { Figures } from './figures.ts'
import type { FlyCamera, SeatCamera } from './camera.ts'
import type { Music } from './music.ts'
import type { TableRoom } from './shell/room.ts'
import type { Speech } from './speech.ts'
import type { Voice } from './voice.ts'

/** Platform services handed by `TableShell` to whichever mode surface is mounted on the table. */
export interface SurfaceHost {
  readonly scene: Scene
  readonly canvas: HTMLCanvasElement
  readonly layout: TableLayout
  readonly seats: readonly Seat[]
  readonly camera: SeatCamera | FlyCamera
  readonly me: number
  readonly watching: boolean
  readonly room: TableRoom
  readonly figures: Figures
  readonly dice: Dice
  readonly voice: Voice
  readonly speech: Speech
  readonly music: Music
  redraw(): void
}

/** A pluggable 3D tabletop surface (e.g. card table or TTRPG battlemap) mounted inside `TableShell`. */
export interface TableSurface {
  readonly mode: string
  /** Advances surface animations and returns true if another frame should be rendered. */
  update(dt: number, now: number): boolean
  /** Optional camera override (e.g. Action Cam) used when rendering the scene. */
  renderCamera?(): PerspectiveCamera
  /** Optional hand card count per seat for avatar hand posing (0 for modes without hands). */
  handSize?(seat: number): number
  onResize?(): void
  onOptionsChanged?(): void
  dispose(): void
}
