import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildMatPrintPayload, field, fold, matMarks, SHARED_SIZE, sharedMarks } from '../client/src/nativeMat.ts'
import { readOurs } from '../server/ours.ts'
import { CARD_H, CARD_W, MAT_D, MAT_W } from '../shared/layout.ts'
import { layOut, type Slot } from '../shared/ours.ts'
import { type Zone, zonesOf } from '../shared/zones.ts'

Object.assign(globalThis, {
  innerWidth: 1280,
  innerHeight: 720,
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  document: {
    documentElement: { classList: { add() {} } },
  },
  location: { origin: 'http://127.0.0.1:3000' },
})

const { createNativeRenderer } = await import('../client/src/nativeRenderer.ts')

const zones = (...names: string[]) => zonesOf({
  zones: ['Hand', ...names].map(label => ({ label, owner: true, others: true, shared: false })),
  deckZones: [],
})
const magic = readOurs('plugins').get('magic')!
const pokemon = readOurs('plugins').get('pokemon')!

test('nativeMat matMarks matches mat.ts counts and stays inside mat bounds', () => {
  const mats: [Zone[], Slot[]][] = [
    [layOut(zones('Library', 'Graveyard', 'Exiled', 'Command', 'Sideboard'), magic).set.zones, magic.slots],
    [layOut(zones('Deck', 'Discard', 'Prizes', 'Lost Zone'), pokemon).set.zones, pokemon.slots],
    [zones(...Array.from({ length: 18 }, (_, i) => `Z${i}`)).zones, []],
  ]
  for (const [z, s] of mats) {
    for (const m of matMarks(z.filter(q => !q.shared), s)) {
      assert.ok(Math.abs(m.x) + (m.w + m.line) / 2 < MAT_W / 2 - 0.05 && Math.abs(m.z) + (m.h + m.line) / 2 < MAT_D / 2 - 0.05, `${m.words[0].text} reaches over the border`)
    }
  }
  const count = (l: ReturnType<typeof matMarks>, text: string) => l.filter(m => m.words[0].text === text).length
  const magicMarks = matMarks(mats[0][0].filter(q => !q.shared), mats[0][1])
  const pokeMarks = matMarks(mats[1][0].filter(q => !q.shared), mats[1][1])
  assert.equal(count(magicMarks, 'Command'), 1)
  assert.equal(count(pokeMarks, 'Prizes'), 6)
  assert.equal(count(pokeMarks, 'Bench'), 5)
  assert.equal(count(pokeMarks, 'Active'), 1)
  assert.ok(pokeMarks.find(m => m.words[0].text === 'Active')?.dash)
  assert.ok(pokeMarks.find(m => m.words[0].text === 'Bench')?.dash)
})

test('nativeMat sharedMarks, fold, and field match mat.ts', () => {
  const stadium: Zone = { key: '*Stadium', label: 'Stadium', owner: true, others: true, shared: true, x: 0.4, z: 0.0 }
  const [shared] = sharedMarks([stadium])
  assert.deepEqual(SHARED_SIZE, [CARD_W + 0.06, CARD_H + 0.06])
  assert.equal(shared.x, 0.4)
  assert.equal(shared.z, 0.0)
  assert.ok(Math.abs(shared.mark.w - (SHARED_SIZE[0] - 0.02)) < 1e-6)
  assert.ok(Math.abs(shared.mark.h - (SHARED_SIZE[1] - 0.02)) < 1e-6)
  assert.deepEqual(shared.mark.words.map(w => w.text), ['Stadium', 'for everybody'])
  assert.equal(shared.mark.words[1].thin, true)

  const width = (l: string) => l.length * 0.06
  assert.deepEqual(fold('Removed from the game', 0.1, [0.56, 0.7], width), { lines: ['Removed', 'from', 'the game'], scale: 1 })
  assert.equal(fold('除外されたカードを置く場所です', 0.1, [0.56, 0.7], width).lines.length, 3)

  const w = 16
  const row = [0, 0, 0, 128, 255, 255, 255, 255, 0, 0, 0, 0, 0, 0, 0, 0]
  const f = field(Array.from({ length: w * 12 }, (_, i) => row[i % w]), w, 12)
  const at = (x: number) => (0.5 - f[(5 * w + x) * 2] / 255) * 8
  for (const [x, d] of [[2, 1], [3, 0], [4, -1], [0, 3], [8, 0.5], [9, 1.5], [15, 4]]) {
    assert.ok(Math.abs(at(x) - d) < 0.55, `${x}: ${at(x)} and not ${d}`)
  }
  assert.deepEqual([...f.filter((_, i) => i % 2)].slice(0, w), row)
})

test('createNativeRenderer emits setMatPrint on init without touching canvas context', () => {
  const messages: Record<string, unknown>[] = []
  const canvas = { getContext: () => { throw new Error('must not acquire context') } } as unknown as HTMLCanvasElement
  const layout = layOut(zones('Deck', 'Discard', 'Prizes', 'Lost Zone'), pokemon).set.zones
  const renderer = createNativeRenderer(
    {
      canvas,
      info: {
        id: 'poke-room',
        plugin: 'pokemon',
        back: '/img/back',
        zones: layout,
        deck: 'Deck',
        discard: 'Discard',
        loads: {},
        stats: [],
        globals: [],
        phases: [],
        actions: [],
        cardActions: [],
        chat: [],
        worth: {},
        peek: true,
        ours: pokemon,
        address: null,
      } as unknown as Parameters<typeof createNativeRenderer>[0]['info'],
      seats: [],
      me: 0,
    },
    { send: json => { messages.push(JSON.parse(json) as Record<string, unknown>) } },
  )
  try {
    const printMsg = messages.find(m => m.op === 'setMatPrint')
    assert.ok(printMsg, 'setMatPrint must be emitted on init')
    const marks = printMsg.marks as { x: number; z: number; line: number }[]
    const shared = printMsg.shared as { x: number; z: number }[]
    assert.ok(marks.length >= 14, 'pokemon mat must include Deck, Discard, Prizes (6), Lost Zone, Active, Bench (5)')
    assert.ok(marks.some(m => m.line < 0), 'single slots must carry negative line width for dashing')
    assert.equal(shared.length, layout.filter(z => z.shared).length)
    assert.equal(printMsg.sheetPngBase64, '')

    const direct = buildMatPrintPayload(layout, pokemon.slots)
    assert.equal(direct.marks.length, marks.length)
    assert.equal(direct.shared.length, shared.length)
  } finally {
    renderer.dispose()
  }
})
