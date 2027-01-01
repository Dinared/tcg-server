import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Downloads } from '../server/downloads.ts'
import { Pictures } from '../server/pictures.ts'

// Minimal valid 1x1 PNG bytes.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)
const OTHER_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

test('Pictures.adopt links missing Lackey images and ignores existing destinations (EEXIST)', async t => {
  const root = mkdtempSync(join(tmpdir(), 'pictures-adopt-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const imgDir = join(root, 'images')
  const lackeyDir = join(root, 'lackey')
  mkdirSync(join(lackeyDir, 'SET1'), { recursive: true })
  writeFileSync(join(lackeyDir, 'SET1', 'CardA.png'), PNG)
  writeFileSync(join(lackeyDir, 'SET1', 'CardB.png'), PNG)

  const pictures = new Pictures('test', imgDir, new Downloads(), lackeyDir)
  pictures.setCards(
    [
      { name: 'CardA', set: 'SET1', faces: ['CardA.png'] },
      { name: 'CardB', set: 'SET1', faces: ['CardB.png'] },
    ],
    { general: [], single: new Map() },
    false,
  )

  // Simulate CardB appearing on disk after Pictures constructed its initial scan.
  mkdirSync(join(imgDir, 'set1'), { recursive: true })
  writeFileSync(join(imgDir, 'set1', 'cardb.png'), OTHER_PNG)

  const res = await pictures.adopt()
  assert.equal(res.linked, 1)
  assert.deepEqual(res.bad, [])
  assert.equal(pictures.state('set1/carda.png'), 'here')
  assert.equal(pictures.state('set1/cardb.png'), 'here')
  assert.deepEqual(readFileSync(join(imgDir, 'set1', 'cardb.png')), OTHER_PNG)

  const second = await pictures.adopt()
  assert.equal(second.linked, 0)
  assert.deepEqual(second.bad, [])
})
