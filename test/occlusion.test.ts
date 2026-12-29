import assert from 'node:assert/strict'
import test from 'node:test'
import { BoxGeometry, Color, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, type WebGLRenderer } from 'three'
import { dofAsked } from '../client/src/focus.ts'
import { Occlusion } from '../client/src/occlusion.ts'

test('only solid things darken corners, and the scene is left as it was', () => {
  const scene = new Scene(), sky = scene.background = new Color('#123456'), add = (m: object) => { const o = new Mesh(new BoxGeometry(), new MeshBasicMaterial(m)); scene.add(o); return o }
  const o = new Occlusion(scene), solid = add({}), glass = add({ transparent: true }), mark = add({ depthWrite: false }), drawn: Scene[] = []; let target: unknown = null
  const gl = { getDrawingBufferSize: (v: { set(x: number, y: number): unknown }) => v.set(801, 601), getRenderTarget: () => target, setRenderTarget: (t: unknown) => { target = t }, render: (s: Scene) => {
    drawn.push(s); if (s !== scene) return
    assert.ok(s.overrideMaterial && !s.background && target); assert.deepEqual([solid, glass, mark].map(q => q.layers.isEnabled(0)), [true, false, false])
  } } as unknown as WebGLRenderer
  o.update(gl, scene, new PerspectiveCamera()); assert.equal(drawn.length, 2); assert.ok(drawn[0] === scene)
  assert.ok(target === null && scene.background === sky && !scene.overrideMaterial); assert.ok([solid, glass, mark].every(q => q.layers.isEnabled(0)))
  o.on = false; o.update(gl, scene, new PerspectiveCamera()); assert.equal(drawn.length, 2, 'turned off it costs nothing')
})
test('depth of field can be changed and turned off in the address', () => {
  for (const [q, n] of [['', 2], ['?fps', 2], ['?dof', 2], ['?dof=0.5', 0.5], ['?dof=0', 0], ['?dof=x', 2], ['?dof=-1', 2], ['?dof=99', 4]] as const) assert.equal(dofAsked(q), n, q)
})
