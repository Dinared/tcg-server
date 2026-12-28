import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CardDb } from '../server/cardDb.ts'
import type { Fronts } from '../server/fronts.ts'
import type { Print } from '../server/game.ts'
import { readKeywords } from '../server/keywords.ts'
import { locate, Mentions } from '../server/mentions.ts'
import type { LogLine, ToClient } from '../shared/messages.ts'
import { TABLE } from '../shared/zones.ts'
import { deck, setup, Viewer } from './room.ts'

const NAMES = ['Ozara, Cunning Usurper', 'Storm Lord Ozara', 'Ozara Always Lies', 'Shock', 'Shock Gardeners', 'Lim-Dûl the Necromancer', '[khm] Shock Token', ...Array.from({ length: 15 }, (_, i) => `Elf ${String.fromCharCode(65 + i)}`)]
async function make() {
  const db = new CardDb(':memory:'); await db.replace('magic', '1', [...NAMES, 'Shock'].map((name, i) => ({ name, set: `S${i}`, faces: [`${i}`], fields: { Type: 'Card', Text: 'Ozara is only mentioned here' } })))
  const words = new Map(readKeywords('plugins').get('magic')!.list().map(w => [w.tag.toLowerCase(), { text: w.tag, front: { url: '', name: w.name, text: w.means } }]))
  return new Mentions(db, { front: (c: Print) => ({ url: `/${c.set}`, name: c.name, text: '' }), keywords: () => words } as unknown as Fronts)
}

test('cards and mechanics are found in what people write', async () => {
  const m = await make(), of = (text: string) => m.find('magic', text).map(f => text.slice(f.at, f.at + f.n))
  assert.deepEqual(of('@Shock'), ['@Shock']); assert.deepEqual(of('I have @storm lord ozara, and @Ozara, Cunning Usurper!'), ['@storm lord ozara', '@Ozara, Cunning Usurper'])
  assert.deepEqual(of('@Shock Gardeners beat @Shock troubles'), ['@Shock Gardeners', '@Shock'], 'the longest name counts'); assert.deepEqual(of('(@Shock) with #firststrike.'), ['@Shock', '#firststrike'])
  assert.deepEqual(of('me@Shock @Ozara @ # #1 #FirstStrikes ##Haste @Shocking'), []); assert.deepEqual(of('@Shock '.repeat(50)).length, 20)
  assert.deepEqual(m.links('magic', m.find('magic', '@shock #Haste')).map(l => [l.at, l.n, l.front.name]), [[0, 6, 'Shock'], [7, 6, 'Haste']])
})
test('the list offers names that fit, ten at most', async () => {
  const m = await make(), at = (q: string) => m.suggest('magic', '@', q).map(s => s.text), tag = (q: string) => m.suggest('magic', '#', q).map(s => s.text)
  assert.deepEqual(at('Ozara'), ['Ozara Always Lies', 'Ozara, Cunning Usurper', 'Storm Lord Ozara'], 'only names count, not texts'); assert.deepEqual(at('lord oz'), ['Storm Lord Ozara']); assert.deepEqual(at('lim-dul'), ['Lim-Dûl the Necromancer'])
  assert.deepEqual(at('shock'), ['Shock', 'Shock Gardeners', '[khm] Shock Token']); assert.equal(at('elf').length, 10); assert.deepEqual(at('elf')[0], 'Elf A'); assert.deepEqual([at('"*'), at('nothing')], [[], []])
  assert.deepEqual(tag('first'), ['FirstStrike']); assert.deepEqual(tag('strike'), ['DoubleStrike', 'FirstStrike']); assert.equal(tag('s')[0][0], 'S'); assert.equal(tag('e').length, 10)
})
test('mechanics are explained without a card', () => {
  for (const [, k] of readKeywords('plugins')) { const l = k.list(); assert.ok(l.length); for (const w of l) { assert.match(w.tag, /^[\p{L}\p{N}]+$/u); assert.doesNotMatch(w.means + w.name, /\$|undefined/) } assert.equal(new Set(l.map(w => w.tag.toLowerCase())).size, l.length) }
})
test('a longer name is not taken for a shorter one inside it', () => {
  const p = (name: string) => ({ plugin: '', name, set: '', faces: [], fields: {} }), text = 'attaches Elf Warrior to Elf', at = (l: string[]) => locate(text, l.map(p)).map(m => text.slice(m.at, m.at + m.n))
  assert.deepEqual(at(['Elf', 'Elf Warrior']), ['Elf Warrior', 'Elf']); assert.deepEqual(at(['Goblin']), []); assert.equal(locate(text, [p('Elf')]).length, 1)
})
test('the log links the cards it names, and no others', t => {
  const s = setup(t), room = s.rooms.create('test'), a = new Viewer(room, 'Ann'), b = new Viewer(room, 'Bob')
  a.do({ do: 'deck', text: deck('Ann'), name: 'D' }); a.do({ do: 'draw', n: 3 }); const [one, two, three] = a.hand()
  const last = (v: Viewer) => v.got.filter((m): m is Extract<ToClient, { t: 'log' }> => m.t === 'log').at(-1)!.lines.at(-1)!, linked = (l: LogLine) => (l.links ?? []).map(k => [l.text.slice(k.at, k.at + k.n), k.front.name])
  a.do({ do: 'place', moves: [{ id: one.id, x: 0, z: 1 }], up: true }); assert.deepEqual(linked(last(b)), [[one.front.name, one.front.name]])
  a.do({ do: 'place', moves: [{ id: two.id, x: 0, z: 1 }], up: false }); assert.deepEqual(linked(last(b)), []); assert.ok(!JSON.stringify(b.got).includes(two.front.name))
  a.do({ do: 'show', ids: [three.id], to: b.seat! }); assert.deepEqual(linked(last(b)), [])
  a.do({ do: 'say', text: `look: @${two.front.name} has #FirstStrike` }); assert.deepEqual(linked(last(b)), [[`@${two.front.name}`, two.front.name], ['#FirstStrike', 'First strike']])
  a.do({ do: 'whisper', to: b.seat!, text: '#firststrike' }); const w = b.got.at(-1)!; assert.ok(w.t === 'whisper' && w.links[0].front.name === 'First strike')
  // Whoever comes later gets them as well, though the saved table has no addresses of pictures in it.
  const late = new Viewer(room, null).got.find(m => m.t === 'log')!; assert.ok(late.t === 'log'); assert.equal(late.lines.filter(l => l.links).length, 2)
  assert.ok(!JSON.stringify(room.saved.log).includes('/img/')); assert.equal(room.game.data.table.filter(c => c.zone === TABLE).length, 2)
})
