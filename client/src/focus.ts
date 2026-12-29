import { type Box3, Camera, FramebufferTexture, HalfFloatType, type IUniform, LinearFilter, type Mesh, Scene, type Texture, Vector2, type Vector3, WebGLRenderTarget } from 'three'
import { place, quad } from './occlusion.ts'

/** Up to here, in units of the game, everything is sharp, or as far as our own table goes. From `FAR` on it gets no softer, but it takes at least `SLOWLY` to get there. */
const NEAR = 10, FAR = 42, SLOWLY = 14
/** How far a point far away spreads, as a part of the height of the window. */
const SPREAD = 0.004, STRENGTH = 2

/** How strong it is. `?dof=1` in the address makes it half as strong as usual, and `?dof=0` turns it off. */
export function dofAsked(search = globalThis.location?.search ?? ''): number {
  const v = new URLSearchParams(search).get('dof'), n = v ? Number(v) : STRENGTH; return n >= 0 ? Math.min(n, 4) : STRENGTH
}
/** Bright things count for more, as in a real lens, where a lamp out of focus is a bright disc. The screen shows nothing brighter than white, so this makes up for it; `shown` is the exact way back, so plain areas keep their colour. */
const light = /* glsl */`
  const float MORE = 0.75;
  vec3 real(vec3 c) { c = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); return c / (1.0 - MORE * max(c.r, max(c.g, c.b))); }
  vec3 shown(vec3 c) { c /= 1.0 + MORE * max(c.r, max(c.g, c.b)); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }`
const half = () => new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter })

/**
 * Puts what is far away out of focus, as a camera that looks at the table would. It comes after all solid things and before the transparent ones, which stay sharp.
 * At half the size it gathers the picture ("Next Generation Post Processing in Call of Duty: Advanced Warfare", by Jimenez, 2014), with how far each pixel spreads next to its
 * colour; then come a wide blur, a small one that fills its gaps, and the way back to the full size, which does not go over edges.
 */
export class Focus {
  private over: Mesh; private picture = new FramebufferTexture(1, 1); private size = new Vector2(); private range = { value: new Vector2(NEAR, FAR) }
  private halves = [half(), half()]; private steps: { scene: Scene; to: number }[] = []; private cam = new Camera()
  constructor(scene: Scene, shared: Record<string, IUniform>, strength: number) {
    const picture = { value: this.picture as Texture }, sees = { ...shared, picture, range: this.range }, [a, b] = this.halves
    // In pixels of the full size.
    const spread = /* glsl */`uniform vec2 range; float spread(float z) { return smoothstep(range.x, range.y, z) * ${(SPREAD * strength).toFixed(5)} * float(textureSize(depths, 0).y); }`
    const step = (to: number, from: Texture | null, shader: string, more: Record<string, IUniform> = {}) => { const s = new Scene(); s.add(quad(shader, { ...more, from: { value: from } })); this.steps.push({ scene: s, to }) }
    step(0, null, /* glsl */`
      ${place} ${spread} ${light} uniform sampler2D picture;
      void main() {
        // What is sharp stays out of it, or it would shine around itself.
        ivec2 at = ivec2(gl_FragCoord.xy) * 2; vec4 sum = vec4(0.0); float all = 0.0;
        for (int i = 0; i < 4; i++) { ivec2 q = min(at + ivec2(i & 1, i >> 1), textureSize(depths, 0) - 1); float r = spread(away(q)), w = r + 1e-3; sum += vec4(real(texelFetch(picture, q, 0).rgb), r * 0.5) * w; all += w; }
        gl_FragColor = sum / all;
      }`, sees)
    const blur = (taps: number, wide: string) => /* glsl */`
      uniform sampler2D from;
      void main() {
        vec2 size = vec2(textureSize(from, 0)); vec4 own = texelFetch(from, ivec2(gl_FragCoord.xy), 0); gl_FragColor = own; if (own.a < 0.2) return;
        vec3 sum = own.rgb; float all = 1.0, wide = ${wide};
        for (int i = 1; i < ${taps}; i++) {
          float r = sqrt(float(i) / float(${taps - 1})) * wide, a = float(i) * 2.399963; vec4 c = texture2D(from, (gl_FragCoord.xy + r * vec2(cos(a), sin(a))) / size);
          // Only what spreads as far as this gets here.
          float w = clamp(c.a - r + 1.0, 0.0, 1.0) * smoothstep(0.0, 0.5, c.a); sum += c.rgb * w; all += w;
        }
        gl_FragColor.rgb = sum / all;
      }`
    step(1, a.texture, blur(56, 'own.a')); step(0, b.texture, blur(9, 'max(0.8, own.a * 0.22)'))
    this.over = quad(/* glsl */`
      ${place} ${spread} ${light} uniform sampler2D picture; uniform sampler2D soft;
      void main() {
        ivec2 at = ivec2(gl_FragCoord.xy); vec4 own = texelFetch(picture, at, 0); float r = spread(away(at)); gl_FragColor = own; if (r < 0.4) return;
        vec2 p = gl_FragCoord.xy * 0.5 - 0.5, k = fract(p); ivec2 q = ivec2(floor(p)), most = textureSize(soft, 0) - 1; vec3 sum = vec3(0.0); float all = 0.0;
        for (int i = 0; i < 4; i++) {
          ivec2 o = ivec2(i & 1, i >> 1); vec4 c = texelFetch(soft, clamp(q + o, ivec2(0), most), 0); vec2 near = mix(1.0 - k, k, vec2(o));
          float w = near.x * near.y * exp(-3.0 * abs(c.a * 2.0 - r) / r) + 1e-5; sum += c.rgb * w; all += w;
        }
        float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
        gl_FragColor.rgb = shown(mix(real(own.rgb), sum / all, smoothstep(0.4, 2.0, r))) + grain / 255.0;
      }`, { ...sees, soft: { value: a.texture } }, { transparent: true })
    this.over.renderOrder = -999; scene.add(this.over)
    this.over.onBeforeRender = gl => {
      const { x, y } = gl.getDrawingBufferSize(this.size), old = this.picture
      if (old.image.width !== x || old.image.height !== y) { old.dispose(); picture.value = this.picture = new FramebufferTexture(x, y); for (const h of this.halves) h.setSize(Math.ceil(x / 2), Math.ceil(y / 2)) }
      gl.copyFramebufferToTexture(this.picture); const before = gl.getRenderTarget(), { autoReset } = gl.info; gl.info.autoReset = false
      for (const { scene, to } of this.steps) { gl.setRenderTarget(this.halves[to]); gl.render(scene, this.cam) }
      gl.setRenderTarget(before); gl.info.autoReset = autoReset
    }
  }
  /** Keeps everything on this table sharp, seen from here. */
  keep(table: Box3, eye: Vector3) {
    const far = Math.hypot(...(['x', 'y', 'z'] as const).map(k => Math.max(Math.abs(table.min[k] - eye[k]), Math.abs(table.max[k] - eye[k])))), near = Math.max(NEAR, far + 0.5); this.range.value.set(near, Math.max(FAR, near + SLOWLY))
  }
  set on(on: boolean) { this.over.visible = on }
}
