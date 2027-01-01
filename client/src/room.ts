import { Mesh, PlaneGeometry } from 'three'
import { type Seat, tableTop } from '../../shared/layout.ts'
import type { Slot } from '../../shared/ours.ts'
import type { Zone } from '../../shared/zones.ts'
import { cloth, clothGeometry } from './cloth.ts'
import { type MatInfo, matTop, SHARED_SIZE, sharedTop } from './mat.ts'
import { TableRoom } from './shell/room.ts'

export { TableRoom }

/** Card-table room: builds on the genre-agnostic `TableRoom` and lays opposing cloth playmats and shared zones on its surface. */
export class Room extends TableRoom {
  private zones: Zone[]; private shared: Zone[]; private slots: Slot[]
  /** The right edge of the mats; shared zones lie beyond it. */
  edge = 0
  constructor(zones: Zone[], slots: Slot[] = []) {
    super()
    this.slots = slots
    this.zones = zones.filter(z => !z.shared); this.shared = zones.filter(z => z.shared)
  }
  /** Lays the table and card mats for the players who are here now. */
  lay(seats: Seat[], mats: (MatInfo | null)[]) {
    const bounds = tableTop(seats.map(q => q.index), this.shared)
    this.edge = bounds.mats
    this.layTable(bounds)
    this.clearSurface()
    for (const z of this.shared) {
      const m = new Mesh(new PlaneGeometry(...SHARED_SIZE), sharedTop(z))
      m.position.set(this.edge + z.x, -0.028, z.z); m.rotation.x = -Math.PI / 2; m.receiveShadow = true; this.surface.add(m)
    }
    for (const q of seats) {
      const mat = new Mesh(clothGeometry(), cloth(matTop(q.index, mats[q.index], this.zones, this.slots), mats[q.index]?.color))
      mat.position.set(q.x, 0, q.z); mat.rotation.y = q.yaw; mat.receiveShadow = true; this.surface.add(mat)
    }
  }
}
