import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decodeGif, isGif } from '../client/src/gif.ts'

const RED = [255, 0, 0, 255], BLUE = [0, 0, 255, 255], NONE = [0, 0, 0, 0]
/** Packs numbers of a palette of 4 without any shortening: a clear code comes before the code width would grow. */
function pack(pixels: number[]): number[] {
  const bits: number[] = [], put = (c: number) => { for (let i = 0; i < 3; i++) bits.push(c >> i & 1) }
  pixels.forEach((p, i) => { if (i % 2 === 0) put(4); put(p) }); put(5)
  const bytes: number[] = []; for (let i = 0; i < bits.length; i += 8) bytes.push(bits.slice(i, i + 8).reduce((n, b, k) => n | b << k, 0))
  return [2, bytes.length, ...bytes, 0]
}
/** A picture at a place, with 0 as the see-through colour, 1 red and 2 blue. */
const picture = (o: { at?: number[]; pixels: number[]; time?: number; after?: number; woven?: boolean }) => { const [x, y, w, h] = o.at ?? [0, 0, 2, 2]; return [0x21, 0xf9, 4, (o.after ?? 0) << 2 | 1, o.time ?? 5, 0, 0, 0, 0x2c, x, 0, y, 0, w, 0, h, 0, o.woven ? 0x40 : 0, ...pack(o.pixels)] }
const gif = (w: number, h: number, ...pictures: number[][]) => new Uint8Array([...Buffer.from('GIF89a'), w, 0, h, 0, 0x81, 0, 0, 0, 0, 0, 255, 0, 0, 0, 0, 255, 0, 0, 0, ...pictures.flat(), 0x3b])
const seen = (rgba: Uint8ClampedArray) => Array.from({ length: rgba.length / 4 }, (_, i) => [...rgba.subarray(i * 4, i * 4 + 4)])

test('every picture of a GIF is read as it looks, with its time', () => {
  const g = decodeGif(gif(2, 2, picture({ pixels: [1, 0, 0, 2], time: 12 }), picture({ at: [1, 0, 1, 1], pixels: [2], time: 0 })))
  assert.deepEqual([g.width, g.height, g.frames.map(f => f.ms)], [2, 2, [120, 100]], 'no time at all is a tenth of a second')
  assert.deepEqual(g.frames.map(f => seen(f.rgba)), [[RED, NONE, NONE, BLUE], [RED, BLUE, NONE, BLUE]], 'a part is laid over what was there')
})
test('what a picture leaves behind: its place empty, or what was there before it', () => {
  const next = picture({ at: [0, 0, 1, 1], pixels: [0] }), left = (after: number) => seen(decodeGif(gif(2, 1, picture({ at: [0, 0, 2, 1], pixels: [1, 1] }), picture({ at: [1, 0, 1, 1], pixels: [2], after }), next)).frames[2].rgba)
  assert.deepEqual(left(1), [RED, BLUE]); assert.deepEqual(left(2), [RED, NONE]); assert.deepEqual(left(3), [RED, RED])
})
test('woven rows are put in order', () => assert.deepEqual(seen(decodeGif(gif(1, 4, picture({ at: [0, 0, 1, 4], pixels: [1, 2, 0, 1], woven: true }))).frames[0].rgba), [RED, NONE, BLUE, RED]))
test('repeats are unpacked, also a code that is made by the step that uses it', () => {
  // Clear, 1, 6 (made just now: 1 1), end; then the code width grows to 4.
  const bits = [[4, 3], [1, 3], [6, 3], [5, 3]].flatMap(([c, n]) => Array.from({ length: n }, (_, i) => c >> i & 1)), bytes = [0, 8].map(i => bits.slice(i, i + 8).reduce((n, b, k) => n | b << k, 0))
  assert.deepEqual(seen(decodeGif(gif(3, 1, [0x2c, 0, 0, 0, 0, 3, 0, 1, 0, 0, 2, 2, ...bytes, 0])).frames[0].rgba), [RED, RED, RED])
})
test('a file that is cut short gives what is whole, and too many pixels only the first pictures', () => {
  const p = picture({ pixels: [1, 1, 1, 1] }), whole = gif(2, 2, p, p, p)
  assert.equal(decodeGif(whole.subarray(0, whole.length - 6)).frames.length, 2); assert.equal(decodeGif(whole, 8).frames.length, 2); assert.equal(decodeGif(whole, 1).frames.length, 1)
  assert.throws(() => decodeGif(whole.subarray(0, 30)), /without pictures/); assert.throws(() => decodeGif(new Uint8Array(20)), /not a GIF/); assert.equal(isGif(whole), true)
})
