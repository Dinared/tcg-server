import { Color, DoubleSide, type IUniform, Mesh, MeshLambertMaterial, type Object3D, type Scene } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { FLOOR } from '../../shared/layout.ts'
import type { Day } from './daytime.ts'
import { UNIT, WINDOWS } from './lights.ts'

/** Lengths in the model are multiples of how high the eyes are over the floor. */
const FILE = new URL('./models/room.glb', import.meta.url)
/** The brightest something in the model shines by itself, as in the script. */
const GLOW = 4

const f = (n: number) => n.toFixed(4)
const noise = /* glsl */`
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float smoothly(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }`
/** What makes a kind of material more than one colour. `at` is in the lengths of the model, and each fades out before it would flicker. */
const PATTERNS: Record<string, string> = {
  plain: '',
  // Carpet tiles, each a little different, with their fibres.
  carpet: /* glsl */`
    vec2 p = at.xz / 0.6, w = fwidth(p), seam = abs(fract(p + 0.5) - 0.5); float fine = clamp(1.0 - 40.0 * max(w.x, w.y), 0.0, 1.0);
    c *= 0.98 + 0.07 * hash(floor(p)) * clamp(1.5 - max(w.x, w.y), 0.0, 1.0);
    vec2 line = (1.0 - smoothstep(vec2(0.006), vec2(0.012) + w, seam)) * 0.012 / (0.012 + w); c *= 1.0 - 0.16 * max(line.x, line.y);
    c *= 1.0 + fine * 0.3 * (smoothly(at.xz * 60.0) * 0.6 + smoothly(at.zx * 137.0) * 0.4 - 0.5);`,
  // Grain that runs along the walls.
  wood: /* glsl */`
    vec2 p = vec2((at.x + at.z) * 2.5, at.y * 45.0); float w = max(fwidth(p.x), fwidth(p.y));
    c *= 1.0 + 0.4 * clamp(1.5 - w, 0.0, 1.0) * (smoothly(p) * 0.65 + smoothly(p * vec2(2.0, 2.7)) * 0.35 - 0.5);`,
  sky: `c = mix(low, high, smoothstep(${WINDOWS.low.toFixed(2)}, ${WINDOWS.high.toFixed(2)}, at.y));`,
  outside: 'c *= outside;',
}
/** An ordinary material that lamps shine on, with the pattern of its kind. */
function paint(kind: string, day: Record<string, IUniform>): MeshLambertMaterial {
  const beyond = kind === 'sky' || kind === 'outside'
  const m = new MeshLambertMaterial({ vertexColors: true, shadowSide: DoubleSide })
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { toneMappingExposure: { value: 1 } }, day)
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 at;').replace('#include <project_vertex>', `#include <project_vertex>\nat = (modelMatrix * vec4(transformed, 1.0)).xyz; at.y -= ${f(FLOOR)}; at /= ${f(UNIT)};`)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n#include <tonemapping_pars_fragment>\nvarying vec3 at; uniform vec3 high; uniform vec3 low; uniform vec3 outside; uniform float lamps;\n${noise}`)
      .replace('#include <color_fragment>', `vec3 c = vColor.rgb; { ${PATTERNS[kind] ?? ''} } diffuseColor.rgb = ${beyond ? 'vec3(0.0)' : 'c'};`)
      .replace('#include <emissivemap_fragment>', beyond ? 'totalEmissiveRadiance += c;' : `totalEmissiveRadiance += c * vColor.a * ${GLOW.toFixed(1)}${kind === 'lamp' ? ' * lamps' : ''};`)
      // Softens what is very bright, as a photo does, so that lamps do not turn into plain white.
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = AgXToneMapping(gl_FragColor.rgb);')
      .replace('#include <colorspace_fragment>', '#include <colorspace_fragment>\ngl_FragColor.rgb += (hash(gl_FragCoord.xy) - 0.5) / 255.0;')
  }
  m.customProgramCacheKey = () => `room ${kind}`
  return m
}

/** Gets the model of the room. */
export async function loadSurroundings(get = async (url: URL): Promise<ArrayBuffer> => { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} for ${url.pathname}`); return r.arrayBuffer() }): Promise<Object3D> {
  return (await new GLTFLoader().parseAsync(await get(FILE), '')).scene
}

/** The room around the table. It is a part of the same scene, so the same light falls on both, and both throw shadows on each other. */
export class Surroundings {
  private day = { high: { value: new Color() }, low: { value: new Color() }, outside: { value: new Color() }, lamps: { value: 0 } }
  constructor(model: Object3D, scene: Scene) {
    model.position.y = FLOOR; model.scale.setScalar(UNIT); scene.add(model)
    model.traverse(o => { if (o instanceof Mesh) { o.material = paint(o.name, this.day); o.raycast = () => {}; o.receiveShadow = true; o.castShadow = o.name === 'plain' || o.name === 'wood' } })
  }
  /** Colours what is outside, and the glass of the lamps. */
  set time(d: Day) {
    const u = this.day; u.high.value.copy(d.high).multiplyScalar(1.5); u.low.value.copy(d.low).multiplyScalar(1.5); u.outside.value.copy(d.outside); u.lamps.value = 0.12 * d.light + d.lamps
  }
}
