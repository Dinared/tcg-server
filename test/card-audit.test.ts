import assert from 'node:assert/strict'
import { test } from 'node:test'
import { audit, compare } from '../tools/cardAudit.ts'

test('audit keeps every blocker with its one-based line number', () => {
  const result = audit([
    { kind: 'manual', text: '[C] Leap', why: 'odd', rest: '' },
    { kind: 'play', steps: [] },
    { kind: 'manual', text: 'Ability: Glide', why: 'ambiguous', rest: 'Glide' }
  ], false)
  assert.deepEqual(result.manual, [
    { line: 1, category: 'attack', why: 'odd', rest: '' },
    { line: 3, category: 'ability', why: 'ambiguous', rest: 'Glide' }
  ])
  assert.deepEqual(result.refused, [])
})

test('audit separates refused plays from effects needing gameplay review', () => {
  const result = audit([
    { kind: 'play', steps: [] },
    { kind: 'several', parts: [{ kind: 'checkup', steps: [] }, { kind: 'returns' }] },
    { kind: 'ability', label: 'Ability', name: 'Glide', when: 'damaged', steps: [] }
  ], false)
  assert.deepEqual(result.refused, [1])
  assert.deepEqual(result.review, [{ line: 2, path: 'checkup' }, { line: 2, path: 'returns' }, { line: 3, path: 'damaged' }])
})

test('snapshot comparison separates corpus changes from execution changes', () => {
  const entry = { code: 'A_1', mark: 'G', text: '', lines: [], ...audit([], false) }
  assert.deepEqual(compare({ old: entry, same: entry, changed: entry }, { same: entry, changed: { ...entry, refused: [1] }, added: entry }),
    { added: ['added'], removed: ['old'], changed: ['changed'] })
})

test('a play line on a Pokémon needs review outside the Trainer play path', () => {
  const result = audit([{ kind: 'play', steps: [] }], true)
  assert.deepEqual(result.review, [{ line: 1, path: 'play on Pokémon' }])
  assert.deepEqual(result.refused, [])
})
