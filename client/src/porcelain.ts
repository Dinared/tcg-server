import { Color, type MeshLambertMaterial } from 'three'
import { FLOOR, HOME } from '../../shared/layout.ts'

/** The room in lengths of its model, as tools/room.py builds it. */
const UNIT = HOME.y - FLOOR
/** What shines in the glaze: the windows, and the lamps when they are on. The lights of the room set it. */
export const gleam = { windows: { value: new Color() }, lamps: { value: 0 } }
const f = (n: number) => n.toFixed(5)

// The glaze mirrors a simple picture of the room: we follow the mirrored line of sight to the wall, the ceiling or the floor, and see if there is a window or a lamp.
const PARS = /* glsl */`
  uniform vec3 gleamWindows; uniform float gleamLamps;
  float gleamBox(vec2 p, vec2 size, float soft) { vec2 d = smoothstep(size + soft, size - soft, abs(p)); return d.x * d.y; }
  vec3 gleamRoom(vec3 from, vec3 to, float blur) {
    vec3 room = vec3(9.0, 1.75, 9.0), way = 1.0 / (sign(to + 1e-6) * max(abs(to), 1e-4)), far = (sign(way) * room - (from - vec3(0.0, 1.75, 0.0))) * way;
    float t = min(far.x, min(far.y, far.z)), soft = 0.02 + blur * max(t, 0.0); vec3 p = from + to * t;
    vec3 c = mix(vec3(0.07, 0.06, 0.05), vec3(0.32, 0.31, 0.29), smoothstep(-0.5, 0.7, to.y)) * (0.5 + 0.5 * gleamLamps + dot(gleamWindows, vec3(0.05)));
    // Four windows with a cross in each, all in the wall on the left.
    if (to.x < 0.0) { vec2 q = vec2(abs(abs(p.z) - 4.2) - 2.1, p.y - 1.925); float bars = max(smoothstep(0.035 + soft, 0.035, abs(q.x)), smoothstep(0.035 + soft, 0.035, abs(q.y))) / (1.0 + soft * 12.0);
      c += gleamWindows * gleamBox(q, vec2(0.85, 0.925), soft) * (1.0 - bars) * smoothstep(0.3, 0.0, p.x + 9.0); }
    if (to.y > 0.0) { vec2 q = vec2(abs(p.x), abs(p.z)); float on = max(gleamBox(q - vec2(1.25, 0.0), vec2(0.42), soft), gleamBox(q - vec2(3.75, 4.6), vec2(0.42), soft));
      c += vec3(1.0, 0.88, 0.72) * 14.0 * gleamLamps * on * smoothstep(3.2, 3.5, p.y); }
    return c;
  }`
const CLAY = /* glsl */`
    // White clay is a little brighter than other things, but keeps its shape in strong light: what is very bright comes closer to white slowly.
    outgoingLight *= 1.3; float most = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b)), kept = most < 0.4 ? most : 0.4 + 0.46 * (1.0 - exp(-(most - 0.4) / 0.9));
    outgoingLight *= kept / max(most, 1e-4);`
/** `first` changes the material under the glaze, and `least` is how much it mirrors when seen straight on. */
const glaze = (first: string, least: number) => /* glsl */`
  {${first}
    vec3 look = normalize(vViewPosition), n = normalize(normal); float facing = clamp(dot(look, n), 0.0, 1.0), mirror = ${f(least)} + 0.6 * pow(1.0 - facing, 5.0);
    vec3 from = (cameraPosition - vViewPosition * mat3(viewMatrix) - vec3(0.0, ${f(FLOOR)}, 0.0)) / ${f(UNIT)}, to = reflect(-look, n) * mat3(viewMatrix);
    outgoingLight = outgoingLight * (1.0 - mirror) + gleamRoom(from, to, 0.02 + 0.7 * length(fwidth(n))) * mirror;
  }
  #include <opaque_fragment>`

/** Lets a lit material mirror the windows and lamps of the room. */
function shiny(mat: MeshLambertMaterial, key: string, end: string): MeshLambertMaterial {
  const before = mat.onBeforeCompile
  mat.onBeforeCompile = (s, gl) => {
    before.call(mat, s, gl); s.uniforms.gleamWindows = gleam.windows; s.uniforms.gleamLamps = gleam.lamps
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${PARS}`).replace('#include <opaque_fragment>', end)
  }
  mat.customProgramCacheKey = () => key
  return mat
}
/** Makes a lit material look like glazed porcelain. `key` tells apart materials that change the same shader in another way first. */
export const porcelain = (mat: MeshLambertMaterial, key = '') => shiny(mat, `porcelain ${key}`, glaze(CLAY, 0.07))
/** Puts clear, polished lacquer over a lit material, which keeps its own colour below. */
export const lacquer = (mat: MeshLambertMaterial) => shiny(mat, 'lacquer', glaze('', 0.005))
