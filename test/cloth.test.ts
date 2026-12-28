import assert from 'node:assert/strict'
import test from 'node:test'
import { MeshLambertMaterial, ShaderLib, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three'
import { BEND, cloth, clothGeometry, CORNER, HEM } from '../client/src/cloth.ts'
import { TOP } from '../client/src/models.ts'
import { MAT_D, MAT_W } from '../shared/layout.ts'

const { position: p, normal, uv, stitch } = clothGeometry().attributes, all = Array.from({ length: p.count }, (_, i) => i)
/** How far in from the outline with its round corners. */
const inset = (x: number, z: number) => { const a = Math.abs(x) - MAT_W / 2 + CORNER, b = Math.abs(z) - MAT_D / 2 + CORNER; return CORNER - (a > 0 && b > 0 ? Math.hypot(a, b) : Math.max(a, b)) }

test('a mat is flat where cards lie, and stays within its size', () => {
  for (const i of all) {
    const far = inset(p.getX(i), p.getZ(i)); assert.ok(far > -1e-6, 'nothing sticks out'); assert.ok(p.getY(i) <= 0 && p.getY(i) >= TOP - 0.005)
    if (far > BEND + 1e-6) { assert.equal(p.getY(i), 0); assert.equal(normal.getY(i), 1) }
  }
  assert.ok(Math.min(...all.map(i => p.getY(i))) < TOP, 'it does not float'); assert.ok(HEM < 0.045, 'the hem ends before the line printed around the mat')
  const reach = Math.max(...all.map(i => p.getX(i))); assert.ok(reach > MAT_W / 2 - 0.01)
})

test('the print lies on it as seen from above', () => {
  for (const i of all) { assert.ok(Math.abs(uv.getX(i) - (p.getX(i) / MAT_W + 0.5)) < 1e-6); assert.ok(Math.abs(uv.getY(i) - (0.5 - p.getZ(i) / MAT_D)) < 1e-6) }
})

test('all of it faces out, and the stitches close up around it', () => {
  const index = clothGeometry().index!, v = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)]; let area = 0
  for (let t = 0; t < index.count; t += 3) {
    const [a, b, c] = [0, 1, 2].map(k => v(index.getX(t + k))), e = b.map((n, k) => n - a[k]), f = c.map((n, k) => n - a[k]), up = e[2] * f[0] - e[0] * f[2]
    assert.ok(up > -1e-4); area += up / 2
  }
  assert.ok(area > MAT_W * MAT_D * 0.98 && area < MAT_W * MAT_D); assert.ok(Number.isInteger(Math.max(...all.map(i => stitch.getX(i)))))
})

test('cloth goes on top of what a material already does', () => {
  const compile = (m: MeshLambertMaterial) => { const s = { uniforms: {}, vertexShader: ShaderLib.lambert.vertexShader, fragmentShader: ShaderLib.lambert.fragmentShader } as WebGLProgramParametersWithUniforms; m.onBeforeCompile(s, null as unknown as WebGLRenderer); return s }
  const printed = new MeshLambertMaterial(); printed.onBeforeCompile = s => { s.uniforms.ink = { value: 1 }; s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'PRINT') }
  const s = compile(cloth(printed, '#ffffff')); assert.ok(s.uniforms.ink && s.uniforms.clothHem && s.uniforms.clothFine)
  const at = ['PRINT', 'vec2 clothBend', 'clothX * clothBend.x'].map(w => s.fragmentShader.indexOf(w)); assert.ok(at[0] > 0 && at[0] < at[1] && at[1] < at[2]); assert.match(s.vertexShader, /clothStitch = stitch/)
  assert.notEqual(printed.customProgramCacheKey(), cloth(new MeshLambertMaterial()).customProgramCacheKey(), 'other prints need programs of their own')
  assert.equal(cloth(new MeshLambertMaterial(), '#123456').customProgramCacheKey(), cloth(new MeshLambertMaterial()).customProgramCacheKey(), 'all colours share one')
  const named = new MeshLambertMaterial(); named.customProgramCacheKey = () => 'print'; assert.equal(cloth(named).customProgramCacheKey(), 'cloth print')
})
