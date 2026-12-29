import { BufferAttribute, BufferGeometry, Color, type Material, type MeshLambertMaterial, type Vector3 } from 'three'
import { MAT_D, MAT_W } from '../../shared/layout.ts'
import { options } from './options.ts'
import { TOP } from './models.ts'

/** How wide the stitched hem is, and how round the corners are. */
export const HEM = 0.042, CORNER = 0.11
/** From one stitch of the hem to the next, and from one thread of the cloth to the next. */
const STITCH = 0.0105, THREAD = 0.0075
/** How far in from the outline the top begins to bend down; everything further in is flat. */
export const BEND = 0.024
/** How much the rim wavers, always inwards. */
const WAVER = 0.006
/** It goes a little into the table, so that no light gets under it. */
const FOOT = TOP - 0.004
/** The rim from the top down: how far in from the outline, how high, and how far its normal leans out, from 0 to 1. */
const RINGS = [[0.07, 0, 0], ...Array.from({ length: 5 }, (_, i) => { const a = i / 4 * Math.PI / 2; return [BEND * (1 - Math.sin(a)), -0.018 * (1 - Math.cos(a)), Math.sin(a)] }), [0.002, FOOT, 1]] as const

let made: BufferGeometry | null = null
/** A mat of cloth lying on the table, its flat top at 0. `uv` goes over the whole mat as seen from above, also down its rim. `stitch` counts the stitches along the hem. All mats share it. */
export function clothGeometry(): BufferGeometry {
  if (made) return made
  const w = MAT_W / 2 - CORNER, d = MAT_D / 2 - CORNER, turn = CORNER * Math.PI / 2, round = 4 * (w + d + turn), stitches = Math.round(round / STITCH)
  /** Along the outline: where the middle of its bend is, and which way is out. */
  const outline: { x: number; z: number; out: number; at: number }[] = []; let gone = 0
  for (let k = 0; k < 4; k++) {
    const [x, z] = [[w, d], [-w, d], [-w, -d], [w, -d]][k], long = 2 * (k % 2 ? d : w), out = k * Math.PI / 2
    for (let i = 0; i < 12; i++) outline.push({ x, z, out: out + i / 12 * Math.PI / 2, at: gone + i / 12 * turn })
    gone += turn; const n = Math.ceil(long / 0.05), [ux, uz] = [[-1, 0], [0, -1], [1, 0], [0, 1]][k]
    for (let i = 0; i < n; i++) outline.push({ x: x + ux * long * i / n, z: z + uz * long * i / n, out: out + Math.PI / 2, at: gone + long * i / n })
    gone += long
  }
  // The first place comes again at the end, as the stitches do not count on from the last to the first.
  outline.push({ ...outline[0], at: round })
  const n = outline.length, position: number[] = [0, 0, 0], normal: number[] = [0, 1, 0], uv: number[] = [0.5, 0.5], stitch: number[] = [0], index: number[] = []
  const wave = (at: number, times: number) => Math.sin(at / round * 2 * Math.PI * times)
  RINGS.forEach(([inset, y, lean], r) => {
    for (const { x, z, out, at } of outline) {
      const loose = WAVER * (0.5 + 0.25 * wave(at, 23) + 0.25 * wave(at, 61)) * lean, far = CORNER - inset - loose, px = x + Math.cos(out) * far, pz = z + Math.sin(out) * far
      position.push(px, y, pz); normal.push(Math.cos(out) * lean, Math.sqrt(1 - lean * lean), Math.sin(out) * lean); uv.push(px / MAT_W + 0.5, 0.5 - pz / MAT_D); stitch.push(at / round * stitches)
    }
    for (let i = 0; i < n - 1; i++) { const a = 1 + r * n + i, b = a - n; if (r) index.push(a, b, b + 1, a, b + 1, a + 1); else index.push(0, a + 1, a) }
  })
  const g = new BufferGeometry(), set = (name: string, of: number[], size: number) => g.setAttribute(name, new BufferAttribute(new Float32Array(of), size))
  set('position', position, 3); set('normal', normal, 3); set('uv', uv, 2); set('stitch', stitch, 1); g.setIndex(index)
  return made = g
}

const f = (n: number) => n.toFixed(5)
const VERTEX = /* glsl */`
  clothAt = position; clothStitch = stitch;
  clothX = normalMatrix * vec3(1.0, 0.0, 0.0); clothZ = normalMatrix * vec3(0.0, 0.0, 1.0);`
const THREADS = /* glsl */`
  uniform float clothFine;
  float clothHash(ivec2 p) { uvec2 q = uvec2(p) * uvec2(1597334673u, 3812015801u); uint n = (q.x ^ q.y) * 1597334673u; n = (n ^ (n >> 15)) * 2246822519u; return float((n ^ (n >> 13)) >> 8) / 16777215.0; }
  float clothNoise(vec2 p) {
    ivec2 i = ivec2(floor(p)); vec2 k = fract(p); k = k * k * (3.0 - 2.0 * k);
    return mix(mix(clothHash(i), clothHash(i + ivec2(1, 0)), k.x), mix(clothHash(i + ivec2(0, 1)), clothHash(i + ivec2(1, 1)), k.x), k.y) - 0.5;
  }
  // How much there is to see of a pattern when one pixel covers this much of one repeat. It is gone before pixels and pattern can beat.
  vec2 clothSeen(vec2 w) { return 1.0 - smoothstep(0.2, 0.5, w); }`
const PARS = /* glsl */`
  uniform vec3 clothHem; varying vec3 clothAt; varying float clothStitch; varying vec3 clothX; varying vec3 clothZ;${THREADS}`
// Everything fine is an offset from its own mean, so the colour stays the same when it fades.
const COLOR = /* glsl */`
  vec2 clothBend = vec2(0.0);
  {
    vec2 q = abs(clothAt.xz) - vec2(${f(MAT_W / 2 - CORNER)}, ${f(MAT_D / 2 - CORNER)}), side = vec2(clothAt.x < 0.0 ? -1.0 : 1.0, clothAt.z < 0.0 ? -1.0 : 1.0);
    bool corner = q.x > 0.0 && q.y > 0.0;
    float inset = ${f(CORNER)} - (corner ? length(q) : max(q.x, q.y));
    vec2 outward = (corner ? normalize(q) : q.x > q.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0)) * side;
    vec2 t = clothAt.xz / ${f(THREAD)}, tx = dFdx(t), tz = dFdy(t), w = sqrt(tx * tx + tz * tz);
    float s = clothStitch + inset * 14.0, sw = length(vec2(dFdx(s), dFdy(s))), px = max(length(vec2(dFdx(inset), dFdy(inset))), 1e-5);
    float hem = 1.0 - smoothstep(-0.75, 0.75, (inset - ${f(HEM)}) / px);
    if (clothFine > 0.5 && hem < 1.0) {
      // Threads go over and under each other. Each is round across, and bends down at its ends where it goes under.
      vec2 seen = clothSeen(w); float both = seen.x * seen.y; ivec2 cell = ivec2(floor(t)); vec2 k = fract(t) * 2.0 - 1.0;
      bool along = ((cell.x + cell.y) & 1) == 0; vec2 steep = along ? vec2(0.75, 0.3) : vec2(0.3, 0.75);
      float tone = 0.32 * (1.0 / 3.0 - dot(k * k, along ? vec2(0.7, 0.3) : vec2(0.3, 0.7))) + 0.1 * (clothHash(along ? ivec2(cell.x, 7) : ivec2(9, cell.y)) - 0.5) + (along ? 0.03 : -0.03);
      // Thicker and thinner stretches of thread, which are still there when single threads are too small to see.
      vec2 slubs = 1.0 - smoothstep(0.7, 2.0, w);
      float slub = clothNoise(clothAt.xz * vec2(${f(0.45 / THREAD)}, 5.0)) * slubs.x + clothNoise(clothAt.zx * vec2(${f(0.45 / THREAD)}, 5.0) + 40.0) * slubs.y;
      diffuseColor.rgb *= 1.0 + (tone * both + 0.09 * slub + 0.05 * clothNoise(clothAt.xz * 2.3 + 90.0)) * (1.0 - hem);
      clothBend = k * steep * both * (1.0 - hem);
    }
    // The hem pulls the cloth down next to it.
    float pull = smoothstep(${f(HEM + 0.014)}, ${f(HEM)}, inset) * (1.0 - hem);
    diffuseColor.rgb *= 1.0 - 0.3 * pull; clothBend += outward * 0.35 * pull;
    // Stitches lie side by side around the edge, closer than they are thick, and slant a little.
    float seen = clothSeen(vec2(sw)).x * clothFine, k = fract(s) * 2.0 - 1.0, up = inset / ${f(HEM)} * 2.0 - 1.0;
    vec3 thread = clothHem * (1.0 + (0.7 * (1.0 / 3.0 - k * k) + 0.16 * (clothHash(ivec2(floor(s), 3)) - 0.5)) * seen);
    diffuseColor.rgb = mix(diffuseColor.rgb, thread, hem);
    clothBend += (vec2(-outward.y, outward.x) * k * 0.7 * seen - outward * 0.7 * max(up, 0.0)) * hem;
    diffuseColor.rgb *= mix(0.5, 1.0, smoothstep(${f(FOOT)}, -0.008, clothAt.y));
  }`
const NORMAL = /* glsl */`
  normal = normalize(normal + clothX * clothBend.x + clothZ * clothBend.y);
  // Short fibres stand up and catch light, which shows when you look along the cloth.
  if (clothFine > 0.5) diffuseColor.rgb += 0.03 * pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0);`

/** Follows the options, for all mats at once. */
const fine = { value: 1 }, follow = () => { fine.value = options.quality === 'low' ? 0 : 1 }
/** Makes any lit material look like cloth, on top of what it already does; for meshes with `clothGeometry`. The hem is in the darkened `color`. */
export function cloth<M extends Material>(mat: M, color = '#4a5063'): M {
  const before = mat.onBeforeCompile, key = mat.customProgramCacheKey, draw = mat.onBeforeRender, hem = { value: new Color(color).multiplyScalar(0.3) }
  mat.onBeforeCompile = function (s, gl) {
    before.call(this, s, gl); Object.assign(s.uniforms, { clothFine: fine, clothHem: hem })
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float stitch; varying vec3 clothAt; varying float clothStitch; varying vec3 clothX; varying vec3 clothZ;').replace('#include <begin_vertex>', `#include <begin_vertex>${VERTEX}`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${PARS}`).replace('#include <color_fragment>', `#include <color_fragment>${COLOR}`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>${NORMAL}`)
  }
  // By itself three tells materials apart by the text of this function, so that has to be the one from before.
  mat.customProgramCacheKey = function () { return `cloth ${key.call(Object.create(this, { onBeforeCompile: { value: before } }))}` }
  mat.onBeforeRender = function (...a) { follow(); draw.apply(this, a) }
  return mat
}

/** From one thread of a cushion to the next: a coarse cloth, that you can see from the other side of the table. */
const YARN = 0.0105
const COVER = /* glsl */`
  vec3 coverBend = vec3(0.0);
  if (clothFine > 0.5) {
    vec2 t = coverAt / ${f(YARN)}, tx = dFdx(t), ty = dFdy(t), w = sqrt(tx * tx + ty * ty), seen = clothSeen(w), k = fract(t) * 2.0 - 1.0; float both = seen.x * seen.y; ivec2 cell = ivec2(floor(t));
    // Two over, two under, a step further in each row: that makes the slanting lines of a twill.
    bool along = ((cell.x + cell.y) & 3) < 2; int yarn = along ? cell.x : cell.y + 500; vec2 far = along ? vec2(0.75, 0.25) : vec2(0.25, 0.75);
    // Each yarn has its own shade, and one in a few is a light one.
    float own = clothHash(ivec2(yarn, 3)) - 0.5, fleck = step(0.86, clothHash(ivec2(yarn, 11))) - 0.14;
    float tone = 0.62 * (1.0 / 3.0 - dot(k * k, far)) + 0.24 * own + (along ? 0.09 : -0.09) + 0.35 * clothNoise(along ? t * vec2(2.5, 0.35) : t * vec2(0.35, 2.5) + 70.0);
    // It is spun unevenly, and worn a little. That is still there when single yarns are too small to see.
    vec2 wide = 1.0 - smoothstep(0.8, 3.0, w); float slub = clothNoise(coverAt * vec2(26.0, 5.0)) * wide.x + clothNoise(coverAt.yx * vec2(26.0, 5.0) + 40.0) * wide.y;
    diffuseColor.rgb *= 1.0 + tone * both + 0.3 * slub + 0.16 * clothNoise(coverAt * 5.0 + 90.0); diffuseColor.rgb += vec3(0.035, 0.026, 0.02) * fleck * both;
    // Which way the threads run in the picture.
    vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition); vec2 ux = dFdx(coverAt), uy = dFdy(coverAt); float turn = ux.x * uy.y - ux.y * uy.x; turn = turn < 0.0 ? -1.0 : 1.0;
    vec3 across = normalize((px * uy.y - py * ux.y) * turn + 1e-9), down = normalize((py * ux.x - px * uy.x) * turn + 1e-9);
    coverBend = (across * k.x * far.x + down * k.y * far.y) * 0.75 * both;
    // The button pulls it into folds.
    float r = length(coverFrom), a = atan(coverFrom.y, coverFrom.x), pull = smoothstep(0.03, 0.07, r) * exp(-r * 7.5), fold = a * 9.0 + 2.5 * clothNoise(coverFrom * 6.0);
    vec2 round = vec2(-coverFrom.y, coverFrom.x) / max(r, 1e-3); coverBend += mat3(viewMatrix) * coverTurn * vec3(round.x, 0.0, round.y) * cos(fold) * pull * 1.1; diffuseColor.rgb *= 1.0 + 0.28 * sin(fold) * pull;
  }`
const NAP = /* glsl */`
  normal = normalize(normal + coverBend);
  // Short fibres catch the light where you look along the cloth.
  if (clothFine > 0.5) diffuseColor.rgb += (0.04 + 0.5 * diffuseColor.rgb) * pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.5);`
/** Makes a lit material look like the coarse cloth on a cushion, for `textured` geometry whose `uv` is one for 4 units. `button` is where it is pulled in, in the same places as the geometry. */
export function upholstery(mat: MeshLambertMaterial, button: Vector3): MeshLambertMaterial {
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, { clothFine: fine })
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 coverAt; varying vec2 coverFrom; varying mat3 coverTurn;').replace('#include <begin_vertex>', `#include <begin_vertex>\ncoverAt = uv * 4.0; coverFrom = position.xz - vec2(${f(button.x)}, ${f(button.z)}); coverTurn = mat3(modelMatrix);`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 coverAt; varying vec2 coverFrom; varying mat3 coverTurn;${THREADS}`).replace('#include <color_fragment>', `#include <color_fragment>${COVER}`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>${NAP}`)
  }
  mat.customProgramCacheKey = () => 'upholstery'; mat.onBeforeRender = follow
  return mat
}
