import { CylinderGeometry, Mesh, MeshLambertMaterial, PlaneGeometry } from 'three'
import type { SurfaceHost, TableSurface } from '../../surface.ts'

export interface SandboxTokenView { id: string; name: string; x: number; z: number; color?: string }

/** Minimal non-card 3D surface: mounts a central shared board and movable token discs onto `TableShell`. */
export function mountSandboxSurface(host: SurfaceHost, boardW = 10, boardD = 6): TableSurface & { sync(tokens: readonly SandboxTokenView[]): void } {
  const { room, layout, redraw } = host
  room.layTable(layout.bounds([]))
  const board = new Mesh(new PlaneGeometry(boardW, boardD), new MeshLambertMaterial({ color: '#39414a' }))
  board.rotation.x = -Math.PI / 2; board.position.y = 0.004; board.receiveShadow = true
  room.surface.add(board)

  const tokenGeo = new CylinderGeometry(0.32, 0.34, 0.14, 24)
  const meshes = new Map<string, Mesh>()

  return {
    mode: 'sandbox',
    update: () => false,
    sync(tokens) {
      const keep = new Set(tokens.map(t => t.id))
      for (const [id, mesh] of meshes) if (!keep.has(id)) {
        mesh.removeFromParent()
        ;(mesh.material as MeshLambertMaterial).dispose()
        meshes.delete(id)
      }
      for (const t of tokens) {
        let mesh = meshes.get(t.id)
        if (!mesh) {
          mesh = new Mesh(tokenGeo, new MeshLambertMaterial({ color: t.color ?? '#d97745' }))
          mesh.castShadow = mesh.receiveShadow = true
          room.surface.add(mesh)
          meshes.set(t.id, mesh)
        }
        mesh.position.set(t.x, 0.08, t.z)
      }
      redraw()
    },
    dispose() {
      room.clearSurface()
      tokenGeo.dispose()
      meshes.clear()
    },
  }
}
