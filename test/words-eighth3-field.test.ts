import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'
import { playable } from '../plugins/pokemon/play.ts'
import { readPokemon as read } from '../plugins/pokemon/text.ts'

const mon = (Text = '[C] Tap: 20 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const BOX = 'Reveal the top 10 cards of your deck. If you reveal both halves of a Pokemon LEGEND, put those cards onto your Bench and attach all revealed Energy cards to that Pokemon LEGEND. Shuffle the other cards back into your deck. (You can play only 1 Pokemon LEGEND in this way.)'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Zed: mon(),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
  // A deck's top ten are revealed: both halves of one card go onto the Bench as one Pokemon, with all revealed Energy on it, and the rest go back into the deck.
  'Arch Box': { Stage: 'Trainer - Item', Text: BOX },
  'Duo LEGEND (Z-1)': mon(undefined, { Stage: 'Legend', HP: '140', Type: 'Fire' }),
  'Duo LEGEND (Z-2)': mon(undefined, { Stage: 'Legend', HP: '140', Type: 'Fire' }),
  'Pair LEGEND (Z-1)': mon(undefined, { Stage: 'Legend', HP: '140', Type: 'Water' }),
  'Pair LEGEND (Z-2)': mon(undefined, { Stage: 'Legend', HP: '140', Type: 'Water' }),
  'Lone LEGEND (Z-1)': mon(undefined, { Stage: 'Legend', HP: '140', Type: 'Lightning' }),
}

function match(t: TestContext, opts: { anns?: string[]; bobs?: string[]; on?: { a?: string[]; b?: string[] }; hand?: string[]; deck?: string[] } = {}) {
  const g = duel(t, CARDS, opts.anns ?? ['Plain'], opts.bobs ?? ['Zed'], opts.on ?? {}, opts.hand ?? []), { game } = g.room, { rules } = game
  const v = (seat = 0) => (seat ? g.b : g.a), q = (seat = 0) => g.q(v(seat)) ?? undefined
  const add = (names: string[], seat = 0) => { if (names.length) game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), rules.deck!, 'x') }
  add(opts.deck ?? [])
  const play = (name: string, seat = 0) => g.put(v(seat), name, 1.32 + seat * 5, -0.72, true)
  const pick = (names: string[] = [], seat = 0) => {
    const qq = q(seat); assert.ok(qq?.cards, `nothing to pick ${names.join(', ')} from`)
    const ids: string[] = []
    for (const n of names) { const c: { id: string; ok: boolean; front: { name: string } } | undefined = qq.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} cannot be chosen among ${qq.cards.filter(o => o.ok).map(o => o.front.name).join(', ')}`); ids.push(c.id) }
    v(seat).do({ do: 'answer', step: qq.step, port: 'pick', ids })
  }
  const deck = (seat = 0) => (g.data.seats[seat].piles[rules.deck!] ?? []).map(c => g.data.prints[c.print].name).toSorted()
  const here = (re: RegExp, seat = 0) => g.data.table.filter(c => c.holder === seat && re.test(g.data.prints[c.print].name))
  const on = (re: RegExp, seat = 0) => g.data.table.filter(c => c.holder === seat && re.test(g.data.prints[c.print].name) && c.on)
  const logs = (seat = 0) => v(seat).got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => `${l.name} ${l.text}`).join('\n')
  return { ...g, game, data: g.data, q, add, play, pick, deck, here, on, logs }
}

test('the invented box is read whole and is playable', () => {
  const lines = read({ name: 'Arch Box', text: BOX }); assert.ok(lines.every(l => l.kind !== 'manual'), `manual: ${JSON.stringify(lines)}`)
  assert.ok(playable(lines), 'the box cannot be played')
})

test('both halves revealed go onto the Bench as one Pokemon, and all revealed Energy go onto it', t => {
  const g = match(t, { hand: ['Arch Box'], deck: ['Plain', 'Plain', 'Duo LEGEND (Z-1)', 'Fire Energy', 'Water Energy', 'Duo LEGEND (Z-2)', 'Plain', 'Plain', 'Plain', 'Plain', 'Plain', 'Plain'] })
  // The top ten: both halves, the two Energy cards and six Plain. Two Plain stay under them in the deck.
  g.play('Arch Box')
  const ask = g.q(0); assert.ok(ask?.cards, 'Ann chooses the two halves'); assert.ok(!g.q(1), 'Bob is not asked')
  assert.equal(ask.least, 2); assert.equal(ask.most, 2, 'both halves are put onto the Bench')
  assert.deepEqual(ask.cards.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Duo LEGEND (Z-1)', 'Duo LEGEND (Z-2)'], 'only the two halves are offered')
  g.pick(['Duo LEGEND (Z-1)', 'Duo LEGEND (Z-2)'])
  assert.ok(!g.q(0) && !g.q(1), 'nothing else is asked')
  const halves = g.here(/Duo LEGEND/); assert.equal(halves.length, 2, 'both halves are in play')
  const under = halves.find(c => c.on)!, top = halves.find(c => !c.on)!; assert.ok(under && top, 'they are one Pokemon, one half under the other')
  assert.equal(under.on, top.id); assert.equal(under.under, true, 'one half lies under the other')
  assert.equal(g.slot(g.data.prints[top.print].name), 'bench', 'the Pokemon LEGEND is on the Bench')
  assert.deepEqual(g.on(/Energy/).map(c => g.data.prints[c.print].name).toSorted(), ['Fire Energy', 'Water Energy'], 'both revealed Energy cards were attached to it')
  assert.ok(g.on(/Energy/).every(c => c.on === top.id), 'and to the Pokemon LEGEND')
  assert.deepEqual(g.deck(0), Array(8).fill('Plain'), 'the other revealed cards went back into the deck')
  assert.match(g.logs(1), /Duo LEGEND/, 'the revealed cards were shown to Bob')
})

test('with two complete LEGENDs revealed, only one goes onto the Bench and the other pair stays in the deck', t => {
  const g = match(t, { hand: ['Arch Box'], deck: ['Plain', 'Plain', 'Duo LEGEND (Z-1)', 'Pair LEGEND (Z-1)', 'Fire Energy', 'Plain', 'Plain', 'Duo LEGEND (Z-2)', 'Pair LEGEND (Z-2)', 'Plain', 'Plain', 'Plain'] })
  g.play('Arch Box')
  const ask = g.q(0); assert.ok(ask?.cards, 'Ann chooses which pair'); assert.equal(ask.least, 2); assert.equal(ask.most, 2, 'only 1 Pokemon LEGEND in this way')
  assert.equal(ask.cards.filter(c => c.ok).length, 4, 'both pairs are offered')
  const step = ask.step
  g.pick(['Duo LEGEND (Z-1)', 'Pair LEGEND (Z-1)'])
  assert.equal(g.q(0)?.step, step, 'halves of two different LEGENDs are not one card')
  g.pick(['Pair LEGEND (Z-2)', 'Pair LEGEND (Z-1)'])
  assert.ok(!g.q(0) && !g.q(1), 'nothing else is asked')
  assert.equal(g.here(/Pair LEGEND/).filter(c => !c.on).length, 1, 'the chosen pair is one Pokemon on the Bench')
  assert.equal(g.here(/Duo LEGEND/).length, 0, 'the other pair did not go into play')
  assert.deepEqual(g.deck(0).filter(n => /Duo LEGEND/.test(n)).toSorted(), ['Duo LEGEND (Z-1)', 'Duo LEGEND (Z-2)'], 'the other pair went back into the deck')
  assert.deepEqual(g.on(/Energy/).map(c => g.data.prints[c.print].name), ['Fire Energy'], 'the revealed Energy went onto the chosen Pokemon LEGEND')
})

test('with no free place on the Bench, the halves stay in the deck and no Energy is attached', t => {
  const g = match(t, { anns: ['Plain', 'Plain', 'Plain', 'Plain', 'Plain', 'Plain'], hand: ['Arch Box'], deck: ['Duo LEGEND (Z-1)', 'Fire Energy', 'Duo LEGEND (Z-2)', 'Plain', 'Plain', 'Plain', 'Plain', 'Plain', 'Plain', 'Plain'] })
  g.play('Arch Box')
  assert.ok(!g.q(0) && !g.q(1), 'nothing can be put down, so nobody chooses')
  assert.equal(g.here(/Duo LEGEND/).length, 0, 'the pair did not go onto the Bench')
  assert.equal(g.on(/Energy/).length, 0, 'and no Energy was attached')
  assert.deepEqual(g.deck(0).filter(n => /LEGEND|Energy/.test(n)).toSorted(), ['Duo LEGEND (Z-1)', 'Duo LEGEND (Z-2)', 'Fire Energy'], 'the revealed cards went back into the deck')
})

test('with no pair revealed, nothing goes onto the Bench, no Energy is attached, and the deck is still shuffled', t => {
  const g = match(t, { hand: ['Arch Box'], deck: ['Plain', 'Lone LEGEND (Z-1)', 'Fire Energy', 'Plain', 'Plain', 'Plain', 'Plain', 'Plain', 'Plain', 'Plain', 'Plain'] })
  const order = g.deck(0)
  g.play('Arch Box')
  assert.ok(!g.q(0) && !g.q(1), 'nobody is asked')
  assert.equal(g.here(/LEGEND/).length, 0, 'the lone half stays out of play')
  assert.equal(g.on(/Energy/).length, 0, 'no Energy was attached to anything')
  assert.deepEqual(g.deck(0), order, 'the revealed cards were shuffled back into the deck')
  assert.match(g.logs(1), /Lone LEGEND/, 'the revealed cards were shown to Bob either way')
  assert.ok(g.data.seats[0].piles[g.game.rules.deck!].length === order.length, 'nothing was lost from the deck')
})
