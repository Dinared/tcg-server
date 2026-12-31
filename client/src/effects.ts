import {
  Color, CustomBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, Vector2, Vector3, type Quaternion, type Scene,
} from 'three'
import { CARD_H, CARD_W } from '../../shared/layout.ts'
import { HAND } from '../../shared/zones.ts'
import type { Card } from './cards.ts'
import { onTop } from './onTop.ts'
import { options } from './options.ts'

/** Light adds up and smoke covers: colours come multiplied already, and their alpha says how much of what is behind them they hide. */
const BLEND = { transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor } as const

// ---- Particles

const SHAPES = ['ember', 'toon', 'flame', 'smoke'] as const
/** One kind of particle in a burst. Lengths are in units of the table, times in seconds. */
export interface Emitter {
  shape: typeof SHAPES[number]; n: number
  /** Where they begin: at the marker, anywhere on the card, or along its border, one after the other. */
  from: 'marker' | 'card' | 'border'
  /** When the first one comes, and for how long others follow. */
  wait?: number; over: number
  life: [least: number, most: number]; size: [first: number, last: number]
  /** Speed upwards and to the sides. */
  up: [least: number, most: number]; out: number
  /** How fast they are slowed down, what pulls them up (or down, below 0), and how far they swing. */
  drag: number; lift: number; sway: number
  /** Colours at the start and the end. */
  young: string; old: string
  /** 0 is only light, 1 hides what is behind it. */
  solid: number
}
/** What can be set about a burst. 1 leaves it as it was made. */
export interface BurstTune { amount: number; size: number; height: number; spread: number; length: number; rate: number }
export const BURST: BurstTune = { amount: 1, size: 1, height: 1, spread: 1, length: 1, rate: 1 }

/** One particle, seen from the middle of its card, in the order the buffers have it. Its path is worked out by the graphics card. */
export interface Particle { at: [number, number, number]; wait: number; speed: [number, number, number]; life: number; size: [number, number]; shape: number; seed: number; drag: number; lift: number; sway: number; solid: number; young: string; old: string; rate: number }

/** The particles of a burst. `marker` is where that lies on the card, from its middle. */
export function scatter(look: Emitter[], tune: BurstTune, marker: [x: number, z: number], random = Math.random): Particle[] {
  const between = ([a, b]: [number, number]) => a + (b - a) * random()
  const rate = Number.isFinite(tune.rate) && tune.rate > 0 ? tune.rate : 1
  return look.flatMap(e => Array.from({ length: Math.round(e.n * tune.amount) }, (_, i, all = Math.round(e.n * tune.amount)) => {
    const turn = random() * 2 * Math.PI, far = Math.sqrt(random()) * 0.07 * tune.spread
    const [x, z] = e.from === 'marker' ? [marker[0] + Math.cos(turn) * far, marker[1] + Math.sin(turn) * far] : e.from === 'card' ? [(random() - 0.5) * CARD_W * 0.8, (random() - 0.5) * CARD_H * 0.8] : border((i + random() * 0.6) / all)
    const out = e.out * tune.spread * (0.3 + 0.7 * random())
    return {
      at: [x, 0.01, z], wait: ((e.wait ?? 0) + e.over * (e.from === 'border' ? i / all : random())) * tune.length, speed: [Math.cos(turn) * out, between(e.up) * tune.height, Math.sin(turn) * out], life: between(e.life) * tune.length,
      size: [e.size[0] * tune.size, e.size[1] * tune.size].map(s => s * (0.75 + 0.5 * random())) as [number, number], shape: SHAPES.indexOf(e.shape), seed: random(), drag: e.drag, lift: e.lift * tune.height, sway: e.sway * tune.spread, solid: e.solid, young: e.young, old: e.old, rate,
    }
  }))
}
/** The point this part of the way around a card, 0 to 1, from the top left corner clockwise. */
export function border(k: number): [x: number, z: number] {
  let d = (k % 1) * 2 * (CARD_W + CARD_H); const w = CARD_W / 2, h = CARD_H / 2
  if (d < CARD_W) return [d - w, -h]; d -= CARD_W
  if (d < CARD_H) return [w, d - h]; d -= CARD_H
  return d < CARD_W ? [w - d, h] : [-w, h - (d - CARD_W)]
}

const particleVertex = /* glsl */`
  attribute vec4 origin, motion, form, drift; attribute vec3 young, old; attribute float rate; uniform float time;
  varying vec2 at; varying vec3 first, last; varying float age, seed, solid; flat varying int shape;
  void main() {
    float t = (time - origin.w) * rate, k = t / motion.w; at = position.xy * 2.0; age = k; seed = form.w; shape = int(form.z + 0.5); solid = drift.w; first = young; last = old;
    if (k < 0.0 || k >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec3 p = origin.xyz + motion.xyz * (1.0 - exp(-drift.x * t)) / drift.x; p.y = max(p.y + 0.5 * drift.y * t * t, 0.012);
    float swing = seed * 6.2832; p.xz += vec2(sin(t * 5.0 + swing) - sin(swing), cos(t * 4.0 + swing) - cos(swing)) * drift.z;
    float size = mix(form.x, form.y, k); vec4 m = modelViewMatrix * vec4(p, 1.0);
    // Flames stand on their foot. All come a bit nearer, so that the card does not cut them.
    m.xy += (position.xy + (shape == 1 || shape == 2 ? vec2(0.0, 0.4) : vec2(0.0))) * size; m.z += size * 0.5;
    gl_Position = projectionMatrix * m;
  }`
const NOISE = /* glsl */`
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y); }`
const particleFragment = /* glsl */`
  uniform float time; varying vec2 at; varying vec3 first, last; varying float age, seed, solid; flat varying int shape;
  ${NOISE}
  /** How far inside a drop with its tip up this is. */
  float drop(vec2 p) { float t = clamp(p.y * 0.5 + 0.5, 0.0, 1.0); return 1.55 * sqrt(t) * (1.0 - t) - abs(p.x + sin(time * 7.0 + seed * 40.0) * 0.16 * t * t); }
  void main() {
    vec3 c = mix(first, last, age); float a, r = length(at), leave = 1.0 - smoothstep(0.55, 1.0, age), come = smoothstep(0.0, 0.12, age);
    if (shape == 0) {
      float blink = 0.75 + 0.25 * sin(time * 22.0 + seed * 50.0), core = smoothstep(0.34, 0.16, r); a = max(core, 0.45 * pow(max(0.0, 1.0 - r), 2.0)) * leave * blink; c = mix(c, vec3(1.0, 0.9, 0.65), core * (1.0 - age) * 0.7);
    } else if (shape == 1) {
      // Flat colours with clean edges, like a drawing. It gets thinner until nothing is left.
      float d = drop(at) - 0.55 * smoothstep(0.35, 1.0, age), soft = fwidth(d) + 0.015; a = smoothstep(0.0, soft, d) * come;
      c = mix(last, first, smoothstep(0.14, 0.14 + soft, d)); c = mix(c, vec3(1.0, 0.93, 0.62), smoothstep(0.32, 0.32 + soft, d + 0.18 * smoothstep(0.1, -0.7, at.y)));
    } else if (shape == 2) {
      float n = noise(at * vec2(2.4, 1.7) + vec2(seed * 30.0, -time * 3.2)) * 0.65 + noise(at * 5.0 + vec2(seed * 70.0, -time * 5.0)) * 0.35, d = drop(at) + (n - 0.5) * 0.55 - 0.45 * age;
      a = smoothstep(0.0, 0.3, d) * smoothstep(1.0, 0.8, r) * come * leave * 0.85; c = mix(c, vec3(1.0, 0.85, 0.45), smoothstep(0.25, 0.6, d) * (1.0 - age));
    } else {
      float n = noise(at * 1.8 + seed * 40.0 + age); a = smoothstep(1.0, 0.1, r + n * 0.4) * 0.28 * smoothstep(0.0, 0.3, age) * leave;
    }
    if (a < 0.003) discard;
    gl_FragColor = vec4(linearToOutputTexel(vec4(c, 1.0)).rgb * a, a * solid);
  }`

/** All particles of the table, drawn at once. When there is no room left, the oldest give way. */
export class Particles {
  private time = 0; private next = 0; private until = 0; private room: number
  private parts: Record<'origin' | 'motion' | 'form' | 'drift' | 'young' | 'old' | 'rate', InstancedBufferAttribute>
  private mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>
  constructor(scene: Scene, room = 2048) {
    this.room = room; const g = new InstancedBufferGeometry(), quad = new PlaneGeometry(1, 1), make = (n: number) => new InstancedBufferAttribute(new Float32Array(room * n), n).setUsage(DynamicDrawUsage)
    g.index = quad.index; g.setAttribute('position', quad.getAttribute('position')); g.instanceCount = room
    this.parts = { origin: make(4), motion: make(4), form: make(4), drift: make(4), young: make(3), old: make(3), rate: make(1) }; for (const [k, a] of Object.entries(this.parts)) g.setAttribute(k, a)
    this.mesh = new Mesh(g, new ShaderMaterial({ ...BLEND, vertexShader: particleVertex, fragmentShader: particleFragment, uniforms: { time: { value: 0 } } }))
    this.mesh.frustumCulled = this.mesh.visible = false; this.mesh.renderOrder = 5; this.mesh.raycast = () => {}; scene.add(this.mesh)
  }
  /** Starts them around a card that lies at `p` with this turn. */
  add(list: Particle[], p: Vector3, yaw: number) {
    const { origin, motion, form, drift, young, old, rate } = this.parts, cos = Math.cos(yaw), sin = Math.sin(yaw), c = new Color()
    for (const q of list.slice(-this.room)) {
      const i = this.next, [x, y, z] = q.at, [u, v, w] = q.speed, r = Number.isFinite(q.rate) && q.rate > 0 ? q.rate : 1
      this.next = (i + 1) % this.room
      origin.setXYZW(i, p.x + x * cos + z * sin, p.y + y, p.z - x * sin + z * cos, this.time + q.wait / r); motion.setXYZW(i, u * cos + w * sin, v, w * cos - u * sin, q.life)
      form.setXYZW(i, ...q.size, q.shape, q.seed); drift.setXYZW(i, q.drag, q.lift, q.sway, q.solid); rate.setX(i, r); c.set(q.young).toArray(young.array, i * 3); c.set(q.old).toArray(old.array, i * 3)
      this.until = Math.max(this.until, this.time + q.wait / r + q.life / r)
    }
    for (const a of Object.values(this.parts)) a.needsUpdate = true
  }
  clear() { this.parts.motion.array.fill(0); this.parts.origin.array.fill(1e9); for (const a of Object.values(this.parts)) a.needsUpdate = true; this.until = 0 }
  /** Returns true while any are there. */
  update(dt: number): boolean {
    const was = this.mesh.visible
    if (this.time + dt < this.until) { this.time += dt; this.mesh.material.uniforms.time.value = this.time; return this.mesh.visible = true }
    // Starting over keeps the numbers small, and so exact.
    if (was || this.time) { this.clear(); this.time = 0 }
    // Once more, so that the last ones go.
    this.mesh.visible = false; return was
  }
}

// ---- Auras

/** The order the shader knows them in. All but the first belong to a type of Pokémon. */
const STYLES = ['plain', 'grass', 'fire', 'water', 'lightning', 'psychic', 'fighting', 'darkness', 'metal', 'fairy', 'dragon', 'colorless'] as const
export interface AuraLook { style: typeof STYLES[number]; color: string; /** The brightest parts. */ bright: string }
/** `settle` is how many seconds it moves before it comes to rest. */
export interface AuraTune { strength: number; /** How thick the green line around the card is. */ border: number; width: number; speed: number; settle: number }
export const AURA: AuraTune = { strength: 1, border: 1, width: 1, speed: 1, settle: 6 }
/** The line that all of them have, always in the same green: this is what says that a card can be played. */
const LINE = new Color('#2bff62')
/** How far around a card its aura may reach. */
const MARGIN = 0.3
/** Its clock begins here, so that one that never moves shows something as well. */
const POSE = 2
const auraGeometry = new PlaneGeometry(CARD_W + 2 * MARGIN, CARD_H + 2 * MARGIN).rotateX(-Math.PI / 2)
const auraVertex = 'varying vec2 at; void main() { at = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
/** Most is drawn along the border: `s` is the way around it, clockwise, and `d` how far outside. Counts along `s` are whole numbers, so that the ends meet. */
const auraFragment = /* glsl */`
  uniform vec3 color, bright, line; uniform vec2 card; uniform float time, stir, power, wide, crowd, border; uniform int style; varying vec2 at;
  const float PI2 = 6.283185, BEND = 0.1414;
  float round1, s, d;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  /** Noise that repeats after \`n\` steps along x. */
  float noise(vec2 p, float n) { vec2 i = floor(p), f = fract(p); f *= f * (3.0 - 2.0 * f); float a = mod(i.x, n), b = mod(i.x + 1.0, n); return mix(mix(hash(vec2(a, i.y)), hash(vec2(b, i.y)), f.x), mix(hash(vec2(a, i.y + 1.0)), hash(vec2(b, i.y + 1.0)), f.x), f.y); }
  float along(vec2 p) {
    vec2 c = card - 0.03, o = p - clamp(p, -c, c); bool x = abs(p.x) > c.x, y = abs(p.y) > c.y; float w = 2.0 * c.x, h = 2.0 * c.y, k = BEND / 1.5708;
    if (x && y) return p.y < 0.0 ? (p.x > 0.0 ? w + k * atan(o.x, -o.y) : 2.0 * w + 2.0 * h + 3.0 * BEND + k * atan(-o.y, -o.x)) : p.x > 0.0 ? w + BEND + h + k * atan(o.y, o.x) : 2.0 * w + h + 2.0 * BEND + k * atan(-o.x, o.y);
    if (x) return p.x > 0.0 ? w + BEND + p.y + c.y : 2.0 * w + h + 3.0 * BEND + c.y - p.y;
    return p.y < 0.0 ? p.x + c.x : w + h + 2.0 * BEND + c.x - p.x;
  }
  /** Cuts the border into \`n\` places. Gives how far this is from the middle of its place, and the number of that. */
  vec2 cell(float n, float shift) { float u = s / round1 * n + shift; return vec2((fract(u) - 0.5) * round1 / n / wide, mod(floor(u), n)); }
  /** How far outside of a box with cut corners this is. */
  float cut(vec2 p, vec2 b, float c) { vec2 q = abs(p) - b; return max(max(q.x, q.y), (q.x + q.y + c) * 0.7071); }
  float inside(float x) { return smoothstep(0.0, fwidth(d) * 1.2 + 0.0008, x); }
  void main() {
    // The card has round corners.
    vec2 q = abs(at) - card + 0.03; float far = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.03, a = 0.0, hot = 0.0, solid = 0.75, edge = smoothstep(${MARGIN.toFixed(2)}, ${(MARGIN * 0.7).toFixed(2)}, far); vec3 dark = color;
    d = max(far, 0.0) / wide; s = along(at); round1 = 4.0 * (card.x + card.y - 0.06) + 4.0 * BEND; float k = s / round1, t = time;
    // Below all of them: the same glow, but weaker.
    float glow = 0.6 * exp(-d / 0.045); hot = 0.45 * exp(-d / 0.01);
    if (style == 0) {
      float breath = 0.78 + 0.22 * stir * sin(t * 2.6); a = 0.85 * exp(-d / (0.062 * breath)) * breath; hot = exp(-d / 0.014);
    } else if (style == 1) {
      // A vine with leaves that sway.
      a = inside(0.008 - d);
      for (int i = 0; i < 2; i++) {
        vec2 c = cell(17.0, float(i) * 0.5); float r = hash(c.yy + float(i) * 5.0), lean = (r - 0.5) * 1.3 + 0.25 * sin(t * 1.7 + r * 30.0), size = 0.075 + 0.06 * hash(c.yy + 3.0 + float(i));
        vec2 p = mat2(cos(lean), sin(lean), -sin(lean), cos(lean)) * vec2(c.x, d); float y = clamp(p.y / size, 0.0, 1.0), m = inside(0.27 * size * sin(3.1416 * pow(y, 0.75)) - abs(p.x));
        if (m > 0.0) { a = max(a, m); hot = max(hot * (1.0 - m), m * (0.2 + 0.35 * r + 0.55 * smoothstep(0.004, 0.001, abs(p.x)))); }
      }
    } else if (style == 2) {
      // Flames that lick outwards, highest above the card.
      float tall = 0.155 * (1.0 + 0.35 * smoothstep(0.2, -0.4, at.y)) * (0.75 + 0.25 * stir), f = 0.6 * noise(vec2(k * 38.0, d * 13.0 - t * 2.3), 38.0) + 0.4 * noise(vec2(k * 80.0, d * 24.0 - t * 3.6), 80.0), v = f * 1.3 - d / tall;
      a = smoothstep(0.1, 0.2, v); hot = 0.5 * smoothstep(0.3, 0.38, v) + 0.5 * smoothstep(0.55, 0.65, v);
    } else if (style == 3) {
      // Two waves around the card, and bubbles that leave them.
      float one = 0.042 + 0.013 * sin(PI2 * k * 11.0 - t * 2.0) + 0.006 * sin(PI2 * k * 19.0 + t * 1.6), two = 0.068 + 0.014 * sin(PI2 * k * 9.0 + t * 1.5);
      a = max(0.65 * inside(one - d), 0.3 * inside(two - d)); float crest = smoothstep(0.007, 0.002, abs(d - one)); a = max(a, crest); hot = max(crest, 0.35 * smoothstep(0.005, 0.001, abs(d - two)));
      vec2 c = cell(19.0, 0.0); float r = hash(c.yy), up = fract(t * (0.16 + 0.12 * r) + r * 7.0), size = 0.008 + 0.011 * hash(c.yy + 2.0), b = length(vec2(c.x + (r - 0.5) * 0.06 + 0.008 * sin(up * 12.0), d - 0.06 - up * 0.15)), ring = (smoothstep(0.0045, 0.001, abs(b - size)) + 0.25 * inside(size - b)) * smoothstep(1.0, 0.7, up) * smoothstep(0.0, 0.1, up);
      a = max(a, ring); hot = max(hot, ring);
    } else if (style == 4) {
      // Sparks that jump to another way several times a second.
      for (int i = 0; i < 2; i++) {
        float n = i == 0 ? 44.0 : 30.0, u = k * n, j = floor(u), beat = floor(t * (i == 0 ? 7.0 : 5.0)) + float(i) * 40.0, y0 = hash(vec2(j, beat)), y1 = hash(vec2(mod(j + 1.0, n), beat)), rise = (y1 - y0) * 0.085, y = 0.012 + y0 * 0.085 + rise * fract(u);
        float g = abs(d - y) / sqrt(1.0 + pow(rise * n / round1, 2.0)), on = i == 0 ? 1.0 : step(0.45, hash(vec2(floor(k * 6.0), beat))), line = smoothstep(0.0055, 0.002, g) * on; a = max(a, max(line, 0.5 * exp(-g / 0.014) * on)); hot = max(hot, line);
      }
    } else if (style == 5) {
      // Rings that wander off and bend on their way.
      float w = d / 0.052 - t * 0.55 + 0.3 * sin(PI2 * k * 6.0 + t * 0.9) * smoothstep(0.0, 0.1, d), ring = abs(fract(w) - 0.5) * 2.0, fade = smoothstep(0.2, 0.03, d); a = smoothstep(0.42, 0.12, ring) * fade; hot = max(hot, smoothstep(0.2, 0.0, ring) * fade * 0.8);
    } else if (style == 6) {
      // Spikes as around a blow in a comic, with a beat.
      float hit = 0.75 + 0.55 * stir * exp(-4.0 * fract(t * 0.75)); vec2 c = cell(38.0, 0.0); float tall = (0.05 + 0.1 * hash(c.yy) * (0.6 + 0.4 * mod(c.y, 2.0))) * hit, half1 = 0.5 * round1 / 38.0 / wide, v = (1.0 - d / tall) * half1 - abs(c.x);
      a = inside(v); hot = inside((1.0 - d / tall / 0.62) * half1 * 0.8 - abs(c.x));
    } else if (style == 7) {
      // Dark smoke. Something in it looks at you.
      float f = 0.65 * noise(vec2(k * 24.0 + t * 0.25, d * 9.0 - t * 0.6), 24.0) + 0.35 * noise(vec2(k * 52.0 - t * 0.3, d * 20.0 - t), 52.0); a = 0.92 * smoothstep(0.0, 0.32, f * 1.35 - d / 0.17); solid = 1.0; dark = mix(color, color * 0.25, smoothstep(0.0, 0.03, d)); hot = smoothstep(0.008, 0.004, d) * 0.7;
      vec2 c = cell(11.0, 0.0); float r = hash(c.yy + 1.0), blink = smoothstep(0.0, 0.06, abs(fract(t * 0.23 + r) - 0.5) - 0.02), awake = step(0.35, r), e = length(vec2(abs(c.x + (r - 0.5) * 0.1) - 0.0165, (d - 0.05 - 0.02 * r) / max(blink, 0.05) * 0.8)); e = smoothstep(0.0105, 0.0075, e) * awake; a = max(a, e); hot = max(hot, e);
    } else if (style == 8) {
      // A frame like that of a screen in a spaceship: cut corners, plates, a hatched strip and wires that end in dots. A glint goes over it, and the strip runs.
      vec2 b = card + 0.05 * wide; float f = cut(at, b, 0.05) / wide, g = cut(at, b + 0.045 * wide, 0.07) / wide, plate = 0.0, x = at.x, y = at.y, up = step(y, 0.0), left = step(x, 0.0);
      // Plates lie on the outside of the frame, and their ends are slanted.
      plate = max(plate, min(inside(x - card.x + 0.2 - f), inside(-card.y + 0.24 - y - f)) * inside(0.03 - f));
      plate = max(plate, inside(0.15 - abs(y + 0.02) - f) * left * step(card.x, -x) * inside(0.024 - f));
      plate = max(plate, inside(0.13 - abs(x + 0.07) - f) * (1.0 - up) * step(card.y, y) * inside(0.03 - f));
      plate = max(plate, inside(0.08 - abs(y - 0.24) - f) * (1.0 - left) * step(card.x, x) * inside(0.018 - f));
      plate = max(plate, inside(0.07 - abs(x + 0.17) - f) * up * step(card.y, -y) * inside(0.018 - f)); plate *= inside(f + 0.004);
      float strip = inside(0.075 - abs(x - 0.17)) * step(card.y, y) * inside(0.009 - abs(f - 0.019)) * smoothstep(0.42, 0.34, abs(fract((x + f) * 34.0 - t * 0.7) - 0.5) * 1.6);
      // One wire goes around the top left corner, the other one around the bottom right.
      vec2 o = b + 0.045 * wide; float wire = inside(max(0.0026, fwidth(g) * 0.6) - abs(g)) * max(step(x, 0.02) * step(y, -0.12), step(0.06, x) * step(0.02, y));
      float dots = min(min(length(at - vec2(0.02, -o.y)), length(at - vec2(-o.x, -0.12))), min(length(at - vec2(0.06, o.y)), length(at - vec2(o.x, 0.02)))) / wide; wire = max(wire, inside(max(0.0085, fwidth(d) * 1.3) - dots));
      float glint = smoothstep(0.1, 0.0, abs(fract((x + y * 0.6) * 0.42 - t * 0.28) - 0.5)), line = inside(max(0.0048, fwidth(f) * 0.9) - abs(f));
      a = max(max(plate, line), max(strip, wire)); hot = max(max(plate * 0.3, max(line, strip) * 0.45), wire * 0.6) + a * glint; solid = 0.92; glow *= 0.7;
    } else if (style == 9) {
      // Little stars drift away and twinkle.
      for (int i = 0; i < 3; i++) {
        float n = i == 0 ? 13.0 : i == 1 ? 17.0 : 11.0; vec2 c = cell(n, float(i) * 0.37); float r = hash(c.yy + float(i) * 9.0), up = fract(t * (0.13 + 0.1 * r) + r * 5.0), size = (0.024 + 0.03 * hash(c.yy + 4.0 + float(i))) * sin(up * 3.1416) * (0.8 + 0.2 * sin(t * 6.0 + r * 40.0));
        vec2 p = abs(vec2(c.x + (r - 0.5) * 0.09, d - 0.015 - up * 0.17)); float star = smoothstep(1.0, 0.75, sqrt(p.x / (size + 1e-4)) + sqrt(p.y / (size + 1e-4))), shine = 0.4 * exp(-length(p) / (size * 0.35 + 1e-4)); a = max(a, max(star, shine)); hot = max(hot, max(star, shine));
      }
    } else if (style == 10) {
      // Two small dragons chase each other around the card.
      float u = fract(k * 2.0 - t * 0.17), x = (u - 0.93) * round1 / 2.0 / wide / 1.45, body = smoothstep(0.12, 0.75, u) * step(u, 0.93), y = 0.068 + 0.022 * sin(PI2 * k * 12.0 - t * 2.4) * smoothstep(0.93, 0.8, u), g = (d - y) / 1.45, fin = 0.012 * abs(fract(k * 72.0) - 0.5) * 2.0;
      float skin = max(inside(0.019 * body - abs(g)), inside((0.017 + fin) * body - g) * step(0.0, g)), head = max(inside(0.03 - length(vec2(x * 0.75, g))), inside(0.018 - length(vec2(x - 0.028, g + 0.004)))), horn = inside((1.0 - (g - 0.01) / 0.045) * 0.009 - abs(x + 0.012 + (g - 0.01) * 0.6)) * step(0.01, g);
      a = max(skin, max(head, horn)); hot = max(hot * (1.0 - a), max(skin * (0.2 + 0.45 * smoothstep(-0.004, -0.012, g)), max(head * 0.45, horn))); float eye = inside(0.0065 - length(vec2(x - 0.006, g - 0.009))); dark = mix(color, color * 0.08, eye); hot *= 1.0 - eye; solid = 0.95;
    } else {
      // Pearls that go around slowly.
      vec2 c = cell(34.0, -t * 0.35); float big = mod(c.y, 2.0), r = length(vec2(c.x, d - 0.036)), size = mix(0.009, 0.016, big), pearl = inside(size - r); a = max(pearl * 0.9, 0.35 * exp(-r / 0.02)); hot = max(hot, pearl * (0.45 + 0.55 * smoothstep(size, 0.0, length(vec2(c.x + size * 0.3, d - 0.036 - size * 0.3)))));
    }
    // In your hand the card on the left stays readable.
    float clear = 1.0 - 0.7 * crowd * smoothstep(-card.x + 0.01, -card.x - 0.03, at.x) * smoothstep(-card.y - 0.04, -card.y + 0.02, at.y);
    // The line lies over the rest and does not fade there. A little of its light falls on what is around it.
    float w = 0.02 * border, on = w > 0.0 ? inside(w - max(far, 0.0)) : 0.0, light = border > 0.0 ? 0.65 * exp(-max(far - w, 0.0) / 0.022) : 0.0, rim = smoothstep(-0.03, -0.005, far) * power;
    a = max(a, glow) * edge * clear; vec3 c = mix(mix(dark, bright, clamp(hot, 0.0, 1.0)), line, max(on, light * (1.0 - 0.6 * hot))); a = min(max(a, max(on, light)) * rim, 1.0); if (a < 0.003) discard;
    gl_FragColor = vec4(linearToOutputTexel(vec4(c, 1.0)).rgb * a, a * mix(solid, 1.0, on));
  }`

interface Aura { id: string; mesh: Mesh<PlaneGeometry, ShaderMaterial>; tune: AuraTune; /** Seconds since it came. */ age: number; /** Its own clock, which slows down until it stands still. */ time: number; k: number; leaving: boolean }

/** Everything that shines, burns or sparkles on the table. It only looks: nothing here can be clicked. Effects end or come to rest, so an idle table is not drawn. */
export class Effects {
  private particles: Particles; private auras: Aura[] = []; private scene: Scene; private cards: Map<string, Card>
  constructor(scene: Scene, cards: Map<string, Card>) { this.scene = scene; this.cards = cards; this.particles = new Particles(scene) }

  /** Lets a burst go off on a card. With reduced motion there are none. `marker` is a place on the card, 0 to 1 from its top left. */
  burst(id: string, look: Emitter[], marker: [x: number, y: number] = [0.5, 0.5], tune = BURST) {
    const c = this.cards.get(id); if (!c || options.calm) return
    const spare = options.quality === 'low' ? { ...tune, amount: tune.amount * 0.5 } : tune, x = new Vector3(1, 0, 0).applyQuaternion(c.now.q)
    this.particles.add(scatter(look, spare, [(marker[0] - 0.5) * CARD_W, (marker[1] - 0.5) * CARD_H]), c.now.p, Math.atan2(-x.z, x.x))
  }
  /** Lets a burst go off at a pose that is no card, such as a spot in front of one. Calm and low quality are respected as in `burst`. */
  at(pose: { p: Vector3; q: Quaternion }, look: Emitter[], tune = BURST) {
    if (options.calm) return
    const spare = options.quality === 'low' ? { ...tune, amount: tune.amount * 0.5 } : tune, x = new Vector3(1, 0, 0).applyQuaternion(pose.q)
    this.particles.add(scatter(look, spare, [0, 0]), pose.p, Math.atan2(-x.z, x.x))
  }
  /** Puts an aura around a card, or takes it away. */
  aura(id: string, look: AuraLook | null, tune = AURA) {
    const old = this.auras.find(a => a.id === id && !a.leaving); if (!look) { if (old) old.leaving = true; return }
    const mesh = old?.mesh ?? new Mesh(auraGeometry, new ShaderMaterial({ ...BLEND, vertexShader: auraVertex, fragmentShader: auraFragment, uniforms: { color: { value: new Color() }, bright: { value: new Color() }, card: { value: new Vector2(CARD_W / 2, CARD_H / 2) }, time: { value: 0 }, stir: { value: 0 }, power: { value: 0 }, wide: { value: 1 }, crowd: { value: 0 }, line: { value: LINE }, border: { value: 1 }, style: { value: 0 } } }))
    const u = mesh.material.uniforms; u.color.value.set(look.color); u.bright.value.set(look.bright); u.style.value = STYLES.indexOf(look.style); u.wide.value = tune.width; u.border.value = tune.border
    if (old) { old.tune = tune; old.age = 0 } else { mesh.matrixAutoUpdate = false; mesh.frustumCulled = false; mesh.raycast = () => {}; this.scene.add(mesh); this.auras.push({ id, mesh, tune, age: 0, time: POSE, k: 0, leaving: false }) }
  }
  /** Takes everything away at once. */
  clear() { for (const a of this.auras) this.free(a); this.auras = []; this.particles.clear() }
  private free(a: Aura) { a.mesh.removeFromParent(); a.mesh.material.dispose() }

  /** Call it after the cards have moved. Returns true while anything here still changes. */
  update(dt: number): boolean {
    let moving = this.particles.update(dt); const m = new Matrix4(), s = new Vector3()
    this.auras = this.auras.filter(a => {
      const c = this.cards.get(a.id); if (!c || (a.leaving && a.k <= 0)) { this.free(a); moving = true; return false }
      const still = options.calm || a.age >= a.tune.settle, k = a.k, u = a.mesh.material.uniforms
      a.age += dt; a.k = Math.max(0, Math.min(1, a.k + (a.leaving ? -dt : dt) / 0.35))
      const stir = options.calm ? 0 : Math.min(1, Math.max(0, (a.tune.settle - a.age) / 1.5)); a.time += dt * stir * a.tune.speed; u.time.value = a.time; u.stir.value = stir; u.power.value = a.k * a.tune.strength
      const inHand = c.held && c.view.zone === HAND; u.crowd.value = inHand && c.view.index > 0 ? 1 : 0; onTop(a.mesh, inHand); a.mesh.matrix.copy(m.compose(c.now.p, c.now.q, s.setScalar(c.now.s)))
      if (!still || a.k !== k || a.leaving) moving = true
      return true
    })
    return moving
  }
}

// ---- The looks to choose from

const EMBERS: Emitter = { shape: 'ember', n: 9, from: 'marker', wait: 0.35, over: 0.9, life: [0.8, 1.5], size: [0.045, 0.02], up: [0.2, 0.5], out: 0.12, drag: 1.2, lift: 0.1, sway: 0.03, young: '#ffb43c', old: '#e2401a', solid: 0.4 }
export const BURNS: Record<string, { title: string; text: string; look: Emitter[] }> = {
  A: { title: 'Little flames', text: 'A few round flames, as if drawn, pop up around the marker.', look: [
    { shape: 'toon', n: 9, from: 'marker', over: 0.55, life: [0.55, 0.95], size: [0.13, 0.25], up: [0.15, 0.45], out: 0.32, drag: 2.5, lift: 0.12, sway: 0.02, young: '#ff9a1f', old: '#ee4a1c', solid: 1 }, EMBERS] },
  B: { title: 'Campfire', text: 'Soft fire runs over the whole card, with a little smoke after it.', look: [
    { shape: 'smoke', n: 7, from: 'card', wait: 0.45, over: 0.5, life: [0.9, 1.5], size: [0.2, 0.5], up: [0.3, 0.5], out: 0.08, drag: 1, lift: 0.05, sway: 0.03, young: '#6b5c55', old: '#3c383a', solid: 1 },
    { shape: 'flame', n: 46, from: 'card', over: 0.8, life: [0.45, 0.8], size: [0.24, 0.32], up: [0.1, 0.45], out: 0.05, drag: 1.5, lift: 0.4, sway: 0.01, young: '#ff9226', old: '#d92a0c', solid: 0.55 }, { ...EMBERS, from: 'card', n: 14 }] },
  C: { title: 'Sparkler', text: 'Sparks jump out of the marker and fall back onto the table.', look: [
    { shape: 'ember', n: 60, from: 'marker', over: 0.35, life: [0.5, 1.1], size: [0.055, 0.025], up: [0.7, 1.7], out: 0.75, drag: 0.8, lift: -3.4, sway: 0, young: '#ffd873', old: '#ff5a1c', solid: 0.4 },
    { shape: 'toon', n: 4, from: 'marker', over: 0.15, life: [0.4, 0.6], size: [0.15, 0.24], up: [0.1, 0.2], out: 0.1, drag: 2, lift: 0.1, sway: 0.01, young: '#ff9a1f', old: '#ee4a1c', solid: 1 }] },
  D: { title: 'Ring of fire', text: 'Small flames chase each other around the border of the card.', look: [
    { shape: 'toon', n: 34, from: 'border', over: 0.85, life: [0.45, 0.7], size: [0.1, 0.19], up: [0.05, 0.16], out: 0.02, drag: 2, lift: 0.1, sway: 0.008, young: '#ff9a1f', old: '#ee4a1c', solid: 1 }, { ...EMBERS, from: 'border', n: 16, over: 1.1 }] },
}
/** Around cards that can be played. All are green, so they mean the same; each type moves in its own way. The first is for cards without a type. */
export const AURAS: Record<string, { title: string; text: string; look: AuraLook }> = {
  plain: { title: 'No type', text: 'The soft glow that breathes, for Trainers and others.', look: { style: 'plain', color: '#35c75a', bright: '#c8ff9e' } },
  grass: { title: 'Grass', text: 'A vine with leaves that sway.', look: { style: 'grass', color: '#2f9e3c', bright: '#a8ec6a' } },
  fire: { title: 'Fire', text: 'Green flames, highest above the card.', look: { style: 'fire', color: '#35b83a', bright: '#eaff8a' } },
  water: { title: 'Water', text: 'Waves run around the card and bubbles rise.', look: { style: 'water', color: '#1fb878', bright: '#c4ffe6' } },
  lightning: { title: 'Lightning', text: 'Sparks jump along the border.', look: { style: 'lightning', color: '#58d83a', bright: '#f2ffb8' } },
  psychic: { title: 'Psychic', text: 'Rings bend and wander off.', look: { style: 'psychic', color: '#34c983', bright: '#ccffdc' } },
  fighting: { title: 'Fighting', text: 'Spikes from a comic, with a beat.', look: { style: 'fighting', color: '#3f9f2f', bright: '#c6f268' } },
  darkness: { title: 'Darkness', text: 'Dark smoke with eyes in it that blink.', look: { style: 'darkness', color: '#1f7a42', bright: '#a6ff8c' } },
  metal: { title: 'Metal', text: 'The frame of a spaceship screen, with plates, wires and a glint.', look: { style: 'metal', color: '#1fd67a', bright: '#e4fff0' } },
  fairy: { title: 'Fairy', text: 'Little stars drift away over a faint glow.', look: { style: 'fairy', color: '#4fd67c', bright: '#efffd0' } },
  dragon: { title: 'Dragon', text: 'Two small dragons chase each other.', look: { style: 'dragon', color: '#249a52', bright: '#b6f59a' } },
  colorless: { title: 'Colorless', text: 'Pearls go around slowly.', look: { style: 'colorless', color: '#6fce8b', bright: '#f2fff2' } },
}
