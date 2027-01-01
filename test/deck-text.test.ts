import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readOurs } from '../server/ours.ts'
import type { CardDb } from '../server/cardDb.ts'
import type { Print } from '../server/game.ts'
import { NO_AUTO, plugins } from './course.ts'
import { setup, Viewer } from './room.ts'
import type { Ours } from '../shared/ours.ts'

const OLD = { Stage: 'Trainer - Item', Text: 'Discard a card from your hand. Draw 1 card.' }
const NEW = { Stage: 'Trainer - Item', Text: 'Discard a card from your hand. Draw 2 cards.' }
const INVENTED = { Stage: 'Trainer - Item', Text: 'Invented wording.' }

const FIELDS: Record<string, Record<string, string>> = {
  'Old Trainer (OLD)': OLD,
  'Invented Trainer': INVENTED,
}
const PRINTINGS = [
  { name: 'Old Trainer (OLD)', set: 'OLD', order: 1, fields: OLD },
  { name: 'Old Trainer (NEW)', set: 'NEW', order: 2, fields: NEW },
]
const db = {
  find: (plugin: string, c: { name: string }): Print | undefined => FIELDS[c.name] ? { plugin, name: c.name, set: c.name.endsWith('(OLD)') ? 'OLD' : 'S', faces: [c.name], fields: FIELDS[c.name] } : undefined,
  printingHistory: (_plugin: string, name: string) => name === 'Old Trainer' ? PRINTINGS : [],
  evolvedFrom: () => new Set<string>(),
} as unknown as CardDb

function scene(t: TestContext) {
  const s = setup(t)
  s.ours.set('test', { ...plugins.get('pokemon')!, zones: { Deck: { at: [2, 0] as [number, number] }, Prizes: { at: [-2, 0] as [number, number] } }, ...NO_AUTO } as Ours)
  const room = s.again({ db }).create('test')
  return { room, a: new Viewer(room, 'Ann') }
}

test('loading a deck resolves an old printing to the newest printing text and keeps invented cards as they are', t => {
  const { room, a } = scene(t)
  a.do({ do: 'deck', name: 'Old List', text: '1 Old Trainer (OLD)\n1 Invented Trainer' })
  const key = room.game.rules.deck
  assert.equal(room.game.data.seats[0].piles[key].length, 2)
  const prints = room.game.data.prints
  const old = prints.find(p => p.name === 'Old Trainer (OLD)')
  assert.ok(old, 'the deck loaded its old printing')
  assert.equal(old.fields.Text, NEW.Text, 'the old printing carries the newest printing wording')
  const invented = prints.find(p => p.name === 'Invented Trainer')
  assert.ok(invented, 'the invented card loaded')
  assert.equal(invented.fields.Text, INVENTED.Text, 'a card with no catalog entry keeps its own fields.text')
})

test('a card whose newest printing has the same wording keeps its fields unchanged', t => {
  const s = setup(t)
  const same = [{ name: 'Same Trainer (OLD)', set: 'OLD', order: 1, fields: OLD }, { name: 'Same Trainer (NEW)', set: 'NEW', order: 2, fields: OLD }]
  const sameDb = {
    find: (plugin: string, c: { name: string }): Print | undefined => c.name === 'Same Trainer (OLD)' ? { plugin, name: c.name, set: 'OLD', faces: [c.name], fields: OLD } : undefined,
    printingHistory: (_plugin: string, name: string) => name === 'Same Trainer' ? same : [],
    evolvedFrom: () => new Set<string>(),
  } as unknown as CardDb
  s.ours.set('test', { ...plugins.get('pokemon')!, zones: { Deck: { at: [2, 0] as [number, number] }, Prizes: { at: [-2, 0] as [number, number] } }, ...NO_AUTO } as Ours)
  const room = s.again({ db: sameDb }).create('test'), a = new Viewer(room, 'Ann')
  a.do({ do: 'deck', name: 'Same', text: '1 Same Trainer (OLD)' })
  const print = room.game.data.prints.find(p => p.name === 'Same Trainer (OLD)')!
  assert.equal(print.fields.Text, OLD.Text)
})

test('a non-Pokemon plugin loads cards with their own wording and no canonical lookup', t => {
  const s = setup(t)
  s.ours.set('test', { ...readOurs('plugins').get('magic')!, zones: { Library: { at: [1, 1] as [number, number] }, Gone: { at: [0, 0] as [number, number] } } } as Ours)
  const room = s.again({ db }).create('test'), a = new Viewer(room, 'Ann')
  a.do({ do: 'deck', name: 'Magic', text: '1 Invented Trainer' })
  assert.equal(room.game.data.seats[0].piles[room.game.rules.deck].length, 1)
})

test('Pokemon printings keep their own text and Special Energy is not overwritten by Basic Energy', t => {
  const OLD_MON = { Stage: 'Stage 1 - Voltorb', HP: '80', Type: 'Lightning', Text: 'Pokemon Power: Buzzap. | [L][L][L] Electric Shock: 50 damage.' }
  const NEW_MON = { Stage: 'Stage 1 - Voltorb', HP: '90', Type: 'Lightning', Text: '[L] Speed Attack: 40 damage.' }
  const SPEC_OLD = { Stage: 'Energy - Special', Text: 'Damage done to the Pokemon Metal Energy is attached to is reduced by 10.' }
  const SPEC_NEW = { Stage: 'Energy - Special', Text: 'Damage done by attacks to the Pokemon Metal Energy is attached to is reduced by 10.' }
  const BASIC_ENERGY = { Stage: 'Energy', Text: '' }
  const mixFields: Record<string, Record<string, string>> = {
    'Electrode (BS)': OLD_MON,
    'Metal Energy (N1)': SPEC_OLD,
  }
  const mixDb = {
    find: (plugin: string, c: { name: string }): Print | undefined => mixFields[c.name] ? { plugin, name: c.name, set: 'OLD', faces: [c.name], fields: mixFields[c.name] } : undefined,
    printingHistory: (_plugin: string, name: string) => name === 'Electrode'
      ? [{ name: 'Electrode (BS)', set: 'BS', order: 1, fields: OLD_MON }, { name: 'Electrode (MFB)', set: 'MFB', order: 2, fields: NEW_MON }]
      : name === 'Metal Energy'
        ? [{ name: 'Metal Energy (N1)', set: 'N1', order: 1, fields: SPEC_OLD }, { name: 'Metal Energy (EX)', set: 'EX', order: 2, fields: SPEC_NEW }, { name: 'Metal Energy (MC)', set: 'MC', order: 3, fields: BASIC_ENERGY }]
        : [],
    evolvedFrom: () => new Set<string>(),
  } as unknown as CardDb
  const s = setup(t)
  s.ours.set('test', { ...plugins.get('pokemon')!, zones: { Deck: { at: [2, 0] as [number, number] }, Prizes: { at: [-2, 0] as [number, number] } }, ...NO_AUTO } as Ours)
  const room = s.again({ db: mixDb }).create('test'), a = new Viewer(room, 'Ann')
  a.do({ do: 'deck', name: 'Mixed', text: '1 Electrode (BS)\n1 Metal Energy (N1)' })
  const electrode = room.game.data.prints.find(p => p.name === 'Electrode (BS)')!
  assert.equal(electrode.fields.Text, OLD_MON.Text, 'an older Pokemon keeps its own printed text')
  const metal = room.game.data.prints.find(p => p.name === 'Metal Energy (N1)')!
  assert.equal(metal.fields.Text, SPEC_NEW.Text, 'Special Metal Energy resolves to the newest Special Metal Energy printing, not Basic Metal Energy')
})
