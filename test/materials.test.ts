import assert from 'node:assert/strict'
import test from 'node:test'
import { MeshLambertMaterial, ShaderLib, Vector3, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three'
import { upholstery } from '../client/src/cloth.ts'
import { porcelain } from '../client/src/porcelain.ts'

/** The program for the graphics card that a material makes of the usual one. */
const built = (m: MeshLambertMaterial) => { const s = { uniforms: {}, vertexShader: ShaderLib.lambert.vertexShader, fragmentShader: ShaderLib.lambert.fragmentShader }; m.onBeforeCompile(s as unknown as WebGLProgramParametersWithUniforms, null as unknown as WebGLRenderer); return s }

test('the cloth finds its places in the shader of three.js', () => {
  const cloth = built(upholstery(new MeshLambertMaterial(), new Vector3())); assert.match(cloth.vertexShader, /coverAt = uv/); assert.match(cloth.fragmentShader, /vec3 coverBend = /); assert.match(cloth.fragmentShader, /normal \+ coverBend/)
})

test('the glaze finds its places in the shader of three.js', () => {
  const glaze = built(porcelain(new MeshLambertMaterial())); assert.match(glaze.fragmentShader, /vec3 gleamRoom\(/); assert.match(glaze.fragmentShader, /gleamRoom\(from, to/); assert.ok('gleamWindows' in glaze.uniforms)
})
