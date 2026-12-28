import assert from 'node:assert/strict'
import test from 'node:test'
import { ShaderLib } from 'three'
import { field, fold, matMarks, matTop, sharedTop } from '../client/src/mat.ts'
import { readOurs } from '../server/ours.ts'
import { MAT_D, MAT_W } from '../shared/layout.ts'
import { layOut, type Slot } from '../shared/ours.ts'
import { type Zone, zonesOf } from '../shared/zones.ts'

const zones = (...names: string[]) => zonesOf({ zones: ['Hand', ...names].map(label => ({ label, owner: true, others: true, shared: false })), deckZones: [] })
const magic = readOurs('plugins').get('magic')!, pokemon = readOurs('plugins').get('pokemon')!

test('what is marked on a mat stays on it', () => {
  const mats: [Zone[], Slot[]][] = [[layOut(zones('Library', 'Graveyard', 'Exiled', 'Command', 'Sideboard'), magic).set.zones, magic.slots], [layOut(zones('Deck', 'Discard', 'Prizes', 'Lost Zone'), pokemon).set.zones, pokemon.slots], [zones(...Array.from({ length: 18 }, (_, i) => `Z${i}`)).zones, []]]
  for (const [z, s] of mats) for (const m of matMarks(z, s)) assert.ok(Math.abs(m.x) + (m.w + m.line) / 2 < MAT_W / 2 - 0.05 && Math.abs(m.z) + (m.h + m.line) / 2 < MAT_D / 2 - 0.05, `${m.words[0].text} reaches over the border`)
  const count = (l: ReturnType<typeof matMarks>, text: string) => l.filter(m => m.words[0].text === text).length
  assert.equal(count(matMarks(...mats[0]), 'Command'), 1, 'one place for cards that lie on each other'); assert.equal(count(matMarks(...mats[1]), 'Prizes'), 6); assert.equal(count(matMarks(...mats[1]), 'Bench'), 5)
})
test('long labels go on more lines before they get smaller, and always fit', () => {
  const width = (l: string) => l.length * 0.06, room: [number, number] = [0.56, 0.7], put = (t: string) => fold(t, 0.1, room, width)
  assert.deepEqual(put('Deck'), { lines: ['Deck'], scale: 1 }); assert.deepEqual(put('Lost Zone'), { lines: ['Lost Zone'], scale: 1 })
  assert.deepEqual(put('Removed from the game'), { lines: ['Removed', 'from', 'the game'], scale: 1 })
  for (const t of ['Treasure Horde Discard', 'Donaudampfschifffahrtsgesellschaft', '除外されたカードを置く場所です', 'a b c d e f g h i j k l m n o p q r s t u v w x y z']) { const { lines, scale } = put(t); assert.equal(lines.join('').replaceAll(' ', ''), t.replaceAll(' ', '')); assert.ok(Math.max(...lines.map(width)) * scale <= room[0] + 1e-9 && lines.length * 0.12 * scale <= room[1] + 1e-9, t) }
  assert.equal(put('除外されたカードを置く場所です').lines.length, 3, 'words without spaces between them')
  assert.deepEqual(fold('Shared Groups', 0.1, [0.56, 0.14], width).lines, ['Shared Groups'], 'no room for a second line')
})
test('letters know how far their edge is, also between two pixels', () => {
  // A bar: from the middle of the fourth pixel to the end of the eighth.
  const w = 16, row = [0, 0, 0, 128, 255, 255, 255, 255, 0, 0, 0, 0, 0, 0, 0, 0], f = field(Array.from({ length: w * 12 }, (_, i) => row[i % w]), w, 12), at = (x: number) => (0.5 - f[(5 * w + x) * 2] / 255) * 8
  for (const [x, d] of [[2, 1], [3, 0], [4, -1], [0, 3], [8, 0.5], [9, 1.5], [15, 4]]) assert.ok(Math.abs(at(x) - d) < 0.55, `${x}: ${at(x)} and not ${d}`)
  assert.ok(at(1) > at(2) && at(2) > at(3) && at(3) > at(4)); assert.deepEqual([...f.filter((_, i) => i % 2)].slice(0, w), row)
})
test('the print only takes the place of the colour map, and mats that differ in shape get shaders of their own', () => {
  const plain = matTop(0, null, zones('Deck').zones, []), more = matTop(1, null, zones('Deck', 'Discard').zones, []), pic = matTop(0, { color: '#fff', picture: { width: 100, height: 100 } as ImageBitmap }, zones('Deck').zones, []), beside = sharedTop(zones('Deck').zones[1])
  assert.equal(new Set([plain, more, pic, beside].map(m => m.customProgramCacheKey())).size, 4); assert.equal(matTop(3, null, zones('Side').zones, []).customProgramCacheKey(), plain.customProgramCacheKey())
  assert.ok(beside.transparent && !plain.transparent)
  for (const part of ['uv_pars_vertex', 'uv_vertex']) assert.ok(ShaderLib.lambert.vertexShader.includes(`#include <${part}>`)); for (const part of ['map_pars_fragment', 'map_fragment']) assert.ok(ShaderLib.lambert.fragmentShader.includes(`#include <${part}>`))
})
