import {
  CustomBlending, DepthTexture, DstColorFactor, type IUniform, LinearFilter, type Material, Mesh, MeshBasicMaterial, NearestFilter, OneFactor, type Object3D, type PerspectiveCamera, PlaneGeometry, RedFormat, Scene, ShaderMaterial, UnsignedIntType,
  Vector2, type WebGLRenderer, WebGLRenderTarget, ZeroFactor,
} from 'three'

/** How far things darken what is next to them: a part of how far away they are, so that cards and shelves both get it, but within these units of the game. */
const REACH = 0.05, LEAST = 0.3, MOST = 2
/** How dark corners get. At 1 they are as dark as they would be if light came evenly from everywhere. */
const DEPTH = 0.85

/** Covers the whole picture. */
export const quad = (fragmentShader: string, uniforms: Record<string, IUniform>, more: object = {}) => {
  const m = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ depthTest: false, depthWrite: false, uniforms, vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader, ...more }))
  m.frustumCulled = false; m.raycast = () => {}; return m
}
/** How far away a pixel is, and where it is seen from the camera. `lens` is what the camera multiplies with, `ends` its near and far. */
export const place = /* glsl */`
  uniform highp sampler2D depths; uniform vec2 lens; uniform vec2 ends;
  float away(ivec2 p) { float d = texelFetch(depths, clamp(p, ivec2(0), textureSize(depths, 0) - 1), 0).r; return ends.x * ends.y / (ends.y - d * (ends.y - ends.x)); }
  vec3 seen(ivec2 p) { float z = away(p); return vec3(((vec2(p) + 0.5) / vec2(textureSize(depths, 0)) * 2.0 - 1.0) / lens * z, -z); }`

/**
 * Darkens corners and where things touch, as less light gets there. It looks at how deep everything in the picture is ("GTAO", by Jimenez and others, 2016), at half its size, and
 * smooths that without going over edges. It is laid over all solid things before the first transparent one is drawn.
 */
export class Occlusion {
  private depth = new WebGLRenderTarget(1, 1, { minFilter: NearestFilter, magFilter: NearestFilter, depthTexture: new DepthTexture(1, 1, UnsignedIntType) })
  private half = new WebGLRenderTarget(1, 1, { format: RedFormat, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter })
  private plain = new MeshBasicMaterial({ colorWrite: false }); private flat = new Scene(); private size = new Vector2()
  /** How deep the picture is, for others who need that too. */
  readonly shared = { depths: { value: this.depth.depthTexture }, lens: { value: new Vector2() }, ends: { value: new Vector2() } }
  private over: Mesh; private hidden: Object3D[] = []
  constructor(scene: Scene) {
    this.flat.add(quad(/* glsl */`
      ${place}
      const float PI = 3.14159265;
      void main() {
        ivec2 at = ivec2(gl_FragCoord.xy) * 2; vec3 p = seen(at);
        // Which way it faces: of the two neighbours on each side, the one that lies on the same thing.
        vec3 l = p - seen(at - ivec2(1, 0)), r = seen(at + ivec2(1, 0)) - p, b = p - seen(at - ivec2(0, 1)), t = seen(at + ivec2(0, 1)) - p;
        vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t)), v = normalize(-p);
        float reach = clamp(-p.z * ${REACH}, ${LEAST.toFixed(2)}, ${MOST.toFixed(2)}), wide = min(reach * lens.y / -p.z * 0.5 * float(textureSize(depths, 0).y), 160.0);
        // Neighbours look in other directions, and the smoothing puts 4 by 4 of them together.
        ivec2 cell = ivec2(gl_FragCoord.xy) & 3; float turn = float((cell.x * 5 + cell.y * 7 + (cell.x ^ cell.y) * 4) & 15) / 16.0, start = float((cell.x * 3 + cell.y * 9 + 2) & 15) / 16.0, sum = 0.0;
        for (int s = 0; s < 3; s++) {
          float a = (float(s) + turn) * PI / 3.0; vec2 o = vec2(cos(a), sin(a)); vec3 d = vec3(o, 0.0), side = normalize(cross(d, v)), along = cross(v, side);
          vec3 on = n - side * dot(n, side); float size = length(on), lean = sign(dot(on, along)) * acos(clamp(dot(on, v) / max(size, 1e-4), -1.0, 1.0)); vec2 top = vec2(-1.0);
          for (int i = 0; i < 5; i++) {
            float k = (float(i) + start + 0.1) / 5.1; ivec2 to = ivec2(round(o * max(k * k * wide, float(i) + 1.5)));
            vec3 x = seen(at + to) - p, y = seen(at - to) - p; float fx = length(x), fy = length(y);
            // What is too far in front does not count, and gets there slowly.
            top = max(top, vec2(mix(-1.0, dot(x, v) / fx, clamp(2.0 - 2.0 * fx / reach, 0.0, 1.0)), mix(-1.0, dot(y, v) / fy, clamp(2.0 - 2.0 * fy / reach, 0.0, 1.0))));
          }
          float h1 = lean + max(-acos(clamp(top.y, -1.0, 1.0)) - lean, -PI / 2.0), h2 = lean + min(acos(clamp(top.x, -1.0, 1.0)) - lean, PI / 2.0);
          sum += size * 0.25 * (2.0 * cos(lean) + 2.0 * (h1 + h2) * sin(lean) - cos(2.0 * h1 - lean) - cos(2.0 * h2 - lean));
        }
        // In a gap as narrow as a pixel nobody can tell which way it faces.
        float torn = max(min(abs(l.z), abs(r.z)), min(abs(b.z), abs(t.z))) / -p.z;
        gl_FragColor = vec4(mix(clamp(sum / 3.0 + 0.03, 0.3, 1.0), 1.0, smoothstep(0.012, 0.03, torn)));
      }`, this.shared))
    this.over = quad(/* glsl */`
      ${place} uniform sampler2D light;
      void main() {
        ivec2 at = ivec2(gl_FragCoord.xy), base = (at >> 1) - 1 - (1 - (at & 1)), most = textureSize(light, 0) - 1; float z = away(at), sum = 0.0, all = 0.0;
        // How much further away the same surface is one pixel on.
        vec2 slope = vec2(away(at + ivec2(1, 0)) - z, away(at + ivec2(0, 1)) - z), back = vec2(z - away(at - ivec2(1, 0)), z - away(at - ivec2(0, 1)));
        slope = mix(back, slope, vec2(lessThan(abs(slope), abs(back))));
        for (int i = 0; i < 16; i++) {
          ivec2 q = clamp(base + ivec2(i & 3, i >> 2), ivec2(0), most); float w = exp(-abs(away(q * 2) - z - dot(vec2(q * 2 - at), slope)) / (0.004 * z)) + 0.01;
          sum += texelFetch(light, q, 0).r * w; all += w;
        }
        gl_FragColor = vec4(vec3(pow(sum / all, ${DEPTH.toFixed(2)})), 1.0);
      }`, { ...this.shared, light: { value: this.half.texture } }, { transparent: true, blending: CustomBlending, blendSrc: DstColorFactor, blendDst: ZeroFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor })
    this.over.renderOrder = -1000; scene.add(this.over)
  }
  set on(on: boolean) { this.over.visible = on }

  /** Call it before the picture is drawn, with the same camera. */
  update(gl: WebGLRenderer, scene: Scene, cam: PerspectiveCamera) {
    if (!this.over.visible) return
    const { x, y } = gl.getDrawingBufferSize(this.size), { shared, hidden } = this, before = gl.getRenderTarget(), { background } = scene
    this.depth.setSize(x, y); this.half.setSize(Math.ceil(x / 2), Math.ceil(y / 2)); shared.lens.value.set(cam.projectionMatrix.elements[0], cam.projectionMatrix.elements[5]); shared.ends.value.set(cam.near, cam.far)
    // Only what is solid.
    scene.traverseVisible(o => { const m = (o as Mesh).material as Material | Material[] | undefined; if (m && [m].flat().some(q => q.transparent || !q.depthWrite) && o.layers.isEnabled(0)) { o.layers.disable(0); hidden.push(o) } })
    scene.background = null; scene.overrideMaterial = this.plain; gl.setRenderTarget(this.depth); gl.render(scene, cam)
    scene.overrideMaterial = null; scene.background = background; for (const o of hidden) o.layers.enable(0); hidden.length = 0
    gl.setRenderTarget(this.half); gl.render(this.flat, cam); gl.setRenderTarget(before)
  }
}
