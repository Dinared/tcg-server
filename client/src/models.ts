import { BufferAttribute, type BufferGeometry, Color, Matrix4, type Mesh, type Object3D, PlaneGeometry, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

/** The models that tools/models builds in Blender. Each file holds named parts, whose materials are only names. */
const FILES = [
  new URL('./models/arm.glb', import.meta.url), new URL('./models/chair.glb', import.meta.url), new URL('./models/crowd.glb', import.meta.url), new URL('./models/hand.glb', import.meta.url), new URL('./models/head.glb', import.meta.url),
  new URL('./models/leg.glb', import.meta.url), new URL('./models/table_apron.glb', import.meta.url), new URL('./models/table_edge.glb', import.meta.url), new URL('./models/table_leg.glb', import.meta.url), new URL('./models/torso.glb', import.meta.url),
]
type Paint = 'skin' | 'joint' | 'wood' | 'chair' | 'cushion' | 'cord' | 'paper' | 'metal' | 'shoe' | 'face'
export const COLORS: Record<Paint, string> = { skin: '#f3ead6', joint: '#c9b48f', wood: '#7d4e2e', chair: '#7d4e2e', cushion: '#8a4038', cord: '#b5463c', paper: '#d9d2c0', metal: '#b08d4f', shoe: '#4a3a30', face: '#fbf8f0' }
const parts = new Map<string, { paint: Paint; geometry: BufferGeometry }[]>()

async function read(file: ArrayBuffer) {
  const { scene } = await new GLTFLoader().parseAsync(file, '')
  for (const o of scene.children) {
    const all: { paint: Paint; geometry: BufferGeometry }[] = []
    o.traverse((m: Object3D) => { if ((m as Mesh).isMesh) all.push({ paint: ((m as Mesh).material as { name: string }).name as Paint, geometry: (m as Mesh).geometry }) })
    parts.set(o.name, all)
  }
}
let loading: Promise<void> | null = null
/** Gets all models, once. Everything below needs them. */
export function loadModels(get = async (url: URL): Promise<ArrayBuffer> => { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} for ${url.pathname}`); return r.arrayBuffer() }): Promise<void> {
  return loading ??= Promise.all(FILES.map(async f => read(await get(f)))).then(() => {}, e => { loading = null; throw e })
}

/** The middle of the cushion in the model of the chair, where its button is. */
export const CUSHION = new Vector3(0, 1.31, -0.0575)
export interface Placed { part: string; at?: Matrix4; /** Other colours than usual. */ colors?: Partial<Record<Paint, string>>; /** Only what is made of this. */ only?: Paint; /** How much longer the picture on it gets along the grain. */ grain?: number; /** A piece of the rim: the picture on it goes on from the top, as if the rim were bent up flat. */ rim?: 'edge' | 'corner' }
/** Parts in their places as one mesh, with their colours in its corners, so that it takes one draw call. With `textured` it keeps the places for a picture. Then the colours are left to the material, and only shade it, unless it is `tinted` as well. */
export function assemble(list: Placed[], textured = false, tinted = !textured): BufferGeometry {
  return mergeGeometries(list.flatMap(({ part, at, colors, only, grain = 1, rim }) => {
    const found = parts.get(part); if (!found) throw new Error(`There is no model ${part}`)
    return found.filter(p => !only || p.paint === only).map(({ paint, geometry }) => {
      const g = geometry.clone(), shade = geometry.attributes.color, uv = geometry.attributes.uv, n = shade.count, c = new Color(!tinted ? '#fff' : colors?.[paint] ?? COLORS[paint]), rgb = new Float32Array(n * 3)
      for (let i = 0; i < n; i++) { const s = shade.getX(i); rgb[i * 3] = c.r * s; rgb[i * 3 + 1] = c.g * s; rgb[i * 3 + 2] = c.b * s }
      g.setAttribute('color', new BufferAttribute(rgb, 3))
      if (textured) { const to = new Float32Array(n * 2); for (let i = 0; i < n; i++) { to[i * 2] = uv.getX(i); to[i * 2 + 1] = uv.getY(i) * grain }
        // In the model U counts from the inner end over the lip, and V along the rim. Files of this kind have V upside down.
        if (rim) for (let i = 0, p = new Vector3(); i < n; i++) {
          const out = uv.getX(i) * WOOD, a = (1 - uv.getY(i)) * WOOD / RIM; if (rim === 'edge') p.set(geometry.attributes.position.getX(i), 0, out - RIM); else p.set(Math.cos(a) * out, 0, Math.sin(a) * out)
          p.applyMatrix4(at!); to[i * 2] = p.z / WOOD; to[i * 2 + 1] = p.x / WOOD
        }
        g.setAttribute('uv', new BufferAttribute(to, 2)) } else g.deleteAttribute('uv')
      return at ? g.applyMatrix4(at) : g
    })
  }))
}
/** The sheet with the portrait, with its picture the way ours are. */
export function maskSheet(): BufferGeometry {
  const g = parts.get('mask')![0].geometry.clone(), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
  g.deleteAttribute('color'); return g
}

/** Where things are on the table: its top, and how far below that its frame and the bars between its legs are. */
export const TOP = -0.03, UNDER = -0.38
const FRAME = 0.3, BAR = 1.62
/** How far the rim reaches in from the edge, how wide the round corners are, and how far in the middle of the legs is. */
const RIM = 0.3, INSET = 0.5, LEG = 0.4
/** How far one copy of the wood picture reaches. */
const WOOD = 4
/**
 * A table of this size, its middle at 0, with a pair of legs at each end and between every `spans` parts. `wood` has places for the picture of the wood, `light` is the inlay
 * and the rings in a lighter one.
 */
export function table(w: number, d: number, spans: number): { wood: BufferGeometry; light: BufferGeometry } {
  const list: Placed[] = [], put = (part: string, x: number, y: number, z: number, turn = 0, long = 1, rim?: Placed['rim']) => list.push({ part, rim, grain: long, at: new Matrix4().makeRotationY(turn * Math.PI / 2).scale(new Vector3(long, 1, 1)).setPosition(x, y, z) })
  for (let k = 0; k < 4; k++) {
    const side = k % 2 ? w / 2 : d / 2, long = (k % 2 ? d : w) - 2 * RIM, out = k < 2 ? 1 : -1, cx = k < 2 ? 1 : -1, cz = k === 0 || k === 3 ? 1 : -1
    put('edge', k % 2 ? out * side : 0, 0, k % 2 ? 0 : out * side, k, long, 'edge'); put('corner', cx * (w / 2 - RIM), 0, cz * (d / 2 - RIM), k, 1, 'corner')
  }
  const between = w - 2 * INSET, across = d - 2 * INSET, gap = between / spans, low = UNDER - BAR
  for (let i = 0; i <= spans; i++) {
    const x = -between / 2 + gap * i, end = i === 0 || i === spans
    for (const s of [-1, 1]) {
      const z = s * across / 2; put('leg', x, UNDER, z)
      if (i < spans) { put('apron', x + gap / 2, UNDER, z, 0, gap); put('bracket', x + LEG / 2, UNDER - FRAME, z) }
      if (i) put('bracket', x - LEG / 2, UNDER - FRAME, z, 2)
      if (end) put('bracket', x, UNDER - FRAME, z - s * LEG / 2, s)
    }
    if (end) put('apron', x, UNDER, 0, 1, across)
    put('stretcher', x, low, 0, 1, across); put('stretcher_knob', x, low, 0, 1)
    if (i < spans) { put('stretcher', x + gap / 2, low, 0, 0, gap); put('stretcher_knob', x + gap / 2, low, 0) }
  }
  // The middle of the top, and what is seen from below.
  const sheet = (y: number, down: boolean) => {
    const g = new PlaneGeometry(w - 2 * RIM, d - 2 * RIM).rotateX(down ? Math.PI / 2 : -Math.PI / 2).translate(0, y, 0), p = g.attributes.position, uv = g.attributes.uv
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getZ(i) / WOOD, p.getX(i) / WOOD)
    return g.setAttribute('color', new BufferAttribute(new Float32Array(p.count * 3).fill(down ? 0.6 : 1), 3))
  }
  const made = (only: Paint) => assemble(list.filter(l => parts.get(l.part)!.some(p => p.paint === only)).map(l => ({ ...l, only })), only === 'wood')
  const plain = (g: BufferGeometry) => { g.setIndex(new BufferAttribute(new Uint32Array(g.index!.array), 1)); return g }
  return { wood: mergeGeometries([plain(made('wood')), plain(sheet(TOP, false)), plain(sheet(UNDER, true))]), light: made('joint') }
}
