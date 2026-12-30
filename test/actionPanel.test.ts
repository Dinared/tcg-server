import assert from 'node:assert/strict'
import test from 'node:test'
import { cueLines, KIND_WORDS, panelPlace } from '../client/src/actionPanel.ts'
import type { ActionCue, ActionKind } from '../shared/messages.ts'

const card = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height })
const cue = (o: Partial<ActionCue> & Pick<ActionCue, 'kind' | 'name' | 'text'>): ActionCue => ({ id: 'a', ...o })

test('the panel sits left of the card, centred on it, inside the window at 1920x1080', () => {
  const at = panelPlace({ window: { width: 1920, height: 1080 }, card: card(1000, 340, 500, 400), height: 300 })
  assert.equal(at.left + at.width, 1000 - 24)
  assert.equal(at.width, 620)
  assert.ok(at.left + at.width <= 1000 - 24)
  assert.equal(at.top, 540 - 150)
  assert.equal(at.maxHeight, 1080 - 32)
  assert.equal(at.small, false)
})

test('the panel fits the left part of the window at 1280x720', () => {
  const at = panelPlace({ window: { width: 1280, height: 720 }, card: card(600, 200, 400, 300) })
  assert.equal(at.left, 16)
  assert.equal(at.width, 600 - 24 - 16)
  assert.ok(at.left + at.width <= 600 - 24)
  assert.equal(at.small, false)
  assert.ok(at.top >= 16 && at.top <= 720 - 16 - at.maxHeight)
})

test('on a phone the panel keeps a narrow column and smaller type', () => {
  const at = panelPlace({ window: { width: 390, height: 844 }, card: card(150, 300, 240, 340) })
  assert.equal(at.small, true)
  assert.equal(at.width, 120)
  assert.equal(at.left, 16)
  assert.ok(at.width > 0)
  const none = panelPlace({ window: { width: 390, height: 844 }, card: null })
  assert.ok(none.width >= 120 && none.width <= 620)
})

test('a panel that is taller than the window is kept inside it', () => {
  const at = panelPlace({ window: { width: 1280, height: 720 }, card: card(700, 0, 300, 100), height: 5000 })
  assert.equal(at.top, 16)
  assert.equal(at.maxHeight, 720 - 32)
})

test('every action has its words', () => {
  const words: Record<ActionKind, string> = { play: 'Played', attack: 'Attack', ability: 'Ability', tap: 'Tapped', untap: 'Untapped', turn: 'Turned', flip: 'Turned face up', move: 'Moved', switch: 'Switched', attach: 'Attached', detach: 'Taken off', control: 'New controller', leave: 'Leaves play' }
  assert.deepEqual(KIND_WORDS, words)
})

test('a play without a title shows the card and its printed text, with no label', () => {
  const lines = cueLines(cue({ kind: 'play', name: 'Pikachu', text: 'Ability one\n Ability two | Last line' }))
  assert.equal(lines.head, 'Played')
  assert.equal(lines.title, 'Pikachu')
  assert.equal(lines.label, '')
  assert.deepEqual(lines.paragraphs, ['Ability one', 'Ability two', 'Last line'])
})

test('an attack shows the attack, its cost and damage, and the card name under it', () => {
  const lines = cueLines(cue({ kind: 'attack', name: 'Pikachu', title: 'Thunder Shock', cost: '[L][C]', damage: '30', text: 'Flip a coin.' }))
  assert.equal(lines.head, 'Attack · Pikachu')
  assert.equal(lines.title, 'Thunder Shock')
  assert.equal(lines.cost, '[L][C]')
  assert.equal(lines.damage, '30')
  assert.equal(lines.label, '')
  assert.deepEqual(lines.paragraphs, ['Flip a coin.'])
})

test('a manual move without a cause is labelled as printed text, and its source is named', () => {
  const lines = cueLines(cue({ kind: 'tap', name: 'Iono', text: 'Draw cards.' }))
  assert.equal(lines.head, 'Tapped')
  assert.equal(lines.label, 'On the card')
  const caused = cueLines(cue({ kind: 'move', name: 'Bench', title: 'Switch', text: '', source: { id: 'x', name: 'Boss' } }))
  assert.equal(caused.head, 'Moved · Bench because of Boss')
  assert.equal(caused.label, '')
  assert.deepEqual(caused.paragraphs, [])
})

test('an empty text leaves only the name and the action', () => {
  const lines = cueLines(cue({ kind: 'leave', name: 'Potion', text: '' }))
  assert.equal(lines.head, 'Leaves play')
  assert.equal(lines.title, 'Potion')
  assert.equal(lines.label, '')
  assert.deepEqual(lines.paragraphs, [])
})

test('a compact panel goes along the bottom, below the framed points, on a narrow window', () => {
  const at = panelPlace({ window: { width: 390, height: 844 }, card: card(40, 60, 360, 480), height: 200, compact: true })
  assert.equal(at.left, 16)
  assert.equal(at.width, 390 - 32)
  assert.equal(at.top, 844 - 16 - 200)
  assert.equal(at.small, true)
})
