import { drawEnergy, energyParts } from './energy.ts'
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, MeshBasicMaterial, MeshLambertMaterial, SRGBColorSpace, Texture, type Material } from 'three'
import { detailed } from './options.ts'
import type { CardFront } from '../../shared/types.ts'

/** Sharp bilinear when a picture is enlarged, normal mipmapped filtering when it is small. */
export function sharp<M extends Material>(mat: M): M {
  mat.onBeforeCompile = s => {
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', /* glsl */`
      #ifdef USE_MAP
      {
        vec2 size = vec2(textureSize(map, 0));
        vec2 px = vMapUv * size;
        vec2 seam = floor(px + 0.5);
        vec2 w = clamp(fwidth(px), vec2(1e-5), vec2(1.0));
        px = seam + clamp((px - seam) / w, -0.5, 0.5);
        diffuseColor *= textureGrad(map, px / size, dFdx(vMapUv), dFdy(vMapUv));
      }
      #endif`)
  }
  mat.customProgramCacheKey = () => 'sharp'
  return mat
}

export function setup(t: Texture): Texture {
  t.colorSpace = SRGBColorSpace; t.anisotropy = 16
  t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

/** Fetches a picture, waiting while the server is still getting it. `wanted` stops the wait when nobody needs it any more. */
export async function fetchPicture(url: string, wanted: () => boolean = () => true): Promise<Response> {
  for (;;) {
    const r = await fetch(url)
    if (r.status !== 202) return r
    await new Promise(ok => setTimeout(ok, 1200 + Math.random() * 600))
    if (!wanted()) throw new Error('no longer needed')
  }
}
export async function loadPicture(url: string, options?: ImageBitmapOptions, wanted?: () => boolean, most = 0): Promise<ImageBitmap> {
  const r = await fetchPicture(url, wanted)
  if (!r.ok) throw new Error(`${r.status} for a picture`)
  const pic = await createImageBitmap(await r.blob(), options); if (!most || pic.width <= most) return pic
  const small = await createImageBitmap(pic, { resizeWidth: most, resizeHeight: Math.round(pic.height * most / pic.width), resizeQuality: 'high' }); pic.close(); return small
}
export async function loadTexture(url: string, wanted?: () => boolean, most = detailed() ? 0 : 336): Promise<Texture> {
  const t = new Texture(await loadPicture(url, { imageOrientation: 'flipY' }, wanted, most))
  t.flipY = false
  return setup(t)
}

export function paint(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h
  draw(c.getContext('2d')!)
  return setup(new CanvasTexture(c)) as CanvasTexture
}

/** Shown while a revealed card's picture has not arrived yet. */
function plainFront(f: CardFront): Texture {
  return paint(315, 440, g => {
    g.fillStyle = '#ece7da'; g.fillRect(0, 0, 315, 440)
    g.fillStyle = '#23262e'; g.font = 'bold 24px system-ui'; g.fillText(f.name, 18, 42, 280)
    g.font = '16px system-ui'
    let x = 18, y = 80
    const space = g.measureText(' ').width
    for (const word of f.text.replaceAll('\n', ' \n ').split(' ')) {
      const parts = energyParts(word, f.energyIcons)
      const width = parts.reduce((sum, part) => sum + (typeof part === 'string' ? g.measureText(part).width : 18), 0)
      if (word === '\n' || (x > 18 && x + width > 298)) { x = 18; y += 21 }
      if (y > 425) return
      if (word === '\n' || !word) continue
      for (const part of parts) {
        if (typeof part === 'string') { g.fillText(part, x, y); x += g.measureText(part).width }
        else { drawEnergy(g, part, x, y - 15, 18); x += 18 }
      }
      x += space
    }
  })
}

/** Tokens have shapes of their own: a good part of their picture is empty. Rounded corners do not count. */
function shaped(t: Texture): boolean {
  const c = document.createElement('canvas'); c.width = 24; c.height = 34; const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(t.image as ImageBitmap, 0, 0, 24, 34)
  const d = g.getImageData(0, 0, 24, 34).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] < 40) n++
  return n > 24 * 34 * 0.08
}
export class Front {
  /** Has a shape of its own, so no card may be drawn behind it. */
  cut = false
  readonly lit = sharp(new MeshLambertMaterial())
  /** For cards in your hand, which should not darken with the room. */
  readonly unlit = sharp(new MeshBasicMaterial())
  readonly ready: Promise<void>
  /** The real picture, once it is here. */
  picture: Texture | null = null
  users = 0
  /** Its picture is here, or will never come. */
  loaded = false
  gone = false
  constructor(f: CardFront, changed: () => void) {
    this.show(plainFront(f))
    this.ready = loadTexture(f.url, () => !this.gone).then(t => { if (shaped(t)) { this.cut = true; this.lit.alphaTest = this.unlit.alphaTest = 0.5 } this.show(this.picture = t); changed() }, e => console.warn(f.name, e)).then(() => { this.loaded = true })
  }
  private show(t: Texture) { this.lit.map?.dispose(); this.lit.map = this.unlit.map = t; this.lit.needsUpdate = this.unlit.needsUpdate = true }
  dispose() { this.lit.map?.dispose(); this.lit.dispose(); this.unlit.dispose() }
}

/** Keeps the pictures in use plus recent ones; drops the least recently used. */
export class FrontCache {
  private all = new Map<string, Front>()
  private changed: () => void
  constructor(changed: () => void) { this.changed = changed }
  take(f: CardFront): Front {
    const t = this.all.get(f.url) ?? new Front(f, this.changed)
    this.all.delete(f.url); this.all.set(f.url, t); t.users++
    for (const [k, v] of this.all) { if (this.all.size <= 200) break; if (!v.users) { this.all.delete(k); v.gone = true; v.ready.then(() => v.dispose()) } }
    return t
  }
  get size() { return this.all.size }
}
