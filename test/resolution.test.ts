import assert from 'node:assert/strict'
import test from 'node:test'
import { rendererName, Resolution } from '../client/src/resolution.ts'

test('resolution falls after sustained slow frames and recovers more slowly', () => {
  const r = new Resolution()
  r.configure('high', 3)
  const frames = (count: number, ms: number) => { for (let i = 0; i < count; i++) r.sample(ms) }
  frames(10, 1000)
  frames(49, 30)
  assert.equal(r.ratio, 2)
  r.sample(30)
  assert.equal(r.ratio, 1.75)
  frames(300, 30)
  assert.equal(r.ratio, 0.75)
  frames(375, 16)
  assert.equal(r.ratio, 0.75)
  r.sample(16)
  assert.equal(r.ratio, 1)
  frames(2000, 16)
  assert.equal(r.ratio, 2)
})

test('quality changes reset samples and respect the original pixel ratios', () => {
  const r = new Resolution()
  r.configure('veryhigh', 1.5)
  assert.equal(r.ratio, 1.5)
  for (let i = 0; i < 49; i++) r.sample(30)
  r.configure('medium', 2)
  r.sample(30)
  assert.equal(r.ratio, 1)
  r.configure('low', 0.8)
  for (let i = 0; i < 500; i++) r.sample(16)
  assert.equal(r.ratio, 0.8 * 0.75)
})

test('renderer diagnostics tolerate browsers that hide the GPU', () => {
  assert.equal(rendererName({ getExtension: () => null } as unknown as WebGLRenderingContext), 'Renderer unavailable')
})
